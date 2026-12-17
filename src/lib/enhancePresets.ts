import type { UpscaleMode, VideoParams } from '@/types/video';

export interface EnhancePreset {
  id: string;
  label: string;
  advice: string;
  /** Short benchmark pills shown on the card (e.g. "~20s", "2×", "Daily driver"). */
  tags: string[];
  /** Highlight badge tone for the verdict tag. */
  recommended?: boolean;
  patch: Pick<VideoParams, 'upscale' | 'dlss5' | 'faceRefine'> & {
    faceRefineStrength?: number;
  };
}

/**
 * Practical RTX 3090 (24 GB) post-processing presets for 5s 1344×768 H3 clips.
 * Times are approximate extra seconds added after the base H3 render.
 */
export const ENHANCE_PRESETS: EnhancePreset[] = [
  {
    id: 'off',
    label: 'Off · Native Draft',
    advice: 'Zero extra time. Best while iterating prompts, framing, and motion.',
    tags: ['+0s', '1×'],
    patch: { upscale: 'off', dlss5: false, faceRefine: false },
  },
  {
    id: 'dlss5',
    label: 'Quick Polish · DLSS 5',
    advice: 'Fast 1× DLAA skin & structure sharpening without 2× VSR cost.',
    tags: ['~15s', '1×', 'Fast polish'],
    patch: { upscale: 'off', dlss5: true, faceRefine: false },
  },
  {
    id: 'relayvsr',
    label: 'Fast 2× · RelayVSR',
    advice: '1-step int8 VSR. Best speed-to-sharpness ratio for everyday clips.',
    tags: ['~20s', '2×', 'Daily driver'],
    recommended: true,
    patch: { upscale: 'relayvsr_x2', dlss5: false, faceRefine: false },
  },
  {
    id: 'kandinsky',
    label: 'Keeper 4K · Kandinsky 2×',
    advice: 'Strongest temporal stability and natural texture recovery on keepers.',
    tags: ['~75s', '2×', 'Best 2×'],
    recommended: true,
    patch: { upscale: 'kandinsky_x2', dlss5: false, faceRefine: false },
  },
  {
    id: 'kandinsky_dlss5',
    label: 'Max Quality · Kandinsky + DLSS 5',
    advice: 'Kandinsky 2× plus DLSS 5 skin micro-detail. Worth it for hero shots.',
    tags: ['~95s', '2×', 'Showcase'],
    patch: { upscale: 'kandinsky_x2_dlss5', dlss5: true, faceRefine: false },
  },
  {
    id: 'portrait_face',
    label: 'Portrait · FaceRefine + RelayVSR',
    advice: 'Fixes eyes & likeness on medium/wide or Ref2V shots, then fast 2× VSR.',
    tags: ['~130s', '2×', 'Faces'],
    patch: { upscale: 'relayvsr_x2', dlss5: false, faceRefine: true, faceRefineStrength: 0.3 },
  },
];

export function matchesEnhancePreset(
  p: EnhancePreset,
  s: Pick<VideoParams, 'upscale' | 'dlss5' | 'faceRefine'>,
): boolean {
  const curUpscale: UpscaleMode = s.upscale ?? 'off';
  const curDlss = Boolean(s.dlss5) || curUpscale === 'kandinsky_x2_dlss5';
  const curFace = Boolean(s.faceRefine);
  return curUpscale === p.patch.upscale && curDlss === Boolean(p.patch.dlss5) && curFace === Boolean(p.patch.faceRefine);
}
