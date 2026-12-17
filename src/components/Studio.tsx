import { useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, Download, FastForward, Film, Heart, ListPlus, MoreHorizontal, Radio, RotateCcw, ScanEye, SlidersHorizontal, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { useCreate, useUi } from '@/store/create';
import { useMovie } from '@/store/movie';
import { useRuntime, cancelJob, notify } from '@/services/jobs';
import { useLibrary, fileUrl } from '@/services/library';
import { generate } from '@/services/generate';
import { enhanceWithVlm, interrogateVideo, useEnhanceProgress, useInterrogation } from '@/services/enhance';
import { download, extend, pick, remove, removeMany, reuse, toggleFavorite } from '@/services/actions';
import { framesFor, isPiH3Model, modeOf, MODE_LABEL, speedFor } from '@/lib/graph';
import { SHORTCUTS, prettyKeys, type ShortcutId } from '@/lib/shortcuts';
import type { Clip, Job } from '@/types/video';
import { cn } from '@/lib/cn';
import { Button, Empty, IconButton, Kbd, Label, Popover, Progress, TextArea, fieldCls } from './ui';
import { Setup } from './Setup';
import { LazyVideo } from './LazyVideo';

const keys = (id: ShortcutId) => prettyKeys(SHORTCUTS[id].keys);
const activeJobs = (jobs: Record<string, Job>) => Object.values(jobs).filter((j) => j.status === 'running' || j.status === 'queued' || j.status === 'error').sort((a, b) => a.queuedAt - b.queuedAt);

export function StudioView() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] lg:h-full lg:min-h-0 lg:grid-cols-[300px_minmax(0,1fr)_256px]">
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
          {MODE_LABEL[clip.mode]} · {p.width}×{p.height} · {(framesFor(p.seconds) / 24).toFixed(1)}s{p.interpolate ? ' · 48fps' : ''} · {speedFor(p)?.label} · #{p.seed}
          {clip.renderMs ? ` · ${Math.round(clip.renderMs / 1000)}s` : ''}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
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
        <IconButton label="Favorite (F)" active={clip.favorite} onClick={() => toggleFavorite(clip)}>
          <Heart className={cn('size-4', clip.favorite && 'fill-current')} />
        </IconButton>
        <IconButton label="Download (D)" onClick={() => download(clip)}>
          <Download className="size-4" />
        </IconButton>
        <Popover
          align="end"
          side="top"
          className="w-48 p-1.5"
          trigger={(open, toggle) => (
            <IconButton label="More clip actions" active={open} onClick={toggle}>
              <MoreHorizontal className="size-4" />
            </IconButton>
          )}
        >
          {(close) => (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => {
                  close();
                  void interrogateVideo({ ref: clip.video });
                }}
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-soft transition-colors hover:bg-raised hover:text-text"
              >
                <ScanEye className="size-3.5" /> Interrogate → H3
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  reuse(clip);
                }}
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-soft transition-colors hover:bg-raised hover:text-text"
              >
                <RotateCcw className="size-3.5" /> Reuse settings &amp; seed
              </button>
              <div className="my-1 border-t border-line" />
              <button
                type="button"
                onClick={() => {
                  close();
                  void remove(clip);
                }}
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-danger transition-colors hover:bg-[#f2646418]"
              >
                <Trash2 className="size-3.5" /> Delete clip
              </button>
            </div>
          )}
        </Popover>
      </div>
    </div>
  );
}

function fmtElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

function VideoToH3() {
  const s = useCreate();
  const prog = useEnhanceProgress();
  const last = useInterrogation((x) => x.last);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const run = (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|mkv|avi|m4v|gif|mpe?g|wmv|flv|ts)$/i.test(file.name)) {
      notify('error', 'Drop a video file.');
      return;
    }
    setBusy(true);
    void interrogateVideo({ file }).finally(() => setBusy(false));
  };
  const frames = s.interrogateFrames ?? 16;
  const captioner = s.interrogateCaptioner ?? 'qwen';
  return (
    <div
      className={cn('inline-flex items-center gap-0.5 rounded-lg', over && 'ring-2 ring-accent')}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        run(e.dataTransfer.files?.[0]);
      }}
    >
      <input ref={input} type="file" accept="video/*,.mkv,.webm,.mov" className="hidden" onChange={(e) => (run(e.target.files?.[0]), (e.target.value = ''))} />
      <Button
        size="sm"
        variant="ghost"
        busy={busy}
        disabled={prog.active && !busy}
        onClick={() => input.current?.click()}
        title="Interrogate any video into an H3 prompt (click or drop a video)"
      >
        <Film className="size-3.5" /> Video → H3
      </Button>
      <Popover
        align="start"
        side="top"
        className="w-72 space-y-3 p-3"
        trigger={(open, toggle) => (
          <IconButton label="Video → H3 options" active={open} onClick={toggle} className="size-7">
            <SlidersHorizontal className="size-3.5" />
          </IconButton>
        )}
      >
        {() => (
          <>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text">Video → H3 Options</span>
              <span className="font-mono text-[10px] text-mute">{frames} fr</span>
            </div>
            <div>
              <Label>Captioner</Label>
              <select
                aria-label="Video captioner"
                className={cn(fieldCls, 'h-8 py-0 text-xs')}
                value={captioner}
                onChange={(e) => s.set({ interrogateCaptioner: e.target.value as 'qwen' | 'qwen4' | 'joycaption' })}
              >
                <option value="qwen">Qwen 27B</option>
                <option value="qwen4">Huihui Qwen4 35B</option>
                <option value="joycaption">JoyCaption</option>
              </select>
            </div>
            <div>
              <Label>Frames to sample</Label>
              <select
                aria-label="Frames to sample"
                className={cn(fieldCls, 'h-8 py-0 text-xs')}
                value={frames}
                onChange={(e) => s.set({ interrogateFrames: Number(e.target.value) })}
              >
                {[8, 12, 16, 24, 32].map((n) => (
                  <option key={n} value={n}>
                    {n} frames
                  </option>
                ))}
              </select>
            </div>
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-soft">
              <span>Use 1st frame as start frame (I2V)</span>
              <input
                type="checkbox"
                className="accent-accent"
                checked={s.interrogateUseFirstFrame ?? false}
                onChange={(e) => s.set({ interrogateUseFirstFrame: e.target.checked })}
              />
            </label>
            {(busy || prog.active) && (
              <div className="space-y-1 border-t border-line pt-2">
                <Progress value={prog.percent} max={100} />
                <div className="text-[10.5px] text-text">{prog.stage}</div>
                {prog.detail && <p className="text-[10.5px] text-mute">{prog.detail}</p>}
              </div>
            )}
            {last && !busy && (
              <div className="border-t border-line pt-2">
                <div className="font-mono text-[10px] text-mute">
                  Last: {last.frames} fr · {last.duration.toFixed(1)}s · {last.captioner}
                </div>
                <p className="mt-1 line-clamp-4 text-[10.5px] leading-snug text-soft whitespace-pre-line">{last.description}</p>
              </div>
            )}
          </>
        )}
      </Popover>
    </div>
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
  const ctxWinActive = s.contextWindows === 'on' || ((s.contextWindows ?? 'auto') === 'auto' && framesFor(s.seconds) > 192);
  const extras = [
    s.slaAttention && !isPiH3Model(s.model) && !ctxWinActive ? 'SLA' : s.sparse && !ctxWinActive ? 'Sparse' : '',
    s.tiledVae !== false ? 'TiledVAE' : '',
    s.spatialTiling === 'on' || ((s.spatialTiling ?? 'auto') === 'auto' && s.width * s.height > 1344 * 768) ? 'TileDiff' : '',
    ctxWinActive ? 'CtxWin' : '',
    s.upscale && s.upscale !== 'off'
      ? s.upscale === 'relayvsr_x2'
        ? 'RelayVSR 2×'
        : s.upscale === 'kandinsky_x2'
          ? 'Kandinsky 2×'
          : 'Kandinsky 2× + DLSS 5'
      : '',
    s.dlss5 && s.upscale !== 'kandinsky_x2_dlss5' ? 'DLSS 5' : '',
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
              ? 'Describe the scene with <Picture 1> or <Video 1>, or click Enhance…'
              : 'Describe the shot and audio, or click Enhance to expand a rough idea…'
          }
          className="max-h-36 border-0 bg-transparent focus:ring-0"
        />
        <div className="flex flex-wrap items-center gap-1.5 px-2.5 pb-2.5">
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
              <Wand2 className="size-3.5" /> Enhance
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
                  speech auto · music {s.musicMode}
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
          <VideoToH3 />
          <div className="ml-auto flex items-center gap-2">
            <span className="font-mono text-[10.5px] text-mute max-sm:hidden">
              <span className="text-accent">{MODE_LABEL[mode]}</span> · {s.width}×{s.height} · {s.seconds}s
            </span>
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
            <button onClick={() => pick(c.id)} className={cn('flex w-full gap-2 rounded-lg p-1.5 text-left transition-colors max-lg:w-40 max-lg:flex-col', on ? 'bg-accent-soft ring-1 ring-accent/50' : 'hover:bg-raised')}>
              <div className="relative flex shrink-0 overflow-hidden rounded-md bg-black lg:w-24">
                <LazyVideo src={`${fileUrl(c.video)}#t=0.1`} muted playsInline className="aspect-video min-w-0 flex-1 object-cover" onMouseEnter={(e) => void e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => e.currentTarget.pause()} />
                <span className="absolute right-1 bottom-0.5 rounded bg-black/70 px-1 font-mono text-[9px] text-white/90">{(framesFor(c.params.seconds) / 24).toFixed(1)}s</span>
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
