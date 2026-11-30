import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { create } from 'zustand';
import css from './ds.module.css';
export { Icon, type IconName } from './Icon';
export { Trophy, type TrophyKind } from './Trophy';

export type Tone = 'neutral' | 'gold' | 'ok' | 'warn' | 'bad';
const toneClass: Record<Tone, string> = { neutral: '', gold: css.toneGold!, ok: css.toneOk!, warn: css.toneWarn!, bad: css.toneBad! };
const cx = (...a: (string | false | undefined | null)[]) => a.filter(Boolean).join(' ');

/** Button: primary (gold, the one thing to do), secondary (outline), ghost (text). */
export function Button({ variant = 'secondary', size = 'md', block, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost'; size?: 'sm' | 'md' | 'lg'; block?: boolean }) {
  return <button {...rest} className={cx(css.btn, css[variant], size !== 'md' && css[size], block && css.block, className)} />;
}

/** Panel: a flat navy surface with an optional eyebrow, title and actions; `i` staggers its reveal. */
export function Panel({ title, eyebrow, actions, i = 0, tone, className, children, ...rest }: { title?: ReactNode; eyebrow?: string; actions?: ReactNode; i?: number; tone?: 'well' | 'flat' | 'feature' | 'quiet'; className?: string; children?: ReactNode } & Omit<React.HTMLAttributes<HTMLElement>, 'title'>) {
  return (
    <section {...rest} className={cx(css.panel, tone === 'well' && css.well, tone === 'flat' && css.flat, tone === 'feature' && css.feature, tone === 'quiet' && css.quiet, className)} style={{ ['--i' as string]: i } as CSSProperties}>
      {(title || eyebrow || actions) && (
        <div className={css.panelHead}>
          <div>
            {eyebrow && <span className={css.eyebrow}>{eyebrow}</span>}
            {title && <h2 className={css.panelTitle}>{title}</h2>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Tabs: a tab list with a sliding underline and one panel at a time. */
export function Tabs<T extends string>({ tabs, value, onChange, children, label }: { tabs: { id: T; label: string }[]; value: T; onChange: (id: T) => void; children: ReactNode; label?: string }) {
  return (
    <div>
      <div className={css.tabs} role="tablist" aria-label={label}>
        {tabs.map((t) => (
          <button key={t.id} role="tab" className={css.tab} aria-selected={t.id === value} data-testid={`tab-${t.id}`} onClick={() => onChange(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className={css.tabBody} role="tabpanel" key={value}>
        {children}
      </div>
    </div>
  );
}

/** A number eased from 0 to `to` once (and again when it changes), for the figures of the result screen. */
export function useCountUp(to: number, ms = 700, on = true): number {
  const [v, setV] = useState(on ? 0 : to);
  const raf = useRef(0);
  useEffect(() => {
    if (!on || typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setV(to);
      return;
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      setV(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [to, ms, on]);
  return v;
}

/** Stat: a small caps label over a figure in the numeral face. `count` counts up to a number. */
export function Stat({ label, value, unit, size = 'md', tone = 'neutral', count, digits = 0 }: { label: string; value?: ReactNode; unit?: string; size?: 'md' | 'lg' | 'xl'; tone?: Tone; count?: number; digits?: number }) {
  const n = useCountUp(count ?? 0, 700, count !== undefined);
  const shown = count !== undefined ? n.toFixed(digits) : value;
  return (
    <div className={cx(css.stat, size === 'lg' && css.statLg, size === 'xl' && css.statXl)}>
      <span className={css.statLabel}>{label}</span>
      <span className={cx(css.statValue, toneClass[tone])}>
        {shown}
        {unit && <small>{unit}</small>}
      </span>
    </div>
  );
}

/** Meter: a labelled bar for a 0..max value. */
export function Meter({ label, value, max = 100, tone = 'neutral', labelWidth, digits = 0 }: { label: string; value: number; max?: number; tone?: 'neutral' | 'ok' | 'warn' | 'bad'; labelWidth?: string; digits?: number }) {
  const k = Math.max(0, Math.min(1, value / max));
  return (
    <div className={cx(css.meter, tone !== 'neutral' && css[tone])} style={labelWidth ? ({ ['--label-w' as string]: labelWidth } as CSSProperties) : undefined} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)}>
      <span className={css.meterLabel}>{label}</span>
      <span className={css.meterTrack}>
        <span className={css.meterFill} style={{ width: `${k * 100}%` }} />
      </span>
      <span className={css.meterNum}>{value.toFixed(digits)}</span>
    </div>
  );
}

/** A row of steps with one lit (脚質: 逃げ 先行 差し 追込). */
export function Steps({ steps, on }: { steps: string[]; on: number }) {
  return (
    <div className={css.segs}>
      {steps.map((s, i) => (
        <span key={s} className={css.seg} data-on={i === on}>
          {s}
        </span>
      ))}
    </div>
  );
}

export function Chip({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  const t = { neutral: '', gold: css.chipGold, ok: css.chipOk, warn: css.chipWarn, bad: css.chipBad }[tone];
  return <span className={cx(css.chip, t)}>{children}</span>;
}

/** 枠番 colours of the JRA: white, black, red, blue, yellow, green, orange, pink. */
const GATE: [string, string][] = [['#f4f4f0', '#111'], ['#141414', '#f4f4f0'], ['#d33b33', '#fff'], ['#2b66c9', '#fff'], ['#f2c92b', '#111'], ['#2f9b57', '#fff'], ['#ee8a2a', '#111'], ['#ec7fb0', '#111']];
/** Frame (枠) of a horse number in a field of `field`: 8 frames, the outer ones with two horses first when there are more than 8. */
export function frameOf(number: number, field: number): number {
  if (field <= 8) return number;
  const twos = field - 8; // frames from the outside hold two
  const firstTwo = 8 - twos + 1;
  let n = 0;
  for (let f = 1; f <= 8; f++) {
    n += f >= firstTwo ? 2 : 1;
    if (number <= n) return f;
  }
  return 8;
}
export function GateNumber({ n, frame }: { n: number; frame?: number }) {
  const [bg, fg] = GATE[(Math.max(1, Math.min(8, frame ?? n)) - 1) % 8]!;
  return (
    <span className={css.gate} style={{ background: bg, color: fg }}>
      {n}
    </span>
  );
}

export function Modal({ open, title, onClose, children, actions }: { open: boolean; title: string; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className={css.overlay} onClick={onClose}>
      <div className={css.modal} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2 className={css.panelTitle}>{title}</h2>
        <div style={{ marginTop: 10 }}>{children}</div>
        <div className={css.modalActions}>{actions ?? <Button variant="primary" onClick={onClose}>閉じる</Button>}</div>
      </div>
    </div>
  );
}

export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span className={css.tip}>
      {children}
      <span className={css.tipBody} role="tooltip">
        {text}
      </span>
    </span>
  );
}

interface ToastState {
  items: { id: number; text: string; tone: 'neutral' | 'ok' | 'warn' | 'bad' }[];
  push: (text: string, tone?: 'neutral' | 'ok' | 'warn' | 'bad') => void;
}
let toastId = 0;
export const useToasts = create<ToastState>((set, get) => ({
  items: [],
  push: (text, tone = 'neutral') => {
    const id = ++toastId;
    set({ items: [...get().items, { id, text, tone }] });
    setTimeout(() => set({ items: get().items.filter((t) => t.id !== id) }), 4000);
  },
}));
/** Notifications: `useToasts.getState().push('保存しました', 'ok')`. */
export function ToastHost() {
  const items = useToasts((s) => s.items);
  return (
    <div className={css.toastHost} role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={css.toast} data-tone={t.tone}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function ScreenHeader({ title, sub, eyebrow, actions, titleTestId }: { title: string; sub?: ReactNode; eyebrow?: string; actions?: ReactNode; titleTestId?: string }) {
  return (
    <header className={css.screenHead}>
      <div>
        {eyebrow && <span className={css.eyebrow}>{eyebrow}</span>}
        <h1 className={css.screenTitle} data-testid={titleTestId}>{title}</h1>
        {sub && <p className={css.screenSub}>{sub}</p>}
      </div>
      {actions}
    </header>
  );
}
