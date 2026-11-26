import type { ImageRef } from './comfy';

/** A file ComfyUI serves through /view (output, input or temp folder). */
export type FileRef = ImageRef;

/** Which frames anchor the take; picked from the frames the user dropped in. */
export type Mode = 't2v' | 'i2v' | 'fl2v' | 'l2v';
export type Speed = 'taomate3' | 'lightx2v4' | 'lightx2v8' | 'hyperflow8' | 'none';

export interface LoraPick {
  name: string;
  strength: number;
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
  /** RIFE x2 to 48 fps */
  interpolate: boolean;
  /** input-folder names ("video_studio/x.png") */
  firstFrame?: string;
  lastFrame?: string;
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

export type JobKind = 'video';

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
