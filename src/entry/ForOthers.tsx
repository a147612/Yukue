import { useMemo } from 'react';
import { today } from '../core/dates.ts';
import { allFronted, sum } from '../core/money.ts';
import type { Day, Entry, Fronted } from '../core/types.ts';
import { useBook } from '../data/store.ts';
import { yuan } from '../ui/format.ts';
import { Icon } from '../ui/Icons.tsx';
import { cx, money, MoneyInput } from '../ui/parts.tsx';

/** One line of 幫別人墊, as typed. */
export interface Part { person: string; amount: string; returnedOn?: Day }
export const partsFrom = (e: Entry): Part[] => (e.fronted ?? []).map((f) => ({ ...f, person: f.person ?? '', amount: String(f.amount) }));
/** What there is to save: a line without a sum says nothing. */
export const frontedFrom = (parts: Part[]): Fronted[] =>
  parts.filter((p) => money(p.amount) > 0).map((p) => ({ amount: money(p.amount), ...(p.person.trim() && { person: p.person.trim() }), ...(p.returnedOn && { returnedOn: p.returnedOn }) }));

/** Splits the whole sum typed above into what was paid for others and what was mine. Either side can be typed while it is only one line. */
export function ForOthers({ whole, parts, saved, onChange }: { whole: number; parts: Part[]; saved: boolean; onChange: (parts: Part[]) => void }) {
  const { entries } = useBook();
  const known = useMemo(() => [...new Set(allFronted(entries).map((o) => o.person).filter(Boolean))].slice(0, 6), [entries]);
  const set = (i: number, more: Partial<Part>) => onChange(parts.map((p, n) => (n === i ? { ...p, ...more } : p)));
  const mine = sum([whole, ...parts.map((p) => -money(p.amount))]), open = parts.findIndex((p) => !p.person.trim());
  const others = known.filter((k) => !parts.some((p) => p.person.trim() === k));
  return (
    <div className="split-in">
      {parts.map((p, i) => (
        <div key={i} className="split-row">
          <input className="field" aria-label="幫誰墊" placeholder="幫誰墊？可以不填" value={p.person} onChange={(e) => set(i, { person: e.target.value })} enterKeyHint="done" autoComplete="off" />
          {saved && money(p.amount) > 0 && <button type="button" className="pill" aria-pressed={!!p.returnedOn} onClick={() => set(i, { returnedOn: p.returnedOn ? undefined : today() })}>還了</button>}
          <MoneyInput label="墊了多少" placeholder="墊多少" className="field" value={p.amount} onChange={(amount) => set(i, { amount })} />
        </div>
      ))}
      {others.length > 0 && open >= 0 && <div className="scroll-row" aria-label="幫誰墊過">{others.map((k) => <button key={k} type="button" className="pill" onClick={() => set(open, { person: k })}>{k}</button>)}</div>}
      <div className="split-row">
        {money(parts.at(-1)!.amount) > 0 && <button type="button" className="pill clear" onClick={() => onChange([...parts, { person: '', amount: '' }])}><Icon name="plus" size={15} width={1.7} />再加一個人</button>}
        <span>自己的部分</span>
        {parts.length === 1
          ? <MoneyInput label="自己的部分" placeholder="0" className="field" value={mine > 0 ? String(mine) : ''} onChange={(v) => set(0, { amount: String(Math.max(0, sum([whole, -money(v)]))) })} />
          : <b className={cx('field', mine < 0 && 'past')}>{yuan(Math.max(0, mine))}</b>}
      </div>
    </div>
  );
}
