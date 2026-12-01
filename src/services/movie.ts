import { buildConcatPrompt } from '@/lib/graph';
import type { Clip } from '@/types/video';
import { comfy } from './comfyClient';
import { firstFile, notify, runJob } from './jobs';
import { loadLibrary, newClipId, saveClip, uploadFrame } from './library';

/**
 * Stitch ordered clips into a single MP4 movie and save it to the library.
 * Uses the fast server-side ffmpeg endpoint (/video/api/concat) when available,
 * and falls back to ComfyUI's built-in ConcatenateVideo graph if ComfyUI hasn't been restarted yet.
 */
export async function exportMovie(clips: Clip[], rawTitle: string): Promise<Clip | null> {
  if (clips.length < 2) {
    notify('error', 'Append at least 2 clips to export a movie.');
    return null;
  }
  const title = rawTitle.trim() || 'My Movie';

  // Fast path: server-side ffmpeg concat route
  try {
    const res = await fetch(comfy.url('/video/api/concat'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, clipIds: clips.map((c) => c.id) }),
    });
    if (res.ok) {
      const created = (await res.json()) as Clip;
      await loadLibrary();
      notify('ok', `Exported “${created.title}” (${clips.length} clips).`);
      return created;
    }
    if (res.status !== 404 && res.status !== 405) {
      throw new Error(`${res.status} ${await res.text().catch(() => '')}`.trim());
    }
  } catch (e) {
    // Only fall through on 404/405; rethrow real ffmpeg errors
    if (e instanceof Error && !/404|405/.test(e.message)) {
      notify('error', `Export failed: ${e.message}`);
      return null;
    }
  }

  // Fallback path (zero ComfyUI restart needed): upload clips to input/ and run ConcatenateVideo
  try {
    notify('info', `Stitching ${clips.length} clips via ComfyUI ConcatenateVideo…`);
    const uploaded: string[] = [];
    for (let i = 0; i < clips.length; i++) {
      const blob = await comfy.fetchImageBlob(clips[i].video);
      const name = await uploadFrame(blob, `concat_${Date.now()}_${i}.mp4`);
      uploaded.push(name);
    }
    const slug = title.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'movie';
    const out = await runJob(buildConcatPrompt(uploaded, `video_studio/movie_${slug}`), 'video', `Export: ${title}`);
    const video = firstFile(out);
    if (!video) throw new Error('ConcatenateVideo finished without an output file');
    const totalSec = clips.reduce((acc, c) => acc + (c.params?.seconds ?? 5), 0);
    const created: Clip = {
      id: newClipId(),
      title,
      video,
      createdAt: Date.now(),
      mode: clips[0].mode,
      params: { ...clips[0].params, seconds: Math.round(totalSec * 10) / 10 },
      renderMs: out.ms,
    };
    await saveClip(created);
    notify('ok', `Exported “${created.title}” (${clips.length} clips).`);
    return created;
  } catch (e) {
    if ((e as Error).message !== 'Cancelled') notify('error', `Export failed: ${(e as Error).message}`);
    return null;
  }
}
