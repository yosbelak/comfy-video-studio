import { buildEnhancePrompt, formatH3Prompt } from '@/lib/graph';
import { randomSeed, useCreate } from '@/store/create';
import { notify, runJob, useRuntime } from './jobs';

/** Run local VLM (MiniMaxH3AutoPrompt) through ComfyUI and populate the prompt box. */
export async function enhanceWithVlm(): Promise<boolean> {
  const s = useCreate.getState();
  const info = useRuntime.getState().objectInfo;
  if (info && !info.MiniMaxH3AutoPrompt) {
    notify('info', 'MiniMaxH3AutoPrompt node not found — applied instant H3 formatter instead.');
    quickFormatPrompt();
    return true;
  }
  const hasRefs = (s.refImages?.length ?? 0) > 0 || (s.refVideos?.length ?? 0) > 0;
  try {
    const graph = buildEnhancePrompt({
      direction: s.prompt,
      vlmModel: s.vlmModel,
      seconds: s.seconds,
      speech: s.speechMode,
      music: s.musicMode,
      seed: randomSeed(),
      firstFrame: hasRefs ? undefined : s.firstFrame,
      lastFrame: hasRefs ? undefined : s.lastFrame,
      refImages: hasRefs ? s.refImages : undefined,
    });
    const out = await runJob(graph, 'enhance', 'Enhancing H3 prompt');
    const raw = out.texts.out?.[0] ?? Object.values(out.texts)[0]?.[0];
    if (!raw?.trim()) throw new Error('VLM returned an empty prompt');

    // If references are active, ensure <Picture i> / <Video k> subject_definitions are present
    const enhanced = hasRefs
      ? formatH3Prompt(raw.replace(/^For the target video[^\n]*\n+/i, '').replace(/^integrated_multimodal_description:\s*/i, ''), {
          refImages: s.refImages,
          refVideos: s.refVideos,
          speech: s.speechMode,
          music: s.musicMode,
        })
      : raw.trim();

    useCreate.getState().set({ prompt: enhanced });
    notify('ok', `Prompt enhanced (${Math.round(out.ms / 1000)} s).`);
    return true;
  } catch (e) {
    if ((e as Error).message !== 'Cancelled') notify('error', `Enhance failed: ${(e as Error).message}`);
    return false;
  }
}

/** Instant zero-VRAM formatter into MiniMax H3's structured schema. */
export function quickFormatPrompt() {
  const s = useCreate.getState();
  const formatted = formatH3Prompt(s.prompt, {
    refImages: s.refImages,
    refVideos: s.refVideos,
    speech: s.speechMode,
    music: s.musicMode,
  });
  s.set({ prompt: formatted });
  notify('ok', 'Formatted into MiniMax H3 prompt structure.');
}
