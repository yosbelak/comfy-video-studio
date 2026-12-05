import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, Film, Heart, ListVideo, Play, Plus, Trash2, X } from 'lucide-react';
import { useLibrary, fileUrl } from '@/services/library';
import { exportMovie } from '@/services/movie';
import { useMovie } from '@/store/movie';
import { useUi } from '@/store/create';
import { framesFor } from '@/lib/graph';
import type { Clip } from '@/types/video';
import { cn } from '@/lib/cn';
import { Button, Empty, IconButton, Input } from './ui';
import { LazyVideo } from './LazyVideo';

/** Basic Movie Editor: append clips into a working sequence, preview back-to-back, and export one MP4. */
export function MovieView() {
  const clips = useLibrary((s) => s.clips);
  const { title, clipIds, setTitle, append, removeAt, move, clear, prune } = useMovie();
  const [favOnly, setFavOnly] = useState(false);
  const [playIdx, setPlayIdx] = useState(0);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [exporting, setExporting] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Drop IDs that were deleted from the library
  useEffect(() => {
    if (clips.length > 0) prune(new Set(clips.map((c) => c.id)));
  }, [clips, prune]);

  const byId = useMemo(() => new Map(clips.map((c) => [c.id, c])), [clips]);
  const timeline = useMemo(() => clipIds.map((id) => byId.get(id)).filter((c): c is Clip => Boolean(c)), [clipIds, byId]);
  const bin = useMemo(() => (favOnly ? clips.filter((c) => c.favorite) : clips), [clips, favOnly]);

  const safeIdx = timeline.length ? Math.min(playIdx, timeline.length - 1) : 0;
  const activeClip = timeline[safeIdx];
  const totalSeconds = useMemo(
    () => timeline.reduce((sum, c) => sum + framesFor(c.params?.seconds ?? 5) / 24, 0),
    [timeline],
  );

  useEffect(() => {
    if (!autoAdvance || !videoRef.current) return;
    void videoRef.current.play().catch(() => {});
  }, [safeIdx, autoAdvance]);

  const handleEnded = () => {
    if (safeIdx + 1 < timeline.length) {
      setAutoAdvance(true);
      setPlayIdx(safeIdx + 1);
    } else {
      setAutoAdvance(false);
      setPlayIdx(0);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const created = await exportMovie(timeline, title);
      if (created) {
        useUi.getState().set({ stageId: created.id, followLive: false, view: 'studio' });
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] lg:h-full lg:min-h-0 lg:grid-cols-[320px_minmax(0,1fr)]">
      {/* Left: Clip Bin */}
      <aside className="flex flex-col border-line max-lg:order-2 max-lg:border-t lg:min-h-0 lg:overflow-y-auto lg:border-r">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
          <span className="text-[11px] font-semibold tracking-[0.12em] text-soft uppercase">Clips</span>
          <span className="font-mono text-[10.5px] text-mute">{bin.length}</span>
          <button
            onClick={() => setFavOnly(!favOnly)}
            className={cn('ml-auto flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]', favOnly ? 'bg-accent-soft text-accent' : 'text-mute hover:text-soft')}
          >
            <Heart className={cn('size-3', favOnly && 'fill-current')} /> Favorites
          </button>
        </div>
        {bin.length === 0 ? (
          <div className="px-4 py-10 text-center text-[11.5px] text-mute">
            {favOnly ? 'No favorite clips yet.' : 'Render clips in Studio first, then append them here.'}
          </div>
        ) : (
          <div className="space-y-1.5 p-2.5">
            {bin.map((c) => (
              <div key={c.id} className="flex items-center gap-2 rounded-lg border border-line bg-bg p-1.5 hover:border-line-strong">
                <div className="relative w-24 shrink-0 overflow-hidden rounded bg-black">
                  <LazyVideo src={`${fileUrl(c.video)}#t=0.1`} muted playsInline className="aspect-video w-full object-cover" />
                  <span className="absolute right-1 bottom-0.5 rounded bg-black/75 px-1 font-mono text-[9px] text-white/90">
                    {(framesFor(c.params?.seconds ?? 5) / 24).toFixed(1)}s
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-2 text-[11.5px] leading-snug font-medium">{c.title}</div>
                  <div className="mt-0.5 font-mono text-[9.5px] text-mute">
                    {c.params?.width}×{c.params?.height}
                  </div>
                </div>
                <Button size="sm" variant="soft" className="shrink-0" title="Append to working movie" onClick={() => append(c.id)}>
                  <Plus className="size-3.5" /> Add
                </Button>
              </div>
            ))}
          </div>
        )}
      </aside>

      {/* Right: Sequence Preview + Working Timeline */}
      <section className="flex flex-col max-lg:order-1 lg:min-h-0">
        {/* Preview Stage */}
        <div className="flex min-h-0 flex-1 flex-col p-3 max-lg:flex-none">
          <div className="relative flex min-h-0 items-center justify-center overflow-hidden rounded-xl bg-black ring-1 ring-line max-lg:aspect-video lg:min-h-[180px] lg:flex-1">
            {activeClip ? (
              <>
                <video
                  ref={videoRef}
                  key={`${activeClip.id}-${safeIdx}`}
                  src={fileUrl(activeClip.video)}
                  controls
                  muted
                  playsInline
                  preload="metadata"
                  onEnded={handleEnded}
                  className="absolute inset-0 size-full object-contain"
                />
                <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 rounded-full bg-black/75 px-2.5 py-1 text-[11px] text-white ring-1 ring-white/10">
                  <Film className="size-3.5 text-accent" />
                  <span className="font-mono">
                    Clip {safeIdx + 1} / {timeline.length}
                  </span>
                  <span className="max-w-52 truncate text-white/75">· {activeClip.title}</span>
                </div>
              </>
            ) : (
              <Empty icon={<ListVideo className="size-5" />} title="Working movie is empty">
                Click <strong>+ Add</strong> on clips on the left to append them into your movie sequence.
              </Empty>
            )}
          </div>

          {/* Export / Controls Bar */}
          <div className="mt-2.5 flex shrink-0 flex-wrap items-center gap-2">
            <Input
              aria-label="Movie title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Movie title"
              className="h-8 w-52 text-xs"
            />
            <span className="font-mono text-[11px] text-mute">
              {timeline.length} clip{timeline.length === 1 ? '' : 's'} · {totalSeconds.toFixed(1)} s total
            </span>
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              {timeline.length > 0 && (
                <>
                  <Button
                    size="sm"
                    variant="soft"
                    onClick={() => {
                      setPlayIdx(0);
                      setAutoAdvance(true);
                      setTimeout(() => void videoRef.current?.play().catch(() => {}), 50);
                    }}
                  >
                    <Play className="size-3.5" /> Play All
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => (setAutoAdvance(false), setPlayIdx(0), clear())}>
                    <Trash2 className="size-3.5" /> Clear
                  </Button>
                </>
              )}
              <Button size="sm" variant="primary" busy={exporting} disabled={timeline.length < 2} onClick={() => void handleExport()}>
                <Film className="size-3.5" /> Export Movie MP4
              </Button>
            </div>
          </div>
        </div>

        {/* Bottom Working Clips Timeline */}
        <div className="shrink-0 border-t border-line bg-panel/60 p-3">
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold tracking-[0.12em] text-soft uppercase">
            <ListVideo className="size-3.5 text-accent" /> Working Clips Timeline
            <span className="font-mono text-[10px] font-normal text-mute">click a clip to preview · arrows to reorder</span>
          </div>
          {timeline.length === 0 ? (
            <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-line-strong text-xs text-mute">
              Append 2 or more clips to stitch them into one movie.
            </div>
          ) : (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {timeline.map((c, idx) => {
                const isCurrent = idx === safeIdx;
                return (
                  <div
                    key={`${c.id}-${idx}`}
                    onClick={() => (setAutoAdvance(false), setPlayIdx(idx))}
                    className={cn(
                      'group flex w-44 shrink-0 cursor-pointer flex-col rounded-lg border bg-bg p-1.5 transition-colors',
                      isCurrent ? 'border-accent bg-accent-soft/40 ring-1 ring-accent/40' : 'border-line hover:border-line-strong',
                    )}
                  >
                    <div className="relative overflow-hidden rounded bg-black">
                      <LazyVideo src={`${fileUrl(c.video)}#t=0.1`} muted playsInline className="aspect-video w-full object-cover" />
                      <span className="absolute top-1 left-1 rounded bg-black/80 px-1 font-mono text-[9.5px] font-semibold text-accent">#{idx + 1}</span>
                      <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 font-mono text-[9px] text-white/90">
                        {(framesFor(c.params?.seconds ?? 5) / 24).toFixed(1)}s
                      </span>
                    </div>
                    <div className="mt-1 truncate text-[11px] font-medium">{c.title}</div>
                    <div className="mt-1 flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      <IconButton label="Move left" disabled={idx === 0} onClick={() => (move(idx, idx - 1), isCurrent && setPlayIdx(idx - 1))} className="size-6">
                        <ArrowLeft className="size-3" />
                      </IconButton>
                      <IconButton label="Move right" disabled={idx === timeline.length - 1} onClick={() => (move(idx, idx + 1), isCurrent && setPlayIdx(idx + 1))} className="size-6">
                        <ArrowRight className="size-3" />
                      </IconButton>
                      <IconButton label="Duplicate clip" onClick={() => append(c.id)} className="size-6">
                        <Copy className="size-3" />
                      </IconButton>
                      <IconButton label="Remove from timeline" onClick={() => removeAt(idx)} className="ml-auto size-6 hover:text-danger">
                        <X className="size-3" />
                      </IconButton>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
