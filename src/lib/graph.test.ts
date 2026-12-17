import { describe, expect, it } from 'vitest';
import { buildConcatPrompt, buildEnhancePrompt, buildVideoPrompt, DEFAULT_VLM, DEFAULTS, formatH3Prompt, framesFor, modeOf, PI_H3_2STEP_ADAPTER, PI_H3_2STEP_MODEL, PI_H3_BASE_UNET, SPEEDS } from './graph';
import type { VideoParams } from '@/types/video';

const base: VideoParams = { prompt: 'a fox', width: 1344, height: 768, seconds: 5, seed: 1, speed: 'taomate3', ...DEFAULTS, model: 'h3\some_base_int8.safetensors', loras: [], sparse: false, interpolate: false };

// every link must point at a node that exists
function linksOk(g: ReturnType<typeof buildVideoPrompt>) {
  for (const node of Object.values(g))
    for (const v of Object.values(node.inputs)) if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'number') expect(g[v[0]], `${node.class_type} -> ${v[0]}`).toBeDefined();
}

describe('framesFor', () => {
  it('snaps up to the 17k+5 grid', () => {
    expect(framesFor(5)).toBe(124);
    expect(framesFor(8)).toBe(192);
    expect(framesFor(15)).toBe(362);
    for (let s = 1; s <= 15; s++) expect((framesFor(s) - 5) % 17).toBe(0);
  });
});

describe('buildVideoPrompt', () => {
  it('text to video: no frame loaders, 3-step sigmas, 24 fps', () => {
    const g = buildVideoPrompt(base);
    linksOk(g);
    expect(modeOf(base)).toBe('t2v');
    expect(g.first).toBeUndefined();
    expect(g.sigmas.class_type).toBe('ManualSigmas');
    expect(g.cond.inputs.length).toBe(124);
    expect(g.video.inputs.fps).toBe(24);
  });

  it('first + last frame, 8-step, LoRAs, sparse, RIFE', () => {
    const p: VideoParams = { ...base, speed: 'lightx2v8', firstFrame: 'video_studio/a.png', lastFrame: 'video_studio/b.png', loras: [{ name: 'H3\\x.safetensors', strength: 0.8 }, { name: '', strength: 1 }], sparse: true, interpolate: true };
    const g = buildVideoPrompt(p);
    linksOk(g);
    expect(modeOf(p)).toBe('fl2v');
    expect(g.cond.inputs.first_frame).toEqual(['first', 0]);
    expect(g.cond.inputs.last_frame).toEqual(['last', 0]);
    expect(g.sigmas.inputs.steps).toBe(8);
    expect(g.lora_1).toBeUndefined();
    expect(g.sparse.inputs.model).toEqual(['lora_0', 0]);
    expect(g.shift.inputs.model).toEqual(['sparse', 0]);
    expect(g.video.inputs.images).toEqual(['rife', 0]);
    expect(g.video.inputs.fps).toBe(48);
  });

  it('speed presets: lightx2v 4-step shift 6, no LoRA uses the steps setting at shift 12', () => {
    const four = buildVideoPrompt({ ...base, speed: 'lightx2v4' });
    expect(four.sigmas.inputs.steps).toBe(4);
    expect(four.shift.inputs.shift_video).toBe(6);
    const none = buildVideoPrompt({ ...base, speed: 'none', steps: 24 });
    linksOk(none);
    expect(none.speed_lora).toBeUndefined();
    expect(none.shift.inputs.model).toEqual(['unet', 0]);
    expect(none.sigmas.inputs.steps).toBe(24);
    expect(none.shift.inputs.shift_video).toBe(12);
    expect(none.guider.class_type).toBe('BasicGuider');
    expect(buildVideoPrompt({ ...base, speed: 'none' }).sigmas.inputs.steps).toBe(30);
    for (const v of Object.values(SPEEDS)) if (v.lora) expect(v.lora).toMatch(/^H3\\[\w.-]+\.safetensors$/);
  });

  it('last frame only', () => {
    expect(modeOf({ lastFrame: 'x.png' })).toBe('l2v');
  });

  it('turbo and FastH3 models ignore the speed LoRA: 8 steps, shift 12, no LoRA', () => {
    const g = buildVideoPrompt({ ...base, model: DEFAULTS.model, speed: 'taomate3' });
    linksOk(g);
    expect(g.speed_lora).toBeUndefined();
    expect(g.sigmas.class_type).toBe('BasicScheduler');
    expect(g.sigmas.inputs.steps).toBe(8);
    expect(g.shift.inputs.shift_video).toBe(12);
    const fast = buildVideoPrompt({ ...base, model: 'h3\\fasth3_omniref_8step_pruned_int8_convrot.safetensors', speed: 'lightx2v4' });
    linksOk(fast);
    expect(fast.speed_lora).toBeUndefined();
    expect(fast.sigmas.inputs.steps).toBe(8);
    expect(fast.shift.inputs.shift_video).toBe(12);
  });

  it('reference-to-video: uses MiniMaxH3ReferenceToVideo with ref_image_size=max and GetVideoComponents', () => {
    const p: VideoParams = { ...base, refImages: ['video_studio/face.png'], refVideos: ['video_studio/motion.mp4'], refImageSize: 'max' };
    const g = buildVideoPrompt(p);
    linksOk(g);
    expect(modeOf(p)).toBe('r2v');
    expect(g.cond.class_type).toBe('MiniMaxH3ReferenceToVideo');
    expect(g.cond.inputs.ref_image_size).toBe('max');
    expect(g.cond.inputs['ref_images.ref_image_0']).toEqual(['ref_img_0', 0]);
    expect(g.ref_vid_0.class_type).toBe('LoadVideo');
    expect(g.ref_vid_comp_0.class_type).toBe('GetVideoComponents');
    expect(g.cond.inputs['ref_videos.ref_video_0']).toEqual(['ref_vid_comp_0', 0]);
    expect(g.cond.inputs['ref_video_audios.ref_video_audio_0']).toEqual(['ref_vid_comp_0', 1]);
  });

  it('refmods: wires MiniMaxH3RefModsLoader -> MiniMaxH3RefModApply -> BasicGuider', () => {
    const p: VideoParams = { ...base, refMods: [{ name: 'vanellope_example', strength: 0.85, copies: 2 }], refModRetention: 0.7 };
    const g = buildVideoPrompt(p);
    linksOk(g);
    expect(g.refmods_loader.class_type).toBe('MiniMaxH3RefModsLoader');
    expect(g.refmods_loader.inputs.mod_1).toBe('vanellope_example');
    expect(g.refmods_loader.inputs.strength_1).toBe(0.85);
    expect(g.refmods_loader.inputs.copies_1).toBe(2);
    expect(g.refmods_loader.inputs.mod_2).toBe('(none)');
    expect(g.refmods_apply.class_type).toBe('MiniMaxH3RefModApply');
    expect(g.refmods_apply.inputs.retention).toBe(0.7);
    expect(g.guider.inputs.conditioning).toEqual(['refmods_apply', 0]);
  });

  it('H3 SLA Attention: wires H3SLAAttention instead of BlockSparseAttention, with Heavy Enforcement reference_protection when RefMods active', () => {
    const g = buildVideoPrompt({ ...base, sparse: true, slaAttention: true, refMods: [{ name: 'my_ref', strength: 1.0, copies: 1 }] });
    linksOk(g);
    expect(g.sla.class_type).toBe('H3SLAAttention');
    expect(g.sla.inputs.sparsity_ratio).toBe(0.8);
    expect(g.sla.inputs.block_size).toBe('32');
    expect(g.sla.inputs.reference_protection).toBe('Heavy Enforcement');
    expect(g.sparse).toBeUndefined();
    expect(g.shift.inputs.model).toEqual(['sla', 0]);
    expect(g.refmods_apply.inputs.conditioning).toEqual(['cond', 0]);
    expect(g.refmods_apply.inputs.retention).toBe(1.0);
    expect(g.guider.inputs.conditioning).toEqual(['refmods_apply', 0]);
    const noRef = buildVideoPrompt({ ...base, slaAttention: true });
    expect(noRef.sla.inputs.reference_protection).toBe('Off');
  });

  it('Auto VRAM-guard tiling: TiledVAE default, Spatial Tiling >768p, Context Windows >8s (skips SLA), and 2nd-pass upscalers', () => {
    const hiRes = buildVideoPrompt({ ...base, width: 1920, height: 1088, seconds: 10, slaAttention: true });
    linksOk(hiRes);
    expect(hiRes.vae.class_type).toBe('MiniMaxH3VAELoaderTiled');
    expect(hiRes.vae.inputs.tile_size).toBe(512);
    expect(hiRes.tiled_diffusion.class_type).toBe('MMH3TiledDiffusion');
    expect(hiRes.tiled_diffusion.inputs.tile_width).toBe(1024);
    expect(hiRes.tiled_diffusion.inputs.tile_overlap).toBe(256);
    expect(hiRes.context_windows.class_type).toBe('MiniMaxH3ContextWindows');
    expect(hiRes.context_windows.inputs.context_length).toBe(124);
    expect(hiRes.sla).toBeUndefined();

    const upVsr = buildVideoPrompt({ ...base, upscale: 'relayvsr_x2' });
    linksOk(upVsr);
    expect(upVsr.vsr_cond.class_type).toBe('RelayVSRConditioning');
    expect(upVsr.vsr_decode.class_type).toBe('VSRDecode');
    expect(upVsr.video.inputs.images).toEqual(['vsr_decode', 0]);

    const upKand = buildVideoPrompt({ ...base, upscale: 'kandinsky_x2' });
    linksOk(upKand);
    expect(upKand.kandinsky_loader.class_type).toBe('KandinskyVideoSRLoader');
    expect(upKand.kandinsky_vsr.class_type).toBe('KandinskyVideoSRUpscale');
    expect(upKand.save.inputs.video).toEqual(['kandinsky_vsr', 0]);

    const upMax = buildVideoPrompt({ ...base, upscale: 'kandinsky_x2_dlss5' });
    linksOk(upMax);
    expect(upMax.kandinsky_vsr.class_type).toBe('KandinskyVideoSRUpscale');
    expect(upMax.kandinsky_unpack.class_type).toBe('GetVideoComponents');
    expect(upMax.dlss5_settings.class_type).toBe('DLSS5Settings');
    expect(upMax.dlss5_enhance.class_type).toBe('DLSS5EnhanceImages');
    expect(upMax.video.inputs.images).toEqual(['dlss5_enhance', 0]);
    expect(upMax.video.inputs.audio).toEqual(['kandinsky_unpack', 1]);

    const dlssOnly = buildVideoPrompt({ ...base, dlss5: true });
    linksOk(dlssOnly);
    expect(dlssOnly.dlss5_free.class_type).toBe('VRAM_Debug');
    expect(dlssOnly.dlss5_enhance.class_type).toBe('DLSS5EnhanceImages');
    expect(dlssOnly.video.inputs.images).toEqual(['dlss5_enhance', 0]);

    const solVae = buildVideoPrompt({ ...base, videoVae: 'minimax_h3_sol_vae_int8_convrot.safetensors', tiledVae: true });
    linksOk(solVae);
    expect(solVae.vae.class_type).toBe('VAELoader');
  });

  it('pi-H3 2-step model preset wires LakonLab adapter, BF16 SolAttnPatch, pi-Flow Scheduler (2 steps), and DWD Decode', () => {
    const g = buildVideoPrompt({ ...base, model: PI_H3_2STEP_MODEL, sparse: true });
    linksOk(g);
    expect(g.unet.inputs.unet_name).toBe(PI_H3_BASE_UNET);
    expect(g.pih3_adapter.class_type).toBe('Load LakonLab Adapter');
    expect(g.pih3_adapter.inputs.adapter_name).toBe(PI_H3_2STEP_ADAPTER);
    expect(g.sparse.class_type).toBe('SolAttnPatch');
    expect(g.sparse.inputs.int8_qk).toBe(false);
    expect(g.sparse.inputs.dense_blocks).toBe('0-1');
    expect(g.sigmas.class_type).toBe('pi-Flow Scheduler');
    expect(g.sigmas.inputs.steps).toBe(2);
    expect(g.sigmas.inputs.max_raw_t).toBe(0.93);
    expect(g.decode.class_type).toBe('DWD Decode');
  });

  it('faceRefine wires H3FaceTrackCrop -> H3InjectVideoLatent -> H3FaceStitchPlus -> H3FaceFlowLock -> H3FaceToneMatch', () => {
    const g = buildVideoPrompt({ ...base, faceRefine: true, faceRefineStrength: 0.3, refImages: ['video_studio/face.png'] });
    linksOk(g);
    expect(g.fr_track.class_type).toBe('H3FaceTrackCrop');
    expect(g.fr_track.inputs.identity_reference).toEqual(['ref_img_0', 0]);
    expect(g.fr_inject.class_type).toBe('H3InjectVideoLatent');
    expect(g.fr_sigmas.inputs.denoise).toBe(0.3);
    expect(g.fr_stitch.class_type).toBe('H3FaceStitchPlus');
    expect(g.fr_flowlock.class_type).toBe('H3FaceFlowLock');
    expect(g.fr_tonematch.class_type).toBe('H3FaceToneMatch');
    expect(g.video.inputs.images).toEqual(['fr_tonematch', 0]);
  });

  it('gguf text encoder routes through CLIPLoaderGGUF', () => {
    const g = buildVideoPrompt({ ...base, textEncoder: 'qwen3vl_32b_minimax_h3-Q4_K_M.gguf' });
    linksOk(g);
    expect(g.clip.class_type).toBe('CLIPLoaderGGUF');
    expect(g.clip.inputs).toEqual({ clip_name: 'qwen3vl_32b_minimax_h3-Q4_K_M.gguf', type: 'minimax' });
  });
});

describe('prompt enhancer', () => {
  it('buildEnhancePrompt wires local VLM -> MiniMaxH3AutoPrompt -> PreviewAny', () => {
    const g = buildEnhancePrompt({ direction: 'a cat', vlmModel: DEFAULT_VLM, seconds: 5, speech: 'no speech', music: 'N/A', seed: 42, refImages: ['video_studio/ref.png'] });
    linksOk(g);
    expect(g.vlm.inputs.type).toBe('stable_diffusion');
    expect(g.auto.class_type).toBe('MiniMaxH3AutoPrompt');
    expect(g.auto.inputs.first_frame).toEqual(['first', 0]);
    expect(g.out.class_type).toBe('PreviewAny');
  });

  it('formatH3Prompt produces structured R2V and T2V schemas with soundscape', () => {
    const r2v = formatH3Prompt('<Picture 1> smiling', { refImages: ['a.png'], speech: 'no speech', music: 'N/A' });
    expect(r2v).toContain('subject_definitions:');
    expect(r2v).toContain('<Picture 1>');
    expect(r2v).toContain('overall_soundscape:');
    expect(r2v).toContain('No speech');
    const t2v = formatH3Prompt('rain on neon street', { speech: 'only if in direction', music: 'auto' });
    expect(t2v).toContain('integrated_multimodal_description: [Shot 1]');
    expect(t2v).toContain('non_diegetic_music:');
  });

  it('buildConcatPrompt wires LoadVideo -> ConcatenateVideo -> SaveVideo', () => {
    const g = buildConcatPrompt(['video_studio/a.mp4', 'video_studio/b.mp4'], 'video_studio/movie_test');
    linksOk(g);
    expect(g.vid_0.class_type).toBe('LoadVideo');
    expect(g.vid_1.class_type).toBe('LoadVideo');
    expect(g.concat.class_type).toBe('ConcatenateVideo');
    expect(g.concat.inputs['videos.video0']).toEqual(['vid_0', 0]);
    expect(g.concat.inputs['videos.video1']).toEqual(['vid_1', 0]);
    expect(g.save.class_type).toBe('SaveVideo');
  });
});
