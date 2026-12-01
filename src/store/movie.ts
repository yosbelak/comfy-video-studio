import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface MovieState {
  title: string;
  /** Ordered list of clip IDs (duplicates allowed) */
  clipIds: string[];
  setTitle: (title: string) => void;
  append: (clipId: string) => void;
  removeAt: (index: number) => void;
  move: (from: number, to: number) => void;
  clear: () => void;
  prune: (validIds: Set<string>) => void;
}

export const useMovie = create<MovieState>()(
  persist(
    (set) => ({
      title: 'My Movie',
      clipIds: [],
      setTitle: (title) => set({ title }),
      append: (clipId) => set((s) => ({ clipIds: [...s.clipIds, clipId] })),
      removeAt: (index) => set((s) => ({ clipIds: s.clipIds.filter((_, i) => i !== index) })),
      move: (from, to) =>
        set((s) => {
          if (to < 0 || to >= s.clipIds.length || from === to) return s;
          const next = s.clipIds.slice();
          const [item] = next.splice(from, 1);
          next.splice(to, 0, item);
          return { clipIds: next };
        }),
      clear: () => set({ clipIds: [] }),
      prune: (validIds) =>
        set((s) => {
          const next = s.clipIds.filter((id) => validIds.has(id));
          return next.length === s.clipIds.length ? s : { clipIds: next };
        }),
    }),
    { name: 'video-studio-movie', version: 1 },
  ),
);
