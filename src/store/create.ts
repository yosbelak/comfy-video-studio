import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { EnhancerBackend, MusicMode, SpeechMode, VideoParams } from '@/types/video';
import type { ObjectInfo } from '@/types/comfy';
import { comboOptions } from '@/services/comfyClient';
import { DEFAULT_VLM, DEFAULTS, PI_H3_2STEP_MODEL } from '@/lib/graph';

export type View = 'studio' | 'library' | 'movie';

export const ASPECTS = [
  { label: '16:9', w: 16, h: 9 },
  { label: '9:16', w: 9, h: 16 },
  { label: '1:1', w: 1, h: 1 },
  { label: '4:3', w: 4, h: 3 },
  { label: '3:4', w: 3, h: 4 },
  { label: '3:2', w: 3, h: 2 },
  { label: '2:3', w: 2, h: 3 },
  { label: '21:9', w: 21, h: 9 },
] as const;

/** H3's native canvas is 1344x768 = 0.98 MP (1 MP = 1024² px, as in Comfy Studio). */
export const NATIVE_MP = 0.98;

/** Size for an aspect at a pixel budget; H3 needs both sides on a multiple of 32. */
export function dimsFor(aw: number, ah: number, megapixels: number): { width: number; height: number } {
  const w = Math.sqrt((megapixels * 1048576 * aw) / ah);
  const snap = (v: number) => Math.max(256, Math.round(v / 32) * 32);
  return { width: snap(w), height: snap((w * ah) / aw) };
}

export const aspectOf = (w: number, h: number) => ASPECTS.find((a) => Math.abs(a.w / a.h - w / h) < 0.03)?.label ?? null;

export const randomSeed = () => Math.floor(Math.random() * 2 ** 32);

interface CreateState extends VideoParams {
  randomizeSeed: boolean;
  /** pixel budget the aspect chips and slider size to */
  megapixels: number;
  /** takes queued per Queue press (each gets its own seed) */
  count: number;
  /** set by Extend: the clip whose last frame is the first frame */
  parentId?: string;
  /** Which backend AI Enhance uses: local Qwen 3.8-27B-Ref2VA (LM Studio) or ComfyUI AutoPrompt VLM */
  enhancerBackend: EnhancerBackend;
  /** OpenAI-compatible local server endpoint for Qwen 3.8-27B-Ref2VA */
  ref2vaEndpoint: string;
  /** Model identifier loaded by LM Studio / OpenAI-compatible server */
  ref2vaModel: string;
  /** Unload 27B model from GPU right after enhancing so 24 GB VRAM is free for H3 video render */
  ref2vaAutoUnload: boolean;
  /** VLM used by AI Prompt Enhancer (ComfyUI-H3-AutoPrompt) */
  vlmModel: string;
  speechMode: SpeechMode;
  musicMode: MusicMode;
  /** Video → H3 prompt: which vision model watches the sampled frames */
  interrogateCaptioner: 'qwen' | 'qwen4' | 'joycaption';
  /** frames sampled evenly across the whole source video (60 s / 16 = 1 frame every 3.75 s) */
  interrogateFrames: number;
  /** also set the source's first frame as the I2V start frame */
  interrogateUseFirstFrame: boolean;
  set: (p: Partial<CreateState>) => void;
}

export const DEFAULT_REF2VA_ENDPOINT = 'http://127.0.0.1:1234';
export const DEFAULT_REF2VA_MODEL = 'minimax-h3-prompt-rewriter-qwen3.8-27b-ref2va-heretic';

export const useCreate = create<CreateState>()(
  persist(
    (set) => ({
      prompt: '',
      width: 1344,
      height: 768,
      seconds: 5,
      megapixels: NATIVE_MP,
      seed: randomSeed(),
      randomizeSeed: true,
      count: 1,
      speed: 'lightx2v4',
      steps: 30,
      ...DEFAULTS,
      loras: [],
      sparse: true,
      slaAttention: true,
      tiledVae: true,
      spatialTiling: 'auto',
      contextWindows: 'auto',
      upscale: 'off',
      dlss5: false,
      interpolate: false,
      faceRefine: false,
      faceRefineStrength: 0.3,
      faceRefineDetector: 'yolo26m-face.pt',
      firstFrame: undefined,
      lastFrame: undefined,
      refImages: [],
      refVideos: [],
      refImageSize: 'max',
      refMods: [],
      refModRetention: 1.0,
      avatarAudio: undefined,
      enhancerBackend: 'vlm',
      ref2vaEndpoint: DEFAULT_REF2VA_ENDPOINT,
      ref2vaModel: DEFAULT_REF2VA_MODEL,
      ref2vaAutoUnload: true,
      vlmModel: DEFAULT_VLM,
      speechMode: 'only if in direction',
      musicMode: 'auto',
      interrogateCaptioner: 'qwen',
      interrogateFrames: 16,
      interrogateUseFirstFrame: false,
      set,
    }),
    {
      name: 'video-studio-create',
      version: 9,
      migrate: (persisted: unknown, version: number) => {
        const st = (persisted ?? {}) as Record<string, unknown>;
        if (st.ref2vaModel === 'minimax-h3-prompt-rewriter-qwen3.8-27b-ref2va') {
          st.ref2vaModel = DEFAULT_REF2VA_MODEL;
        }
        if (version < 5) {
          st.slaAttention = true;
        }
        if (version < 6 && st.speed === 'taomate3') {
          st.speed = 'lightx2v4';
        }
        if (version < 7) {
          st.tiledVae = true;
          st.spatialTiling = st.spatialTiling ?? 'auto';
          st.contextWindows = st.contextWindows ?? 'auto';
          st.upscale = st.upscale ?? 'off';
        }
        if (version < 8 && (st.upscale === 'h3_tiled_1.5x' || st.upscale === 'h3_tiled_2x')) {
          st.upscale = 'off';
        }
        if (version < 9) {
          st.enhancerBackend = 'vlm';
          st.vlmModel = DEFAULT_VLM;
        }
        return st as unknown as CreateState;
      },
    },
  ),
);

interface UiState {
  view: View;
  /** clip shown on the stage */
  stageId: string | null;
  /** stage follows the newest render; picking a clip turns it off, queueing turns it back on */
  followLive: boolean;
  favOnly: boolean;
  help: boolean;
  set: (p: Partial<UiState>) => void;
}

export const useUi = create<UiState>((set) => ({ view: 'studio', stageId: null, followLive: true, favOnly: false, help: false, set }));

const MODEL_INPUTS = [
  ['model', 'UNETLoader', 'unet_name'],
  ['textEncoder', 'CLIPLoader', 'clip_name'],
  ['videoVae', 'VAELoader', 'vae_name'],
  ['audioVae', 'VAELoader', 'vae_name'],
] as const;

/** Saved settings outlive model files: swap a pick that no longer exists for the default, if that one exists. */
export function repairModels(info: ObjectInfo | null) {
  if (!info) return;
  const s = useCreate.getState();
  const fix: Partial<VideoParams> = {};
  for (const [key, node, input] of MODEL_INPUTS) {
    if (key === 'model' && s.model === PI_H3_2STEP_MODEL) continue;
    const opts =
      key === 'textEncoder'
        ? [...comboOptions(info, node, input), ...comboOptions(info, 'CLIPLoaderGGUF', 'clip_name')]
        : comboOptions(info, node, input);
    if (opts.length && !opts.includes(s[key]) && opts.includes(DEFAULTS[key])) fix[key] = DEFAULTS[key];
  }
  if (Object.keys(fix).length) s.set(fix);
}
