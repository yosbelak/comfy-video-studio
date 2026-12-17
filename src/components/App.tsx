import { useEffect, useMemo, useState } from 'react';
import { Clapperboard, Keyboard } from 'lucide-react';
import { initJobs, notify, useRuntime } from '@/services/jobs';
import { loadLibrary, useLibrary } from '@/services/library';
import { repairModels, useUi, type View } from '@/store/create';
import { SHORTCUTS } from '@/lib/shortcuts';
import { cn } from '@/lib/cn';
import { StudioView } from './Studio';
import { LibraryView } from './LibraryView';
import { MovieView } from './MovieView';
import { ShortcutHelp, useShortcuts } from './Shortcuts';
import { IconButton } from './ui';
import { useMovie } from '@/store/movie';

const TABS: { view: View; label: string; keys: string }[] = [
  { view: 'studio', label: 'Studio', keys: SHORTCUTS.studio.keys },
  { view: 'library', label: 'Library', keys: SHORTCUTS.library.keys },
  { view: 'movie', label: 'Movie', keys: SHORTCUTS.movie.keys },
];

export default function App() {
  const view = useUi((s) => s.view);
  const objectInfo = useRuntime((s) => s.objectInfo);
  useShortcuts();
  useEffect(() => repairModels(objectInfo), [objectInfo]);
  useEffect(() => {
    // deep links: ?view=library or ?clip=<id>
    const q = new URLSearchParams(location.search);
    const v = q.get('view') as View | null;
    if (v && TABS.some((t) => t.view === v)) useUi.getState().set({ view: v });
    if (q.get('clip')) useUi.getState().set({ stageId: q.get('clip'), followLive: false });
    const off = initJobs();
    void loadLibrary();
    // another device may have added clips
    const t = setInterval(() => document.visibilityState === 'visible' && void loadLibrary(), 30000);
    return () => {
      off();
      clearInterval(t);
    };
  }, []);

  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <main className={cn('min-h-0 flex-1', view === 'studio' || view === 'movie' ? 'overflow-y-auto lg:overflow-hidden' : 'overflow-y-auto')}>
        {view === 'studio' ? <StudioView /> : view === 'movie' ? <MovieView /> : <LibraryView />}
      </main>
      <ShortcutHelp />
      <Toasts />
    </div>
  );
}

function TopBar() {
  const connection = useRuntime((s) => s.connection);
  const jobs = useRuntime((s) => s.jobs);
  const err = useLibrary((s) => s.error);
  const view = useUi((s) => s.view);
  const movieCount = useMovie((s) => s.clipIds.length);
  const active = useMemo(() => Object.values(jobs).filter((j) => j.status === 'running' || j.status === 'queued'), [jobs]);
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
      <div className="flex items-center gap-2">
        <span className="flex size-7 items-center justify-center rounded-lg bg-accent text-[#1f1300]">
          <Clapperboard className="size-4" />
        </span>
        <span className="text-[13px] font-semibold tracking-tight max-sm:hidden">Video Studio</span>
      </div>
      <nav role="tablist" className="ml-2 flex rounded-lg border border-line bg-bg p-0.5">
        {TABS.map((t) => (
          <button
            key={t.view}
            role="tab"
            aria-selected={view === t.view}
            title={`${t.label} (${t.keys})`}
            onClick={() => useUi.getState().set({ view: t.view })}
            className={cn(
              'flex h-7 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-medium transition-colors',
              view === t.view ? 'bg-raised text-text' : 'text-mute hover:text-soft',
            )}
          >
            {t.label}
            {t.view === 'movie' && movieCount > 0 && <span className="rounded bg-accent-soft px-1.5 font-mono text-[10px] text-accent">{movieCount}</span>}
          </button>
        ))}
      </nav>
      {err && <span className="truncate text-xs text-danger">{err}</span>}
      <div className="ml-auto flex items-center gap-2">
        <VramBar fast={active.length > 0} />
        {active.length > 0 && (
          <button onClick={() => useUi.getState().set({ view: 'studio', followLive: true })} className="flex h-7 items-center gap-1.5 rounded-full border border-tally/40 bg-tally/10 px-2.5 text-[11.5px] text-[#ff9b9b]" title="Show the live render">
            <span className="tally size-2 rounded-full bg-tally" />
            {active.length} in queue
          </button>
        )}
        <span className={cn('flex items-center gap-1.5 text-[11.5px]', connection === 'open' ? 'text-mute' : 'text-warn')} title={`ComfyUI ${connection}`}>
          <span className={cn('size-2 rounded-full', connection === 'open' ? 'bg-ok' : 'animate-pulse bg-warn')} />
          <span className="max-sm:hidden">{connection === 'open' ? 'Connected' : connection === 'closed' ? 'Offline' : 'Connecting…'}</span>
        </span>
        <IconButton label="Keyboard shortcuts (?)" onClick={() => useUi.getState().set({ help: true })}>
          <Keyboard className="size-4" />
        </IconButton>
      </div>
    </header>
  );
}

function VramBar({ fast }: { fast: boolean }) {
  const [vram, setVram] = useState<{ name: string; usedGb: number; totalGb: number; freeGb: number; pct: number } | null>(null);
  const [freeing, setFreeing] = useState(false);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await fetch('/system_stats', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { devices?: { name?: string; vram_total?: number; vram_free?: number }[] };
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

  const barColor = vram.pct >= 90 ? 'bg-danger' : vram.pct >= 75 ? 'bg-warn' : 'bg-ok';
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
      title={`${vram.name} · ${vram.usedGb.toFixed(1)} / ${vram.totalGb.toFixed(1)} GB (${vram.freeGb.toFixed(1)} GB free) — click to free ComfyUI VRAM`}
      className="flex h-7 items-center gap-2 rounded-full border border-line bg-bg px-2.5 text-[11px] transition-colors hover:border-line-strong max-sm:hidden"
    >
      <span className="font-mono text-[10px] text-mute">VRAM</span>
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-raised">
        <span className={cn('block h-full rounded-full transition-[width] duration-300', barColor)} style={{ width: `${vram.pct}%` }} />
      </span>
      <span className={cn('font-mono text-[10.5px]', vram.pct >= 90 ? 'text-danger' : vram.pct >= 75 ? 'text-warn' : 'text-soft')}>
        {vram.usedGb.toFixed(1)}/{vram.totalGb.toFixed(0)}G
      </span>
    </button>
  );
}

function Toasts() {
  const toasts = useRuntime((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <div key={t.id} role="status" className={cn('pointer-events-auto max-w-md rounded-xl border px-4 py-2.5 text-[13px] shadow-2xl backdrop-blur', t.kind === 'error' ? 'border-[#f2646455] bg-[#2a1416ee] text-[#ffb4b4]' : t.kind === 'ok' ? 'border-[#6bd88e44] bg-[#13231aee] text-[#b8f0c9]' : 'border-line-strong bg-raised/95')}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
