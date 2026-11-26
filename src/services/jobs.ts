/**
 * Runs ComfyUI prompts as awaitable jobs: queue -> live progress over the WebSocket -> resolve with the
 * outputs (saved videos/images). Every job shows in the queue panel.
 */
import { create } from 'zustand';
import type { ApiPrompt, ObjectInfo, WsMessage } from '@/types/comfy';
import type { FileRef, Job, JobKind } from '@/types/video';
import { comfy, ComfyPromptError } from './comfyClient';

export interface JobOutputs {
  files: Record<string, FileRef[]>;
  /** execution time, without the wait in the queue */
  ms: number;
}

interface Pending {
  prompt: ApiPrompt;
  startedAt?: number;
  outputs: JobOutputs;
  resolve: (o: JobOutputs) => void;
  reject: (e: Error) => void;
}

interface RuntimeState {
  connection: 'connecting' | 'open' | 'reconnecting' | 'closed';
  objectInfo: ObjectInfo | null;
  objectInfoError: string | null;
  jobs: Record<string, Job>;
  queueRemaining: number;
  toasts: { id: number; kind: 'info' | 'error' | 'ok'; text: string }[];
}

export const useRuntime = create<RuntimeState>(() => ({
  connection: 'connecting',
  objectInfo: null,
  objectInfoError: null,
  jobs: {},
  queueRemaining: 0,
  toasts: [],
}));

let toastId = 0;
export function notify(kind: 'info' | 'error' | 'ok', text: string) {
  const id = ++toastId;
  useRuntime.setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }));
  setTimeout(() => useRuntime.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 9000 : 4000);
}

const g = globalThis as typeof globalThis & { __videoPending?: Map<string, Pending>; __videoEarly?: Map<string, (() => void)[]>; __videoWired?: boolean };
const pending = (g.__videoPending ??= new Map());
// on an idle server, events can arrive before /prompt returns the id
const early = (g.__videoEarly ??= new Map());

const patch = (id: string, p: Partial<Job>) =>
  useRuntime.setState((s) => (s.jobs[id] ? { jobs: { ...s.jobs, [id]: { ...s.jobs[id], ...p } } } : s));

type JobEvent = 'execution_start' | 'executing' | 'progress' | 'executed' | 'execution_success' | 'execution_error' | 'execution_interrupted';
function track<T extends JobEvent>(type: T, fn: (d: Extract<WsMessage, { type: T }>['data']) => void) {
  return comfy.on(type, (d) => {
    const run = () => fn(d as never);
    if (pending.has(d.prompt_id)) return run();
    early.set(d.prompt_id, [...(early.get(d.prompt_id) ?? []), run]);
    if (early.size > 32) early.delete(early.keys().next().value!);
  });
}

function settle(id: string, status: Job['status'], error?: string) {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  patch(id, { status, error });
  p.outputs.ms = p.startedAt ? Date.now() - p.startedAt : 0;
  if (status === 'done') p.resolve(p.outputs);
  else p.reject(new Error(status === 'interrupted' ? 'Cancelled' : (error ?? 'Failed')));
  setTimeout(() => {
    useRuntime.setState((s) => {
      const { [id]: _gone, ...rest } = s.jobs;
      return { jobs: rest };
    });
  }, status === 'done' ? 1500 : 6000);
}

export function initJobs(): () => void {
  if (g.__videoWired) return () => {};
  g.__videoWired = true;
  const offs = [
    comfy.onConnectionState((connection) => useRuntime.setState({ connection })),
    comfy.on('status', (d) => useRuntime.setState({ queueRemaining: d.status.exec_info.queue_remaining })),
    track('execution_start', (d) => {
      const p = pending.get(d.prompt_id);
      if (p) p.startedAt = Date.now();
      patch(d.prompt_id, { status: 'running', startedAt: Date.now() });
    }),
    track('executing', (d) => {
      const p = pending.get(d.prompt_id);
      if (!p || d.node === null) return;
      const n = p.prompt[d.node];
      patch(d.prompt_id, { node: d.node, nodeLabel: n?._meta?.title ?? n?.class_type, value: 0, max: 0 });
    }),
    track('progress', (d) => patch(d.prompt_id, { value: d.value, max: d.max })),
    track('executed', (d) => {
      const p = pending.get(d.prompt_id);
      if (!p) return;
      const out = d.output as Record<string, unknown>;
      const files = (out.images as FileRef[] | undefined) ?? [];
      if (files.length) p.outputs.files[d.node] = files;
    }),
    comfy.onPreview((f) => {
      if (!f.promptId || !useRuntime.getState().jobs[f.promptId]) return;
      const old = useRuntime.getState().jobs[f.promptId].preview;
      patch(f.promptId, { preview: URL.createObjectURL(f.blob) });
      if (old) URL.revokeObjectURL(old);
    }),
    track('execution_success', (d) => settle(d.prompt_id, 'done')),
    track('execution_error', (d) => settle(d.prompt_id, 'error', `${d.node_type || 'node'}: ${d.exception_message}`)),
    track('execution_interrupted', (d) => settle(d.prompt_id, 'interrupted')),
  ];
  comfy.connect();
  void loadObjectInfo();
  return () => {
    offs.forEach((o) => o());
    comfy.disconnect();
    g.__videoWired = false;
  };
}

export async function loadObjectInfo(force = false) {
  try {
    useRuntime.setState({ objectInfo: await comfy.getObjectInfo(force), objectInfoError: null });
  } catch (e) {
    useRuntime.setState({ objectInfoError: (e as Error).message });
  }
}

/** Queue `prompt` and wait for it to finish. */
export async function runJob(prompt: ApiPrompt, kind: JobKind, label: string): Promise<JobOutputs> {
  let res;
  try {
    res = await comfy.queuePrompt(prompt, { extra_data: { preview_method: 'auto', extra_pnginfo: { video_studio: { kind, label } } } });
  } catch (e) {
    throw new Error(e instanceof ComfyPromptError ? e.message : (e as Error).message);
  }
  const id = res.prompt_id;
  const done = new Promise<JobOutputs>((resolve, reject) => pending.set(id, { prompt, outputs: { files: {}, ms: 0 }, resolve, reject }));
  useRuntime.setState((s) => ({ jobs: { ...s.jobs, [id]: { promptId: id, kind, label, status: 'queued', queuedAt: Date.now(), value: 0, max: 0 } } }));
  const missed = early.get(id);
  early.delete(id);
  missed?.forEach((replay: () => void) => replay());
  // a run that finished while the socket was down still resolves through /history
  void (async () => {
    while (pending.has(id)) {
      await new Promise((r) => setTimeout(r, 15000));
      if (!pending.has(id) || useRuntime.getState().connection === 'open') continue;
      const h = await comfy.getHistory(id).catch(() => null);
      if (!h?.status?.completed) continue;
      for (const [node, output] of Object.entries(h.outputs)) {
        const o = output as Record<string, unknown>;
        if (Array.isArray(o.images)) pending.get(id)!.outputs.files[node] = o.images as FileRef[];
      }
      settle(id, h.status.status_str === 'success' ? 'done' : 'error', 'Failed while disconnected');
    }
  })();
  return done;
}

export async function cancelJob(id: string) {
  const job = useRuntime.getState().jobs[id];
  if (!job) return;
  try {
    if (job.status === 'queued') {
      await comfy.deleteFromQueue([id]);
      settle(id, 'interrupted');
    } else await comfy.interrupt(id);
  } catch (e) {
    notify('error', (e as Error).message);
  }
}

export const firstFile = (o: JobOutputs, node = 'save'): FileRef | undefined => o.files[node]?.[0] ?? Object.values(o.files)[0]?.[0];
