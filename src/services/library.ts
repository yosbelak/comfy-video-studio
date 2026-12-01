/** The clip library lives on the ComfyUI machine (user/video_studio/library.json), so every device sees it. */
import { create } from 'zustand';
import type { Clip, FileRef } from '@/types/video';
import { newId } from '@/lib/browser';
import { comfy } from './comfyClient';
import { notify } from './jobs';

interface LibraryState {
  clips: Clip[];
  loaded: boolean;
  error: string | null;
}

export const useLibrary = create<LibraryState>(() => ({ clips: [], loaded: false, error: null }));

async function ok(r: Response) {
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(() => '')}`.trim());
  return r;
}

export async function loadLibrary() {
  try {
    const data = (await (await ok(await fetch(comfy.url('/video/api/library')))).json()) as { clips: Clip[] };
    useLibrary.setState({ clips: data.clips, loaded: true, error: null });
  } catch (e) {
    useLibrary.setState({ loaded: true, error: `Library unavailable: ${(e as Error).message}` });
  }
}

/** Create or replace a clip record (optimistic). */
export async function saveClip(clip: Clip): Promise<void> {
  useLibrary.setState((s) => {
    const i = s.clips.findIndex((x) => x.id === clip.id);
    if (i < 0) return { clips: [clip, ...s.clips] };
    const clips = s.clips.slice();
    clips[i] = clip;
    return { clips };
  });
  try {
    await ok(await fetch(comfy.url(`/video/api/clip/${clip.id}`), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(clip) }));
  } catch (e) {
    notify('error', `Could not save “${clip.title}”: ${(e as Error).message}`);
  }
}

export async function deleteClip(id: string) {
  const before = useLibrary.getState().clips;
  useLibrary.setState({ clips: before.filter((s) => s.id !== id) });
  try {
    await ok(await fetch(comfy.url(`/video/api/clip/${id}`), { method: 'DELETE' }));
  } catch (e) {
    useLibrary.setState({ clips: before });
    notify('error', `Delete failed: ${(e as Error).message}`);
  }
}

export const newClipId = () => newId(16);
export const fileUrl = (ref: FileRef) => comfy.viewUrl(ref);

/** Upload a frame or reference file to input/video_studio and return the loader name. */
export async function uploadFrame(blob: Blob, name: string): Promise<string> {
  const r = await comfy.uploadImage(blob, { filename: name, subfolder: 'video_studio' });
  return r.subfolder ? `${r.subfolder}/${r.name}` : r.name;
}

/** Grab the last frame of a clip in the browser (same origin, so the canvas is readable). */
export async function lastFrameOf(ref: FileRef): Promise<Blob> {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.src = fileUrl(ref);
  await new Promise<void>((res, rej) => {
    v.onloadedmetadata = () => res();
    v.onerror = () => rej(new Error('Could not load the clip'));
  });
  // a hair before the end: seeking exactly to duration shows nothing in some browsers
  v.currentTime = Math.max(0, v.duration - 0.02);
  await new Promise<void>((res) => (v.onseeked = () => res()));
  const c = document.createElement('canvas');
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  c.getContext('2d')!.drawImage(v, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Frame grab failed'))), 'image/png'));
}
