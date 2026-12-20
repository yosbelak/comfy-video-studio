/**
 * MiniMax H3 audio+video graph. One conditioning node covers every mode: no frames = text to video,
 * first frame = image to video, first + last = keyframe pair, last only = end on a frame.
 * Settings come from the user's tested workflows (see memory: h3-maxres-bench, restyle-pipeline).
 */
import type { ApiNode, ApiPrompt, InputValue } from '@/types/comfy';
import type { Mode, MusicMode, SpeechMode, Speed, VideoParams } from '@/types/video';

export const FPS = 24;

/** H3 takes 17k+5 frames; round up so the clip is at least `seconds` long. */
export function framesFor(seconds: number): number {
  return Math.max(5, Math.ceil((seconds * FPS - 5) / 17) * 17 + 5);
}

export function modeOf(p: Pick<VideoParams, 'firstFrame' | 'lastFrame' | 'refImages' | 'refVideos'>): Mode {
  if ((p.refImages?.length ?? 0) > 0 || (p.refVideos?.length ?? 0) > 0) return 'r2v';
  if (p.firstFrame && p.lastFrame) return 'fl2v';
  if (p.firstFrame) return 'i2v';
  if (p.lastFrame) return 'l2v';
  return 't2v';
}

export const MODE_LABEL: Record<Mode, string> = {
  t2v: 'Text → video',
  i2v: 'Image → video',
  fl2v: 'First + last frame',
  l2v: 'End on frame',
  r2v: 'Reference → video',
};

export interface SpeedSpec {
  label: string;
  lora?: string;
  pih3Adapter?: string;
  sigmas?: string;
  steps?: number;
  shift: number;
  maxRawT?: number;
  finalStepSizeScale?: number;
  dwd?: boolean;
}

export const PI_H3_2STEP_MODEL = 'pi-H3 2-step (DWD)';
export const PI_H3_BASE_UNET = 'minimax_h3_fl2va_pruned_int8_convrot.safetensors';
export const PI_H3_2STEP_ADAPTER = 'pi_h3_2step_dwd_adapter_int8_convrot.safetensors';

// shift: 768p lightx2v LoRAs were trained at video shift 6, everything else uses the base 12 (audio is 3 for all)
export const SPEEDS: Record<Speed, SpeedSpec> = {
  pih3_2step: {
    label: 'pi-H3 2-step (DWD)',
    pih3Adapter: PI_H3_2STEP_ADAPTER,
    steps: 2,
    shift: 12,
    maxRawT: 0.93,
    finalStepSizeScale: 0.6,
    dwd: true,
  },
  taomate3: { label: 'TaoMate 3-step', lora: 'H3\\TaoMate-H3-3step-ComfyUI.safetensors', sigmas: '1.0, 0.961165, 0.853333, 0.0', shift: 12 },
  lightx2v4: { label: 'lightx2v 4-step v1.3', lora: 'H3\\minimax_h3_fl2v_turbo_4step_v1.3_768p_comfyui_bf16.safetensors', steps: 4, shift: 6 },
  lightx2v4_ref2v: { label: 'lightx2v 4-step Ref2V', lora: 'H3\\minimax_h3_ref2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors', steps: 4, shift: 6 },
  lightx2v8: { label: 'lightx2v 8-step v1.2', lora: 'H3\\minimax_h3_fl2v_turbo_8step_v1.2_768p_comfyui_bf16.safetensors', steps: 8, shift: 6 },
  hyperflow8: { label: 'Hyperflow 8-step', lora: 'H3\\minimax_h3_hyperflow_8step_v1.0_comfyui_pruned_bf16.safetensors', steps: 8, shift: 12 },
  // base weights are guidance-distilled: no LoRA still means cfg 1 and no negative, just more steps
  none: { label: 'No speed LoRA', shift: 12 },
};

export const BASE_STEPS = 30;

// "turbo" / FastH3 checkpoints (10Eros 8stepTURBO, Dasiwa Turbo, FastH3 OmniRef/Trim) have 8-step distill baked in: no speed LoRA, 8 steps, shift 12/3
export const isTurboModel = (model: string) => /turbo|fasth3/i.test(model.split(/[\/]/).pop() ?? '');
export const isPiH3Model = (model: string) => model === PI_H3_2STEP_MODEL || /pi[-_]?h3/i.test(model);
const TURBO: SpeedSpec = { label: 'Turbo model, 8-step', steps: 8, shift: 12 };

/** The speed settings that actually apply: pi-H3 and turbo models win over the picked speed LoRA. */
export function speedFor(p: Pick<VideoParams, 'model' | 'speed'>): SpeedSpec {
  if (isPiH3Model(p.model)) return SPEEDS.pih3_2step;
  return isTurboModel(p.model) ? TURBO : SPEEDS[p.speed];
}

export const DEFAULTS = {
  model: 'h3\\10Eros_Max_8stepTurbo_v1.0_hybrid-int8_HQ.safetensors',
  textEncoder: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
  videoVae: 'minimax_h3_video_vae_int8_convrot.safetensors',
  audioVae: 'minimax_h3_audio_vae_fp32.safetensors',
};

// Pixaroma Free VRAM (mode all): the decode spills into shared memory without it (memory: h3-music-video-workflow)
const FREE = JSON.stringify({ mode: 'all', gc: true, everyRun: true, useThreshold: false, thresholdGb: 2, showBar: false });

const n = (class_type: string, title: string, inputs: Record<string, InputValue>): ApiNode => ({ class_type, _meta: { title }, inputs });

export function buildVideoPrompt(p: VideoParams, prefix = 'video_studio/clip'): ApiPrompt {
  const g: ApiPrompt = {};
  const speed = speedFor(p);
  const refImages = (p.refImages ?? []).filter(Boolean).slice(0, 9);
  const refVideos = (p.refVideos ?? []).filter(Boolean).slice(0, 3);
  const refMods = (p.refMods ?? []).filter((m) => m.name && m.name !== '(none)' && m.strength > 0).slice(0, 8);
  const hasRefs = refImages.length > 0 || refVideos.length > 0 || refMods.length > 0;
  const totalFrames = framesFor(p.seconds);
  const spatialMode = p.spatialTiling ?? 'auto';
  const contextMode = p.contextWindows ?? 'auto';
  const useSpatialTile = spatialMode === 'on' || (spatialMode === 'auto' && p.width * p.height > 1344 * 768);
  const useContextWin = contextMode === 'on' || (contextMode === 'auto' && totalFrames > 192);
  const unetName = p.model === PI_H3_2STEP_MODEL ? PI_H3_BASE_UNET : p.model;
  g.unet = n('UNETLoader', 'H3 model', { unet_name: unetName, weight_dtype: 'default' });
  let model: [string, number] = ['unet', 0];
  if (speed.pih3Adapter) {
    g.pih3_adapter = n('Load LakonLab Adapter', speed.label, { model, adapter_name: speed.pih3Adapter, adapter_strength: 1 });
    model = ['pih3_adapter', 0];
  } else if (speed.lora) {
    const autoRefLora = p.speed === 'lightx2v4' && hasRefs ? SPEEDS.lightx2v4_ref2v.lora! : speed.lora;
    const autoLabel = p.speed === 'lightx2v4' && hasRefs ? SPEEDS.lightx2v4_ref2v.label : speed.label;
    g.speed_lora = n('LoraLoaderModelOnly', autoLabel, { model, lora_name: autoRefLora, strength_model: 1 });
    model = ['speed_lora', 0];
  }
  p.loras.forEach((l, i) => {
    if (!l.name || !l.strength) return;
    const id = `lora_${i}`;
    g[id] = n('LoraLoaderModelOnly', `LoRA ${i + 1}`, { model, lora_name: l.name, strength_model: l.strength });
    model = [id, 0];
  });

  // H3SLAAttention resets per-run state when sigma repeats across Context Windows, so skip SLA when Context Windows is active
  if (p.slaAttention && !speed.pih3Adapter && !useContextWin) {
    g.sla = n('H3SLAAttention', 'H3 SLA Attention', {
      model,
      sparsity_ratio: 0.8,
      block_size: '32',
      min_seq_len: 12228,
      dense_last_steps: 0,
      protect_audio: false,
      enabled: true,
      dense_steps: '1',
      dense_backend: 'comfy_kitchen',
      disable_fp16_accum: true,
      stabilize_motion: false,
      reference_protection: hasRefs ? 'Heavy Enforcement' : 'Off', // Light is only approximated on the comfy_kitchen engine
      tail_correction: false,
      use_int8_qk: true,
    });
    model = ['sla', 0];
  } else if (p.sparse && !useContextWin) {
    g.sparse = speed.pih3Adapter
      ? n('SolAttnPatch', 'Sparse attention (BF16 Sol-Attn)', {
          model,
          tau: 1.0,
          start_percent: 0.0,
          end_percent: 1.0,
          min_tokens: 0,
          int8_qk: false,
          sink_conditioning: 'exact_kv_and_rows',
          morton: false,
          morton_curve: '2d_frame',
          int8_pv: false,
          verbose: false,
          use_tma: false,
          dense_blocks: '0-1',
        })
      : n('BlockSparseAttention', 'Sparse attention (sol-attn 1.6)', {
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
  if (useContextWin) {
    g.context_windows = n('MiniMaxH3ContextWindows', 'H3 Context Windows (124f / 39f)', {
      model,
      context_length: 124,
      context_overlap: 39,
      fuse_method: 'pyramid',
      freenoise: true,
      split_conds_to_windows: false,
    });
    model = ['context_windows', 0];
  }
  if (useSpatialTile) {
    g.tiled_diffusion = n('MMH3TiledDiffusion', 'H3 Spatial Tiled Diffusion (1024px)', {
      model,
      method: 'gaussian',
      tile_width: 1024,
      tile_height: 1024,
      tile_overlap: 256,
    });
    model = ['tiled_diffusion', 0];
  }
  g.shift = n('MiniMaxH3SigmaShift', 'Sigma shift', { model, shift_video: speed.shift, shift_audio: 3 });

  g.clip = /\.gguf$/i.test(p.textEncoder)
    ? n('CLIPLoaderGGUF', 'H3 text encoder (GGUF)', { clip_name: p.textEncoder, type: 'minimax' })
    : n('CLIPLoader', 'H3 text encoder', { clip_name: p.textEncoder, type: 'minimax', device: 'default' });
  // free whatever the previous job (often Krea2) left loaded before the 15 GB encoder comes in
  g.free_before = n('PixaromaFreeVram', 'Free VRAM (before)', { value: ['clip', 0], FreeVramState: FREE });
  const useTiledVae = p.tiledVae !== false && !/sol_vae/i.test(p.videoVae);
  g.vae = useTiledVae
    ? n('MiniMaxH3VAELoaderTiled', 'H3 video VAE (tiled 512px)', { vae_name: p.videoVae, tiling: true, tile_size: 512 })
    : n('VAELoader', 'H3 video VAE', { vae_name: p.videoVae });
  g.audio_vae = n('VAELoader', 'H3 audio VAE', { vae_name: p.audioVae });

  if (refImages.length > 0 || refVideos.length > 0) {
    const cond: Record<string, InputValue> = {
      clip: ['free_before', 0],
      vae: ['vae', 0],
      audio_vae: ['audio_vae', 0],
      prompt: p.prompt,
      width: p.width,
      height: p.height,
      length: framesFor(p.seconds),
      ref_image_size: p.refImageSize ?? 'max',
    };
    refImages.forEach((img, i) => {
      const id = `ref_img_${i}`;
      g[id] = n('LoadImage', `Ref image ${i + 1}`, { image: img });
      cond[`ref_images.ref_image_${i}`] = [id, 0];
    });
    refVideos.forEach((vid, i) => {
      const lid = `ref_vid_${i}`;
      const cid = `ref_vid_comp_${i}`;
      g[lid] = n('LoadVideo', `Ref video ${i + 1}`, { file: vid });
      g[cid] = n('GetVideoComponents', `Unpack ref video ${i + 1}`, { video: [lid, 0] });
      cond[`ref_videos.ref_video_${i}`] = [cid, 0];
      cond[`ref_video_audios.ref_video_audio_${i}`] = [cid, 1];
    });
    g.cond = n('MiniMaxH3ReferenceToVideo', 'H3 reference conditioning', cond);
  } else {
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
  }

  // Apply H3 RefMod to positive conditioning only (BasicGuider uses cfg 1, no negative pass)
  let conditioning: [string, number] = ['cond', 0];
  if (refMods.length > 0) {
    const loaderInputs: Record<string, InputValue> = { show_info: false };
    for (let i = 1; i <= 8; i++) {
      const m = refMods[i - 1];
      loaderInputs[`mod_${i}`] = m ? m.name : '(none)';
      loaderInputs[`strength_${i}`] = m ? m.strength : 1.0;
      loaderInputs[`copies_${i}`] = m ? Math.max(1, Math.min(10, Math.round(m.copies ?? 1))) : 1;
    }
    g.refmods_loader = n('MiniMaxH3RefModsLoader', 'Load H3 RefMods', loaderInputs);
    g.refmods_apply = n('MiniMaxH3RefModApply', 'Apply H3 RefMod', {
      conditioning,
      mods: ['refmods_loader', 0],
      override: false,
      retention: p.refModRetention ?? 1.0,
      curve_direction: 'constant',
      scramble_seed: -1,
      curve_shape: 'linear',
      curve_value: 1.0,
    });
    conditioning = ['refmods_apply', 0];
  }

  let samplerModel: [string, number] = ['shift', 0];
  let samplerLatent: [string, number] = ['cond', 1];
  let exactAvatarAudio: [string, number] | null = null;
  if (p.avatarAudio) {
    g.avatar_audio_load = n('LoadAudio', 'Avatar source audio', { audio: p.avatarAudio });
    g.avatar_audio_trim = n('TrimAudioDuration', 'Trim avatar audio', {
      audio: ['avatar_audio_load', 0],
      start_index: 0,
      duration: p.seconds,
    });
    g.avatar_audio_lock = n('MiniMaxH3NativeAudioLock', 'Lock avatar audio', {
      model: samplerModel,
      av_latent: samplerLatent,
      audio_vae: ['audio_vae', 0],
      audio: ['avatar_audio_trim', 0],
    });
    samplerModel = ['avatar_audio_lock', 0];
    samplerLatent = ['avatar_audio_lock', 1];
    exactAvatarAudio = ['avatar_audio_lock', 2];
  }

  g.sampler = n('KSamplerSelect', 'Sampler', { sampler_name: 'euler' });
  const steps = speed.steps ?? p.steps ?? BASE_STEPS;
  g.sigmas = speed.pih3Adapter
    ? n('pi-Flow Scheduler', `${steps}-step pi-Flow`, {
        model: samplerModel,
        steps,
        min_raw_t: 0,
        max_raw_t: speed.maxRawT ?? 0.93,
        final_step_size_scale: speed.finalStepSizeScale ?? 0.6,
      })
    : speed.sigmas
      ? n('ManualSigmas', '3-step sigmas', { sigmas: speed.sigmas })
      : n('BasicScheduler', `${steps} steps`, { model: samplerModel, scheduler: 'simple', steps, denoise: 1 });

  g.noise = n('RandomNoise', 'Seed', { noise_seed: p.seed });
  g.guider = n('BasicGuider', 'Guider (cfg 1)', { model: samplerModel, conditioning });
  g.sample = n('SamplerCustomAdvanced', 'Sampling', { noise: ['noise', 0], guider: ['guider', 0], sampler: ['sampler', 0], sigmas: ['sigmas', 0], latent_image: samplerLatent });
  g.free_after = n('PixaromaFreeVram', 'Free VRAM (before decode)', { value: ['sample', 0], FreeVramState: FREE });
  g.decode = speed.dwd
    ? n('DWD Decode', 'Decode video (DWD)', { samples: ['free_after', 0] })
    : n('VAEDecode', 'Decode video', { samples: ['free_after', 0], vae: ['vae', 0] });
  g.decode_audio = n('VAEDecodeAudio', 'Decode audio', { samples: ['free_after', 0], vae: ['audio_vae', 0] });

  let frames: [string, number] = ['decode', 0];
  if (p.faceRefine) {
    const detector = p.faceRefineDetector || 'yolo26m-face.pt';
    const denoise = Math.max(0.05, Math.min(0.85, p.faceRefineStrength ?? 0.3));
    const trackInputs: Record<string, InputValue> = {
      images: frames,
      detector,
      confidence: 0.35,
      crop_factor: 2.5,
      canvas_width: 768,
      canvas_height: 768,
      canvas_mode: 'auto_capped_768',
      smooth_window: 21,
      size_smooth_window: 51,
      smooth_method: 'gaussian',
      size_mode: 'per_frame',
    };
    if (refImages.length > 0) trackInputs.identity_reference = ['ref_img_0', 0];
    g.fr_track = n('H3FaceTrackCrop', 'Face track & crop', trackInputs);

    if (refImages.length > 0) {
      const frCond: Record<string, InputValue> = {
        clip: ['free_before', 0],
        vae: ['vae', 0],
        audio_vae: ['audio_vae', 0],
        prompt: p.prompt,
        width: ['fr_track', 4],
        height: ['fr_track', 5],
        length: ['fr_track', 6],
        ref_image_size: p.refImageSize ?? 'max',
      };
      refImages.forEach((_, i) => {
        frCond[`ref_images.ref_image_${i}`] = [`ref_img_${i}`, 0];
      });
      g.fr_cond = n('MiniMaxH3ReferenceToVideo', 'FaceRefine conditioning', frCond);
    } else {
      g.fr_cond = n('MiniMaxH3ImageToVideo', 'FaceRefine conditioning', {
        clip: ['free_before', 0],
        vae: ['vae', 0],
        prompt: p.prompt,
        width: ['fr_track', 4],
        height: ['fr_track', 5],
        length: ['fr_track', 6],
      });
    }

    g.fr_inject = n('H3InjectVideoLatent', 'Inject face crops', {
      av_latent: ['fr_cond', 1],
      images: ['fr_track', 0],
      vae: ['vae', 0],
    });
    g.fr_noise = n('RandomNoise', 'FaceRefine seed', { noise_seed: (p.seed + 1) >>> 0 });
    g.fr_guider = n('BasicGuider', 'FaceRefine guider', { model: ['shift', 0], conditioning: ['fr_cond', 0] });
    const frSteps = Math.max(4, speed.steps ?? 8);
    g.fr_sigmas = n('BasicScheduler', `FaceRefine (${Math.round(denoise * 100)}%)`, {
      model: ['shift', 0],
      scheduler: 'simple',
      steps: frSteps,
      denoise,
    });
    g.fr_sample = n('SamplerCustomAdvanced', 'FaceRefine sampling', {
      noise: ['fr_noise', 0],
      guider: ['fr_guider', 0],
      sampler: ['sampler', 0],
      sigmas: ['fr_sigmas', 0],
      latent_image: ['fr_inject', 0],
    });
    g.fr_free = n('PixaromaFreeVram', 'Free VRAM (before face decode)', { value: ['fr_sample', 0], FreeVramState: FREE });
    g.fr_decode = n('VAEDecode', 'Decode refined faces', { samples: ['fr_free', 0], vae: ['vae', 0] });
    g.fr_stitch = n('H3FaceStitchPlus', 'Face stitch plus', {
      base_images: frames,
      refined_crops: ['fr_decode', 0],
      transform: ['fr_track', 1],
      paste_region: 'face_only',
      mask_dilation: 24,
      feather: 24,
      tone_mode: 'freq_sep',
      lowpass_face_frac: 0.15,
      detail_gain: 1.1,
      blend: 1.0,
      undetected_frames: 'fade_out',
    });
    g.fr_flowlock = n('H3FaceFlowLock', 'Face flow lock (anti-wobble)', {
      base_images: frames,
      refined_images: ['fr_stitch', 0],
      sigma_frac: 0.0067,
      threshold: 4.0,
      base_offset: 0,
    });
    g.fr_tonematch = n('H3FaceToneMatch', 'Face tone match', {
      source_images: frames,
      processed_images: ['fr_flowlock', 0],
      sigma_luma_frac: 0.01,
      sigma_chroma_frac: 0.0033,
      source_offset: 0,
      lip_fix: true,
      face_detector: detector,
    });
    frames = ['fr_tonematch', 0];
  }
  if (p.upscale === 'relayvsr_x2') {
    g.vsr_unet = n('UNETLoader', 'RelayVSR x2 model', {
      unet_name: 'relayvsr_x2_lightx2v_int8_convrot.safetensors',
      weight_dtype: 'default',
    });
    g.vsr_vae = n('VAELoader', 'RelayVSR x2 Flash VAE', {
      vae_name: 'relayvsr_flash_vae_x2_fp32.safetensors',
    });
    g.vsr_cond = n('RelayVSRConditioning', 'RelayVSR conditioning', {
      model: ['vsr_unet', 0],
      images: frames,
    });
    g.vsr_noise = n('RandomNoise', 'RelayVSR seed', { noise_seed: (p.seed + 3) >>> 0 });
    g.vsr_guider = n('BasicGuider', 'RelayVSR guider', {
      model: ['vsr_unet', 0],
      conditioning: ['vsr_cond', 0],
    });
    g.vsr_sigmas = n('BasicScheduler', 'RelayVSR 1-step', {
      model: ['vsr_unet', 0],
      scheduler: 'simple',
      steps: 1,
      denoise: 1.0,
    });
    g.vsr_sample = n('SamplerCustomAdvanced', 'RelayVSR sampling', {
      noise: ['vsr_noise', 0],
      guider: ['vsr_guider', 0],
      sampler: ['sampler', 0],
      sigmas: ['vsr_sigmas', 0],
      latent_image: ['vsr_cond', 1],
    });
    g.vsr_decode = n('VSRDecode', 'RelayVSR Flash Decode', {
      vae: ['vsr_vae', 0],
      samples: ['vsr_sample', 0],
      images: frames,
      detail: 1.0,
    });
    frames = ['vsr_decode', 0];
  }
  const useKandinsky = p.upscale === 'kandinsky_x2' || p.upscale === 'kandinsky_x2_dlss5';
  const useDlss5 = Boolean(p.dlss5) || p.upscale === 'kandinsky_x2_dlss5';
  let videoAudio: [string, number] = exactAvatarAudio ?? ['decode_audio', 0];

  if (useKandinsky) {
    g.kandinsky_pack = n('CreateVideo', 'Pack video for Kandinsky VSR', {
      images: frames,
      audio: videoAudio,
      fps: FPS,
      bit_depth: 'auto',
      color_space: 'sRGB',
      chroma_subsampling: 'auto',
      codec: 'none',
    });
    g.kandinsky_free = n('VRAM_Debug', 'Free VRAM (before Kandinsky VSR)', {
      empty_cache: true,
      gc_collect: true,
      unload_all_models: true,
      any_input: ['kandinsky_pack', 0],
    });
    g.kandinsky_loader = n('KandinskyVideoSRLoader', 'Load Kandinsky 6.0 VSR', {
      dit: 'kandinsky-sr\\kandinsky6_vsr_2.0_distilled2steps_bf16.safetensors',
      kvae: 'kandinsky-sr\\kandinsky_kvae_3d_2.0_t4s16_bf16.safetensors',
      upscaler_x2: 'kandinsky-sr\\kandinsky6_sr_latent_upscaler_x2_bf16.safetensors',
      upscaler_x4: 'kandinsky-sr\\kandinsky6_sr_latent_upscaler_x4_bf16.safetensors',
      second_gpu: 'none',
    });
    g.kandinsky_vsr = n('KandinskyVideoSRUpscale', 'Kandinsky 6.0 VSR (2×)', {
      models: ['kandinsky_loader', 0],
      video: ['kandinsky_free', 0],
      scale: '2x',
      seed: 42,
      overlap: 0.2,
      encoder: 'auto',
      fps: FPS,
      kernels: 'fast',
      window_frames: 361,
      stitch: 'pixels',
    });
    if (!useDlss5 && !p.interpolate) {
      g.save = n('SaveVideo', 'Save video', { video: ['kandinsky_vsr', 0], filename_prefix: prefix, format: 'auto', 'format.codec': 'auto' });
      return g;
    }
    g.kandinsky_free_after = n('VRAM_Debug', 'Free VRAM (after Kandinsky VSR)', {
      empty_cache: true,
      gc_collect: true,
      unload_all_models: true,
      any_input: ['kandinsky_vsr', 0],
    });
    g.kandinsky_unpack = n('GetVideoComponents', 'Extract Kandinsky frames & audio', { video: ['kandinsky_free_after', 0] });
    frames = ['kandinsky_unpack', 0];
    videoAudio = ['kandinsky_unpack', 1];
  }

  if (useDlss5) {
    if (!useKandinsky) {
      g.dlss5_free = n('VRAM_Debug', 'Free VRAM (before DLSS 5)', {
        empty_cache: true,
        gc_collect: true,
        unload_all_models: true,
        any_input: frames,
      });
      frames = ['dlss5_free', 0];
    }
    g.dlss5_settings = n('DLSS5Settings', 'DLSS 5 Settings (1× DLAA · Preset M)', {
      upscaling_mode: '1x (DLAA / native)',
      nr_preset: 'Default',
      nr_style: 'Default',
      nr_intensity: 0.8,
      local_tone_strength: 1.0,
      local_structure_strength: 2.0,
      skin_structure_strength: 2.0,
      automatic_mask: true,
      dlss_model_preset: 'M',
      motion: 'auto',
      scene_change_threshold: 0.24,
      warmup_frames: 0,
      runtime_dir: '',
    });
    g.dlss5_enhance = n('DLSS5EnhanceImages', 'DLSS 5 Neural Pass', {
      images: frames,
      settings: ['dlss5_settings', 0],
      verify_neural_rendering: true,
    });
    frames = ['dlss5_enhance', 0];
  }

  if (p.interpolate) {
    g.rife_model = n('FrameInterpolationModelLoader', 'RIFE', { model_name: 'rife_v4.26.safetensors' });
    g.rife = n('FrameInterpolate', 'RIFE x2', { interp_model: ['rife_model', 0], images: frames, multiplier: 2 });
    frames = ['rife', 0];
  }
  g.video = n('CreateVideo', 'Create video', { images: frames, audio: videoAudio, fps: p.interpolate ? FPS * 2 : FPS });
  g.save = n('SaveVideo', 'Save video', { video: ['video', 0], filename_prefix: prefix, format: 'auto', 'format.codec': 'auto' });
  return g;
}

export interface EnhanceOptions {
  direction: string;
  vlmModel: string;
  seconds: number;
  speech: SpeechMode;
  music: MusicMode;
  seed: number;
  firstFrame?: string;
  lastFrame?: string;
  refImages?: string[];
}

export const DEFAULT_VLM = 'qwen3.5_9b_uncensored_int8_convrot.safetensors';

/** Local VLM prompt enhancer graph (ComfyUI-H3-AutoPrompt -> PreviewAny). */
export function buildEnhancePrompt(opts: EnhanceOptions): ApiPrompt {
  const g: ApiPrompt = {};
  g.vlm = n('CLIPLoader', 'Prompt VLM', { clip_name: opts.vlmModel, type: 'stable_diffusion', device: 'default' });
  const inputs: Record<string, InputValue> = {
    clip: ['vlm', 0],
    direction: opts.direction,
    duration: opts.seconds,
    shots: 1,
    speech: opts.speech,
    speech_language: 'English',
    music: opts.music,
    temperature: 0.7,
    max_length: 1024,
    seed: opts.seed,
  };
  const primaryImage = opts.firstFrame ?? opts.refImages?.[0];
  if (primaryImage) {
    g.first = n('LoadImage', 'Reference frame', { image: primaryImage });
    inputs.first_frame = ['first', 0];
  }
  if (!opts.refImages?.length && opts.lastFrame) {
    g.last = n('LoadImage', 'Last frame', { image: opts.lastFrame });
    inputs.last_frame = ['last', 0];
  }
  g.auto = n('MiniMaxH3AutoPrompt', 'H3 Auto Prompt', inputs);
  g.out = n('PreviewAny', 'Enhanced prompt', { source: ['auto', 0] });
  return g;
}

/** Concatenate uploaded input videos using ComfyUI core LoadVideo -> ConcatenateVideo -> SaveVideo. */
export function buildConcatPrompt(videoFiles: string[], prefix = 'video_studio/movie'): ApiPrompt {
  const g: ApiPrompt = {};
  const inputs: Record<string, InputValue> = { codec: 'auto' };
  videoFiles.forEach((file, i) => {
    const id = `vid_${i}`;
    g[id] = n('LoadVideo', `Clip ${i + 1}`, { file });
    inputs[`videos.video${i}`] = [id, 0];
  });
  g.concat = n('ConcatenateVideo', 'Concatenate clips', inputs);
  g.save = n('SaveVideo', 'Save movie', { video: ['concat', 0], filename_prefix: prefix, format: 'auto', 'format.codec': 'auto' });
  return g;
}

/** Instant zero-VRAM formatter into MiniMax H3's structured multimodal schema (enforces Gotcha #7). */
export function formatH3Prompt(
  raw: string,
  opts: { refImages?: string[]; refVideos?: string[]; speech?: SpeechMode; music?: MusicMode } = {},
): string {
  const text = raw.trim();
  const nImg = (opts.refImages ?? []).filter(Boolean).length;
  const nVid = (opts.refVideos ?? []).filter(Boolean).length;
  const silent = opts.speech === 'no speech';
  const soundscape = silent
    ? 'Natural environmental ambience and subtle realistic room tone only. No speech, no dialogue, no talking, no voices.'
    : 'Natural environmental ambience matching the scene, crisp foley and realistic spatial acoustics.';
  const music = opts.music === 'N/A' ? 'N/A' : 'N/A';

  if (nImg > 0 || nVid > 0) {
    if (/^subject_definitions:/m.test(text) && /^overall_soundscape:/m.test(text)) return text;
    const defs: string[] = [];
    for (let i = 1; i <= nImg; i++) {
      defs.push(`<Picture ${i}> is reference subject ${i}. Preserve their exact facial features, hair, and styling.`);
    }
    for (let i = 1; i <= nVid; i++) {
      defs.push(`<Video ${i}> provides reference motion, pacing, and camera movement.`);
    }
    const body = text || (nImg > 0 ? `Live-action cinematic medium shot featuring the subject from <Picture 1> in natural lighting with smooth, realistic motion.` : 'Live-action cinematic shot with natural motion and lighting.');
    return [
      `subject_definitions:\n${defs.join('\n')}`,
      `summary:\n[reference generation] Live-action scene referencing ${[...Array.from({ length: nImg }, (_, i) => `<Picture ${i + 1}>`), ...Array.from({ length: nVid }, (_, i) => `<Video ${i + 1}>`)].join(', ')}.`,
      `detailed_description:\n${body}${silent && !/mouth closed|silent/i.test(body) ? ' The subject keeps their mouth closed and remains silent.' : ''}`,
      `overall_soundscape:\n${soundscape}`,
      `non_diegetic_music:\n${music}`,
    ].join('\n\n');
  }

  if (/^integrated_multimodal_description:/m.test(text) && /^overall_soundscape:/m.test(text)) return text;
  const body = text || 'Live-action cinematic shot with natural lighting, realistic motion, and steady camera movement.';
  return [
    `integrated_multimodal_description: [Shot 1] ${body}${silent && !/mouth closed|silent/i.test(body) ? ' The subject keeps their mouth closed and remains silent.' : ''}`,
    `overall_soundscape: ${soundscape}`,
    `non_diegetic_music: ${music}`,
  ].join('\n\n');
}
