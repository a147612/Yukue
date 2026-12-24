import { useMemo } from 'react';
import { frontedOver } from '../core/analyse.ts';
import { today } from '../core/dates.ts';
import { allFronted, owedBy, returned, sum, type Owed as Part } from '../core/money.ts';
import type { Entry } from '../core/types.ts';
import { getBook, save, useBook, type Change } from '../data/store.ts';
import { openEntry } from '../entry/sheet.ts';
import { dayNear, yuan } from '../ui/format.ts';
import { useToday } from '../ui/hooks.ts';
import { Icon } from '../ui/Icons.tsx';
import { cx, Panel, Roll, TopBar } from '../ui/parts.tsx';
import { say } from '../ui/toast.ts';

/** Marks parts as paid back today, or takes the mark off. Two parts of one entry go into one change of it. */
function mark(parts: Part[], on: boolean) {
  const changed = new Map<string, Entry>();
  for (const p of parts) changed.set(p.entry.id, returned({ ...p, entry: changed.get(p.entry.id) ?? getBook().entries.find((e) => e.id === p.entry.id) ?? p.entry }, on ? today() : undefined));
  const { undo } = save([...changed.values()].map((rec): Change => ({ kind: 'entry', rec })));
  const who = new Set(parts.map((p) => p.person)), name = who.size === 1 ? [...who][0] : '';
  say(`${name}${on ? '還了' : '還沒還'} ${yuan(sum(parts.map((p) => p.amount)))} 元`, undo);
}

/** 幫別人墊: who has not paid back yet, and what came back. */
export function Owed() {
  const book = useBook(), now = useToday(), year = now.slice(0, 4);
  const open = useMemo(() => owedBy(book.entries), [book.entries]);
  const back = useMemo(() => allFronted(book.entries).filter((o) => o.returnedOn).sort((a, b) => b.returnedOn!.localeCompare(a.returnedOn!)).slice(0, 20), [book.entries]);
  const all = frontedOver(book, year), names = new Map(book.categories.map((c) => [c.id, c.name]));
  const row = (o: Part) => {
    const name = o.entry.note || names.get(o.entry.categoryId) || '一筆';
    return (
      <div key={`${o.entry.id} ${o.at}`} className={cx('row', 'tickable', o.returnedOn && 'ticked')}>
        <button type="button" className="round soft" role="checkbox" aria-checked={!!o.returnedOn} aria-label={`${name} 還了`} onClick={() => mark([o], !o.returnedOn)}>{o.returnedOn && <Icon name="check" size={18} width={2} />}</button>
        <button type="button" className="row-main" onClick={() => openEntry({ is: 'edit', entry: o.entry })}>
          <span>{o.returnedOn && o.person ? `${o.person}　${name}` : name}</span>
          <span className="sub">{o.returnedOn ? `${dayNear(o.returnedOn, now)}還的` : dayNear(o.entry.date, now)}</span>
        </button>
        <span className="row-value">{yuan(o.amount)}</span>
      </div>
    );
  };
  return (
    <>
      <TopBar title="幫別人墊" />
      <div className="page-cols">
        <div className="hero">
          <div>
            <span className="hero-label">{open.length ? '還沒還你的' : '都還清了'}</span>
            <Roll exact className="hero-num mid" value={sum(open.map((x) => x.total))} />
            {all.total > 0 && <span className="sub">{year} 年一共墊了 {yuan(all.total)} 元</span>}
          </div>
        </div>
        {!open.length && !back.length && <Panel><p className="explain">記一筆的時候點「幫別人墊」，填上幫別人付的金額，就會列在這裡。</p></Panel>}
        {open.map((x) => (
          <Panel key={x.person} title={x.person || '沒寫是誰'} note={x.list.length > 1 ? `${yuan(x.total)} 元` : ''}>
            {x.list.map(row)}
            {x.list.length > 1 && x.person && <button type="button" className="add-row" onClick={() => mark(x.list, true)}><Icon name="check" size={18} width={1.6} />全部還了</button>}
          </Panel>
        ))}
        {back.length > 0 && <Panel title="還過的">{back.map(row)}</Panel>}
        {(open.length > 0 || back.length > 0) && <p className="sub explain">墊的錢不算支出，還你的錢也不用另外記成收入。</p>}
      </div>
    </>
  );
}
