import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import type { Category } from '../core/types.ts';
import { CategoryIcon, hue, Icon } from './Icons.tsx';
import { whole, yuan } from './format.ts';
import { calm } from './hooks.ts';
import { back } from './router.ts';
import { hush, useToast } from './toast.ts';

export const cx = (...xs: (string | false | null | undefined)[]): string => xs.filter(Boolean).join(' ');

/** A number whose digits roll to their new value. */
export function Roll({ value, className, exact }: { value: number; className?: string; exact?: boolean }) {
  const s = (exact ? yuan : whole)(value).replace('-', '−');
  return (
    <span className={cx('roll', className)}>
      <span className="hush">{s}</span>
      <span aria-hidden="true" className="roll-row">
        {[...s].map((ch, i) => (/\d/.test(ch)
          ? <span key={s.length - i} className="roll-d">{ch}<span style={{ '--d': +ch, transitionDelay: `${i * 35}ms` } as CSSProperties}>{'0123456789'.split('').map((n) => <i key={n}>{n}</i>)}</span></span>
          : <span key={`${s.length - i}${ch}`} className={ch === ',' ? 'roll-c' : undefined}>{ch}</span>))}
      </span>
    </span>
  );
}

export function Panel({ title, note, children, className, action }: { title?: ReactNode; note?: ReactNode; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={cx('panel', className)}>
      {(title || note || action) && <header className="panel-head"><h2>{title}</h2>{note && <span className="sub">{note}</span>}{action}</header>}
      {children}
    </section>
  );
}

export const Chip = ({ cat, size = 36, icon = 19 }: { cat?: Category; size?: number; icon?: number }) =>
  <span className="chip" style={{ width: size, height: size, color: hue(cat) }}><CategoryIcon cat={cat} size={icon} width={1.5} /></span>;

/** A bar that fills to a share from 0 to 1. */
export const Bar = ({ share }: { share: number }) => <span className="bar"><span style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} /></span>;

type Choice<T> = { id: T; name: string; /** The whole name, when `name` is short for it. */ full?: string; icon?: ComponentProps<typeof Icon>['name'] };

/** How wide a text is, in characters of full width. */
const wide = (s: string) => [...s].reduce((n, c) => n + (c.charCodeAt(0) < 0x2e80 ? 0.58 : 1), 0);
/** Whether choices of the same width have room side by side on the narrowest phone. */
const sideBySide = (options: Choice<string>[]) => options.length <= 5 && options.length * (Math.max(...options.map((o) => wide(o.name) * 14 + (o.icon ? 25 : 0))) + 12) <= 288;

/** A few choices side by side, with a knob that slides to the one picked. Where they don't fit, as chips on as many lines as it takes: all of them stay in sight. */
export function Seg<T extends string>({ label, options, value, onChange, dark }: { label: string; options: Choice<T>[]; value: T | null; onChange: (id: T) => void; dark?: boolean }) {
  const at = options.findIndex((o) => o.id === value);
  const face = (o: Choice<T>) => <>{o.icon && <Icon name={o.icon} size={18} width={1.5} />}<span>{o.name}</span></>;
  const whole = (o: Choice<T>) => (o.full && o.full !== o.name ? { 'aria-label': o.full, title: o.full } : {});
  if (!sideBySide(options)) {
    return (
      <div role="group" aria-label={label} className="choices">
        {options.map((o) => <button key={o.id} type="button" className="pill" aria-pressed={o.id === value} onClick={() => onChange(o.id)} {...whole(o)}>{face(o)}</button>)}
      </div>
    );
  }
  return (
    <div role="group" aria-label={label} className={cx('seg', dark && 'seg-dark')} style={{ '--n': options.length, '--at': Math.max(0, at) } as CSSProperties}>
      <span aria-hidden="true" className={cx('knob', at < 0 && 'gone')} />
      {options.map((o) => <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)} {...whole(o)}>{face(o)}</button>)}
    </div>
  );
}

export const Switch = ({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode }) =>
  <button type="button" role="switch" aria-checked={on} className="switch" onClick={() => onChange(!on)}><span>{children}</span><i aria-hidden="true" /></button>;

/** Bottom sheet on a phone, dialog in the middle on a computer. The top can be dragged down to close it. */
export function Sheet({ open, onClose, title, head, children }: { open: boolean; onClose: () => void; title: string; head?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  const [last, setLast] = useState<{ title: string; head: ReactNode; body: ReactNode } | null>(null);
  const [phase, setPhase] = useState<'shut' | 'open' | 'leaving'>('shut');
  if (open && phase !== 'open') setPhase('open');
  if (!open && phase === 'open') setPhase('leaving');
  // What was in the sheet stays there while it slides away.
  useLayoutEffect(() => { if (open) setLast({ title, head, body: children }); }, [open, title, head, children]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (phase === 'open' && el && !el.open) {
      hush();
      el.showModal();
      // Left to itself the browser picks the first button, and draws a ring around ✕.
      el.focus();
    }
    if (phase !== 'leaving') return;
    const t = setTimeout(() => { el?.close(); if (el) el.style.transform = ''; setPhase('shut'); setLast(null); }, calm() ? 0 : 300);
    return () => clearTimeout(t);
  }, [phase]);

  const drag = useRef<{ y: number; t: number; dy: number } | null>(null);
  const down = (e: PointerEvent) => {
    if ((e.target as Element).closest('button, input, label')) return;
    drag.current = { y: e.clientY, t: e.timeStamp, dy: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!drag.current) return;
    drag.current.dy = Math.max(0, e.clientY - drag.current.y);
    ref.current!.style.transition = 'none';
    ref.current!.style.transform = `translateY(${drag.current.dy}px)`;
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    ref.current!.style.transition = '';
    if (d.dy > 130 || (d.dy > 24 && d.dy / (e.timeStamp - d.t) > 0.6)) onClose();
    else ref.current!.style.transform = '';
  };
  if (phase === 'shut') return null;
  const show = open ? { title, head, body: children } : last;
  return (
    <dialog
      ref={ref} tabIndex={-1} aria-labelledby={id} className={cx('sheet', phase === 'leaving' && 'leaving')}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="sheet-in">
        <header className="sheet-head" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <h2 id={id}>{show?.title}</h2>
          {show?.head}
          <button type="button" className="round clear" aria-label="關閉" onClick={onClose}><Icon name="close" size={20} width={1.5} /></button>
        </header>
        {show?.body}
      </div>
    </dialog>
  );
}

export function ToastLine() {
  const t = useToast();
  return (
    <div role="status" className="toast-slot">
      {t && <div key={t.id} className="toast"><span>{t.text}</span>{t.undo && <button type="button" onClick={() => { t.undo!(); hush(); }}>復原</button>}</div>}
    </div>
  );
}

/** The top of a page below 設定 and the like. */
export function TopBar({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <header className="topbar">
      <button type="button" className="round" aria-label="返回" onClick={back}><Icon name="back" size={20} width={1.6} /></button>
      <h1>{title}</h1>
      <span className="topbar-end">{action}</span>
    </header>
  );
}

/** A line that opens something. */
export function LinkRow({ icon, name, note, value, onClick, href, open }: { open?: boolean; icon?: ReactNode; name: ReactNode; note?: ReactNode; value?: ReactNode; onClick?: () => void; href?: string }) {
  const body = <>{icon}<span className="row-main"><span>{name}</span>{note && <span className="sub">{note}</span>}</span>{value !== undefined && <span className="row-value">{value}</span>}<Icon name="next" size={16} width={1.6} /></>;
  return href ? <a className="row link" href={`#${href}`}>{body}</a> : <button type="button" className="row link" aria-expanded={open} onClick={onClick}>{body}</button>;
}

/** Whole 元 typed as text. Empty means not given. */
export function MoneyInput({ value, onChange, label, placeholder, className }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; className?: string }) {
  return (
    <input
      type="text" inputMode="decimal" autoComplete="off" className={cx('num', className)} aria-label={label} placeholder={placeholder}
      value={group(value)} onChange={(e) => onChange(cleanMoney(e.target.value))} onFocus={(e) => e.target.select()}
    />
  );
}

/** Digits with at most two decimals, and nothing else. */
export function cleanMoney(s: string): string {
  const [a, ...b] = s.normalize('NFKC').replace(/[^\d.]/g, '').split('.');
  const whole = a.replace(/^0+(?=\d)/, '').slice(0, 9);
  return b.length ? `${whole || '0'}.${b.join('').slice(0, 2)}` : whole;
}
export const group = (s: string): string => { const [a, b] = s.split('.'); return a.replace(/\B(?=(\d{3})+$)/g, ',') + (b === undefined ? '' : `.${b}`); };
export const money = (s: string): number => Math.round(Number(s || 0) * 100) / 100;

/** Asks once more before something goes away: the button itself turns into the question. */
export function SureButton({ children, sure, onSure, className }: { children: ReactNode; sure: string; onSure: () => void; className?: string }) {
  const [asked, setAsked] = useState(false);
  useEffect(() => { if (!asked) return; const t = setTimeout(() => setAsked(false), 4000); return () => clearTimeout(t); }, [asked]);
  return <button type="button" className={className} onClick={() => (asked ? onSure() : setAsked(true))}>{asked ? sure : children}</button>;
}
