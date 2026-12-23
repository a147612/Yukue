import { owedBy } from '../core/money.ts';
import { today } from '../core/dates.ts';
import type { Entry } from '../core/types.ts';
import { save, useBook, type Change } from '../data/store.ts';
import { openEntry } from '../entry/sheet.ts';
import { Icon } from '../ui/Icons.tsx';
import { dayNear, dayName, yuan } from '../ui/format.ts';
import { useToday } from '../ui/hooks.ts';
import { Panel, TopBar } from '../ui/parts.tsx';
import { say } from '../ui/toast.ts';

/** 誰還沒還: what I paid for others, by person. */
export function Owed() {
  const book = useBook(), now = useToday(), owed = owedBy(book.entries);
  const byId = new Map(book.entries.map((e) => [e.id, e]));
  const paidBack = (person: string, ids: string[]) => {
    const { undo } = save(ids.map((id) => { const e = byId.get(id)!; return { kind: 'entry', rec: { ...e, lent: e.lent!.map((l) => (l.person === person && !l.returnedOn ? { ...l, returnedOn: today() } : l)) } } as Change; }));
    say(`${person}還了`, undo);
  };
  const back = book.entries.filter((e) => !e.deleted && e.lent?.some((l) => l.returnedOn)).flatMap((e) => e.lent!.filter((l) => l.returnedOn).map((l) => ({ e, l }))).sort((a, b) => b.l.returnedOn!.localeCompare(a.l.returnedOn!)).slice(0, 20);
  const edit = (e: Entry) => openEntry({ is: 'edit', entry: e });
  return (
    <>
      <TopBar title="誰還沒還" />
      <div className="page-cols">
        {!owed.length && <Panel><p className="none">都還清了。記一筆的時候打開「有幫別人先付」，就會列在這裡。</p></Panel>}
        {owed.map((o) => (
          <Panel key={o.person} title={o.person} note={`${yuan(o.total)} 元`}>
            {o.items.map((i) => (
              <div key={i.entryId} className="row">
                <button type="button" className="row-main" onClick={() => edit(byId.get(i.entryId)!)}><span>{i.note || '沒有名字'}　{yuan(i.amount)}</span><span className="sub">{dayNear(i.date, now)}</span></button>
                <button type="button" className="round soft" aria-label={`${o.person}還了 ${i.note}`} onClick={() => paidBack(o.person, [i.entryId])}><Icon name="check" size={18} width={1.8} /></button>
              </div>
            ))}
            {o.items.length > 1 && <button type="button" className="add-row" onClick={() => paidBack(o.person, [...new Set(o.items.map((i) => i.entryId))])}><Icon name="check" size={18} width={1.6} />全部還了</button>}
          </Panel>
        ))}
        {back.length > 0 && <Panel title="還過的">{back.map(({ e, l }) => <button key={e.id + l.person} type="button" className="row" onClick={() => edit(e)}><span className="row-main"><span>{l.person}　{e.note}</span><span className="sub">{dayName(l.returnedOn!)}還的</span></span><span className="row-value">{yuan(l.amount)}</span></button>)}</Panel>}
      </div>
    </>
  );
}
