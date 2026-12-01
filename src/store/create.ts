import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { MusicMode, SpeechMode, VideoParams } from '@/types/video';
import type { ObjectInfo } from '@/types/comfy';
import { comboOptions } from '@/services/comfyClient';
import { DEFAULT_VLM, DEFAULTS } from '@/lib/graph';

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
  /** VLM used by AI Prompt Enhancer (ComfyUI-H3-AutoPrompt) */
  vlmModel: string;
  speechMode: SpeechMode;
  musicMode: MusicMode;
  set: (p: Partial<CreateState>) => void;
}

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
      speed: 'taomate3',
      steps: 30,
      ...DEFAULTS,
      loras: [],
      sparse: true,
      interpolate: false,
      firstFrame: undefined,
      lastFrame: undefined,
      refImages: [],
      refVideos: [],
      refImageSize: 'max',
      refMods: [],
      refModRetention: 1.0,
      vlmModel: DEFAULT_VLM,
      speechMode: 'only if in direction',
      musicMode: 'auto',
      set,
    }),
    { name: 'video-studio-create', version: 2 },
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
    const opts = comboOptions(info, node, input);
    if (opts.length && !opts.includes(s[key]) && opts.includes(DEFAULTS[key])) fix[key] = DEFAULTS[key];
  }
  if (Object.keys(fix).length) s.set(fix);
}
