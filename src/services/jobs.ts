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
  texts: Record<string, string[]>;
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

const ensureExternalJob = (id: string, p: Partial<Job> = {}) => {
  if (!id) return;
  useRuntime.setState((s) => {
    const existing = s.jobs[id];
    const ext = id !== '__external__' ? s.jobs['__external__'] : undefined;
    const nextJobs = { ...s.jobs };
    if (ext) delete nextJobs['__external__'];
    const mergedPreview = p.preview ?? existing?.preview ?? ext?.preview;
    if (existing) {
      nextJobs[id] = { ...existing, ...p, ...(mergedPreview ? { preview: mergedPreview } : {}) };
    } else {
      nextJobs[id] = {
        promptId: id,
        kind: 'video',
        label: 'Active ComfyUI render',
        status: 'running',
        queuedAt: Date.now(),
        startedAt: Date.now(),
        value: 0,
        max: 0,
        ...(mergedPreview ? { preview: mergedPreview } : {}),
        ...p,
      };
    }
    return { jobs: nextJobs };
  });
};

const removeJob = (id: string) =>
  useRuntime.setState((s) => {
    const gone = s.jobs[id];
    if (!gone) return s;
    if (gone.preview) URL.revokeObjectURL(gone.preview);
    const { [id]: _, ...rest } = s.jobs;
    return { jobs: rest };
  });

type JobEvent = 'execution_start' | 'executing' | 'progress' | 'executed' | 'execution_success' | 'execution_error' | 'execution_interrupted';
function track<T extends JobEvent>(type: T, fn: (d: Extract<WsMessage, { type: T }>['data']) => void) {
  return comfy.on(type, (d) => {
    const pid =
      d.prompt_id ||
      Object.values(useRuntime.getState().jobs).find((j) => j.status === 'running' && j.promptId !== '__external__')?.promptId ||
      Object.values(useRuntime.getState().jobs).find((j) => j.status === 'running')?.promptId;
    if (!pid) return;
    const normalized = d.prompt_id ? d : ({ ...d, prompt_id: pid } as Extract<WsMessage, { type: T }>['data']);
    const run = () => fn(normalized as never);
    if (pending.has(pid)) return run();
    // Also mirror external running jobs (e.g. queued from another tab, ComfyUI UI, or script)
    if (type === 'execution_start') {
      ensureExternalJob(pid, { status: 'running', startedAt: Date.now() });
    } else if (type === 'executing') {
      const node = (normalized as Extract<WsMessage, { type: 'executing' }>['data']).node;
      if (node !== null) ensureExternalJob(pid, { status: 'running', node, nodeLabel: `Node #${node}`, value: 0, max: 0 });
    } else if (type === 'progress') {
      const pr = normalized as Extract<WsMessage, { type: 'progress' }>['data'];
      ensureExternalJob(pid, { status: 'running', value: pr.value, max: pr.max });
    } else if (type === 'execution_success' || type === 'execution_error' || type === 'execution_interrupted') {
      removeJob(pid);
      removeJob('__external__');
    }
    early.set(pid, [...(early.get(pid) ?? []), run]);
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
  setTimeout(() => removeJob(id), status === 'done' ? 1500 : 6000);
}

async function syncRunningQueue() {
  try {
    const q = await comfy.getQueue();
    const activeIds = new Set<string>();
    for (const item of [...(q.queue_running ?? []), ...(q.queue_pending ?? [])]) {
      if (item?.[1]) activeIds.add(item[1]);
    }
    // Prune stale external jobs no longer in ComfyUI's queue
    useRuntime.setState((s) => {
      let changed = false;
      const nextJobs = { ...s.jobs };
      for (const [id, job] of Object.entries(s.jobs)) {
        if (!pending.has(id) && !activeIds.has(id)) {
          if (job.preview) URL.revokeObjectURL(job.preview);
          delete nextJobs[id];
          changed = true;
        }
      }
      return changed ? { jobs: nextJobs } : s;
    });
    const running = q.queue_running?.[0];
    if (!running) return;
    const pid = running[1];
    if (!pid || pending.has(pid) || useRuntime.getState().jobs[pid]) return;
    const meta = (running[3] as { extra_pnginfo?: { video_studio?: { label?: string } } } | undefined)?.extra_pnginfo?.video_studio;
    const graph = running[2] as Record<string, { class_type?: string; inputs?: Record<string, unknown> }> | undefined;
    const refModNames: string[] = [];
    if (graph) {
      for (const node of Object.values(graph)) {
        if (node?.class_type === 'MiniMaxH3RefModsLoader' && node.inputs) {
          for (let i = 1; i <= 8; i++) {
            const m = node.inputs[`mod_${i}`];
            const st = node.inputs[`strength_${i}`];
            if (typeof m === 'string' && m && m !== '(none)' && (typeof st !== 'number' || st > 0)) {
              refModNames.push(m.split(/[\\/]/).pop()?.replace(/\.safetensors$/i, '') ?? m);
            }
          }
        }
      }
    }
    const label = refModNames.length > 0 ? refModNames.join(' + ') : meta?.label || 'Active ComfyUI render';
    ensureExternalJob(pid, { status: 'running', label });
  } catch {
    // ignore transient queue errors
  }
}

export function initJobs(): () => void {
  if (g.__videoWired) return () => {};
  g.__videoWired = true;
  const offs = [
    comfy.onConnectionState((connection) => {
      useRuntime.setState({ connection });
      if (connection === 'open') void syncRunningQueue();
    }),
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
      const texts = (out.text as string[] | undefined) ?? [];
      if (texts.length) p.outputs.texts[d.node] = texts;
    }),
    comfy.onPreview((f) => {
      const jobs = useRuntime.getState().jobs;
      const targetId =
        (f.promptId && jobs[f.promptId] ? f.promptId : undefined) ??
        Object.values(jobs).find((j) => j.status === 'running')?.promptId ??
        f.promptId ??
        '__external__';
      const old = jobs[targetId]?.preview;
      const nextUrl = URL.createObjectURL(f.blob);
      if (jobs[targetId]) patch(targetId, { preview: nextUrl });
      else ensureExternalJob(targetId, { preview: nextUrl });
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
  const done = new Promise<JobOutputs>((resolve, reject) => pending.set(id, { prompt, outputs: { files: {}, texts: {}, ms: 0 }, resolve, reject }));
  useRuntime.setState((s) => {
    const existing = s.jobs[id];
    const ext = s.jobs['__external__'];
    const nextJobs = { ...s.jobs };
    if (ext) delete nextJobs['__external__'];
    const mergedPreview = existing?.preview ?? ext?.preview;
    nextJobs[id] = {
      promptId: id,
      kind,
      label,
      status: existing?.status ?? 'queued',
      queuedAt: existing?.queuedAt ?? Date.now(),
      startedAt: existing?.startedAt,
      node: existing?.node,
      nodeLabel: existing?.nodeLabel,
      value: existing?.value ?? 0,
      max: existing?.max ?? 0,
      ...(mergedPreview ? { preview: mergedPreview } : {}),
    };
    return { jobs: nextJobs };
  });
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
        if (Array.isArray(o.text)) pending.get(id)!.outputs.texts[node] = o.text as string[];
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
