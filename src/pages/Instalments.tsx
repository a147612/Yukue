import { useState } from 'react';
import { addMonths, monthOf } from '../core/dates.ts';
import { amounts, creditHeld, dueIn, numberIn } from '../core/instalments.ts';
import { sum } from '../core/money.ts';
import type { Book, Instalment, Month } from '../core/types.ts';
import { newId, save, stamp, useBook } from '../data/store.ts';
import { Icon } from '../ui/Icons.tsx';
import { monthLong, yuan } from '../ui/format.ts';
import { useToday } from '../ui/hooks.ts';
import { Bar, Chip, LinkRow, money, MoneyInput, Panel, Sheet, SureButton, TopBar } from '../ui/parts.tsx';
import { CategoryPicker, livePayments } from '../ui/pickers.tsx';
import { say } from '../ui/toast.ts';

export function Instalments() {
  const book = useBook(), now = useToday(), m = monthOf(now);
  const [draft, setDraft] = useState<Instalment | null>(null);
  const cats = new Map(book.categories.map((c) => [c.id, c]));
  const all = book.instalments.filter((i) => !i.deleted);
  const going = all.filter((i) => numberIn(i, m) <= i.count), over = all.filter((i) => numberIn(i, m) > i.count);
  const cards = livePayments(book.payments).filter((p) => p.type === 'card');
  const cardOf = (id: string) => book.payments.find((p) => p.id === id)?.cardId ?? id;
  const note = (i: Instalment) => { const n = numberIn(i, m); return n === 0 ? `${monthLong(i.firstMonth, now)}開始，共 ${i.count} 期` : n > i.count ? `${i.count} 期都繳完了` : `第 ${n} 期，共 ${i.count} 期，還要繳 ${yuan(creditHeld(i, m))}`; };
  const row = (i: Instalment) => <LinkRow key={i.id} icon={<Chip cat={cats.get(i.categoryId)} />} name={i.name} note={note(i)} value={yuan(dueIn(i, m) || amounts(i)[0])} onClick={() => setDraft(i)} />;
  return (
    <>
      <TopBar title="分期付款" />
      <div className="page-cols">
        <Panel title="分期中" note={going.length ? `這個月繳 ${yuan(sum(going.map((i) => dueIn(i, m))))}` : ''}>
          {going.map(row)}
          <button type="button" className="add-row" onClick={() => setDraft({ id: newId(), createdAt: 0, updatedAt: 0, name: '', total: 0, count: 12, firstMonth: m, categoryId: '', paymentId: cards[0]?.id ?? 'card' })}><Icon name="plus" size={18} width={1.6} />加一筆分期</button>
        </Panel>
        {cards.length > 0 && going.length > 0 && (
          <Panel title="佔用的信用額度">
            {cards.map((c) => {
              const held = sum(going.filter((i) => cardOf(i.paymentId) === c.id).map((i) => creditHeld(i, m)));
              return (
                <div key={c.id} className="row"><span className="chip"><Icon name="card" size={19} /></span>
                  <span className="row-main"><span className="use-line"><span>{c.name}</span><b>{yuan(held)}{c.creditLimit ? <span className="sub"> ／ {yuan(c.creditLimit)}</span> : null}</b></span>
                    {c.creditLimit ? <Bar share={held / c.creditLimit} /> : <a className="sub" href="#/settings/payments">填上額度，就能看到佔了多少</a>}
                  </span>
                </div>
              );
            })}
          </Panel>
        )}
        {over.length > 0 && <Panel title="繳完了">{over.map(row)}</Panel>}
      </div>
      <Sheet open={!!draft} onClose={() => setDraft(null)} title={draft?.createdAt ? '改這筆分期' : '加一筆分期'}>{draft && <Editor key={draft.id} book={book} m={m} first={draft} onDone={() => setDraft(null)} />}</Sheet>
    </>
  );
}

function Editor({ book, m, first, onDone }: { book: Book; m: Month; first: Instalment; onDone: () => void }) {
  const isNew = !first.createdAt;
  const [d, setD] = useState(first);
  const [total, setTotal] = useState(first.total ? String(first.total) : '');
  const set = (more: Partial<Instalment>) => setD((x) => ({ ...x, ...more }));
  const each = amounts({ ...d, total: money(total) });
  const missing = !d.name.trim() ? '寫個名字' : money(total) <= 0 ? '輸入總金額' : !(d.count >= 2) ? '期數要 2 期以上' : !d.categoryId ? '選一個分類' : null;
  const submit = () => {
    if (missing) return;
    const at = stamp();
    const { undo } = save([{ kind: 'instalment', rec: { ...d, name: d.name.trim(), total: money(total), createdAt: first.createdAt || at, updatedAt: at } }]);
    onDone();
    say(isNew ? '加好了，每期會算在當月' : '改好了', undo);
  };
  const remove = () => { const { undo } = save([{ kind: 'instalment', rec: { ...first, deleted: true } }]); onDone(); say(`刪掉了 ${first.name}`, undo); };
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <input className="field" aria-label="買了什麼" placeholder="買了什麼？" value={d.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" />
      <label className="line"><span>總金額</span><MoneyInput label="總金額" placeholder="0" value={total} onChange={setTotal} /></label>
      <label className="line"><span>分幾期</span><input className="num" type="text" inputMode="numeric" value={d.count || ''} onChange={(e) => set({ count: Math.min(60, +e.target.value.replace(/\D/g, '')) })} /></label>
      <label className="line"><span>第一期在</span><select value={d.firstMonth} onChange={(e) => set({ firstMonth: e.target.value })}>{[...new Set([d.firstMonth, ...Array.from({ length: 39 }, (_, i) => addMonths(m, 2 - i))])].sort().reverse().map((x) => <option key={x} value={x}>{x.slice(0, 4)} 年 {+x.slice(5)} 月</option>)}</select></label>
      <label className="line"><span>用哪張卡</span><select value={d.paymentId} onChange={(e) => set({ paymentId: e.target.value })}>{livePayments(book.payments).filter((p) => p.type !== 'cash').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <CategoryPicker cats={book.categories} kind="expense" value={d.categoryId || null} onChange={(categoryId) => set({ categoryId })} />
      {money(total) > 0 && d.count > 1 && <p className="note">{each[0] === each[1] ? `每期 ${yuan(each[0])} 元` : `第一期 ${yuan(each[0])} 元，之後每期 ${yuan(each[1])} 元`}</p>}
      <div className="entry-end sticky">
        {!isNew && <SureButton className="save-side" sure="真的刪掉" onSure={remove}>刪掉</SureButton>}
        <button type="submit" className="save" disabled={!!missing}>{missing ?? (isNew ? '加進來' : '改好了')}</button>
      </div>
    </form>
  );
}
