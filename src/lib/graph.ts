/**
 * MiniMax H3 audio+video graph. One conditioning node covers every mode: no frames = text to video,
 * first frame = image to video, first + last = keyframe pair, last only = end on a frame.
 * Settings come from the user's tested workflows (see memory: h3-maxres-bench, restyle-pipeline).
 */
import type { ApiNode, ApiPrompt, InputValue } from '@/types/comfy';
import type { Mode, Speed, VideoParams } from '@/types/video';

export const FPS = 24;

/** H3 takes 17k+5 frames; round up so the clip is at least `seconds` long. */
export function framesFor(seconds: number): number {
  return Math.max(5, Math.ceil((seconds * FPS - 5) / 17) * 17 + 5);
}

export function modeOf(p: Pick<VideoParams, 'firstFrame' | 'lastFrame'>): Mode {
  if (p.firstFrame && p.lastFrame) return 'fl2v';
  if (p.firstFrame) return 'i2v';
  if (p.lastFrame) return 'l2v';
  return 't2v';
}

export const MODE_LABEL: Record<Mode, string> = { t2v: 'Text → video', i2v: 'Image → video', fl2v: 'First + last frame', l2v: 'End on frame' };

// shift: 768p lightx2v LoRAs were trained at video shift 6, everything else uses the base 12 (audio is 3 for all)
export const SPEEDS: Record<Speed, { label: string; lora?: string; sigmas?: string; steps?: number; shift: number }> = {
  taomate3: { label: 'TaoMate 3-step', lora: 'H3\\TaoMate-H3-3step-ComfyUI.safetensors', sigmas: '1.0, 0.961165, 0.853333, 0.0', shift: 12 },
  lightx2v4: { label: 'lightx2v 4-step v1.3', lora: 'H3\\minimax_h3_fl2v_turbo_4step_v1.3_768p_comfyui_bf16.safetensors', steps: 4, shift: 6 },
  lightx2v8: { label: 'lightx2v 8-step v1.2', lora: 'H3\\minimax_h3_fl2v_turbo_8step_v1.2_768p_comfyui_bf16.safetensors', steps: 8, shift: 6 },
  hyperflow8: { label: 'Hyperflow 8-step', lora: 'H3\\minimax_h3_hyperflow_8step_v1.0_comfyui_pruned_bf16.safetensors', steps: 8, shift: 12 },
  // base weights are guidance-distilled: no LoRA still means cfg 1 and no negative, just more steps
  none: { label: 'No speed LoRA', shift: 12 },
};

export const BASE_STEPS = 30;

// "turbo" checkpoints (10Eros 8stepTURBO, Dasiwa Turbo) have the speed distill baked in: no speed LoRA, 8 steps, shift 12/3 (10Eros README)
export const isTurboModel = (model: string) => /turbo/i.test(model.split(/[\/]/).pop() ?? '');
const TURBO = { label: 'Turbo model, 8-step', steps: 8, shift: 12 } as const;

/** The speed settings that actually apply: the model's own turbo wins over the picked speed LoRA. */
export function speedFor(p: Pick<VideoParams, 'model' | 'speed'>) {
  return isTurboModel(p.model) ? TURBO : SPEEDS[p.speed];
}

export const DEFAULTS = {
  model: 'h3\\10Eros_Max_h3_8stepTURBO_beta7_fix1-native_int8_protected_edges_HQ.safetensors',
  textEncoder: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
  videoVae: 'minimax_h3_video_vae_int8_convrot.safetensors',
  audioVae: 'minimax_h3_audio_vae_fp32.safetensors',
};

// Pixaroma Free VRAM (mode all): the decode spills into shared memory without it (memory: h3-music-video-workflow)
const FREE = JSON.stringify({ mode: 'all', gc: true, everyRun: true, useThreshold: false, thresholdGb: 2, showBar: false });

const n = (class_type: string, title: string, inputs: Record<string, InputValue>): ApiNode => ({ class_type, _meta: { title }, inputs });

export function buildVideoPrompt(p: VideoParams, prefix = 'video_studio/clip'): ApiPrompt {
  const g: ApiPrompt = {};
  const speed: { label: string; lora?: string; sigmas?: string; steps?: number; shift: number } = speedFor(p);
  g.unet = n('UNETLoader', 'H3 model', { unet_name: p.model, weight_dtype: 'default' });
  let model: [string, number] = ['unet', 0];
  if (speed.lora) {
    g.speed_lora = n('LoraLoaderModelOnly', speed.label, { model, lora_name: speed.lora, strength_model: 1 });
    model = ['speed_lora', 0];
  }
  p.loras.forEach((l, i) => {
    if (!l.name || !l.strength) return;
    const id = `lora_${i}`;
    g[id] = n('LoraLoaderModelOnly', `LoRA ${i + 1}`, { model, lora_name: l.name, strength_model: l.strength });
    model = [id, 0];
  });
  if (p.sparse) {
    g.sparse = n('BlockSparseAttention', 'Sparse attention (sol-attn 1.6)', {
      model,
      selection: 'sol-attn',
      'selection.tau': 1.6,
      start_percent: 0.2,
      end_percent: 1,
      dense_blocks: '',
      min_tokens: 12288,
      extra_tokens: 256,
      sink_conditioning: 'exact_kv_and_rows',
      verbose: false,
    });
    model = ['sparse', 0];
  }
  g.shift = n('MiniMaxH3SigmaShift', 'Sigma shift', { model, shift_video: speed.shift, shift_audio: 3 });

  g.clip = n('CLIPLoader', 'H3 text encoder', { clip_name: p.textEncoder, type: 'minimax', device: 'default' });
  // free whatever the previous job (often Krea2) left loaded before the 15 GB encoder comes in
  g.free_before = n('PixaromaFreeVram', 'Free VRAM (before)', { value: ['clip', 0], FreeVramState: FREE });
  g.vae = n('VAELoader', 'H3 video VAE', { vae_name: p.videoVae });
  g.audio_vae = n('VAELoader', 'H3 audio VAE', { vae_name: p.audioVae });

  const cond: Record<string, InputValue> = { clip: ['free_before', 0], vae: ['vae', 0], prompt: p.prompt, width: p.width, height: p.height, length: framesFor(p.seconds) };
  if (p.firstFrame) {
    g.first = n('LoadImage', 'First frame', { image: p.firstFrame });
    cond.first_frame = ['first', 0];
  }
  if (p.lastFrame) {
    g.last = n('LoadImage', 'Last frame', { image: p.lastFrame });
    cond.last_frame = ['last', 0];
  }
  g.cond = n('MiniMaxH3ImageToVideo', 'H3 conditioning', cond);

  g.noise = n('RandomNoise', 'Seed', { noise_seed: p.seed });
  g.guider = n('BasicGuider', 'Guider (cfg 1)', { model: ['shift', 0], conditioning: ['cond', 0] });
  g.sampler = n('KSamplerSelect', 'Sampler', { sampler_name: 'euler' });
  const steps = speed.steps ?? p.steps ?? BASE_STEPS;
  g.sigmas = speed.sigmas
    ? n('ManualSigmas', '3-step sigmas', { sigmas: speed.sigmas })
    : n('BasicScheduler', `${steps} steps`, { model: ['shift', 0], scheduler: 'simple', steps, denoise: 1 });
  g.sample = n('SamplerCustomAdvanced', 'Sampling', { noise: ['noise', 0], guider: ['guider', 0], sampler: ['sampler', 0], sigmas: ['sigmas', 0], latent_image: ['cond', 1] });
  g.free_after = n('PixaromaFreeVram', 'Free VRAM (before decode)', { value: ['sample', 0], FreeVramState: FREE });
  g.decode = n('VAEDecode', 'Decode video', { samples: ['free_after', 0], vae: ['vae', 0] });
  g.decode_audio = n('VAEDecodeAudio', 'Decode audio', { samples: ['free_after', 0], vae: ['audio_vae', 0] });

  let frames: [string, number] = ['decode', 0];
  if (p.interpolate) {
    g.rife_model = n('FrameInterpolationModelLoader', 'RIFE', { model_name: 'rife_v4.26.safetensors' });
    g.rife = n('FrameInterpolate', 'RIFE x2', { interp_model: ['rife_model', 0], images: frames, multiplier: 2 });
    frames = ['rife', 0];
  }
  g.video = n('CreateVideo', 'Create video', { images: frames, audio: ['decode_audio', 0], fps: p.interpolate ? FPS * 2 : FPS });
  g.save = n('SaveVideo', 'Save video', { video: ['video', 0], filename_prefix: prefix, format: 'auto', 'format.codec': 'auto' });
  return g;
}
