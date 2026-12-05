import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { USED_NODE_CLASSES } from './comfyClient';

const files = (d: string): string[] =>
  readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [join(d, f)] : []));

describe('USED_NODE_CLASSES', () => {
  it('lists every node class the UI reads from object_info', () => {
    const src = files(join(__dirname, '..')).map((f) => readFileSync(f, 'utf8')).join('\n');
    const read = new Set([...src.matchAll(/comboOptions\(info, '(\w+)'|info\.([A-Z]\w+)/g)].map((m) => m[1] ?? m[2]));
    expect([...read].filter((c) => !USED_NODE_CLASSES.includes(c))).toEqual([]);
  });
});
