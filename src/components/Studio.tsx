import { useEffect, useMemo, useState } from 'react';
import { Clapperboard, Download, FastForward, FileCode2, Heart, ListPlus, Radio, RotateCcw, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { useCreate, useUi } from '@/store/create';
import { useMovie } from '@/store/movie';
import { useRuntime, cancelJob, notify } from '@/services/jobs';
import { useLibrary, fileUrl } from '@/services/library';
import { generate } from '@/services/generate';
import { enhanceWithVlm, quickFormatPrompt, useEnhanceProgress } from '@/services/enhance';
import { download, extend, pick, remove, removeMany, reuse, toggleFavorite } from '@/services/actions';
import { framesFor, modeOf, MODE_LABEL, speedFor } from '@/lib/graph';
import { SHORTCUTS, prettyKeys, type ShortcutId } from '@/lib/shortcuts';
import type { Clip, Job, SpeechMode } from '@/types/video';
import { cn } from '@/lib/cn';
import { Button, Empty, IconButton, Kbd, Progress, TextArea } from './ui';
import { Setup } from './Setup';

const keys = (id: ShortcutId) => prettyKeys(SHORTCUTS[id].keys);
const activeJobs = (jobs: Record<string, Job>) => Object.values(jobs).filter((j) => j.status === 'running' || j.status === 'queued' || j.status === 'error').sort((a, b) => a.queuedAt - b.queuedAt);

export function StudioView() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] lg:h-full lg:min-h-0 lg:grid-cols-[320px_minmax(0,1fr)_280px]">
      <aside className="border-line max-lg:order-3 max-lg:border-t lg:min-h-0 lg:overflow-y-auto lg:border-r">
        <Setup />
      </aside>
      <section className="flex flex-col max-lg:order-1 lg:min-h-0">
        <Stage />
        <Composer />
      </section>
      <aside className="border-line max-lg:order-2 max-lg:border-t lg:min-h-0 lg:overflow-y-auto lg:border-l">
        <TakesRail />
      </aside>
    </div>
  );
}

function useStage() {
  const jobs = useRuntime((s) => s.jobs);
  const follow = useUi((s) => s.followLive);
  const stageId = useUi((s) => s.stageId);
  const clips = useLibrary((s) => s.clips);
  const running = useMemo(() => Object.values(jobs).find((j) => j.status === 'running' && j.kind === 'video'), [jobs]);
  const clip = useMemo(() => clips.find((c) => c.id === stageId) ?? clips[0], [clips, stageId]);
  return { live: follow && running ? running : undefined, clip, running };
}

function Stage() {
  const { live, clip, running } = useStage();
  return (
    <div className="flex min-h-0 flex-1 flex-col p-3 max-lg:flex-none">
      <div className="relative flex min-h-0 items-center justify-center overflow-hidden rounded-xl bg-black ring-1 ring-line max-lg:aspect-video lg:min-h-[140px] lg:flex-1">
        {live ? (
          <LiveView job={live} />
        ) : clip ? (
          <video id="stage-video" key={clip.id} src={fileUrl(clip.video)} controls muted loop playsInline preload="metadata" className="absolute inset-0 size-full object-contain" />
        ) : (
          <Empty icon={<Clapperboard className="size-5" />} title="Nothing on the stage yet">
            Write a prompt below and press <Kbd keys={keys('queue')} className="align-middle" />.
          </Empty>
        )}
        {running && !live && (
          <button onClick={() => useUi.getState().set({ followLive: true })} className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/75 px-2.5 py-1 text-[11px] text-white ring-1 ring-white/10 hover:bg-black">
            <span className="tally size-2 rounded-full bg-tally" /> Live <Kbd keys={keys('live')} />
          </button>
        )}
      </div>
      {!live && clip && <ClipBar clip={clip} />}
    </div>
  );
}

function LiveView({ job }: { job: Job }) {
  const pct = job.max ? Math.round((job.value / job.max) * 100) : null;
  const stepText = job.max ? `step ${job.value}/${job.max} · ${pct}%` : null;
  return (
    <>
      {job.preview ? (
        <img src={job.preview} alt="Live preview" className="absolute inset-0 size-full object-contain" />
      ) : (
        <span className="text-xs text-mute">{job.nodeLabel ?? 'Starting'}…</span>
      )}
      <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/80 to-transparent p-3 text-[11.5px] text-white">
        <span className="tally size-2 rounded-full bg-tally" />
        <span className="font-semibold tracking-wider">REC</span>
        <span className="truncate text-white/70">{job.label}</span>
        <span className="ml-auto font-mono text-white/80">
          {job.nodeLabel}
          {stepText && ` · ${stepText}`}
        </span>
        <IconButton label="Cancel take" className="text-white/80 hover:bg-white/10" onClick={() => void cancelJob(job.promptId)}>
          <X className="size-4" />
        </IconButton>
      </div>
      <Progress value={job.value} max={job.max} className="absolute inset-x-0 bottom-0 h-1 rounded-none" />
    </>
  );
}

function ClipBar({ clip }: { clip: Clip }) {
  const [busy, setBusy] = useState(false);
  const p = clip.params;
  return (
    <div className="mt-2.5 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-semibold">{clip.title}</div>
        <div className="mt-0.5 truncate font-mono text-[10.5px] text-mute">
          {MODE_LABEL[clip.mode]} · {p.width}×{p.height} · {(framesFor(p.seconds) / 24).toFixed(1)} s{p.interpolate ? ' · 48 fps' : ''} · {speedFor(p)?.label} · seed {p.seed}
          {clip.renderMs ? ` · ${Math.round(clip.renderMs / 1000)} s render` : ''}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button size="sm" variant="soft" busy={busy} className="shrink-0 whitespace-nowrap" title="Extend from the last frame (E)" onClick={() => (setBusy(true), void extend(clip).finally(() => setBusy(false)))}>
          <FastForward className="size-3.5" /> Extend
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0 whitespace-nowrap"
          title="Append this clip to your Movie timeline"
          onClick={() => {
            useMovie.getState().append(clip.id);
            notify('ok', `Added “${clip.title}” to Movie timeline.`);
          }}
        >
          <ListPlus className="size-3.5" /> + Movie
        </Button>
        <IconButton label="Reuse settings + seed (R)" onClick={() => reuse(clip)}>
          <RotateCcw className="size-4" />
        </IconButton>
        <IconButton label="Favorite (F)" active={clip.favorite} onClick={() => toggleFavorite(clip)}>
          <Heart className={cn('size-4', clip.favorite && 'fill-current')} />
        </IconButton>
        <IconButton label="Download (D)" onClick={() => download(clip)}>
          <Download className="size-4" />
        </IconButton>
        <IconButton label="Delete (Shift+Del)" className="hover:text-danger" onClick={() => remove(clip)}>
          <Trash2 className="size-4" />
        </IconButton>
      </div>
    </div>
  );
}

const SPEECH_CYCLE: { value: SpeechMode; label: string }[] = [
  { value: 'only if in direction', label: 'Speech: Auto' },
  { value: 'no speech', label: 'Speech: Silent' },
  { value: 'invent a line', label: 'Speech: Invent' },
];

function fmtElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

interface VramStats {
  name: string;
  usedGb: number;
  totalGb: number;
  freeGb: number;
  pct: number;
}

function VramMeter({ fast }: { fast: boolean }) {
  const [vram, setVram] = useState<VramStats | null>(null);
  const [freeing, setFreeing] = useState(false);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await fetch('/system_stats', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          devices?: { name?: string; vram_total?: number; vram_free?: number }[];
        };
        const dev = data.devices?.[0];
        if (!alive || !dev?.vram_total) return;
        const total = dev.vram_total;
        const free = Math.max(0, dev.vram_free ?? 0);
        const used = Math.max(0, total - free);
        const gb = 1024 ** 3;
        setVram({
          name: (dev.name || 'GPU').replace(/^cuda:\d+\s*/i, '').replace(/\s*:.*$/, ''),
          usedGb: used / gb,
          totalGb: total / gb,
          freeGb: free / gb,
          pct: Math.min(100, Math.round((used / total) * 100)),
        });
      } catch {
        // ignore transient offline errors
      }
    };
    void poll();
    const id = setInterval(() => void poll(), fast ? 2000 : 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [fast]);

  if (!vram) return null;

  const barColor = vram.pct >= 90 ? 'bg-danger' : vram.pct >= 75 ? 'bg-warn' : 'bg-accent';
  const freeVram = async () => {
    if (freeing) return;
    setFreeing(true);
    try {
      await fetch('/free', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unload_models: true, free_memory: true }),
      });
      notify('ok', 'Requested ComfyUI VRAM cleanup.');
    } catch {
      notify('error', 'Failed to free ComfyUI VRAM.');
    } finally {
      setFreeing(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void freeVram()}
      disabled={freeing}
      title={`${vram.name} · ${vram.usedGb.toFixed(1)} / ${vram.totalGb.toFixed(1)} GB used (${vram.freeGb.toFixed(1)} GB free) — click to free ComfyUI VRAM`}
      className="flex h-8 w-28 flex-col justify-center gap-1 rounded-lg border border-line bg-bg/70 px-2 text-left transition-colors hover:border-line-strong"
    >
      <div className="flex items-center justify-between font-mono text-[9.5px] leading-none">
        <span className="text-mute">VRAM</span>
        <span className={cn(vram.pct >= 90 ? 'text-danger' : vram.pct >= 75 ? 'text-warn' : 'text-soft')}>
          {vram.usedGb.toFixed(1)}/{vram.totalGb.toFixed(0)}G
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised">
        <div className={cn('h-full rounded-full transition-[width] duration-300', barColor)} style={{ width: `${vram.pct}%` }} />
      </div>
    </button>
  );
}

function Composer() {
  const s = useCreate();
  const mode = modeOf(s);
  const [enhancing, setEnhancing] = useState(false);
  const enhanceProg = useEnhanceProgress();
  const jobs = useRuntime((r) => r.jobs);
  const queueRemaining = useRuntime((r) => r.queueRemaining);
  const allJobs = useMemo(() => activeJobs(jobs), [jobs]);
  const runningVideo = allJobs.find((j) => j.kind === 'video' && j.status === 'running');
  const runningVlm = allJobs.find((j) => j.kind === 'enhance' && (j.status === 'running' || j.status === 'queued'));
  const queuedVideoCount = allJobs.filter((j) => j.kind === 'video' && j.status === 'queued').length;
  const totalQueued = Math.max(queuedVideoCount, Math.max(0, queueRemaining - (runningVideo ? 1 : 0)));
  const hasLiveWork = enhancing || enhanceProg.active || Boolean(runningVideo) || Boolean(runningVlm);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!hasLiveWork) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [hasLiveWork]);

  const refImages = s.refImages ?? [];
  const refVideos = s.refVideos ?? [];
  const tags = [
    ...refImages.map((_, i) => `<Picture ${i + 1}>`),
    ...refVideos.map((_, i) => `<Video ${i + 1}>`),
  ];

  const isRef2va = (s.enhancerBackend ?? 'ref2va') === 'ref2va';
  const enhanceInputsSummary =
    refImages.length || refVideos.length
      ? [refImages.length ? `${refImages.length} ref img` : '', refVideos.length ? `${refVideos.length} ref vid` : ''].filter(Boolean).join(' · ')
      : s.firstFrame && s.lastFrame
        ? 'First + Last frame'
        : s.firstFrame
          ? 'First frame'
          : s.lastFrame
            ? 'Last frame'
            : 'Text only';

  const enhancePct = isRef2va
    ? enhanceProg.percent
    : runningVlm && runningVlm.max > 0
      ? Math.round((runningVlm.value / runningVlm.max) * 100)
      : enhancing
        ? 30
        : 0;
  const enhanceElapsedMs = isRef2va
    ? enhanceProg.active && enhanceProg.startedAt
      ? now - enhanceProg.startedAt
      : enhanceProg.elapsedMs
    : runningVlm?.startedAt
      ? now - runningVlm.startedAt
      : 0;

  const videoPct = runningVideo && runningVideo.max > 0 ? Math.round((runningVideo.value / runningVideo.max) * 100) : null;
  const videoElapsedMs = runningVideo?.startedAt ? now - runningVideo.startedAt : 0;
  const speedInfo = speedFor(s);
  const extras = [
    s.sparse ? 'Sparse' : '',
    s.faceRefine ? `FaceRefine (${(s.faceRefineStrength ?? 0.3).toFixed(2)})` : '',
    s.interpolate ? 'RIFE 48fps' : '',
    s.loras.length ? `${s.loras.length} LoRA` : '',
    s.refMods?.length ? `${s.refMods.length} RefMod` : '',
  ].filter(Boolean);

  const insertTag = (tag: string) => {
    const cur = s.prompt;
    const sep = cur && !/\s$/.test(cur) ? ' ' : '';
    s.set({ prompt: `${cur}${sep}${tag} ` });
    document.getElementById('prompt')?.focus();
  };

  const cycleSpeech = () => {
    const idx = SPEECH_CYCLE.findIndex((x) => x.value === s.speechMode);
    const next = SPEECH_CYCLE[(idx + 1) % SPEECH_CYCLE.length];
    s.set({ speechMode: next.value });
  };

  const speechLabel = SPEECH_CYCLE.find((x) => x.value === s.speechMode)?.label ?? 'Speech: Auto';

  return (
    <div className="border-t border-line bg-panel/60 p-3">
      <div className="rounded-xl border border-line-strong bg-bg focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent-soft">
        {tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line/70 px-2.5 py-1.5">
            <span className="text-[10px] font-medium tracking-wider text-mute uppercase">Insert tag:</span>
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => insertTag(tag)}
                className="rounded-md border border-accent/40 bg-accent-soft px-1.5 py-0.5 font-mono text-[10.5px] text-accent hover:bg-accent/25"
              >
                {tag}
              </button>
            ))}
          </div>
        )}
        <TextArea
          id="prompt"
          autoGrow
          rows={3}
          value={s.prompt}
          onChange={(e) => s.set({ prompt: e.target.value })}
          placeholder={
            mode === 'r2v'
              ? 'Describe the scene using <Picture 1> or <Video 1>, or click Enhance (27B) / Format H3 to build a structured MiniMax H3 prompt.'
              : 'Describe the shot and sound, or click Enhance (27B) to expand a rough idea with your local Qwen 3.8-27B-Ref2VA model.'
          }
          className="max-h-36 border-0 bg-transparent focus:ring-0"
        />
        <div className="flex flex-wrap items-center gap-2 px-2.5 pb-2.5">
          <span className="rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-[10.5px] text-accent">{MODE_LABEL[mode]}</span>
          <span className="font-mono text-[10.5px] text-mute">
            {s.width}×{s.height} · {s.seconds} s
          </span>
          <button
            type="button"
            onClick={cycleSpeech}
            title="Controls dialogue/silence for Prompt Enhancer (prevents random talking in silent scenes)"
            className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[10px] text-soft hover:border-line-strong hover:text-text"
          >
            {speechLabel}
          </button>
          <Button
            size="sm"
            variant="ghost"
            title="Instantly format into MiniMax H3's structured schema with soundscape & music fields (zero VRAM)"
            onClick={() => quickFormatPrompt()}
          >
            <FileCode2 className="size-3.5" /> Format H3
          </Button>
          <div className="group relative">
            <Button
              size="sm"
              variant="soft"
              busy={enhancing}
              onClick={() => {
                setEnhancing(true);
                void enhanceWithVlm().finally(() => setEnhancing(false));
              }}
            >
              <Wand2 className="size-3.5" /> {isRef2va ? 'Enhance (27B)' : 'AI Enhance'}
            </Button>
            <div className="pointer-events-none invisible absolute bottom-full left-0 z-40 mb-2 w-72 rounded-xl border border-line-strong bg-panel/95 p-3 text-[11px] text-soft opacity-0 shadow-2xl backdrop-blur-md transition-all duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text">{isRef2va ? 'Qwen 3.8-27B-Ref2VA' : 'ComfyUI VLM'}</span>
                <span
                  className={cn(
                    'rounded-md px-1.5 py-0.5 font-mono text-[10px]',
                    enhancing || enhanceProg.active
                      ? 'bg-accent-soft text-accent'
                      : enhanceProg.error
                        ? 'bg-danger/15 text-danger'
                        : 'bg-raised text-mute',
                  )}
                >
                  {enhancing || enhanceProg.active
                    ? `${enhancePct}% · ${fmtElapsed(enhanceElapsedMs)}`
                    : enhanceProg.stage === 'Done'
                      ? `Done (${fmtElapsed(enhanceProg.elapsedMs)})`
                      : enhanceProg.error
                        ? 'Failed'
                        : 'Ready'}
                </span>
              </div>
              {(enhancing || enhanceProg.active) && (
                <div className="mt-2 space-y-1.5">
                  <Progress value={isRef2va ? enhancePct : (runningVlm?.value ?? 0)} max={isRef2va ? 100 : (runningVlm?.max ?? 0)} />
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="font-medium text-text">{isRef2va ? enhanceProg.stage : runningVlm?.nodeLabel || 'Running VLM'}</span>
                    <span className="font-mono text-mute">{fmtElapsed(enhanceElapsedMs)}</span>
                  </div>
                  {isRef2va && enhanceProg.detail && <p className="text-[10.5px] leading-snug text-mute">{enhanceProg.detail}</p>}
                </div>
              )}
              {!enhancing && !enhanceProg.active && enhanceProg.error && (
                <p className="mt-1.5 line-clamp-2 text-[10.5px] leading-snug text-danger">{enhanceProg.error}</p>
              )}
              <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-1 border-t border-line/70 pt-2 font-mono text-[10px]">
                <span className="text-mute">Inputs</span>
                <span className="truncate text-right text-text">{enhanceInputsSummary}</span>
                <span className="text-mute">Audio</span>
                <span className="truncate text-right text-text">
                  {s.speechMode} · music {s.musicMode}
                </span>
                {isRef2va ? (
                  <>
                    <span className="text-mute">Server</span>
                    <span className="truncate text-right text-text">{enhanceProg.endpoint || s.ref2vaEndpoint}</span>
                    <span className="text-mute">VRAM</span>
                    <span className="truncate text-right text-text">{(s.ref2vaAutoUnload ?? true) ? 'Auto-unload after run' : 'Keep loaded'}</span>
                  </>
                ) : (
                  <>
                    <span className="text-mute">Model</span>
                    <span className="truncate text-right text-text">{s.vlmModel}</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <VramMeter fast={hasLiveWork} />
            <div role="radiogroup" aria-label="Takes per queue" className="flex rounded-lg border border-line p-0.5" title="Takes per queue (T)">
              {[1, 2, 4].map((n) => (
                <button key={n} role="radio" aria-checked={s.count === n} onClick={() => s.set({ count: n })} className={cn('h-7 rounded-md px-2 font-mono text-[11px]', s.count === n ? 'bg-raised text-text' : 'text-mute hover:text-soft')}>
                  ×{n}
                </button>
              ))}
            </div>
            <div className="group relative">
              <Button variant="primary" onClick={() => generate()} disabled={!s.prompt.trim()}>
                <Sparkles className="size-4" /> Queue{s.count > 1 ? ` ${s.count}` : ''}
                {runningVideo && (
                  <span className="ml-0.5 rounded bg-black/20 px-1 py-0.5 font-mono text-[10px] leading-none">
                    {videoPct !== null ? `${videoPct}%` : 'REC'}
                  </span>
                )}
                <Kbd keys={keys('queue')} className="ml-1 opacity-70 pointer-coarse:hidden [&_kbd]:border-black/20 [&_kbd]:bg-black/10 [&_kbd]:text-[#2a1a00]" />
              </Button>
              <div className="pointer-events-none invisible absolute right-0 bottom-full z-40 mb-2 w-76 rounded-xl border border-line-strong bg-panel/95 p-3 text-[11px] text-soft opacity-0 shadow-2xl backdrop-blur-md transition-all duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                {runningVideo || totalQueued > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold text-text">
                        <span className="size-2 animate-pulse rounded-full bg-danger" />
                        {runningVideo ? 'Rendering' : 'Queued'}
                      </span>
                      <span className="font-mono text-[10px] text-mute">
                        {runningVideo ? fmtElapsed(videoElapsedMs) : ''}
                        {totalQueued > 0 ? `${runningVideo ? ' · ' : ''}${totalQueued} queued` : ''}
                      </span>
                    </div>
                    {runningVideo && (
                      <>
                        <Progress value={runningVideo.value} max={runningVideo.max} />
                        <div className="flex items-center justify-between gap-2 text-[10.5px]">
                          <span className="truncate text-text">{runningVideo.nodeLabel || runningVideo.label}</span>
                          <span className="shrink-0 font-mono text-mute">
                            {runningVideo.max > 0 ? `${runningVideo.value}/${runningVideo.max} (${videoPct}%)` : 'working…'}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-text">Ready to queue</span>
                    <span className="rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-[10px] text-accent">
                      ×{s.count} {s.count === 1 ? 'take' : 'takes'}
                    </span>
                  </div>
                )}
                <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-1 border-t border-line/70 pt-2 font-mono text-[10px]">
                  <span className="text-mute">Next</span>
                  <span className="truncate text-right text-text">
                    {MODE_LABEL[mode]} · {s.width}×{s.height} · {s.seconds}s ({framesFor(s.seconds)}f)
                  </span>
                  <span className="text-mute">Speed</span>
                  <span className="truncate text-right text-text">
                    {speedInfo.label} ({s.speed === 'none' ? `${s.steps ?? 30} steps` : `${speedInfo.steps} steps`})
                  </span>
                  <span className="text-mute">Seed</span>
                  <span className="truncate text-right text-text">{s.randomizeSeed ? 'Random per take' : `#${s.seed}`}</span>
                  {extras.length > 0 && (
                    <>
                      <span className="text-mute">Extras</span>
                      <span className="truncate text-right text-text">{extras.join(' · ')}</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TakesRail() {
  const jobs = useRuntime((s) => s.jobs);
  const clips = useLibrary((s) => s.clips);
  const favOnly = useUi((s) => s.favOnly);
  const stageId = useUi((s) => s.stageId);
  const follow = useUi((s) => s.followLive);
  const list = useMemo(() => (favOnly ? clips.filter((c) => c.favorite) : clips), [clips, favOnly]);
  const queue = useMemo(() => activeJobs(jobs), [jobs]);
  const current = stageId ?? clips[0]?.id;
  return (
    <div className="flex flex-col">
      {queue.length > 0 && (
        <div className="border-b border-line p-3">
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold tracking-[0.12em] text-soft uppercase">
            <Radio className="size-3.5 text-tally" /> Queue <span className="font-mono text-mute">{queue.length}</span>
          </div>
          <div className="space-y-1.5">
            {queue.map((j) => (
              <div
                key={j.promptId}
                onClick={j.status === 'running' ? () => useUi.getState().set({ followLive: true }) : undefined}
                className={cn('rounded-lg border border-line bg-bg p-2', j.status === 'running' && 'cursor-pointer hover:border-line-strong')}
              >
                <div className="flex items-center gap-2">
                  {j.status === 'running' && <span className="tally size-1.5 shrink-0 rounded-full bg-tally" />}
                  <span className="truncate text-[12px]">{j.label}</span>
                  <span className={cn('ml-auto shrink-0 font-mono text-[10px]', j.status === 'error' ? 'text-danger' : 'text-mute')}>{j.status === 'running' ? (j.max ? `${Math.round((j.value / j.max) * 100)}%` : '…') : j.status}</span>
                  {j.status !== 'error' && (
                    <button aria-label="Cancel" title="Cancel" onClick={(e) => (e.stopPropagation(), void cancelJob(j.promptId))} className="text-mute hover:text-danger">
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
                {j.status === 'running' && j.preview && (
                  <img src={j.preview} alt="Live preview" className="mt-1.5 aspect-video w-full rounded bg-black object-contain" />
                )}
                {j.status === 'running' && <Progress value={j.value} max={j.max} className="mt-1.5" />}
                {j.error && <div className="mt-1 line-clamp-2 text-[10.5px] text-danger">{j.error}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
        <span className="text-[11px] font-semibold tracking-[0.12em] text-soft uppercase">Takes</span>
        <span className="font-mono text-[10.5px] text-mute">{list.length}</span>
        <button onClick={() => useUi.getState().set({ favOnly: !favOnly })} className={cn('ml-auto flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]', favOnly ? 'bg-accent-soft text-accent' : 'text-mute hover:text-soft')}>
          <Heart className={cn('size-3', favOnly && 'fill-current')} /> Favorites
        </button>
        {!favOnly && clips.some((c) => !c.favorite) && (
          <button
            title="Delete every take that is not a favorite"
            onClick={() => {
              const ids = clips.filter((c) => !c.favorite).map((c) => c.id);
              void removeMany(ids, `all ${ids.length} non-favorite take${ids.length === 1 ? '' : 's'}`);
            }}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-mute hover:text-danger"
          >
            <Trash2 className="size-3" /> Clear
          </button>
        )}
      </div>
      {list.length === 0 && <div className="px-3 py-8 text-center text-[11px] text-mute">{favOnly ? 'No favorites yet. Press F on a clip.' : 'Finished takes land here.'}</div>}
      <div className="flex gap-2 px-3 pb-3 max-lg:overflow-x-auto lg:flex-col">
        {list.map((c) => {
          const on = !follow || !queue.some((j) => j.status === 'running') ? c.id === current : false;
          return (
            <div key={c.id} className="group relative shrink-0">
            <button onClick={() => pick(c.id)} className={cn('flex w-full gap-2 rounded-lg p-1 text-left max-lg:w-40 max-lg:flex-col', on ? 'bg-accent-soft ring-1 ring-accent/50' : 'hover:bg-raised')}>
              <div className="relative flex shrink-0 overflow-hidden rounded-md bg-black lg:w-28">
                <span className="sprockets w-1.5 shrink-0 bg-[#1d1d22]" />
                <video src={`${fileUrl(c.video)}#t=0.1`} muted preload="metadata" playsInline className="aspect-video min-w-0 flex-1 object-cover" onMouseEnter={(e) => void e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => e.currentTarget.pause()} />
                <span className="sprockets w-1.5 shrink-0 bg-[#1d1d22]" />
                <span className="absolute right-2.5 bottom-0.5 font-mono text-[9px] text-white/90 drop-shadow">{(framesFor(c.params.seconds) / 24).toFixed(1)}s</span>
              </div>
              <div className="min-w-0 py-0.5">
                <div className="line-clamp-2 text-[11.5px] leading-snug">{c.title}</div>
                <div className="mt-0.5 flex items-center gap-1 font-mono text-[9.5px] text-mute">
                  {c.mode.toUpperCase()}
                  {c.favorite && <Heart className="size-2.5 fill-accent text-accent" />}
                </div>
              </div>
            </button>
            <button
              aria-label={`Delete ${c.title}`}
              title="Delete"
              onClick={() => remove(c)}
              className="absolute top-2 left-2.5 rounded-md bg-black/75 p-1 text-white/80 opacity-0 group-hover:opacity-100 hover:text-danger focus:opacity-100 pointer-coarse:opacity-100"
            >
              <Trash2 className="size-3" />
            </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
