import { describe, expect, it } from 'vitest';
import { buildVideoPrompt, DEFAULTS, framesFor, modeOf, SPEEDS } from './graph';
import type { VideoParams } from '@/types/video';

const base: VideoParams = { prompt: 'a fox', width: 1344, height: 768, seconds: 5, seed: 1, speed: 'taomate3', ...DEFAULTS, model: 'h3\some_base_int8.safetensors', loras: [], sparse: false, interpolate: false };

// every link must point at a node that exists
function linksOk(g: ReturnType<typeof buildVideoPrompt>) {
  for (const node of Object.values(g))
    for (const v of Object.values(node.inputs)) if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'number') expect(g[v[0]], `${node.class_type} -> ${v[0]}`).toBeDefined();
}

describe('framesFor', () => {
  it('snaps up to the 17k+5 grid', () => {
    expect(framesFor(5)).toBe(124);
    expect(framesFor(8)).toBe(192);
    expect(framesFor(15)).toBe(362);
    for (let s = 1; s <= 15; s++) expect((framesFor(s) - 5) % 17).toBe(0);
  });
});

describe('buildVideoPrompt', () => {
  it('text to video: no frame loaders, 3-step sigmas, 24 fps', () => {
    const g = buildVideoPrompt(base);
    linksOk(g);
    expect(modeOf(base)).toBe('t2v');
    expect(g.first).toBeUndefined();
    expect(g.sigmas.class_type).toBe('ManualSigmas');
    expect(g.cond.inputs.length).toBe(124);
    expect(g.video.inputs.fps).toBe(24);
  });

  it('first + last frame, 8-step, LoRAs, sparse, RIFE', () => {
    const p: VideoParams = { ...base, speed: 'lightx2v8', firstFrame: 'video_studio/a.png', lastFrame: 'video_studio/b.png', loras: [{ name: 'H3\\x.safetensors', strength: 0.8 }, { name: '', strength: 1 }], sparse: true, interpolate: true };
    const g = buildVideoPrompt(p);
    linksOk(g);
    expect(modeOf(p)).toBe('fl2v');
    expect(g.cond.inputs.first_frame).toEqual(['first', 0]);
    expect(g.cond.inputs.last_frame).toEqual(['last', 0]);
    expect(g.sigmas.inputs.steps).toBe(8);
    expect(g.lora_1).toBeUndefined();
    expect(g.sparse.inputs.model).toEqual(['lora_0', 0]);
    expect(g.shift.inputs.model).toEqual(['sparse', 0]);
    expect(g.video.inputs.images).toEqual(['rife', 0]);
    expect(g.video.inputs.fps).toBe(48);
  });

  it('speed presets: lightx2v 4-step shift 6, no LoRA uses the steps setting at shift 12', () => {
    const four = buildVideoPrompt({ ...base, speed: 'lightx2v4' });
    expect(four.sigmas.inputs.steps).toBe(4);
    expect(four.shift.inputs.shift_video).toBe(6);
    const none = buildVideoPrompt({ ...base, speed: 'none', steps: 24 });
    linksOk(none);
    expect(none.speed_lora).toBeUndefined();
    expect(none.shift.inputs.model).toEqual(['unet', 0]);
    expect(none.sigmas.inputs.steps).toBe(24);
    expect(none.shift.inputs.shift_video).toBe(12);
    expect(none.guider.class_type).toBe('BasicGuider');
    expect(buildVideoPrompt({ ...base, speed: 'none' }).sigmas.inputs.steps).toBe(30);
    for (const v of Object.values(SPEEDS)) if (v.lora) expect(v.lora).toMatch(/^H3\\[\w.-]+\.safetensors$/);
  });

  it('last frame only', () => {
    expect(modeOf({ lastFrame: 'x.png' })).toBe('l2v');
  });

  it('turbo models ignore the speed LoRA: 8 steps, shift 12, no LoRA', () => {
    const g = buildVideoPrompt({ ...base, model: DEFAULTS.model, speed: 'taomate3' });
    linksOk(g);
    expect(g.speed_lora).toBeUndefined();
    expect(g.sigmas.class_type).toBe('BasicScheduler');
    expect(g.sigmas.inputs.steps).toBe(8);
    expect(g.shift.inputs.shift_video).toBe(12);
  });
});
