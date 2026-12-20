import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Check, ChevronDown, Dices, Film, ImagePlus, Mic, Plus, Trash2, Users, X } from 'lucide-react';
import { useCreate, ASPECTS, NATIVE_MP, aspectOf, dimsFor, randomSeed } from '@/store/create';
import { useRuntime } from '@/services/jobs';
import { comboOptions, comfy } from '@/services/comfyClient';
import { uploadFrame } from '@/services/library';
import { BASE_STEPS, DEFAULTS, framesFor, isPiH3Model, isTurboModel, modeOf, PI_H3_2STEP_MODEL, SPEEDS } from '@/lib/graph';
import { ENHANCE_PRESETS, matchesEnhancePreset } from '@/lib/enhancePresets';
import type { RefImageSize, Speed } from '@/types/video';
import { cn } from '@/lib/cn';
import { Button, IconButton, Input, Label, Slider, Toggle, fieldCls } from './ui';

const inputUrl = (name: string) => {
  const i = name.lastIndexOf('/');
  return comfy.viewUrl({ filename: name.slice(i + 1), subfolder: i < 0 ? '' : name.slice(0, i), type: 'input' });
};

function Section({ title, right, children, defaultOpen = true }: { title: string; right?: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="group border-b border-line">
      <summary className="flex h-10 cursor-pointer list-none items-center gap-2 px-4 select-none [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-3.5 text-mute transition-transform group-[:not([open])]:-rotate-90" />
        <span className="text-[11px] font-semibold tracking-[0.1em] text-soft uppercase">{title}</span>
        <span className="ml-auto flex items-center gap-2">{right}</span>
      </summary>
      <div className="space-y-3.5 px-4 pb-4">{children}</div>
    </details>
  );
}

/** Left column: keyframes/references, shot settings, post-processing, advanced models. */
export function Setup() {
  const s = useCreate();
  const mode = modeOf(s);
  const refImages = s.refImages ?? [];
  const refVideos = s.refVideos ?? [];
  const hasRefs = refImages.length > 0 || refVideos.length > 0;
  const [inputTab, setInputTab] = useState<'frames' | 'refs'>(hasRefs ? 'refs' : 'frames');
  const activeTab = hasRefs ? 'refs' : inputTab;

  return (
    <div>
      <Section title="Inputs" right={<span className="font-mono text-[10.5px] text-accent">{mode.toUpperCase()}</span>}>
        <div role="tablist" aria-label="Input mode" className="grid grid-cols-2 rounded-lg border border-line bg-bg p-0.5">
          <button
            role="tab"
            aria-selected={activeTab === 'frames'}
            onClick={() => {
              setInputTab('frames');
              if (hasRefs) s.set({ refImages: [], refVideos: [] });
            }}
            className={cn(
              'flex h-7.5 items-center justify-center gap-1.5 rounded-md text-[11.5px] font-medium transition-colors',
              activeTab === 'frames' ? 'bg-raised text-text' : 'text-mute hover:text-soft',
            )}
          >
            <ImagePlus className="size-3.5" /> Keyframes
          </button>
          <button
            role="tab"
            aria-selected={activeTab === 'refs'}
            onClick={() => setInputTab('refs')}
            className={cn(
              'flex h-7.5 items-center justify-center gap-1.5 rounded-md text-[11.5px] font-medium transition-colors',
              activeTab === 'refs' ? 'bg-accent-soft text-accent' : 'text-mute hover:text-soft',
            )}
          >
            <Users className="size-3.5" /> References
            {hasRefs && <span className="rounded bg-accent/20 px-1 font-mono text-[9.5px]">{refImages.length + refVideos.length}</span>}
          </button>
        </div>

        {activeTab === 'frames' ? (
          <div className="grid grid-cols-2 gap-2">
            <FrameSlot label="First" value={s.firstFrame} onChange={(v, dims) => s.set({ firstFrame: v, parentId: undefined, ...(dims ? dimsFor(dims[0], dims[1], s.megapixels) : {}) })} />
            <FrameSlot label="Last" value={s.lastFrame} onChange={(v) => s.set({ lastFrame: v })} />
          </div>
        ) : (
          <ReferencesPanel />
        )}
        <AvatarAudioSlot />
      </Section>

      <Section
        title="Shot"
        right={
          <span className="font-mono text-[10.5px] text-mute">
            {s.width}×{s.height} · {s.seconds}s
          </span>
        }
      >
        <div>
          <Label>Aspect</Label>
          <div role="radiogroup" aria-label="Aspect ratio" className="grid grid-cols-4 gap-1.5">
            {ASPECTS.map((a) => {
              const on = aspectOf(s.width, s.height) === a.label;
              return (
                <button
                  key={a.label}
                  role="radio"
                  aria-checked={on}
                  onClick={() => s.set(dimsFor(a.w, a.h, s.megapixels))}
                  className={cn(
                    'flex h-9 flex-col items-center justify-center gap-0.5 rounded-lg border text-[10.5px] transition-colors',
                    on ? 'border-accent/70 bg-accent-soft text-accent' : 'border-line text-soft hover:border-line-strong',
                  )}
                >
                  <span className="rounded-[2px] border border-current" style={{ width: (a.w / Math.max(a.w, a.h)) * 13, height: (a.h / Math.max(a.w, a.h)) * 13 }} />
                  {a.label}
                </button>
              );
            })}
          </div>
        </div>

        <Slider label="Length" value={s.seconds} min={2} max={15} onChange={(v) => s.set({ seconds: v })} format={(v) => `${v}s · ${framesFor(v)}f`} hint="Trained range is about 5-15 s" />

        <div>
          <Label hint={mode === 'fl2v' ? 'lightx2v for first + last' : undefined}>Speed</Label>
          <SpeedPicker />
        </div>

        <details className="group/sub rounded-lg border border-line bg-bg/60">
          <summary className="flex h-8.5 cursor-pointer list-none items-center gap-2 px-2.5 text-[11px] text-soft select-none [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-3 text-mute transition-transform group-[:not([open])]/sub:-rotate-90" />
            <span>Resolution &amp; Seed</span>
            <span className="ml-auto font-mono text-[10px] text-mute">
              {s.megapixels.toFixed(2)} MP · {s.randomizeSeed ? 'random' : s.seed}
            </span>
          </summary>
          <div className="space-y-3 border-t border-line px-2.5 py-2.5">
            <div>
              <Slider
                label="Megapixels"
                value={s.megapixels}
                min={0.24}
                max={4}
                step={0.02}
                onChange={(v) => s.set({ megapixels: v, ...dimsFor(s.width, s.height, v) })}
                format={(v) => `${v.toFixed(2)} MP · ${s.width}×${s.height}`}
                hint="Pixel budget; aspect chips and first frame keep it"
              />
              <div className="mt-1 flex items-center gap-2.5 text-[10.5px]">
                <button type="button" onClick={() => s.set({ megapixels: NATIVE_MP, ...dimsFor(s.width, s.height, NATIVE_MP) })} className="text-mute underline-offset-2 hover:text-soft hover:underline">
                  Native 0.98
                </button>
                <button type="button" onClick={() => s.set({ megapixels: 0.5, ...dimsFor(s.width, s.height, 0.5) })} className="text-mute underline-offset-2 hover:text-soft hover:underline">
                  Fast 0.5
                </button>
                {s.megapixels > NATIVE_MP + 0.05 && <span className="ml-auto text-warn">High VRAM</span>}
              </div>
            </div>
            <div>
              <Label>Seed</Label>
              <div className="flex items-center gap-1.5">
                <Input type="number" value={s.seed} onChange={(e) => s.set({ seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className="h-8 min-w-0 flex-1 font-mono text-xs" />
                <IconButton label="New seed" onClick={() => s.set({ seed: randomSeed() })}>
                  <Dices className="size-4" />
                </IconButton>
              </div>
              <div className="mt-2">
                <Toggle checked={s.randomizeSeed} onChange={(v) => s.set({ randomizeSeed: v })} label="New seed each take" />
              </div>
            </div>
          </div>
        </details>
      </Section>

      <EnhanceSection />
      <RefModsSection />
      <AdvancedModels />
    </div>
  );
}

function SpeedPicker() {
  const s = useCreate();
  const info = useRuntime((r) => r.objectInfo);
  const loras = useMemo(() => new Set(comboOptions(info, 'LoraLoaderModelOnly', 'lora_name')), [info]);
  const cur = SPEEDS[s.speed];
  if (isPiH3Model(s.model)) return <div className="text-[11px] text-mute">pi-H3 2-step (DWD): 2 steps, shift 12, skips video VAE decode.</div>;
  if (isTurboModel(s.model)) return <div className="text-[11px] text-mute">Turbo built in: 8 steps, shift 12, no speed LoRA.</div>;
  return (
    <>
      <div role="radiogroup" aria-label="Speed LoRA" className="grid grid-cols-2 gap-1.5">
        {(Object.entries(SPEEDS) as [Speed, (typeof SPEEDS)[Speed]][]).map(([k, v]) => {
          const adapterFile = v.pih3Adapter ?? v.lora;
          const missing = !!adapterFile && !!info && !loras.has(adapterFile);
          return (
            <button
              key={k}
              role="radio"
              aria-checked={s.speed === k}
              onClick={() => s.set({ speed: k })}
              title={adapterFile ? `${adapterFile} · shift ${v.shift}${missing ? ' · file not found' : ''}` : 'Base model only, more steps'}
              className={cn(
                'flex h-9.5 flex-col items-start justify-center rounded-lg border px-2.5 text-left transition-colors',
                k === 'none' && 'col-span-2',
                s.speed === k ? 'border-accent/70 bg-accent-soft text-accent' : 'border-line text-soft hover:border-line-strong',
              )}
            >
              <span className="text-[11.5px] leading-tight font-medium">{v.label.replace(/ v[\d.]+$/, '')}</span>
              <span className={cn('font-mono text-[9.5px] leading-tight', missing ? 'text-danger' : 'text-mute')}>
                {missing ? 'file missing' : `${v.steps ?? (v.sigmas ? 3 : (s.steps ?? BASE_STEPS))} steps · shift ${v.shift}`}
              </span>
            </button>
          );
        })}
      </div>
      {!cur.lora && !cur.pih3Adapter && (
        <div className="mt-2.5">
          <Slider label="Steps" value={s.steps ?? BASE_STEPS} min={8} max={60} onChange={(v) => s.set({ steps: v })} hint="Sampling steps without a speed LoRA" />
        </div>
      )}
    </>
  );
}

function AvatarAudioSlot() {
  const s = useCreate();
  const audioRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (file?: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      const ext = file.name.split('.').pop() || 'mp3';
      const uploaded = await uploadFrame(file, `avatar_audio_${Date.now()}.${ext}`);
      s.set({ avatarAudio: uploaded });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {s.avatarAudio ? (
        <div className="flex items-center gap-2 rounded-lg border border-accent/50 bg-accent-soft/40 px-2.5 py-1.5 text-[11.5px]">
          <Mic className="size-3.5 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text" title={s.avatarAudio}>
            {s.avatarAudio.split('/').pop()}
          </span>
          <button aria-label="Remove avatar audio" onClick={() => s.set({ avatarAudio: undefined })} className="text-mute hover:text-danger">
            <X className="size-3.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => audioRef.current?.click()}
          disabled={busy}
          title="Optional voice or song track for lip-sync lock (MP3, WAV, MP4)"
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong/80 bg-bg/60 text-[11px] text-mute transition-colors hover:border-accent/60 hover:text-soft"
        >
          <Mic className="size-3.5" />
          {busy ? 'Uploading audio…' : 'Add avatar audio (optional)'}
        </button>
      )}
      <input ref={audioRef} type="file" accept="audio/*,video/mp4" hidden onChange={(e) => void pick(e.target.files?.[0])} />
    </div>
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
      title={label === 'First' ? 'First frame (empty = text to video; canvas snaps to its aspect)' : 'Optional last frame for first-to-last transitions'}
      className={cn(
        'group relative aspect-video overflow-hidden rounded-lg border bg-bg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
        over ? 'border-accent' : value ? 'border-line-strong' : 'border-dashed border-line-strong',
      )}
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

function ReferencesPanel() {
  const s = useCreate();
  const refImages = s.refImages ?? [];
  const refVideos = s.refVideos ?? [];
  const refSize: RefImageSize = s.refImageSize ?? 'max';
  const imgInput = useRef<HTMLInputElement>(null);
  const vidInput = useRef<HTMLInputElement>(null);
  const [busyImg, setBusyImg] = useState(false);
  const [busyVid, setBusyVid] = useState(false);
  const [over, setOver] = useState(false);

  const addImages = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, Math.max(0, 9 - refImages.length));
    if (!list.length) return;
    setBusyImg(true);
    try {
      const uploaded: string[] = [];
      for (const file of list) {
        const ext = file.type.split('/')[1] || 'png';
        uploaded.push(await uploadFrame(file, `ref_${Date.now()}_${uploaded.length}.${ext}`));
      }
      s.set({ refImages: [...refImages, ...uploaded] });
    } finally {
      setBusyImg(false);
    }
  };

  const addVideos = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('video/')).slice(0, Math.max(0, 3 - refVideos.length));
    if (!list.length) return;
    setBusyVid(true);
    try {
      const uploaded: string[] = [];
      for (const file of list) {
        const ext = file.name.split('.').pop() || 'mp4';
        uploaded.push(await uploadFrame(file, `refvid_${Date.now()}_${uploaded.length}.${ext}`));
      }
      s.set({ refVideos: [...refVideos, ...uploaded] });
    } finally {
      setBusyVid(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = Array.from(e.dataTransfer.files);
    void addImages(files);
    void addVideos(files);
  };

  return (
    <div
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      onPaste={(e) => void addImages(e.clipboardData.files)}
      className="space-y-3"
    >
      {isPiH3Model(s.model) && <PiH3RefWarning />}
      <div>
        <Label
          hint={`${refImages.length}/9`}
          right={
            refImages.length > 0 && (
              <button onClick={() => s.set({ refImages: [] })} className="text-[10.5px] text-mute hover:text-danger">
                Clear
              </button>
            )
          }
        >
          Images
        </Label>
        <div className="grid grid-cols-3 gap-1.5">
          {refImages.map((img, i) => (
            <div key={`${img}-${i}`} className="group relative aspect-square overflow-hidden rounded-lg border border-line-strong bg-bg">
              <img src={inputUrl(img)} alt={`Picture ${i + 1}`} className="size-full object-cover" />
              <button
                aria-label={`Remove Picture ${i + 1}`}
                onClick={() => s.set({ refImages: refImages.filter((_, j) => j !== i) })}
                className="absolute top-1 right-1 rounded-md bg-black/75 p-0.5 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100"
              >
                <X className="size-3" />
              </button>
              <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/75 px-1 font-mono text-[9px] text-white/90">&lt;Picture {i + 1}&gt;</span>
            </div>
          ))}
          {refImages.length < 9 && (
            <button
              onClick={() => imgInput.current?.click()}
              disabled={busyImg}
              className={cn(
                'flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-dashed bg-bg text-[10.5px] text-mute hover:border-accent/60 hover:text-soft',
                over ? 'border-accent' : 'border-line-strong',
              )}
            >
              <ImagePlus className="size-4" />
              {busyImg ? 'Uploading…' : 'Add'}
            </button>
          )}
        </div>
        <input ref={imgInput} type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && void addImages(e.target.files)} />
      </div>

      <div>
        <Label
          hint={`${refVideos.length}/3`}
          right={
            refVideos.length < 3 && (
              <Button size="sm" variant="ghost" busy={busyVid} onClick={() => vidInput.current?.click()}>
                <Film className="size-3" /> Add video
              </Button>
            )
          }
        >
          Videos
        </Label>
        {refVideos.length > 0 && (
          <div className="space-y-1.5">
            {refVideos.map((vid, i) => (
              <div key={`${vid}-${i}`} className="flex items-center gap-2 rounded-lg border border-line bg-bg px-2 py-1.5">
                <Film className="size-3.5 shrink-0 text-accent" />
                <span className="font-mono text-[10px] text-accent">&lt;Video {i + 1}&gt;</span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-soft">{vid.split('/').pop()}</span>
                <button aria-label={`Remove Video ${i + 1}`} onClick={() => s.set({ refVideos: refVideos.filter((_, j) => j !== i) })} className="text-mute hover:text-danger">
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <input ref={vidInput} type="file" accept="video/*" multiple hidden onChange={(e) => e.target.files && void addVideos(e.target.files)} />
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-soft">Ref resolution</span>
        <div role="radiogroup" aria-label="Reference image size" className="inline-flex rounded-lg border border-line bg-bg p-0.5">
          {([
            ['max', 'Max (2048px)'],
            ['match', 'Match'],
          ] as const).map(([val, label]) => (
            <button
              key={val}
              role="radio"
              aria-checked={refSize === val}
              onClick={() => s.set({ refImageSize: val })}
              className={cn(
                'h-6 rounded-md px-2 text-[10.5px] font-medium transition-colors',
                refSize === val ? 'bg-accent-soft text-accent' : 'text-mute hover:text-soft',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function PiH3RefWarning() {
  const s = useCreate();
  return (
    <div className="flex items-start justify-between gap-2 rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-2 text-[11px] leading-snug text-warn">
      <span>
        <strong>pi-H3 2-step</strong> is FL2VA-only (no Ref2VA likeness).
      </span>
      <button
        type="button"
        onClick={() => s.set({ model: DEFAULTS.model })}
        className="shrink-0 rounded-md border border-warn/50 bg-warn/15 px-2 py-0.5 font-mono text-[10px] font-medium text-warn hover:bg-warn/25"
      >
        Use 10Eros
      </button>
    </div>
  );
}

function EnhanceSection() {
  const s = useCreate();
  const info = useRuntime((r) => r.objectInfo);
  const detectors = useMemo(() => comboOptions(info, 'H3FaceTrackCrop', 'detector'), [info]);
  const upscale = s.upscale ?? 'off';
  const dlssOn = Boolean(s.dlss5) || upscale === 'kandinsky_x2_dlss5';
  const matchedPreset = ENHANCE_PRESETS.find((p) => matchesEnhancePreset(p, s));
  const isCustom = !matchedPreset;

  const activeTags: string[] = [];
  if (upscale === 'kandinsky_x2_dlss5') activeTags.push('Kandinsky+DLSS');
  else if (upscale !== 'off') activeTags.push(upscale.replace('_x2', ' 2×'));
  else if (dlssOn) activeTags.push('DLSS 5');
  if (s.faceRefine) activeTags.push('Face');
  if (s.interpolate) activeTags.push('48fps');

  return (
    <Section
      title="Enhance & Upscale"
      defaultOpen={activeTags.length > 0}
      right={
        activeTags.length > 0 ? (
          <span className="font-mono text-[10.5px] text-accent">{activeTags.join(' · ')}</span>
        ) : (
          <span className="font-mono text-[10px] text-mute">Off</span>
        )
      }
    >
      <div className="space-y-1.5">
        {ENHANCE_PRESETS.map((p) => {
          const active = matchedPreset?.id === p.id;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={active}
              onClick={() => s.set(p.patch)}
              className={cn(
                'w-full rounded-lg border px-2.5 py-2 text-left transition-colors',
                active
                  ? 'border-accent/60 bg-accent-soft/60'
                  : 'border-line bg-bg/60 hover:border-line-strong hover:bg-raised/40',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn('truncate text-[11.5px] font-medium', active ? 'text-text' : 'text-soft')}>
                  {p.label}
                </span>
                {active && <Check className="size-3.5 shrink-0 text-accent" />}
              </div>
              <p className="mt-0.5 text-[10.5px] leading-snug text-mute">{p.advice}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {p.tags.map((tag, i) => (
                  <span
                    key={tag}
                    className={cn(
                      'rounded px-1.5 py-px font-mono text-[9.5px]',
                      p.recommended && i === p.tags.length - 1
                        ? 'bg-accent-soft text-accent'
                        : 'bg-raised text-soft',
                    )}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-bg/60 px-2.5 py-2">
        <Toggle checked={s.interpolate} onChange={(v) => s.set({ interpolate: v })} label="RIFE ×2 → 48 fps" />
        <span className="font-mono text-[9.5px] text-mute">{upscale === 'off' ? '+~8s' : '+~25s'}</span>
      </div>

      <details open={isCustom || Boolean(s.faceRefine)} className="group/sub rounded-lg border border-line bg-bg/60">
        <summary className="flex h-8.5 cursor-pointer list-none items-center gap-2 px-2.5 text-[11px] text-soft select-none [&::-webkit-details-marker]:hidden">
          <ChevronDown className="size-3 text-mute transition-transform group-[:not([open])]/sub:-rotate-90" />
          <span>Custom controls</span>
          {isCustom && <span className="ml-auto font-mono text-[10px] text-accent">Custom</span>}
        </summary>
        <div className="space-y-3 border-t border-line px-2.5 py-2.5">
          <div>
            <Label hint="2nd pass">Upscale</Label>
            <select
              aria-label="2nd-pass Upscale"
              className={cn(fieldCls, 'h-8 py-0 text-xs')}
              value={upscale}
              onChange={(e) =>
                s.set({
                  upscale: e.target.value as 'off' | 'relayvsr_x2' | 'kandinsky_x2' | 'kandinsky_x2_dlss5',
                })
              }
            >
              <option value="off">Off</option>
              <option value="relayvsr_x2">RelayVSR 2× (Fast 1-step)</option>
              <option value="kandinsky_x2">Kandinsky 6.0 VSR 2× (4K)</option>
              <option value="kandinsky_x2_dlss5">Max Quality: Kandinsky 2× + DLSS 5</option>
            </select>
          </div>
          <div className="flex flex-col gap-2.5">
            <Toggle
              checked={dlssOn}
              onChange={(v) => s.set({ dlss5: v, ...(v ? {} : upscale === 'kandinsky_x2_dlss5' ? { upscale: 'kandinsky_x2' } : {}) })}
              label="DLSS 5 Neural Pass (1× DLAA)"
            />
            <Toggle checked={Boolean(s.faceRefine)} onChange={(v) => s.set({ faceRefine: v })} label="FaceRefine Plus" />
            {s.faceRefine && (
              <div className="space-y-2.5 rounded-lg border border-line bg-panel/60 p-2.5">
                <div>
                  <Slider
                    label="Refine strength"
                    value={s.faceRefineStrength ?? 0.3}
                    min={0.1}
                    max={0.6}
                    step={0.05}
                    onChange={(v) => s.set({ faceRefineStrength: v })}
                    format={(v) => v.toFixed(2)}
                    hint="0.15 light touch-up, 0.30 default identity refine"
                  />
                  <div className="mt-1 flex gap-2.5 text-[10.5px]">
                    {([
                      [0.15, 'Light (0.15)'],
                      [0.3, 'Default (0.30)'],
                      [0.45, 'Strong (0.45)'],
                    ] as const).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => s.set({ faceRefineStrength: val })}
                        className={cn('underline-offset-2 hover:underline', Math.abs((s.faceRefineStrength ?? 0.3) - val) < 0.01 ? 'text-accent' : 'text-mute hover:text-soft')}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <Label hint="ultralytics/bbox">Face detector</Label>
                  {detectors.length > 0 ? (
                    <select
                      aria-label="Face detector"
                      className={cn(fieldCls, 'h-8 py-0 text-xs')}
                      value={s.faceRefineDetector || 'yolo26m-face.pt'}
                      onChange={(e) => s.set({ faceRefineDetector: e.target.value })}
                    >
                      {!detectors.includes(s.faceRefineDetector || 'yolo26m-face.pt') && (
                        <option value={s.faceRefineDetector || 'yolo26m-face.pt'}>{s.faceRefineDetector || 'yolo26m-face.pt'} (missing)</option>
                      )}
                      {detectors.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      aria-label="Face detector"
                      type="text"
                      className={cn(fieldCls, 'h-8 font-mono text-xs')}
                      value={s.faceRefineDetector || 'yolo26m-face.pt'}
                      onChange={(e) => s.set({ faceRefineDetector: e.target.value })}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </details>
    </Section>
  );
}

function RefModsSection() {
  const s = useCreate();
  const info = useRuntime((r) => r.objectInfo);
  const available = useMemo(
    () => comboOptions(info, 'MiniMaxH3RefModsLoader', 'mod_1').filter((x) => x && x !== '(none)'),
    [info],
  );
  const mods = s.refMods ?? [];
  const activeCount = mods.filter((m) => m.name && m.name !== '(none)' && m.strength > 0).length;
  const retention = s.refModRetention ?? 1.0;
  const installed = !info || Boolean(info.MiniMaxH3RefModsLoader && info.MiniMaxH3RefModApply);

  return (
    <Section
      title="RefMods"
      defaultOpen={activeCount > 0}
      right={
        activeCount > 0 ? (
          <span className="font-mono text-[10.5px] text-accent">{activeCount} active</span>
        ) : (
          <span className="font-mono text-[10px] text-mute">{available.length} avail</span>
        )
      }
    >
      {!installed ? (
        <div className="text-[11px] text-mute">ComfyUI-MiniMaxH3Mod nodes not detected on server.</div>
      ) : (
        <>
          {isPiH3Model(s.model) && <PiH3RefWarning />}
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-mute">Reference adapters (models/refmods/)</span>
            {mods.length < 8 && (
              <Button
                size="sm"
                variant="ghost"
                disabled={available.length === 0}
                onClick={() => s.set({ refMods: [...mods, { name: available[0] ?? '', strength: 1.0, copies: 1 }] })}
              >
                <Plus className="size-3.5" /> Add
              </Button>
            )}
          </div>
          {available.length === 0 && <div className="text-[11px] text-mute">No .safetensors RefMods found.</div>}
          <div className="space-y-2">
            {mods.map((m, i) => {
              const upd = (p: Partial<typeof m>) => s.set({ refMods: mods.map((x, j) => (j === i ? { ...x, ...p } : x)) });
              return (
                <div key={i} className="rounded-lg border border-line bg-bg p-2">
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label={`RefMod ${i + 1}`}
                      className={cn(fieldCls, 'h-8 min-w-0 flex-1 py-0 text-xs')}
                      value={m.name}
                      onChange={(e) => upd({ name: e.target.value })}
                    >
                      {!available.includes(m.name) && m.name && <option value={m.name}>{m.name} (missing)</option>}
                      {available.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                    <IconButton label="Remove RefMod" onClick={() => s.set({ refMods: mods.filter((_, j) => j !== i) })}>
                      <Trash2 className="size-4" />
                    </IconButton>
                  </div>
                  <div className="mt-2 grid grid-cols-[1fr_auto] items-center gap-2">
                    <Slider label="Strength" value={m.strength} min={0} max={1} step={0.05} onChange={(v) => upd({ strength: v })} format={(v) => v.toFixed(2)} />
                    <div className="flex flex-col items-end">
                      <span className="text-[10px] text-mute">Copies</span>
                      <div className="mt-0.5 flex items-center gap-1">
                        {[1, 2, 3].map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => upd({ copies: c })}
                            className={cn(
                              'h-6 w-6 rounded border font-mono text-[10px]',
                              (m.copies ?? 1) === c ? 'border-accent/70 bg-accent-soft text-accent' : 'border-line text-mute hover:text-soft',
                            )}
                          >
                            {c}×
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {mods.length > 0 && (
            <div>
              <Slider
                label="Master Retention"
                value={retention}
                min={0}
                max={1}
                step={0.05}
                onChange={(v) => s.set({ refModRetention: v })}
                format={(v) => v.toFixed(2)}
              />
              <div className="mt-1 flex flex-wrap gap-2 text-[10.5px]">
                {([
                  [1.0, 'Full'],
                  [0.85, 'Balanced'],
                  [0.7, 'Partial'],
                  [0.4, 'Attribute'],
                  [0.15, 'Weak'],
                ] as const).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => s.set({ refModRetention: val })}
                    className={cn('underline-offset-2 hover:underline', Math.abs(retention - val) < 0.01 ? 'text-accent' : 'text-mute hover:text-soft')}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function AdvancedModels() {
  const s = useCreate();
  const info = useRuntime((r) => r.objectInfo);
  const opts = useMemo(
    () => ({
      unet: [PI_H3_2STEP_MODEL, ...comboOptions(info, 'UNETLoader', 'unet_name').filter((x) => /h3/i.test(x) && !/image/i.test(x))],
      clip: Array.from(new Set([...comboOptions(info, 'CLIPLoader', 'clip_name'), ...comboOptions(info, 'CLIPLoaderGGUF', 'clip_name')])).filter((x) => /minimax|h3/i.test(x)),
      vlm: comboOptions(info, 'CLIPLoader', 'clip_name')
        .filter((x) => /qwen/i.test(x) && !/minimax|h3/i.test(x))
        .sort((a, b) => {
          const rank = (n: string) => {
            const is35 = /qwen3\.?5|qwen35/i.test(n) ? 0 : 100;
            const size = Number(n.match(/(\d+(?:\.\d+)?)b(?![a-z])/i)?.[1] ?? 99);
            return is35 + size;
          };
          return rank(a) - rank(b);
        }),
      vae: comboOptions(info, 'VAELoader', 'vae_name').filter((x) => /h3/i.test(x)),
      lora: comboOptions(info, 'LoraLoaderModelOnly', 'lora_name').filter((x) => /h3/i.test(x)),
    }),
    [info],
  );
  const sel = (label: string, value: string, list: string[], on: (v: string) => void) => (
    <select aria-label={label} className={cn(fieldCls, 'h-8 py-0 text-xs')} value={value} onChange={(e) => on(e.target.value)}>
      {!list.includes(value) && <option value={value}>{value} (missing)</option>}
      {list.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );

  return (
    <Section
      title="Advanced"
      defaultOpen={false}
      right={s.loras.length ? <span className="font-mono text-[10.5px] text-accent">{s.loras.length} LoRA</span> : <span className="font-mono text-[10px] text-mute">Models &amp; Memory</span>}
    >
      <div>
        <Label>H3 model</Label>
        {sel('H3 model', s.model, opts.unet, (v) => {
          const patch: Partial<typeof s> = { model: v };
          if (!isTurboModel(v) && !isPiH3Model(v)) {
            const hasRefs = (s.refImages?.length ?? 0) > 0 || (s.refVideos?.length ?? 0) > 0 || (s.refMods?.length ?? 0) > 0;
            patch.speed = hasRefs ? 'lightx2v4_ref2v' : 'lightx2v4';
          }
          s.set(patch);
        })}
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
        {s.loras.length === 0 && <div className="text-[11px] text-mute">None (speed LoRA is automatic).</div>}
        <div className="space-y-2">
          {s.loras.map((l, i) => {
            const upd = (p: Partial<typeof l>) => s.set({ loras: s.loras.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            return (
              <div key={i} className="rounded-lg border border-line bg-bg/60 p-2">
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

      <div>
        <Label hint="AI Enhance">Prompt Enhancer</Label>
        <select
          aria-label="Prompt Enhancer backend"
          className={cn(fieldCls, 'h-8 py-0 text-xs')}
          value={s.enhancerBackend ?? 'vlm'}
          onChange={(e) => s.set({ enhancerBackend: e.target.value as 'ref2va' | 'vlm' })}
        >
          <option value="vlm">ComfyUI VLM (Qwen 3.5 · Fast)</option>
          <option value="ref2va">Qwen 3.8-27B-Ref2VA (LM Studio)</option>
        </select>
      </div>
      {(s.enhancerBackend ?? 'vlm') === 'ref2va' ? (
        <div className="space-y-2 rounded-lg border border-line bg-bg/60 p-2.5">
          <div>
            <Label hint="LM Studio">Ref2VA Endpoint</Label>
            <input
              aria-label="Ref2VA Endpoint"
              type="text"
              className={cn(fieldCls, 'h-8 font-mono text-xs')}
              value={s.ref2vaEndpoint}
              onChange={(e) => s.set({ ref2vaEndpoint: e.target.value })}
              placeholder="http://127.0.0.1:1234"
            />
          </div>
          <div>
            <Label>Ref2VA Model</Label>
            <input
              aria-label="Ref2VA Model"
              type="text"
              className={cn(fieldCls, 'h-8 font-mono text-xs')}
              value={s.ref2vaModel}
              onChange={(e) => s.set({ ref2vaModel: e.target.value })}
              placeholder="minimax-h3-prompt-rewriter-qwen3.8-27b-ref2va-heretic"
            />
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-soft">
            <span>Auto-unload after enhance (frees VRAM)</span>
            <input
              type="checkbox"
              checked={s.ref2vaAutoUnload ?? true}
              onChange={(e) => s.set({ ref2vaAutoUnload: e.target.checked })}
              className="accent-accent"
            />
          </label>
        </div>
      ) : (
        <div>
          <Label>Prompt Enhancer VLM</Label>
          {sel('Prompt Enhancer VLM', s.vlmModel, opts.vlm, (v) => s.set({ vlmModel: v }))}
        </div>
      )}

      <div className="space-y-2.5 border-t border-line pt-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label hint=">768p auto">Spatial Tiling</Label>
            <select
              aria-label="Spatial Tiling"
              className={cn(fieldCls, 'h-8 py-0 text-xs')}
              value={s.spatialTiling ?? 'auto'}
              onChange={(e) => s.set({ spatialTiling: e.target.value as 'auto' | 'on' | 'off' })}
            >
              <option value="auto">Auto (&gt;768p)</option>
              <option value="on">Always On</option>
              <option value="off">Off</option>
            </select>
          </div>
          <div>
            <Label hint=">8s / >5s+Ref">Context Windows</Label>
            <select
              aria-label="Context Windows"
              className={cn(fieldCls, 'h-8 py-0 text-xs')}
              value={s.contextWindows ?? 'auto'}
              onChange={(e) => s.set({ contextWindows: e.target.value as 'auto' | 'on' | 'off' })}
            >
              <option value="auto">Auto (124f/39f)</option>
              <option value="on">Always On</option>
              <option value="off">Off</option>
            </select>
          </div>
        </div>
        <Toggle checked={Boolean(s.slaAttention)} onChange={(v) => s.set({ slaAttention: v })} label="H3 SLA Attention (faster sparse kernel)" />
        <Toggle checked={s.tiledVae !== false} onChange={(v) => s.set({ tiledVae: v })} label="Tiled H3 VAE (prevents decode OOM)" />
        <Toggle checked={s.sparse} onChange={(v) => s.set({ sparse: v })} label="Sparse attention (sol-attn fallback)" />
      </div>
    </Section>
  );
}
