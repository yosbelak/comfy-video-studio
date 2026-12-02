import { buildEnhancePrompt, formatH3Prompt } from '@/lib/graph';
import { DEFAULT_REF2VA_ENDPOINT, DEFAULT_REF2VA_MODEL, randomSeed, useCreate } from '@/store/create';
import { notify, runJob, useRuntime } from './jobs';

/** Enhance via local Qwen 3.8-27B-Ref2VA (LM Studio / OpenAI-compatible backend route). */
export async function enhanceWithRef2VA(): Promise<boolean> {
  const s = useCreate.getState();
  if (!s.prompt.trim()) {
    notify('info', 'Write a short scene idea first, then click AI Enhance.');
    return false;
  }
  const hasRefs = (s.refImages?.length ?? 0) > 0 || (s.refVideos?.length ?? 0) > 0;
  try {
    const res = await fetch('/video/api/enhance-ref2va', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: s.prompt,
        seconds: s.seconds,
        speech: s.speechMode,
        music: s.musicMode,
        firstFrame: hasRefs ? undefined : s.firstFrame,
        lastFrame: hasRefs ? undefined : s.lastFrame,
        refImages: hasRefs ? s.refImages : undefined,
        refVideos: hasRefs ? s.refVideos : undefined,
        endpoint: s.ref2vaEndpoint || DEFAULT_REF2VA_ENDPOINT,
        model: s.ref2vaModel || DEFAULT_REF2VA_MODEL,
        autoUnload: s.ref2vaAutoUnload ?? true,
      }),
    });
    const text = await res.text();
    let data: { prompt?: string; error?: string; ms?: number } = {};
    try {
      data = JSON.parse(text);
    } catch {
      if (!res.ok) throw new Error(text || `HTTP ${res.status}`);
    }
    if (res.status === 405) {
      throw new Error('ComfyUI needs a restart once to load the new /video/api/enhance-ref2va route (HTTP 405).');
    }
    if (!res.ok) throw new Error(data.error || text || `HTTP ${res.status}`);
    if (!data.prompt?.trim()) throw new Error('Qwen 3.8-27B-Ref2VA returned an empty prompt');
    useCreate.getState().set({ prompt: data.prompt.trim() });
    notify('ok', `Enhanced with Qwen 3.8-27B-Ref2VA (${Math.round((data.ms ?? 0) / 1000)} s).`);
    return true;
  } catch (e) {
    notify('error', `Ref2VA enhance failed: ${(e as Error).message}`);
    return false;
  }
}

/** Run configured AI Prompt Enhancer (Qwen 3.8-27B-Ref2VA or ComfyUI MiniMaxH3AutoPrompt). */
export async function enhanceWithVlm(): Promise<boolean> {
  const s = useCreate.getState();
  if ((s.enhancerBackend ?? 'ref2va') === 'ref2va') {
    return enhanceWithRef2VA();
  }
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
