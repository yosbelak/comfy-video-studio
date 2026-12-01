/**
 * One table drives the key handler and the help overlay. `keys` is "mod+shift+enter" style:
 * mod = Ctrl (Cmd on Mac). `inInputs` shortcuts also fire while typing in a field.
 */
export interface Shortcut {
  keys: string;
  label: string;
  group: 'Queue' | 'Clip' | 'Settings' | 'App';
  inInputs?: boolean;
}

export const SHORTCUTS = {
  queue: { keys: 'mod+enter', label: 'Queue takes (Takes picker)', group: 'Queue', inInputs: true },
  queue1: { keys: 'mod+shift+enter', label: 'Queue one take', group: 'Queue', inInputs: true },
  queue4: { keys: 'mod+alt+enter', label: 'Queue four takes', group: 'Queue', inInputs: true },
  cancel: { keys: 'mod+.', label: 'Cancel the running take', group: 'Queue', inInputs: true },
  play: { keys: 'space', label: 'Play / pause the stage', group: 'Clip' },
  prev: { keys: 'arrowleft', label: 'Previous clip', group: 'Clip' },
  next: { keys: 'arrowright', label: 'Next clip', group: 'Clip' },
  live: { keys: 'l', label: 'Follow the live render', group: 'Clip' },
  extend: { keys: 'e', label: 'Extend from the last frame', group: 'Clip' },
  reuse: { keys: 'r', label: 'Reuse settings + seed', group: 'Clip' },
  fav: { keys: 'f', label: 'Favorite', group: 'Clip' },
  download: { keys: 'd', label: 'Download', group: 'Clip' },
  del: { keys: 'shift+delete', label: 'Delete clip', group: 'Clip' },
  prompt: { keys: '/', label: 'Write the prompt', group: 'Settings' },
  seed: { keys: 'n', label: 'New seed', group: 'Settings' },
  size: { keys: 's', label: 'Next aspect (Shift: previous)', group: 'Settings' },
  shorter: { keys: '[', label: 'One second shorter', group: 'Settings' },
  longer: { keys: ']', label: 'One second longer', group: 'Settings' },
  takes: { keys: 't', label: 'Takes ×1 → ×2 → ×4', group: 'Settings' },
  studio: { keys: '1', label: 'Studio', group: 'App' },
  library: { keys: '2', label: 'Library', group: 'App' },
  movie: { keys: '3', label: 'Movie Editor', group: 'App' },
  help: { keys: '?', label: 'Show shortcuts', group: 'App', inInputs: false },
  close: { keys: 'escape', label: 'Close / leave the field', group: 'App', inInputs: true },
} satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

function keyName(e: Pick<KeyboardEvent, 'key' | 'code'>) {
  if (e.code === 'Space') return 'space';
  return e.key.toLowerCase();
}

/** Does a keyboard event match a "mod+shift+x" combo? Shift is ignored for symbol keys like "?". */
export function matches(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>, keys: string, mac = isMac): boolean {
  const parts = keys.split('+');
  const key = parts.pop()!;
  const want = new Set(parts);
  const mod = mac ? e.metaKey : e.ctrlKey;
  if (want.has('mod') !== mod) return false;
  if (want.has('alt') !== e.altKey) return false;
  const symbol = key.length === 1 && !/[a-z0-9]/.test(key);
  if (!symbol && want.has('shift') !== e.shiftKey) return false;
  // with Shift, s/S both arrive; compare lower-case
  return keyName(e) === key;
}

/** Find the shortcut for an event; `typing` = focus is in a text field. */
export function lookup(e: KeyboardEvent, typing: boolean): ShortcutId | undefined {
  for (const [id, s] of Object.entries(SHORTCUTS) as [ShortcutId, Shortcut][]) {
    if (typing && !s.inInputs) continue;
    if (matches(e, s.keys)) return id;
  }
  // "S" with Shift = previous size
  if (!typing && matches(e, 'shift+s')) return 'size';
  return undefined;
}

export function prettyKeys(keys: string, mac = isMac): string[] {
  return keys.split('+').map((k) => ({ mod: mac ? '⌘' : 'Ctrl', shift: 'Shift', alt: mac ? '⌥' : 'Alt', enter: '↵', arrowleft: '←', arrowright: '→', space: 'Space', escape: 'Esc', delete: 'Del' })[k] ?? k.toUpperCase());
}
