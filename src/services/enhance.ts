import { create } from 'zustand';
import { buildEnhancePrompt, formatH3Prompt } from '@/lib/graph';
import { DEFAULT_REF2VA_ENDPOINT, DEFAULT_REF2VA_MODEL, randomSeed, useCreate } from '@/store/create';
import { notify, runJob, useRuntime } from './jobs';

export interface EnhanceProgressState {
  active: boolean;
  stage: string;
  detail: string;
  percent: number;
  startedAt: number;
  elapsedMs: number;
  model: string;
  endpoint: string;
  error: string;
}

export const useEnhanceProgress = create<EnhanceProgressState>(() => ({
  active: false,
  stage: 'idle',
  detail: '',
  percent: 0,
  startedAt: 0,
  elapsedMs: 0,
  model: DEFAULT_REF2VA_MODEL,
  endpoint: DEFAULT_REF2VA_ENDPOINT,
  error: '',
}));

/** Enhance via local Qwen 3.8-27B-Ref2VA (LM Studio / OpenAI-compatible backend route). */
export async function enhanceWithRef2VA(): Promise<boolean> {
  const s = useCreate.getState();
  if (!s.prompt.trim()) {
    notify('info', 'Write a short scene idea first, then click Enhance (27B).');
    return false;
  }
  const hasRefs = (s.refImages?.length ?? 0) > 0 || (s.refVideos?.length ?? 0) > 0;
  const endpoint = s.ref2vaEndpoint || DEFAULT_REF2VA_ENDPOINT;
  const model = s.ref2vaModel || DEFAULT_REF2VA_MODEL;
  const startedAt = Date.now();
  useEnhanceProgress.setState({
    active: true,
    stage: 'Connecting',
    detail: 'Sending request to ComfyUI backend…',
    percent: 5,
    startedAt,
    elapsedMs: 0,
    model,
    endpoint,
    error: '',
  });

  const poll = setInterval(async () => {
    try {
      const pr = await fetch('/video/api/ref2va/progress', { cache: 'no-store' });
      if (pr.ok) {
        const p = (await pr.json()) as Partial<EnhanceProgressState>;
        useEnhanceProgress.setState((cur) => ({
          ...cur,
          stage: p.stage || cur.stage,
          detail: p.detail ?? cur.detail,
          percent: typeof p.percent === 'number' ? p.percent : cur.percent,
          elapsedMs: Date.now() - startedAt,
          model: p.model || cur.model,
          endpoint: p.endpoint || cur.endpoint,
        }));
      } else {
        useEnhanceProgress.setState({ elapsedMs: Date.now() - startedAt });
      }
    } catch {
      useEnhanceProgress.setState({ elapsedMs: Date.now() - startedAt });
    }
  }, 500);

  try {
    const res = await fetch('/video/api/enhance-ref2va', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: s.prompt,
        seconds: s.seconds,
        speech: 'only if in direction',
        music: s.musicMode,
        firstFrame: hasRefs ? undefined : s.firstFrame,
        lastFrame: hasRefs ? undefined : s.lastFrame,
        refImages: hasRefs ? s.refImages : undefined,
        refVideos: hasRefs ? s.refVideos : undefined,
        endpoint,
        model,
        autoUnload: s.ref2vaAutoUnload ?? true,
      }),
    });
    const text = await res.text();
    let data: { prompt?: string; error?: string; ms?: number; model?: string } = {};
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
    const ms = data.ms ?? Date.now() - startedAt;
    useEnhanceProgress.setState({
      active: false,
      stage: 'Done',
      detail: `Enhanced in ${Math.round(ms / 1000)} s`,
      percent: 100,
      elapsedMs: ms,
      model: data.model || model,
      error: '',
    });
    notify('ok', `Enhanced with Qwen 3.8-27B-Ref2VA (${Math.round(ms / 1000)} s).`);
    return true;
  } catch (e) {
    const msg = (e as Error).message;
    useEnhanceProgress.setState({
      active: false,
      stage: 'Failed',
      detail: msg,
      percent: 0,
      elapsedMs: Date.now() - startedAt,
      error: msg,
    });
    notify('error', `Ref2VA enhance failed: ${msg}`);
    return false;
  } finally {
    clearInterval(poll);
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
      speech: 'only if in direction',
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
