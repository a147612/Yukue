import { useState } from 'react';
import { rateOf } from '../core/abroad.ts';
import type { Payment } from '../core/types.ts';
import { newId, save, stamp, useBook } from '../data/store.ts';
import { Icon } from '../ui/Icons.tsx';
import { yuan } from '../ui/format.ts';
import { LinkRow, money, MoneyInput, Panel, Sheet, SureButton, TopBar } from '../ui/parts.tsx';
import { livePayments } from '../ui/pickers.tsx';
import { say } from '../ui/toast.ts';

export function Payments() {
  const book = useBook(), list = livePayments(book.payments);
  const [draft, setDraft] = useState<Payment | null>(null);
  const note = (p: Payment) => (p.type === 'cash' ? '' : [p.statementDay && `${p.statementDay >= 31 ? '月底' : `${p.statementDay} 日`}結帳`, p.creditLimit && `額度 ${yuan(p.creditLimit)}`].filter(Boolean).join('，') || '還沒填結帳日');
  return (
    <>
      <TopBar title="支付方式" />
      <div className="page-cols">
        <Panel>
          {list.map((p) => <LinkRow key={p.id} icon={<span className="chip"><Icon name={p.type === 'cash' ? 'cash' : 'card'} size={19} /></span>} name={p.name} note={note(p)} onClick={() => setDraft(p)} />)}
          <button type="button" className="add-row" onClick={() => setDraft({ id: newId(), createdAt: 0, updatedAt: 0, name: '', type: 'card', sortOrder: Math.max(0, ...list.map((p) => p.sortOrder + 1)) })}><Icon name="plus" size={18} width={1.6} />加一張信用卡</button>
        </Panel>
        <p className="note">LINE Pay、Apple Pay 這些最後都是刷卡，記成信用卡就好。在國外刷卡，或在國外的網站付台幣，銀行都會加收手續費，記一筆的時候選「國外刷卡」就會一起算。</p>
      </div>
      <Sheet open={!!draft} onClose={() => setDraft(null)} title={draft?.createdAt ? '改支付方式' : '加信用卡'}>{draft && <Editor key={draft.id} first={draft} only={list.filter((p) => p.type === 'card').length < 2} onDone={() => setDraft(null)} />}</Sheet>
    </>
  );
}

/** `only`: the one card there is, which stays, since what is paid by phone goes to it. */
function Editor({ first, only, onDone }: { first: Payment; only: boolean; onDone: () => void }) {
  const isNew = !first.createdAt;
  const [d, setD] = useState(first);
  const [limit, setLimit] = useState(first.creditLimit ? String(first.creditLimit) : '');
  const [rate, setRate] = useState(String(rateOf(first)));
  const set = (more: Partial<Payment>) => setD((x) => ({ ...x, ...more }));
  const submit = () => {
    if (!d.name.trim()) return;
    const at = stamp();
    const rec: Payment = { id: d.id, name: d.name.trim(), type: d.type, sortOrder: d.sortOrder, createdAt: first.createdAt || at, updatedAt: at };
    if (d.type === 'card' && d.statementDay) rec.statementDay = d.statementDay;
    if (d.type === 'card' && money(limit)) rec.creditLimit = money(limit);
    if (d.type === 'card' && rate) rec.feeRate = Math.min(money(rate), 20);
    const { undo } = save([{ kind: 'payment', rec }]);
    onDone();
    say(isNew ? `加好了，${rec.name}` : '改好了', undo);
  };
  const remove = () => { const { undo } = save([{ kind: 'payment', rec: { ...first, deleted: true } }]); onDone(); say(`拿掉了 ${first.name}，記過的都還在`, undo); };
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <input className="field" aria-label="名字" placeholder={d.type === 'cash' ? '現金' : '星海卡、月光卡…'} value={d.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" />
      {d.type === 'card' && <label className="line"><span>結帳日<span className="sub">對帳單的時候用</span></span><select value={d.statementDay ?? 0} onChange={(e) => set({ statementDay: +e.target.value || undefined })}><option value={0}>還沒填</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i === 30 ? '月底' : `${i + 1} 日`}</option>)}</select></label>}
      {d.type === 'card' && <label className="line"><span>信用額度<span className="sub">看分期佔了多少</span></span><MoneyInput label="信用額度" placeholder="不填" value={limit} onChange={setLimit} /></label>}
      {d.type === 'card' && <label className="line"><span>國外交易手續費<span className="sub">幾 %，不收就填 0</span></span><MoneyInput label="國外交易手續費，百分之幾" placeholder="1.5" value={rate} onChange={setRate} /></label>}
      <div className="entry-end sticky">
        {!isNew && d.type === 'card' && !only && <SureButton className="save-side" sure="真的拿掉" onSure={remove}>拿掉</SureButton>}
        <button type="submit" className="save" disabled={!d.name.trim()}>{!d.name.trim() ? '寫個名字' : isNew ? '加進來' : '改好了'}</button>
      </div>
    </form>
  );
}
