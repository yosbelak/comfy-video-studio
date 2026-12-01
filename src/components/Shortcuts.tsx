import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useCreate, useUi, randomSeed } from '@/store/create';
import { notify } from '@/services/jobs';
import { generate } from '@/services/generate';
import { cancelLatest, cycleSize, download, extend, focusPrompt, remove, reuse, stageClip, step, toggleFavorite, togglePlay } from '@/services/actions';
import { SHORTCUTS, lookup, prettyKeys, type Shortcut, type ShortcutId } from '@/lib/shortcuts';
import { IconButton, Kbd } from './ui';

const TAKES = [1, 2, 4];

function run(id: ShortcutId, e: KeyboardEvent) {
  const c = useCreate.getState();
  const clip = stageClip();
  const withClip = (fn: (x: NonNullable<typeof clip>) => void) => (clip ? fn(clip) : notify('info', 'No clip on the stage.'));
  switch (id) {
    case 'queue': return generate();
    case 'queue1': return generate(1);
    case 'queue4': return generate(4);
    case 'cancel': return cancelLatest();
    case 'play': return togglePlay();
    case 'prev': return step(-1);
    case 'next': return step(1);
    case 'live': return useUi.getState().set({ followLive: true, view: 'studio' });
    case 'extend': return withClip((x) => void extend(x));
    case 'reuse': return withClip(reuse);
    case 'fav': return withClip(toggleFavorite);
    case 'download': return withClip(download);
    case 'del': return withClip(remove);
    case 'prompt': return focusPrompt();
    case 'seed': return c.set({ seed: randomSeed() }), notify('info', 'New seed');
    case 'size': return cycleSize(e.shiftKey ? -1 : 1);
    case 'shorter': return c.set({ seconds: Math.max(2, c.seconds - 1) });
    case 'longer': return c.set({ seconds: Math.min(15, c.seconds + 1) });
    case 'takes': {
      const n = TAKES[(TAKES.indexOf(c.count) + 1) % TAKES.length];
      return c.set({ count: n }), notify('info', `×${n} takes per queue`);
    }
    case 'studio': return useUi.getState().set({ view: 'studio' });
    case 'library': return useUi.getState().set({ view: 'library' });
    case 'movie': return useUi.getState().set({ view: 'movie' });
    case 'help': return useUi.getState().set({ help: !useUi.getState().help });
    case 'close':
      if (useUi.getState().help) return useUi.getState().set({ help: false });
      return (document.activeElement as HTMLElement | null)?.blur();
  }
}

export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat && !['prev', 'next', 'shorter', 'longer'].includes(lookup(e, false) ?? '')) return;
      const el = e.target as HTMLElement;
      const typing = /INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable;
      const id = lookup(e, typing);
      if (!id) return;
      // native controls keep their own keys (Space on a button, arrows on a slider or a video)
      if (!typing && (id === 'play' || id === 'prev' || id === 'next') && /BUTTON|VIDEO/.test(el.tagName)) return;
      e.preventDefault();
      run(id, e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function ShortcutHelp() {
  const open = useUi((s) => s.help);
  if (!open) return null;
  const groups = Object.entries(SHORTCUTS).reduce<Record<string, [ShortcutId, Shortcut][]>>((acc, [id, s]) => ((acc[s.group] ??= []).push([id as ShortcutId, s]), acc), {});
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => useUi.getState().set({ help: false })}>
      <div role="dialog" aria-label="Keyboard shortcuts" className="max-h-full w-full max-w-3xl overflow-y-auto rounded-xl border border-line-strong bg-panel p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center">
          <h2 className="text-sm font-semibold">Keyboard shortcuts</h2>
          <IconButton label="Close" className="ml-auto" onClick={() => useUi.getState().set({ help: false })}>
            <X className="size-4" />
          </IconButton>
        </div>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {Object.entries(groups).map(([g, list]) => (
            <div key={g}>
              <div className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-accent uppercase">{g}</div>
              <div className="space-y-1.5">
                {list.map(([id, s]) => (
                  <div key={id} className="flex items-center gap-3 text-[12.5px]">
                    <span className="text-soft">{s.label}</span>
                    <Kbd keys={prettyKeys(s.keys)} className="ml-auto shrink-0" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-5 text-[11px] text-mute">Queue and cancel also work while you type in the prompt.</p>
      </div>
    </div>
  );
}
