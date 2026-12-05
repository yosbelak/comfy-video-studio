import { useEffect, useMemo, useState } from 'react';
import { Check, Clapperboard, Heart, Trash2 } from 'lucide-react';
import { useLibrary, fileUrl } from '@/services/library';
import { pick, remove, removeMany } from '@/services/actions';
import { useUi } from '@/store/create';
import { framesFor, MODE_LABEL } from '@/lib/graph';
import { cn } from '@/lib/cn';
import { Button, Empty, Segmented } from './ui';
import { LazyVideo } from './LazyVideo';

/** Big grid of every clip; picking one puts it on the studio stage. Select mode deletes in bulk. */
export function LibraryView() {
  const clips = useLibrary((s) => s.clips);
  const loaded = useLibrary((s) => s.loaded);
  const favOnly = useUi((s) => s.favOnly);
  const list = useMemo(() => (favOnly ? clips.filter((c) => c.favorite) : clips), [clips, favOnly]);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const done = () => (setSelecting(false), setSel(new Set()));
  // drop ids that were deleted elsewhere
  useEffect(() => setSel((s) => new Set([...s].filter((id) => clips.some((c) => c.id === id)))), [clips]);
  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && done();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selecting]);
  const toggle = (id: string) => setSel((s) => (s.has(id) ? (s.delete(id), new Set(s)) : new Set(s.add(id))));

  return (
    <div className="mx-auto max-w-[1600px] p-4">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented<'all' | 'fav'>
          size="sm"
          value={favOnly ? 'fav' : 'all'}
          onChange={(v) => useUi.getState().set({ favOnly: v === 'fav' })}
          options={[
            { value: 'all', label: `All ${clips.length}` },
            { value: 'fav', label: 'Favorites' },
          ]}
        />
        {selecting ? (
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[11px] text-soft">{sel.size} selected</span>
            <Button size="sm" variant="ghost" onClick={() => setSel(new Set(list.map((c) => c.id)))}>
              All
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSel(new Set(list.filter((c) => !c.favorite).map((c) => c.id)))}>
              Non-favorites
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>
              None
            </Button>
            <Button size="sm" variant="danger" disabled={!sel.size} onClick={() => void removeMany([...sel]).then((ok) => ok && done())}>
              <Trash2 className="size-3.5" /> Delete {sel.size || ''}
            </Button>
            <Button size="sm" onClick={done}>
              Done
            </Button>
          </div>
        ) : (
          list.length > 0 && (
            <Button size="sm" className="ml-auto" onClick={() => setSelecting(true)}>
              <Check className="size-3.5" /> Select
            </Button>
          )
        )}
      </div>
      {loaded && !list.length ? (
        <Empty icon={<Clapperboard className="size-5" />} title={favOnly ? 'No favorites yet' : 'No clips yet'}>
          Finished takes land here, on the ComfyUI machine, so every device sees them.
        </Empty>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
          {list.map((c) => {
            const on = sel.has(c.id);
            return (
              <div key={c.id} className="group relative">
                <button
                  onClick={() => (selecting ? toggle(c.id) : pick(c.id))}
                  aria-pressed={selecting ? on : undefined}
                  className={cn('w-full overflow-hidden rounded-xl border bg-panel text-left', on ? 'border-danger/70 ring-2 ring-danger/40' : 'border-line hover:border-accent/50')}
                >
                  <div className="relative aspect-video bg-black">
                    <LazyVideo src={`${fileUrl(c.video)}#t=0.1`} muted loop playsInline className={cn('size-full object-contain', on && 'opacity-60')} onMouseEnter={(e) => void e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => e.currentTarget.pause()} />
                    {c.favorite && <Heart className="absolute top-2 right-2 size-4 fill-accent text-accent" />}
                    <span className="absolute right-2 bottom-2 rounded bg-black/70 px-1 font-mono text-[10px] text-white">{(framesFor(c.params.seconds) / 24).toFixed(1)} s</span>
                    {selecting && (
                      <span className={cn('absolute top-2 left-2 flex size-5 items-center justify-center rounded-md border', on ? 'border-danger bg-danger text-white' : 'border-white/60 bg-black/50')}>
                        {on && <Check className="size-3.5" />}
                      </span>
                    )}
                  </div>
                  <div className="p-2.5">
                    <div className="truncate text-[12.5px] font-medium">{c.title}</div>
                    <div className="mt-0.5 font-mono text-[10.5px] text-mute">
                      {MODE_LABEL[c.mode]} · {new Date(c.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                </button>
                {!selecting && (
                  <button
                    aria-label={`Delete ${c.title}`}
                    title="Delete"
                    onClick={() => remove(c)}
                    className="absolute top-2 left-2 rounded-md bg-black/75 p-1.5 text-white/80 opacity-0 group-hover:opacity-100 hover:text-danger focus:opacity-100 pointer-coarse:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
