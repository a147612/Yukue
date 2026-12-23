import { useState } from 'react';
import type { Book, Payment } from '../core/types.ts';
import { newId, save, stamp, useBook } from '../data/store.ts';
import { Icon } from '../ui/Icons.tsx';
import { yuan } from '../ui/format.ts';
import { LinkRow, money, MoneyInput, Panel, Seg, Sheet, SureButton, TopBar } from '../ui/parts.tsx';
import { livePayments } from '../ui/pickers.tsx';
import { say } from '../ui/toast.ts';

const TYPES = [{ id: 'cash', name: '現金' }, { id: 'card', name: '信用卡' }, { id: 'wallet', name: '行動支付' }] as const;

export function Payments() {
  const book = useBook(), list = livePayments(book.payments);
  const [draft, setDraft] = useState<Payment | null>(null);
  const note = (p: Payment) => (p.type === 'cash' ? '' : p.type === 'card'
    ? [p.statementDay && `${p.statementDay >= 31 ? '月底' : `${p.statementDay} 日`}結帳`, p.creditLimit && `額度 ${yuan(p.creditLimit)}`].filter(Boolean).join('，') || '還沒填結帳日'
    : p.cardId ? `從${book.payments.find((x) => x.id === p.cardId)?.name ?? '信用卡'}扣` : '');
  return (
    <>
      <TopBar title="支付方式" />
      <div className="page-cols">
        <Panel>
          {list.map((p) => <LinkRow key={p.id} icon={<span className="chip"><Icon name={p.type === 'cash' ? 'cash' : 'card'} size={19} /></span>} name={p.name} note={note(p)} onClick={() => setDraft(p)} />)}
          <button type="button" className="add-row" onClick={() => setDraft({ id: newId(), createdAt: 0, updatedAt: 0, name: '', type: 'card', sortOrder: Math.max(0, ...list.map((p) => p.sortOrder + 1)) })}><Icon name="plus" size={18} width={1.6} />加一種</button>
        </Panel>
      </div>
      <Sheet open={!!draft} onClose={() => setDraft(null)} title={draft?.createdAt ? '改支付方式' : '加支付方式'}>{draft && <Editor key={draft.id} book={book} first={draft} onDone={() => setDraft(null)} />}</Sheet>
    </>
  );
}

function Editor({ book, first, onDone }: { book: Book; first: Payment; onDone: () => void }) {
  const isNew = !first.createdAt, cards = livePayments(book.payments).filter((p) => p.type === 'card' && p.id !== first.id);
  const [d, setD] = useState(first);
  const [limit, setLimit] = useState(first.creditLimit ? String(first.creditLimit) : '');
  const set = (more: Partial<Payment>) => setD((x) => ({ ...x, ...more }));
  const submit = () => {
    if (!d.name.trim()) return;
    const at = stamp();
    const rec: Payment = { id: d.id, name: d.name.trim(), type: d.type, sortOrder: d.sortOrder, createdAt: first.createdAt || at, updatedAt: at };
    if (d.type === 'card' && d.statementDay) rec.statementDay = d.statementDay;
    if (d.type === 'card' && money(limit)) rec.creditLimit = money(limit);
    if (d.type === 'wallet' && d.cardId) rec.cardId = d.cardId;
    const { undo } = save([{ kind: 'payment', rec }]);
    onDone();
    say(isNew ? `加好了，${rec.name}` : '改好了', undo);
  };
  const remove = () => { const { undo } = save([{ kind: 'payment', rec: { ...first, deleted: true } }]); onDone(); say(`拿掉了 ${first.name}，記過的都還在`, undo); };
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <input className="field" aria-label="名字" placeholder="星海卡、街口…" value={d.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" />
      <Seg label="種類" options={[...TYPES]} value={d.type} onChange={(type) => set({ type })} />
      {d.type === 'card' && <label className="line"><span>結帳日<span className="sub">對帳單的時候用</span></span><select value={d.statementDay ?? 0} onChange={(e) => set({ statementDay: +e.target.value || undefined })}><option value={0}>還沒填</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i === 30 ? '月底' : `${i + 1} 日`}</option>)}</select></label>}
      {d.type === 'card' && <label className="line"><span>信用額度<span className="sub">看分期佔了多少</span></span><MoneyInput label="信用額度" placeholder="不填" value={limit} onChange={setLimit} /></label>}
      {d.type === 'wallet' && <label className="line"><span>從哪張卡扣</span><select value={d.cardId ?? ''} onChange={(e) => set({ cardId: e.target.value || undefined })}><option value="">沒有綁卡</option>{cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      <div className="entry-end sticky">
        {!isNew && livePayments(book.payments).length > 1 && <SureButton className="save-side" sure="真的拿掉" onSure={remove}>拿掉</SureButton>}
        <button type="submit" className="save" disabled={!d.name.trim()}>{!d.name.trim() ? '寫個名字' : isNew ? '加進來' : '改好了'}</button>
      </div>
    </form>
  );
}
