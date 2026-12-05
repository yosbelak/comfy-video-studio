import type { ImageRef } from './comfy';

/** A file ComfyUI serves through /view (output, input or temp folder). */
export type FileRef = ImageRef;

/** Which frames/references anchor the take. */
export type Mode = 't2v' | 'i2v' | 'fl2v' | 'l2v' | 'r2v';
export type Speed = 'pih3_2step' | 'taomate3' | 'lightx2v4' | 'lightx2v4_ref2v' | 'lightx2v8' | 'hyperflow8' | 'none';
export type RefImageSize = 'max' | 'match';
export type SpeechMode = 'only if in direction' | 'no speech' | 'invent a line';
export type MusicMode = 'auto' | 'N/A';
export type EnhancerBackend = 'ref2va' | 'vlm';
export type TilingMode = 'auto' | 'on' | 'off';
export type UpscaleMode = 'off' | 'relayvsr_x2' | 'h3_tiled_1.5x' | 'h3_tiled_2x';
export type SelfLiftTilingMode = 'global_stream' | 'global' | 'global_ram' | 'spatial' | 'off';

export interface LoraPick {
  name: string;
  strength: number;
}

export interface RefModPick {
  name: string;
  strength: number;
  copies?: number;
}

export interface VideoParams {
  prompt: string;
  width: number;
  height: number;
  /** seconds; turned into H3's 17k+5 frame grid */
  seconds: number;
  seed: number;
  speed: Speed;
  /** sampling steps when no speed LoRA is used */
  steps?: number;
  model: string;
  textEncoder: string;
  videoVae: string;
  audioVae: string;
  loras: LoraPick[];
  /** sol-attn tau 1.6 from step 2 on */
  sparse: boolean;
  /** H3 SLA Attention (ComfyUI-H3-SLA-Attention) block-sparse kernel */
  slaAttention?: boolean;
  /** Use MiniMaxH3VAELoaderTiled (512px tiles) to prevent decode OOM & grid seams above 768px */
  tiledVae?: boolean;
  /** MMH3TiledDiffusion spatial MultiDiffusion ('auto' enables above 768p / >1.05 MP) */
  spatialTiling?: TilingMode;
  /** MiniMaxH3ContextWindows temporal tiling ('auto' enables above 8s, or >5s with RefMods) */
  contextWindows?: TilingMode;
  /** Optional 2nd-pass upscale: RelayVSR x2 (fast 1-step) or H3 Tiled Upscale 1.5x/2x */
  upscale?: UpscaleMode;
  /** RIFE x2 to 48 fps */
  interpolate: boolean;
  /** Optional H3 FaceRefine Plus pass (Track -> H3 img2img -> Stitch Plus -> Flow Lock -> Tone Match) */
  faceRefine?: boolean;
  /** FaceRefine img2img denoise strength (0.15 light, 0.30 default) */
  faceRefineStrength?: number;
  /** Ultralytics face detector filename for H3FaceTrackCrop / H3FaceToneMatch */
  faceRefineDetector?: string;
  /** input-folder names ("video_studio/x.png") */
  firstFrame?: string;
  lastFrame?: string;
  /** reference images (<Picture 1..9>) for MiniMaxH3ReferenceToVideo */
  refImages?: string[];
  /** reference videos (<Video 1..3>) unpacked via LoadVideo -> GetVideoComponents */
  refVideos?: string[];
  /** 'max' keeps up to 2048px short edge (prevents face melting) */
  refImageSize?: RefImageSize;
  /** ComfyUI-MiniMaxH3Mod RefMods (up to 8) */
  refMods?: RefModPick[];
  /** Master retention multiplier on MiniMaxH3RefModApply (0..1) */
  refModRetention?: number;
  /** selflift-Avatar: 2-stage low-res -> high-res sampler with audio-mask & VRAM saving */
  selfLift?: boolean;
  /** Low-res spatial prefix scale (0.25..0.75, default 0.5) */
  selfLiftScale?: number;
  /** Low-res steps before lifting (0 = auto ~65% of steps) */
  selfLiftTransition?: number;
  /** External H3 latent upscaler filename or 'none' (SelfLift-zero pixel anchor) */
  selfLiftUpscaler?: string;
  /** High-res memory saving mode ('global_stream' recommended with sol-attn/SLA) */
  selfLiftTiling?: SelfLiftTilingMode;
  /** Optional source audio file (input/video_studio/...) for audio-driven Avatar lip-sync */
  avatarAudio?: string;
}

export interface Clip {
  id: string;
  title: string;
  video: FileRef;
  createdAt: number;
  updatedAt?: number;
  mode: Mode;
  params: VideoParams;
  /** the clip this one continues (extend from its last frame) */
  parentId?: string;
  favorite?: boolean;
  renderMs?: number;
}

export type JobKind = 'video' | 'enhance';

export interface Job {
  promptId: string;
  kind: JobKind;
  label: string;
  status: 'queued' | 'running' | 'done' | 'error' | 'interrupted';
  queuedAt: number;
  startedAt?: number;
  node?: string;
  nodeLabel?: string;
  value: number;
  max: number;
  error?: string;
  /** object URL of the latest sampler preview */
  preview?: string;
}
