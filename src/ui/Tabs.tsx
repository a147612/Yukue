import { useEffect, useRef, useState, type ComponentProps, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { calm } from './hooks.ts';
import { Icon } from './Icons.tsx';
import { cx } from './parts.tsx';
import { go } from './router.ts';

/** A finger that rests this long, or moves this far, picks the knob up. Anything less is a tap. */
const REST = 140, MOVED = 6;
/** Let go this far above or below the menu, nothing is chosen. */
const AWAY = 64;

type Hold = { id: number; x: number; y: number; timer: number; frame: number; left: number; one: number; top: number; bottom: number; up: boolean; want: number; knob: number; pull: number; over: number; time: number };

/** The menu between the main pages. A tap opens a page as any link does. Held, the knob goes with the finger, and the page under it opens when it is let go. */
export function Tabs({ tabs, tab, size }: { tabs: readonly (readonly [path: string, name: string, icon: ComponentProps<typeof Icon>['name']])[]; tab: number; size: number }) {
  const nav = useRef<HTMLElement>(null), hold = useRef<Hold | null>(null), dropped = useRef(-1e9);
  // Stays until the page has changed too, so that the mark does not jump back in between.
  const [mark, setMark] = useState<{ at: number; held: boolean } | null>(null);
  if (mark && !mark.held && mark.at === tab) setMark(null);
  const on = mark ? mark.at : tab;
  useEffect(() => () => { if (hold.current) { clearTimeout(hold.current.timer); cancelAnimationFrame(hold.current.frame); } }, []);

  const put = (at: number, pull: number) => { const s = nav.current!.style; s.setProperty('--at', String(at)); s.setProperty('--pull', String(pull)); };
  const aim = (h: Hold) => {
    const last = tabs.length - 1, at = (h.x - h.left) / h.one - .5, near = Math.max(0, Math.min(last, at));
    const away = h.y < h.top - AWAY || h.y > h.bottom + AWAY;
    // Beyond the first and the last there is a little give.
    h.want = away ? Math.max(0, tab) : near + Math.max(-.06, Math.min(.06, (at - near) * .12));
    h.over = away ? tab : Math.round(near);
    setMark((m) => (m?.held && m.at === h.over ? m : { at: h.over, held: true }));
  };
  const step = (time: number) => {
    const h = hold.current;
    if (!h?.up) return;
    const ms = Math.min(40, Math.max(1, time - h.time)), by = (h.want - h.knob) * (calm() ? 1 : 1 - Math.exp(-ms / 50));
    h.time = time; h.knob += by;
    h.pull += ((calm() ? 0 : Math.min(.16, Math.abs(by / ms) * 14)) - h.pull) * .3;
    put(h.knob, h.pull);
    h.frame = requestAnimationFrame(step);
  };
  const lift = (h: Hold) => {
    clearTimeout(h.timer);
    h.up = true; h.time = performance.now();
    nav.current!.setPointerCapture(h.id);
    aim(h);
    h.knob = tab < 0 ? h.want : tab;
    h.frame = requestAnimationFrame(step);
  };
  const drop = (chosen: boolean) => {
    const h = hold.current;
    if (!h) return;
    hold.current = null; clearTimeout(h.timer); cancelAnimationFrame(h.frame);
    if (!h.up) return;
    const to = chosen ? h.over : tab;
    dropped.current = performance.now();
    put(Math.max(0, to), 0); setMark({ at: to, held: false });
    if (to !== tab) go(tabs[to][0]);
  };

  const down = (e: PointerEvent) => {
    if (hold.current || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
    dropped.current = -1e9;
    const box = nav.current!.getBoundingClientRect(), first = nav.current!.querySelector('a')!;
    const h: Hold = { id: e.pointerId, x: e.clientX, y: e.clientY, timer: 0, frame: 0, left: box.left + first.offsetLeft, one: first.offsetWidth, top: box.top, bottom: box.bottom, up: false, want: 0, knob: 0, pull: 0, over: tab, time: 0 };
    h.timer = window.setTimeout(() => lift(h), REST);
    hold.current = h;
  };
  const move = (e: PointerEvent) => {
    const h = hold.current;
    if (h?.id !== e.pointerId) return;
    const far = Math.hypot(e.clientX - h.x, e.clientY - h.y) > MOVED;
    if (!h.up && !far) return;
    h.x = e.clientX; h.y = e.clientY;
    if (h.up) aim(h); else lift(h);
  };
  const end = (e: PointerEvent) => { if (hold.current?.id === e.pointerId) drop(e.type === 'pointerup'); };
  // The click that comes after letting go belongs to the link where the finger came down.
  const click = (e: MouseEvent) => { if (performance.now() - dropped.current < 500) { e.preventDefault(); e.stopPropagation(); } };

  return (
    <nav ref={nav} aria-label="主要頁面" className={cx('tabs', mark?.held && 'held')} style={{ '--at': Math.max(0, tab) } as CSSProperties}
      onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onClickCapture={click} onContextMenu={(e) => { if (hold.current?.up) e.preventDefault(); }}>
      <span aria-hidden="true" className={cx('knob', on < 0 && 'gone')} />
      {tabs.map(([to, name, icon], i) => <a key={to} href={`#${to}`} draggable={false} className={cx(i === on && 'on')} aria-current={i === tab ? 'page' : undefined}><Icon name={icon} size={size} />{name}</a>)}
    </nav>
  );
}
