import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'outline' | 'ghost' | 'danger' | 'soft';

export function Button({ variant = 'outline', size = 'md', busy, className, children, disabled, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; busy?: boolean }) {
  return (
    <button
      {...p}
      disabled={disabled || busy}
      className={cn(
        'inline-flex select-none items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' && 'h-7 px-2.5 text-xs',
        size === 'md' && 'h-8.5 px-3 text-[13px] pointer-coarse:h-10',
        size === 'lg' && 'h-11 px-5 text-sm',
        variant === 'primary' && 'bg-accent text-[#1a0d08] hover:bg-accent-strong',
        variant === 'outline' && 'border border-line-strong bg-raised text-text hover:border-mute',
        variant === 'ghost' && 'text-soft hover:bg-raised hover:text-text',
        variant === 'soft' && 'bg-accent-soft text-accent hover:bg-[#ffb54733]',
        variant === 'danger' && 'border border-[#f2646455] text-danger hover:bg-[#f2646418]',
        className,
      )}
    >
      {busy && <Loader2 className="size-3.5 animate-spin" />}
      {children}
    </button>
  );
}

export function IconButton({ label, className, active, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      {...p}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-soft transition-colors hover:bg-raised hover:text-text disabled:opacity-40 pointer-coarse:size-10',
        active && 'bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Label({ children, hint, right }: { children: ReactNode; hint?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-baseline gap-2">
      <span className="text-[11px] font-semibold tracking-wide text-soft uppercase">{children}</span>
      {hint && <span className="text-[11px] text-mute">{hint}</span>}
      {right && <span className="ml-auto">{right}</span>}
    </div>
  );
}

export const fieldCls =
  'w-full rounded-lg border border-line bg-panel px-3 py-2 text-[13px] text-text placeholder:text-mute focus:border-accent/60 focus:outline-none focus:ring-2 focus:ring-accent-soft';

export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cn(fieldCls, 'h-8.5 py-0 pointer-coarse:h-10', className)} />;
}

export function TextArea({ className, autoGrow, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { autoGrow?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!autoGrow || !ref.current) return;
    ref.current.style.height = 'auto';
    ref.current.style.height = `${Math.min(ref.current.scrollHeight + 2, 640)}px`;
  }, [autoGrow, p.value]);
  return <textarea ref={ref} {...p} className={cn(fieldCls, 'resize-y leading-relaxed', className)} />;
}

export function Segmented<T extends string>({ value, options, onChange, className, size = 'md' }: { value: T; options: { value: T; label: ReactNode; hint?: string }[]; onChange: (v: T) => void; className?: string; size?: 'sm' | 'md' }) {
  return (
    <div role="radiogroup" className={cn('inline-flex rounded-lg border border-line bg-panel p-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          title={o.hint}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex-1 rounded-md px-3 font-medium whitespace-nowrap transition-colors',
            size === 'md' ? 'h-7.5 text-[13px] pointer-coarse:h-9' : 'h-6 text-xs',
            o.value === value ? 'bg-raised text-text shadow-[0_1px_0_#ffffff10_inset]' : 'text-mute hover:text-soft',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, format, hint }: { label: ReactNode; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string; hint?: string }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="block" title={hint}>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="text-soft">{label}</span>
        <span className="font-mono text-[11px] text-text">{format ? format(value) : value}</span>
      </div>
      <input type="range" className="range" min={min} max={max} step={step} value={value} style={{ ['--pct' as string]: `${pct}%` }} onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={(e) => e.preventDefault()} />
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-soft">
      <button role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={cn('relative h-5 w-9 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-line-strong')}>
        <span className={cn('absolute top-0.5 size-4 rounded-full bg-white transition-all', checked ? 'left-4.5' : 'left-0.5')} />
      </button>
      {label}
    </label>
  );
}

export function Panel({ title, right, children, className, bodyClass }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cn('rounded-xl border border-line bg-panel', className)}>
      {(title || right) && (
        <header className="flex min-h-11 items-center gap-2 border-b border-line px-4 py-2">
          <h2 className="text-[13px] font-semibold">{title}</h2>
          <div className="ml-auto flex items-center gap-1">{right}</div>
        </header>
      )}
      <div className={cn('p-4', bodyClass)}>{children}</div>
    </section>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'violet' | 'teal' | 'ok' | 'warn'; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-semibold tracking-wide uppercase',
        tone === 'neutral' && 'bg-raised text-soft',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'violet' && 'bg-[#9d8cff22] text-violet',
        tone === 'teal' && 'bg-[#4fd1c522] text-teal',
        tone === 'ok' && 'bg-[#6bd88e22] text-ok',
        tone === 'warn' && 'bg-[#f4c95d22] text-warn',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Progress({ value, max, className }: { value: number; max: number; className?: string }) {
  const indeterminate = !max;
  return (
    <div className={cn('relative h-1 overflow-hidden rounded-full bg-line', className)}>
      {indeterminate ? <div className="indeterminate absolute inset-y-0 w-2/5 rounded-full bg-accent/70" /> : <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-raised text-mute">{icon}</div>
      <div className="text-sm font-semibold">{title}</div>
      {children && <div className="max-w-sm text-xs leading-relaxed text-mute">{children}</div>}
    </div>
  );
}

export function Kbd({ keys, className }: { keys: string[]; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)}>
      {keys.map((k) => (
        <kbd key={k} className="min-w-[1.4em] rounded border border-line-strong bg-raised px-1 py-px text-center text-[10px] leading-4 text-soft">
          {k}
        </kbd>
      ))}
    </span>
  );
}

export function Popover({
  trigger,
  children,
  align = 'end',
  side = 'top',
  className,
}: {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'start' | 'end';
  side?: 'top' | 'bottom';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-flex">
      {trigger(open, () => setOpen((o) => !o))}
      {open && (
        <div
          className={cn(
            'absolute z-40 rounded-xl border border-line-strong bg-panel p-2 shadow-2xl',
            side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
            align === 'end' ? 'right-0' : 'left-0',
            className,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
