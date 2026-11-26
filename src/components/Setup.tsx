import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ChevronDown, Dices, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { useCreate, ASPECTS, NATIVE_MP, aspectOf, dimsFor, randomSeed } from '@/store/create';
import { useRuntime } from '@/services/jobs';
import { comboOptions, comfy } from '@/services/comfyClient';
import { uploadFrame } from '@/services/library';
import { BASE_STEPS, framesFor, isTurboModel, modeOf, SPEEDS } from '@/lib/graph';
import { SHORTCUTS, prettyKeys, type ShortcutId } from '@/lib/shortcuts';
import type { Speed } from '@/types/video';
import { cn } from '@/lib/cn';
import { Button, IconButton, Input, Kbd, Label, Slider, Toggle, fieldCls } from './ui';

const inputUrl = (name: string) => {
  const i = name.lastIndexOf('/');
  return comfy.viewUrl({ filename: name.slice(i + 1), subfolder: i < 0 ? '' : name.slice(0, i), type: 'input' });
};

const hint = (id: ShortcutId) => <Kbd keys={prettyKeys(SHORTCUTS[id].keys)} />;

function Section({ title, right, children, defaultOpen = true }: { title: string; right?: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="group border-b border-line">
      <summary className="flex h-11 cursor-pointer list-none items-center gap-2 px-4 select-none [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-3.5 text-mute transition-transform group-[:not([open])]:-rotate-90" />
        <span className="text-[11px] font-semibold tracking-[0.12em] text-soft uppercase">{title}</span>
        <span className="ml-auto flex items-center gap-2">{right}</span>
      </summary>
      <div className="space-y-4 px-4 pb-4">{children}</div>
    </details>
  );
}

/** Left column: frames, shot settings, models. */
export function Setup() {
  const s = useCreate();
  const mode = modeOf(s);
  return (
    <div>
      <Section title="Frames" right={<span className="font-mono text-[10.5px] text-accent">{mode.toUpperCase()}</span>}>
        <div className="grid grid-cols-2 gap-2.5">
          <FrameSlot label="First" value={s.firstFrame} onChange={(v, dims) => s.set({ firstFrame: v, parentId: undefined, ...(dims ? dimsFor(dims[0], dims[1], s.megapixels) : {}) })} />
          <FrameSlot label="Last" value={s.lastFrame} onChange={(v) => s.set({ lastFrame: v })} />
        </div>
        <p className="text-[11px] leading-relaxed text-mute">Empty = text to video. The first frame is stretched to the canvas, so the size snaps to its aspect.</p>
      </Section>
      <Section title="Shot">
        <div>
          <Label hint={`${s.width}×${s.height}`} right={hint('size')}>
            Aspect
          </Label>
          <div role="radiogroup" aria-label="Aspect ratio" className="grid grid-cols-4 gap-1.5">
            {ASPECTS.map((a) => {
              const on = aspectOf(s.width, s.height) === a.label;
              return (
                <button
                  key={a.label}
                  role="radio"
                  aria-checked={on}
                  onClick={() => s.set(dimsFor(a.w, a.h, s.megapixels))}
                  className={cn('flex h-12 flex-col items-center justify-center gap-1 rounded-lg border text-[10.5px]', on ? 'border-accent/70 bg-accent-soft text-accent' : 'border-line text-soft hover:border-line-strong')}
                >
                  <span className="rounded-[2px] border border-current" style={{ width: (a.w / Math.max(a.w, a.h)) * 18, height: (a.h / Math.max(a.w, a.h)) * 18 }} />
                  {a.label}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <Slider
            label="Megapixels"
            value={s.megapixels}
            min={0.24}
            max={4}
            step={0.02}
            // rescale the current shape, so a first frame's exact aspect survives
            onChange={(v) => s.set({ megapixels: v, ...dimsFor(s.width, s.height, v) })}
            format={(v) => `${v.toFixed(2)} MP · ${s.width}×${s.height}`}
            hint="Pixel budget; the aspect chips and a dropped first frame keep it"
          />
          <div className="mt-1 flex items-center gap-2 text-[10.5px]">
            <button onClick={() => s.set({ megapixels: NATIVE_MP, ...dimsFor(s.width, s.height, NATIVE_MP) })} className="text-mute underline-offset-2 hover:text-soft hover:underline">
              Native 0.98
            </button>
            <button onClick={() => s.set({ megapixels: 0.5, ...dimsFor(s.width, s.height, 0.5) })} className="text-mute underline-offset-2 hover:text-soft hover:underline">
              Fast 0.5
            </button>
            {s.megapixels > NATIVE_MP + 0.05 && <span className="ml-auto text-warn">Above native: slower, more VRAM</span>}
          </div>
        </div>
        <div>
          <Label right={<span className="flex gap-1">{hint('shorter')}{hint('longer')}</span>}>Length</Label>
          <Slider label="" value={s.seconds} min={2} max={15} onChange={(v) => s.set({ seconds: v })} format={(v) => `${v} s · ${framesFor(v)} fr`} hint="Trained range is about 5-15 s" />
        </div>
        <div>
          <Label hint={mode === 'fl2v' ? 'lightx2v is made for first + last' : undefined}>Speed</Label>
          <SpeedPicker />
        </div>
        <div>
          <Label right={hint('seed')}>Seed</Label>
          <div className="flex items-center gap-2">
            <Input type="number" value={s.seed} onChange={(e) => s.set({ seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className="min-w-0 flex-1 font-mono" />
            <IconButton label="New seed" onClick={() => s.set({ seed: randomSeed() })}>
              <Dices className="size-4" />
            </IconButton>
          </div>
          <div className="mt-2">
            <Toggle checked={s.randomizeSeed} onChange={(v) => s.set({ randomizeSeed: v })} label="New seed each take" />
          </div>
        </div>
      </Section>
      <Models />
    </div>
  );
}

function SpeedPicker() {
  const s = useCreate();
  const info = useRuntime((r) => r.objectInfo);
  const loras = useMemo(() => new Set(comboOptions(info, 'LoraLoaderModelOnly', 'lora_name')), [info]);
  const cur = SPEEDS[s.speed];
  if (isTurboModel(s.model)) return <div className="text-[11px] text-mute">This model has turbo built in: no speed LoRA, 8 steps, shift 12.</div>;
  return (
    <>
      <div role="radiogroup" aria-label="Speed LoRA" className="grid grid-cols-2 gap-1.5">
        {(Object.entries(SPEEDS) as [Speed, (typeof SPEEDS)[Speed]][]).map(([k, v]) => {
          const missing = !!v.lora && !!info && !loras.has(v.lora);
          return (
            <button
              key={k}
              role="radio"
              aria-checked={s.speed === k}
              onClick={() => s.set({ speed: k })}
              title={v.lora ? `${v.lora} · shift ${v.shift}${missing ? ' · file not found' : ''}` : 'Base model only, more steps'}
              className={cn('flex h-11 flex-col items-start justify-center rounded-lg border px-2.5 text-left', k === 'none' && 'col-span-2', s.speed === k ? 'border-accent/70 bg-accent-soft text-accent' : 'border-line text-soft hover:border-line-strong')}
            >
              <span className="text-[12px] font-medium">{v.label.replace(/ v[\d.]+$/, '')}</span>
              <span className={cn('font-mono text-[9.5px]', missing ? 'text-danger' : 'text-mute')}>{missing ? 'file missing' : `${v.steps ?? (v.sigmas ? 3 : (s.steps ?? BASE_STEPS))} steps · shift ${v.shift}`}</span>
            </button>
          );
        })}
      </div>
      {!cur.lora && (
        <div className="mt-3">
          <Slider label="Steps" value={s.steps ?? BASE_STEPS} min={8} max={60} onChange={(v) => s.set({ steps: v })} hint="Sampling steps without a speed LoRA; time grows about linearly" />
        </div>
      )}
    </>
  );
}

function FrameSlot({ label, value, onChange }: { label: string; value?: string; onChange: (v: string | undefined, dims?: [number, number]) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const take = async (file?: File | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    setBusy(true);
    try {
      const bmp = await createImageBitmap(file);
      const name = await uploadFrame(file, `frame_${Date.now()}.${file.type.split('/')[1] || 'png'}`);
      onChange(name, [bmp.width, bmp.height]);
    } finally {
      setBusy(false);
    }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void take(e.dataTransfer.files[0]);
  };
  return (
    <div
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      onPaste={(e) => void take(e.clipboardData.files[0])}
      tabIndex={0}
      aria-label={`${label} frame`}
      className={cn('group relative aspect-video overflow-hidden rounded-lg border bg-bg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50', over ? 'border-accent' : value ? 'border-line-strong' : 'border-dashed border-line-strong')}
    >
      {value ? (
        <>
          <img src={inputUrl(value)} alt={`${label} frame`} className="size-full object-cover" />
          <button aria-label={`Remove ${label.toLowerCase()} frame`} onClick={() => onChange(undefined)} className="absolute top-1 right-1 rounded-md bg-black/70 p-1 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100">
            <X className="size-3.5" />
          </button>
        </>
      ) : (
        <button onClick={() => fileRef.current?.click()} className="flex size-full flex-col items-center justify-center gap-1 text-[11px] text-mute hover:text-soft" disabled={busy}>
          <ImagePlus className="size-4" />
          {busy ? 'Uploading…' : 'Drop / paste'}
        </button>
      )}
      <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/70 px-1 font-mono text-[9.5px] tracking-wider text-white/80 uppercase">{label}</span>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void take(e.target.files?.[0])} />
    </div>
  );
}

function Models() {
  const s = useCreate();
  const info = useRuntime((r) => r.objectInfo);
  const opts = useMemo(
    () => ({
      unet: comboOptions(info, 'UNETLoader', 'unet_name').filter((x) => /h3/i.test(x) && !/image/i.test(x)),
      clip: comboOptions(info, 'CLIPLoader', 'clip_name').filter((x) => /minimax|h3/i.test(x)),
      vae: comboOptions(info, 'VAELoader', 'vae_name').filter((x) => /h3/i.test(x)),
      lora: comboOptions(info, 'LoraLoaderModelOnly', 'lora_name').filter((x) => /h3/i.test(x)),
    }),
    [info],
  );
  const sel = (label: string, value: string, list: string[], on: (v: string) => void) => (
    <select aria-label={label} className={cn(fieldCls, 'h-8.5 py-0 text-xs')} value={value} onChange={(e) => on(e.target.value)}>
      {!list.includes(value) && <option value={value}>{value} (missing)</option>}
      {list.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
  return (
    <Section title="Models & LoRAs" defaultOpen={false} right={s.loras.length ? <span className="font-mono text-[10.5px] text-mute">{s.loras.length} LoRA</span> : undefined}>
      <div>
        <Label>H3 model</Label>
        {sel('H3 model', s.model, opts.unet, (v) => s.set({ model: v }))}
      </div>
      <div>
        <Label>Text encoder</Label>
        {sel('Text encoder', s.textEncoder, opts.clip, (v) => s.set({ textEncoder: v }))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label>Video VAE</Label>
          {sel('Video VAE', s.videoVae, opts.vae, (v) => s.set({ videoVae: v }))}
        </div>
        <div>
          <Label>Audio VAE</Label>
          {sel('Audio VAE', s.audioVae, opts.vae, (v) => s.set({ audioVae: v }))}
        </div>
      </div>
      <div>
        <Label
          right={
            <Button size="sm" variant="ghost" onClick={() => s.set({ loras: [...s.loras, { name: opts.lora[0] ?? '', strength: 1 }] })}>
              <Plus className="size-3.5" /> Add
            </Button>
          }
        >
          LoRAs
        </Label>
        {s.loras.length === 0 && <div className="text-[11px] text-mute">None. The speed LoRA is added on its own.</div>}
        <div className="space-y-2">
          {s.loras.map((l, i) => {
            const upd = (p: Partial<typeof l>) => s.set({ loras: s.loras.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            return (
              <div key={i} className="rounded-lg border border-line p-2">
                <div className="flex items-center gap-1.5">
                  <div className="min-w-0 flex-1">{sel(`LoRA ${i + 1}`, l.name, opts.lora, (v) => upd({ name: v }))}</div>
                  <IconButton label="Remove LoRA" onClick={() => s.set({ loras: s.loras.filter((_, j) => j !== i) })}>
                    <Trash2 className="size-4" />
                  </IconButton>
                </div>
                <div className="mt-1.5">
                  <Slider label="Strength" value={l.strength} min={0} max={2} step={0.05} onChange={(v) => upd({ strength: v })} format={(v) => v.toFixed(2)} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        <Toggle checked={s.sparse} onChange={(v) => s.set({ sparse: v })} label="Sparse attention (faster at 768p)" />
        <Toggle checked={s.interpolate} onChange={(v) => s.set({ interpolate: v })} label="RIFE ×2 → 48 fps" />
      </div>
    </Section>
  );
}
