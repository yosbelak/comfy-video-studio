import { describe, expect, it } from 'vitest';
import { matches, prettyKeys } from './shortcuts';
import { batchSeeds } from '@/services/generate';
import { dimsFor, aspectOf, NATIVE_MP } from '@/store/create';

const ev = (key: string, m: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; code: string }> = {}) => ({ key, code: m.code ?? '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...m });

describe('matches', () => {
  it('needs the exact modifiers', () => {
    expect(matches(ev('Enter', { ctrlKey: true }), 'mod+enter', false)).toBe(true);
    expect(matches(ev('Enter', { ctrlKey: true, shiftKey: true }), 'mod+enter', false)).toBe(false);
    expect(matches(ev('Enter', { ctrlKey: true, shiftKey: true }), 'mod+shift+enter', false)).toBe(true);
    expect(matches(ev('Enter'), 'mod+enter', false)).toBe(false);
  });
  it('mod is Cmd on Mac', () => {
    expect(matches(ev('Enter', { metaKey: true }), 'mod+enter', true)).toBe(true);
    expect(matches(ev('Enter', { ctrlKey: true }), 'mod+enter', true)).toBe(false);
  });
  it('symbols ignore Shift, letters do not', () => {
    expect(matches(ev('?', { shiftKey: true }), '?', false)).toBe(true);
    expect(matches(ev('S', { shiftKey: true }), 's', false)).toBe(false);
    expect(matches(ev('S', { shiftKey: true }), 'shift+s', false)).toBe(true);
    expect(matches(ev(' ', { code: 'Space' }), 'space', false)).toBe(true);
  });
  it('pretty prints', () => {
    expect(prettyKeys('mod+shift+enter', false)).toEqual(['Ctrl', 'Shift', '↵']);
  });
});

describe('batchSeeds', () => {
  it('fixed seed counts up, random keeps the first', () => {
    expect(batchSeeds(10, 3, false)).toEqual([10, 11, 12]);
    const r = batchSeeds(10, 3, true);
    expect(r[0]).toBe(10);
    expect(r).toHaveLength(3);
  });
});

describe('dimsFor', () => {
  it('native budget at 16:9 is H3 1344x768, sides on 32', () => {
    expect(dimsFor(16, 9, NATIVE_MP)).toEqual({ width: 1344, height: 768 });
    for (const mp of [0.24, 0.5, 1.5, 2.7, 4]) {
      const d = dimsFor(9, 16, mp);
      expect(d.width % 32).toBe(0);
      expect(d.height % 32).toBe(0);
      expect(Math.abs((d.width * d.height) / 1048576 - mp) / mp).toBeLessThan(0.08);
    }
  });
  it('keeps an odd photo aspect and recognises presets', () => {
    const d = dimsFor(3000, 2000, 1);
    expect(aspectOf(d.width, d.height)).toBe('3:2');
    expect(aspectOf(1344, 768)).toBe('16:9');
    expect(aspectOf(1000, 513)).toBeNull();
  });
});

describe('repairModels', () => {
  it('replaces a deleted model with the default, keeps existing picks', async () => {
    const { useCreate, repairModels } = await import('@/store/create');
    const { DEFAULTS } = await import('@/lib/graph');
    const info = {
      UNETLoader: { input: { required: { unet_name: [[DEFAULTS.model, 'h3\other.safetensors']] } } },
      CLIPLoader: { input: { required: { clip_name: [[DEFAULTS.textEncoder]] } } },
      VAELoader: { input: { required: { vae_name: [['my_vae.safetensors', DEFAULTS.videoVae, DEFAULTS.audioVae]] } } },
    } as never;
    useCreate.getState().set({ model: 'h3\deleted.safetensors', videoVae: 'my_vae.safetensors' });
    repairModels(info);
    expect(useCreate.getState().model).toBe(DEFAULTS.model);
    expect(useCreate.getState().videoVae).toBe('my_vae.safetensors');
  });
});
