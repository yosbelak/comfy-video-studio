/** Clip actions shared by the stage toolbar, the takes rail and the keyboard shortcuts. */
import type { Clip } from '@/types/video';
import { useCreate, useUi, ASPECTS, aspectOf, dimsFor } from '@/store/create';
import { cancelJob, notify, useRuntime } from './jobs';
import { deleteClip, fileUrl, lastFrameOf, saveClip, uploadFrame, useLibrary } from './library';

/** The clips the rail shows, in order (favorites filter applied). */
export function visibleClips(): Clip[] {
  const { clips } = useLibrary.getState();
  return useUi.getState().favOnly ? clips.filter((c) => c.favorite) : clips;
}

export function stageClip(): Clip | undefined {
  const { stageId } = useUi.getState();
  const clips = useLibrary.getState().clips;
  return clips.find((c) => c.id === stageId) ?? clips[0];
}

export function pick(id: string) {
  useUi.getState().set({ stageId: id, followLive: false, view: 'studio' });
}

export function step(delta: number) {
  const list = visibleClips();
  if (!list.length) return;
  const i = list.findIndex((c) => c.id === stageClip()?.id);
  pick(list[Math.min(list.length - 1, Math.max(0, (i < 0 ? 0 : i) + delta))].id);
}

export function reuse(clip: Clip) {
  const p = clip.params;
  useCreate.getState().set({ ...p, loras: p.loras ?? [], parentId: clip.parentId, randomizeSeed: false });
  notify('info', `Settings and seed ${p.seed} loaded.`);
}

export async function extend(clip: Clip) {
  try {
    const frame = await uploadFrame(await lastFrameOf(clip.video), `last_${clip.id}.png`);
    // keep the look, start from where this clip ends (switch out of R2V so firstFrame takes over)
    useCreate.getState().set({
      ...clip.params,
      loras: clip.params.loras ?? [],
      refImages: [],
      refVideos: [],
      firstFrame: frame,
      lastFrame: undefined,
      parentId: clip.id,
      prompt: clip.params.prompt,
    });
    notify('info', 'Last frame is now the first frame. Write what happens next.');
    focusPrompt();
  } catch (e) {
    notify('error', (e as Error).message);
  }
}

export const toggleFavorite = (clip: Clip) => void saveClip({ ...clip, favorite: !clip.favorite });

export function remove(clip: Clip) {
  if (!confirm(`Delete “${clip.title}”? The file moves to output/video_studio/.trash.`)) return;
  const list = visibleClips();
  const next = list[list.findIndex((c) => c.id === clip.id) + 1] ?? list[list.findIndex((c) => c.id === clip.id) - 1];
  useUi.getState().set({ stageId: next?.id ?? null });
  void deleteClip(clip.id);
}

/** Delete several clips with one confirm; files move to .trash, so this is recoverable. */
export async function removeMany(ids: string[], what = `${ids.length} clip${ids.length === 1 ? '' : 's'}`): Promise<boolean> {
  if (!ids.length) return false;
  if (!confirm(`Delete ${what}? The files move to output/video_studio/.trash.`)) return false;
  if (ids.includes(useUi.getState().stageId ?? '')) useUi.getState().set({ stageId: null });
  // one at a time: the server rewrites library.json on every delete
  for (const id of ids) await deleteClip(id);
  notify('ok', `Deleted ${what}.`);
  return true;
}

export function download(clip: Clip) {
  const a = document.createElement('a');
  a.href = fileUrl(clip.video);
  a.download = clip.video.filename;
  a.click();
}

/** Cancel the newest running or queued take. */
export function cancelLatest() {
  const jobs = Object.values(useRuntime.getState().jobs).filter((j) => j.status === 'running' || j.status === 'queued');
  const j = jobs.find((x) => x.status === 'running') ?? jobs.sort((a, b) => b.queuedAt - a.queuedAt)[0];
  if (j) void cancelJob(j.promptId);
  else notify('info', 'Nothing to cancel.');
}

export function cycleSize(delta: number) {
  const s = useCreate.getState();
  const i = ASPECTS.findIndex((a) => a.label === aspectOf(s.width, s.height));
  const a = ASPECTS[(i + delta + ASPECTS.length) % ASPECTS.length];
  const d = dimsFor(a.w, a.h, s.megapixels);
  s.set(d);
  notify('info', `${a.label} · ${d.width}×${d.height}`);
}

export function focusPrompt() {
  useUi.getState().set({ view: 'studio' });
  setTimeout(() => document.getElementById('prompt')?.focus(), 0);
}

export function togglePlay() {
  const v = document.getElementById('stage-video') as HTMLVideoElement | null;
  if (v) void (v.paused ? v.play() : v.pause());
}
