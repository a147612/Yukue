import { useMemo, useRef, useState } from 'react';
import { likelyAbroad } from '../core/abroad.ts';
import { bucketsOf, categoryFor, learned, relevant } from '../core/categories.ts';
import { today } from '../core/dates.ts';
import { frontedIn } from '../core/money.ts';
import { byHand } from '../core/owner.ts';
import { entryFor, type Due } from '../core/recurring.ts';
import { forAmount, namesFor, savingNames, suggest, type Suggestion } from '../core/suggest.ts';
import { fold } from '../core/text.ts';
import type { Day, Entry } from '../core/types.ts';
import { getBook, newId, save, stamp, useBook } from '../data/store.ts';
import { Icon, Tick } from '../ui/Icons.tsx';
import { clock, dayNear, movedLine, yuan } from '../ui/format.ts';
import { calm } from '../ui/hooks.ts';
import { cleanMoney, cx, group, money, MoneyInput, Seg, SureButton } from '../ui/parts.tsx';
import { bigs, CategoryPicker, livePayments, Tinted } from '../ui/pickers.tsx';
import { say } from '../ui/toast.ts';
import { costOf, farFrom, NEAR, PayRow, type Far } from './Abroad.tsx';
import { ForOthers, frontedFrom, partsFrom, type Part } from './ForOthers.tsx';

interface Draft extends Far {
  kind: Entry['kind'];
  /** 拿回來 of what was put aside. */
  back: boolean;
  /** As typed: without the fee for paying abroad, unless `inside` says so, and with what was paid for others. */
  amount: string;
  /** The amount was typed, not filled in along with a name: names are looked up by it, and picking one leaves it alone. */
  typed: boolean;
  /** 幫別人墊. Empty: all of it was mine. */
  others: Part[];
  note: string;
  categoryId: string | null;
  /** The category was picked by hand, so a name no longer changes it. */
  picked: boolean;
  paymentId: string | null;
  date: Day;
  time: string;
  /** The clock was set by hand. An entry for another day has no time otherwise. */
  timed: boolean;
}

const LAST_PAY = 'yukue.pay';
const lastPayment = (): string | null => {
  const ps = livePayments(getBook().payments), last = localStorage.getItem(LAST_PAY);
  return (ps.find((p) => p.id === last) ?? ps[0])?.id ?? null;
};
const blank = (date: Day = today()): Draft =>
  ({ ...NEAR, kind: 'expense', back: false, amount: '', typed: false, others: [], note: '', categoryId: null, picked: false, paymentId: lastPayment(), date, time: clock(), timed: false });
const from = (e: Entry): Draft => ({
  ...farFrom(e), typed: true, others: partsFrom(e), kind: e.kind, back: !!e.back, note: e.note, categoryId: e.categoryId,
  // A notification that named no shop leaves the category open too.
  picked: !(e.check && e.categoryId === 'other'), paymentId: e.paymentId, date: e.date,
  time: e.time ?? '', timed: !!e.time,
  // A notification that named only 日幣: the price in 台幣 is still to be typed.
  ...(!e.amount && e.foreign && !e.fronted && { abroad: true }),
});

/** 記一筆. The same form writes a new entry, changes one, and looks over a planned one. */
export function EntryForm({ entry, due, date, keypad, onDone }: { entry?: Entry; due?: Due; date?: Day; keypad?: boolean; onDone?: () => void }) {
  const book = useBook();
  const start = () => (entry ? from(entry) : due ? from(entryFor(due, 0)) : blank(date));
  const [d, setD] = useState<Draft>(start);
  const [saved, setSaved] = useState(false);
  const busy = useRef(false);
  const set = (more: Partial<Draft>) => setD((x) => ({ ...x, ...more }));
  const now = today();
  const expense = d.kind === 'expense', saving = d.kind === 'saving', back = saving && d.back;
  const onTrip = d.categoryId?.startsWith('trip') ?? false;
  const payment = expense ? book.payments.find((p) => p.id === d.paymentId) : undefined;
  const likely = useMemo(() => likelyAbroad(book, d), [book, d]);
  const split = expense && d.others.length > 0, fronted = split ? frontedFrom(d.others) : [], others = frontedIn({ fronted });
  const cost = costOf(d.amount, d, payment, likely, others), { amount } = cost;

  const named = !!d.note.trim(), typed = d.typed ? money(d.amount) : 0;
  const fits = useMemo(() => (expense && !entry && !due && !named && typed > 0 ? forAmount(relevant(byHand(book, now), book.categories, onTrip), typed, now) : undefined), [book, now, expense, entry, due, named, typed, onTrip]);
  // A price on a button is what it fills in. Without one the amount stays as it is.
  const priced = !entry && (!typed || fits?.fit === 'begins');
  const ideas = useMemo(() => {
    if (fits !== undefined) return fits?.list ?? [];
    if (!expense || (entry?.note && fold(d.note) === fold(entry.note)) || due) return [];
    if (entry && !named) return namesFor(entry, book, now, 8);
    const list = suggest(relevant(named ? book.entries : byHand(book, now), book.categories, onTrip), d.note, now, named ? 6 : 8);
    return list.filter((s) => !(fold(s.note) === fold(d.note) && (!priced || s.amount === amount)));
  }, [book, now, expense, entry, due, d.note, named, amount, priced, fits, onTrip]);
  const pick = (s: Suggestion) => set({
    note: s.note, categoryId: s.categoryId, picked: true,
    ...(priced && { ...NEAR, amount: String(s.amount), typed: false }),
    // Of the same price, so this only adds the fee it had.
    ...((priced || (fits?.fit === 'same' && !split)) && s.fee !== undefined && farFrom(s)),
    ...(!entry && s.paymentId && { paymentId: s.paymentId }),
  });

  const kept = useMemo(() => (saving && !due ? savingNames(book, now).filter((s) => fold(s.note) !== fold(d.note)) : []), [book, now, saving, due, d.note]);

  const cats = useMemo(() => new Map(book.categories.map((c) => [c.id, c])), [book.categories]);
  const rename = (note: string) => {
    const more: Partial<Draft> = { note };
    if (!d.picked && note.trim()) {
      more.categoryId = (expense ? categoryFor(note, book.entries, book.categories) : learned(book.entries).get(`${d.kind} ${fold(note)}`)) ?? entry?.categoryId ?? (saving ? d.categoryId : null);
    }
    set(more);
  };
  // Nearly always the same one of two or three, so the first is there already.
  const turn = (kind: Entry['kind']) => set({ kind, back: false, categoryId: kind === 'saving' ? bigs(book.categories, kind)[0]?.id ?? null : null, picked: false });
  // A fee typed for one amount says nothing about the next.
  const type = (amount: string) => set({ amount, typed: !!amount, fee: null });
  const press = (k: string) => type(k === '⌫' ? d.amount.slice(0, -1) : cleanMoney(d.amount + k));

  const ask = expense ? '花在哪裡' : back ? '從哪裡拿回來' : saving ? '存到哪裡' : '從哪裡來';
  const missing = money(d.amount) <= 0 ? '輸入金額' : others > money(d.amount) ? '墊的比整筆還多' : !d.categoryId ? '選一個分類' : null;

  const submit = () => {
    if (missing || busy.current) return;
    busy.current = true;
    const at = stamp();
    const base: Entry = entry ?? (due ? entryFor(due, at) : { id: newId(), createdAt: at, updatedAt: at, source: 'manual' } as Entry);
    const rec: Entry = { ...base, kind: d.kind, date: d.date, amount, note: d.note.trim(), categoryId: d.categoryId!, paymentId: expense ? d.paymentId : null };
    const time = d.timed || d.date === now ? d.time : '';
    if (time) rec.time = time; else delete rec.time;
    if (cost.fee !== undefined) rec.fee = cost.fee; else delete rec.fee;
    if (cost.covered) rec.covered = cost.covered; else delete rec.covered;
    if (fronted.length) rec.fronted = fronted; else delete rec.fronted;
    if (back) rec.back = true; else delete rec.back;
    delete rec.check;
    // A bucket set for the old category would hold the entry in the wrong place.
    if (entry?.bucket && !entry.recurringId && entry.categoryId !== rec.categoryId) delete rec.bucket;
    if (expense && d.paymentId && !entry) localStorage.setItem(LAST_PAY, d.paymentId);
    const { undo, saved: kept } = save([{ kind: 'entry', rec }]);
    const got = kept.find((c) => c.rec.id === rec.id)!.rec as Entry, name = rec.note || book.categories.find((c) => c.id === rec.categoryId)?.name || '';
    setSaved(true);
    setTimeout(() => {
      onDone?.();
      setSaved(false);
      busy.current = false;
      if (!onDone) setD(blank());
      say(`${entry ? '改好了' : '記下了'}，${others ? `自己花 ${yuan(rec.amount)} 元，墊 ${yuan(others)} 元` : `${name} ${yuan(got.amount)} 元`}${movedLine(kept)}`, undo);
    }, calm() ? 0 : 420);
  };

  const remove = () => {
    const { undo } = save([{ kind: 'entry', rec: { ...entry!, deleted: true } }]);
    onDone?.();
    say(`刪掉了 ${entry!.note || '這筆'}`, undo);
  };

  return (
    <form className="entry-form" data-draft={(!entry && !due && (d.amount || d.note)) || undefined} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="entry-top">
        <Seg label="支出、收入或存下來" options={[{ id: 'expense', name: '支出' }, { id: 'income', name: '收入' }, { id: 'saving', name: '存下來' }]} value={d.kind} onChange={turn} />
        <span className="when">
          <label className="when-pill">{dayNear(d.date, now)}<input type="date" aria-label="日期" value={d.date} onChange={(e) => e.target.value && set({ date: e.target.value })} /></label>
          <label className="when-pill">{d.timed || d.date === now ? d.time || '時間' : '時間'}<input type="time" aria-label="時間" value={d.time} onChange={(e) => set({ time: e.target.value, timed: !!e.target.value })} /></label>
        </span>
      </div>
      <div className={cx('amount', split && 'whole', d.amount.length > 5 && 'long')}>
        {expense && <button type="button" className="pill" aria-pressed={split} onClick={() => set({ others: split ? [] : [{ person: '', amount: '' }], fee: null })}>幫別人墊</button>}
        {saving && <button type="button" className="pill" aria-pressed={back} onClick={() => set({ back: !back })}>拿回來</button>}
        {split && <span className="sub">整筆</span>}
        {keypad
          ? <output aria-label="金額" className={cx(!d.amount && 'empty')}><span key={d.amount}>{group(d.amount) || '0'}</span></output>
          : <MoneyInput label="金額" placeholder="0" value={d.amount} onChange={type} />}
        <span className="sub">元</span>
      </div>
      {split && <ForOthers whole={money(d.amount)} parts={d.others} saved={!!entry} onChange={(next) => set({ others: next, ...(frontedIn({ fronted: frontedFrom(next) }) !== others && { fee: null }) })} />}
      <input className="field" aria-label={ask} placeholder={`${ask}？`} value={d.note} onChange={(e) => rename(e.target.value)} enterKeyHint="done" autoComplete="off" />
      {(ideas.length > 0 || fits === null) && (
        <div className="scroll-row ideas" aria-label={named ? '記過的' : fits ? '符合金額的' : '最常記的'}>
          {fits === null ? <span className="sub">沒記過這個金額</span> : fits?.fit === 'near' && <span className="sub">差不多的</span>}
          {ideas.map((s) => (
            <button key={s.note} type="button" className="pill" onClick={() => pick(s)}>
              <Tinted cat={cats.get(s.categoryId)} size={17} />{s.label ?? s.note}{priced && <b>{yuan(s.amount)}</b>}
            </button>
          ))}
        </div>
      )}
      {kept.length > 0 && (
        <div className="scroll-row ideas" aria-label="存過的">
          {kept.map((s) => <button key={s.note} type="button" className="pill" onClick={() => set({ note: s.note, categoryId: s.categoryId, picked: true })}><Tinted cat={cats.get(s.categoryId)} size={17} />{s.note}</button>)}
        </div>
      )}
      <CategoryPicker cats={book.categories} kind={d.kind} value={d.categoryId} onChange={(categoryId) => set({ categoryId, picked: true })} />
      {expense && <PayRow payments={book.payments} value={d.paymentId} far={d} cost={cost} onPay={(paymentId) => set({ paymentId, fee: null })} onFar={set} />}
      {keypad && (
        <div className="keys">
          {[...'123456789', '00', '0'].map((k) => <button key={k} type="button" onClick={() => press(k)}>{k}</button>)}
          <button type="button" className="del" aria-label="刪掉一個數字" onClick={() => press('⌫')}><Icon name="erase" size={24} width={1.6} /></button>
        </div>
      )}
      <div className={cx('entry-end', keypad && 'sticky')}>
        {entry && <SureButton className="save-side" sure="真的刪掉" onSure={remove}>刪掉</SureButton>}
        <button type="submit" className="save" disabled={!!missing && !saved}>{saved ? <Tick size={26} /> : missing ?? (others ? `${entry ? '改好了' : '記下'}，自己花 ${yuan(amount)} 元` : entry ? (cost.fee ? `改好了，一共 ${yuan(amount)} 元` : '改好了') : amount ? `記下 ${yuan(amount)} 元` : '記下')}</button>
      </div>
      {entry && <EntryFacts entry={entry} />}
    </form>
  );
}

/** Where a record came from, when it was not typed in. */
function EntryFacts({ entry }: { entry: Entry }) {
  const { categories } = useBook();
  const bucket = entry.bucket ?? bucketsOf(categories).get(entry.categoryId) ?? 'daily';
  const facts = [
    { fixed: '算在固定花費', daily: '', travel: '算在旅遊基金' }[bucket],
    { manual: '', import: '從罐頭記帳匯入', recurring: '固定收支', notice: '從通知記下', claude: 'Claude 記的' }[entry.source],
  ].filter(Boolean);
  if (entry.kind !== 'expense') return null;
  return (
    <>
      {facts.length > 0 && <p className="sub facts">{facts.join('，')}</p>}
      {entry.notice && <p className="note notice">{entry.notice.text}</p>}
    </>
  );
}
