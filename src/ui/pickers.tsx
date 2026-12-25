import { useEffect, useRef, type CSSProperties } from 'react';
import { shortNames } from '../core/cards.ts';
import type { Category, Payment } from '../core/types.ts';
import { calm } from './hooks.ts';
import { CategoryIcon, hue } from './Icons.tsx';
import { Seg } from './parts.tsx';

const inOrder = (a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder;
export const bigs = (cats: Category[], kind: Category['kind'] = 'expense'): Category[] => cats.filter((c) => !c.deleted && c.kind === kind && !c.parentId).sort(inOrder);
export const smalls = (cats: Category[], bigId: string): Category[] => cats.filter((c) => !c.deleted && c.parentId === bigId).sort(inOrder);
export const livePayments = (ps: Payment[]): Payment[] => ps.filter((p) => !p.deleted).sort(inOrder);

/** The icon alone, in its colour. */
export const Tinted = ({ cat, size = 21 }: { cat?: Category; size?: number }) => <span className="tinted" style={{ color: hue(cat) }}><CategoryIcon cat={cat} size={size} width={1.5} /></span>;

/** 餐飲，手搖, or only the big one. */
export function categoryName(cats: Category[], id: string): string {
  const c = cats.find((x) => x.id === id), up = c?.parentId && cats.find((x) => x.id === c.parentId);
  return c ? (up ? `${up.name}，${c.name}` : c.name) : '沒有分類';
}

/** Big categories in a grid, and the small ones of the one picked below it. */
export function CategoryPicker({ cats, kind, value, onChange }: { cats: Category[]; kind: Category['kind']; value: string | null; onChange: (id: string) => void }) {
  const picked = cats.find((c) => c.id === value), big = picked?.parentId ?? picked?.id;
  const small = big ? smalls(cats, big) : [];
  const row = useRef<HTMLDivElement>(null);
  // One picked from the name may lie outside the row: bring it to the middle.
  useEffect(() => {
    const el = row.current, on = el?.querySelector('[aria-pressed=true]');
    if (!el || !on) return;
    const a = el.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (b.left < a.left + 18 || b.right > a.right - 18) el.scrollBy({ left: (b.left + b.right - a.left - a.right) / 2, behavior: calm() ? 'auto' : 'smooth' });
  }, [value]);
  return (
    <>
      <div role="group" aria-label="分類" className="cat-grid">
        {bigs(cats, kind).map((c) => (
          <button key={c.id} type="button" aria-pressed={c.id === big} style={{ '--c': hue(c) } as CSSProperties} onClick={() => onChange(c.id)}>
            <span className="cat-blob"><CategoryIcon cat={c} width={1.5} /></span>{c.name}
          </button>
        ))}
      </div>
      {small.length > 0 && (
        <div key={big} ref={row} role="group" aria-label="小分類" className="scroll-row small-cats">
          {small.map((c) => <button key={c.id} type="button" className="pill" aria-pressed={c.id === value} onClick={() => onChange(c.id === value ? big! : c.id)}><Tinted cat={c} size={16} />{c.name}</button>)}
        </div>
      )}
    </>
  );
}

/** Ways to pay as choices, by their short names. All of them are looked at, so that a card is called the same in every list. */
export function payChoices(payments: Payment[], only?: Payment['type']) {
  const short = shortNames(payments);
  return livePayments(payments).filter((p) => !only || p.type === only).map((p) => ({ id: p.id, name: short.get(p.id)!, full: p.name, icon: p.type }));
}
export const PayPicker = ({ payments, value, onChange }: { payments: Payment[]; value: string | null; onChange: (id: string) => void }) =>
  <Seg label="支付方式" dark options={payChoices(payments)} value={value} onChange={onChange} />;
