import type { VideoParams } from '@/types/video';
import { buildVideoPrompt, modeOf } from '@/lib/graph';
import { randomSeed, useCreate, useUi } from '@/store/create';
import { firstFile, notify, runJob } from './jobs';
import { newClipId, saveClip } from './library';

const cleanRefModName = (name: string) => name.split(/[\\/]/).pop()?.replace(/\.safetensors$/i, '') ?? name;

const titleOf = (prompt: string, refMods?: VideoParams['refMods']) => {
  const activeRefs = (refMods ?? []).filter((m) => m.name && m.name !== '(none)' && m.strength > 0).map((m) => cleanRefModName(m.name));
  if (activeRefs.length > 0) return activeRefs.join(' + ');
  const cleaned = prompt
    .replace(/^\s*integrated_multimodal_description\s*:\s*/i, '')
    .replace(/^\s*\[Shot\s*\d+\]\s*/i, '')
    .trim();
  return cleaned.split(/\s+/).slice(0, 7).join(' ').replace(/[.,;:]$/, '') || 'Untitled clip';
};

/** Seeds for a batch: random each, or consecutive from the fixed seed so a batch is reproducible. */
export function batchSeeds(seed: number, count: number, randomize: boolean): number[] {
  return Array.from({ length: count }, (_, i) => (randomize && i > 0 ? randomSeed() : (seed + i) % 2 ** 32));
}

/** Queue `count` takes with the current settings (default: the Takes picker). */
export function generate(count = useCreate.getState().count) {
  const s = useCreate.getState();
  if (!s.prompt.trim()) return notify('error', 'Write a prompt first.');
  const base: Omit<VideoParams, 'seed'> = {
    prompt: s.prompt,
    width: s.width,
    height: s.height,
    seconds: s.seconds,
    speed: s.speed,
    steps: s.steps,
    model: s.model,
    textEncoder: s.textEncoder,
    videoVae: s.videoVae,
    audioVae: s.audioVae,
    loras: s.loras.filter((l) => l.name),
    sparse: s.sparse,
    slaAttention: s.slaAttention,
    tiledVae: s.tiledVae ?? true,
    spatialTiling: s.spatialTiling ?? 'auto',
    contextWindows: s.contextWindows ?? 'auto',
    upscale: s.upscale ?? 'off',
    dlss5: Boolean(s.dlss5),
    interpolate: s.interpolate,
    faceRefine: s.faceRefine,
    faceRefineStrength: s.faceRefineStrength,
    faceRefineDetector: s.faceRefineDetector,
    firstFrame: s.firstFrame,
    lastFrame: s.lastFrame,
    refImages: s.refImages,
    refVideos: s.refVideos,
    refImageSize: s.refImageSize ?? 'max',
    refMods: (s.refMods ?? []).filter((m) => m.name && m.name !== '(none)'),
    refModRetention: s.refModRetention ?? 1.0,
  };
  const seeds = batchSeeds(s.seed, count, s.randomizeSeed);
  if (s.randomizeSeed) s.set({ seed: randomSeed() });
  const parentId = s.firstFrame ? s.parentId : undefined;
  useUi.getState().set({ followLive: true });
  for (const seed of seeds) void take({ ...base, seed }, parentId);
}

async function take(params: VideoParams, parentId?: string) {
  const title = titleOf(params.prompt, params.refMods);
  try {
    const out = await runJob(buildVideoPrompt(params), 'video', title);
    const video = firstFile(out);
    if (!video) throw new Error('The run finished without a video');
    const id = newClipId();
    await saveClip({ id, title, video, createdAt: Date.now(), mode: modeOf(params), params, parentId, renderMs: out.ms });
    if (useUi.getState().followLive) useUi.getState().set({ stageId: id });
    notify('ok', `“${title}” is ready (${Math.round(out.ms / 1000)} s).`);
  } catch (e) {
    if ((e as Error).message !== 'Cancelled') notify('error', (e as Error).message);
  }
}
