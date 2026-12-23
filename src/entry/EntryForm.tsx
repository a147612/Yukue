import { useMemo, useRef, useState } from 'react';
import { bucketsOf, categoryFor, learned, relevant } from '../core/categories.ts';
import { today } from '../core/dates.ts';
import { sum } from '../core/money.ts';
import { entryFor, type Due } from '../core/recurring.ts';
import { suggest } from '../core/suggest.ts';
import { fold } from '../core/text.ts';
import type { Day, Entry, Lent } from '../core/types.ts';
import { getBook, newId, save, stamp, useBook } from '../data/store.ts';
import { Icon, Tick } from '../ui/Icons.tsx';
import { clock, dayNear, yuan } from '../ui/format.ts';
import { calm } from '../ui/hooks.ts';
import { cleanMoney, cx, group, money, MoneyInput, Seg, SureButton, Switch } from '../ui/parts.tsx';
import { CategoryPicker, livePayments, PayPicker } from '../ui/pickers.tsx';
import { say } from '../ui/toast.ts';

interface Draft {
  kind: Entry['kind'];
  amount: string;
  note: string;
  categoryId: string | null;
  /** The category was picked by hand, so a name no longer changes it. */
  picked: boolean;
  paymentId: string | null;
  date: Day;
  time: string;
  /** The clock was set by hand. An entry for another day has no time otherwise. */
  timed: boolean;
  lent: { person: string; amount: string; returnedOn?: Day }[];
}

const LAST_PAY = 'yukue.pay';
const lastPayment = (): string | null => {
  const ps = livePayments(getBook().payments), last = localStorage.getItem(LAST_PAY);
  return (ps.find((p) => p.id === last) ?? ps[0])?.id ?? null;
};
const blank = (date: Day = today()): Draft =>
  ({ kind: 'expense', amount: '', note: '', categoryId: null, picked: false, paymentId: lastPayment(), date, time: clock(), timed: false, lent: [] });
const from = (e: Entry): Draft => ({
  kind: e.kind, amount: String(e.amount), note: e.note, categoryId: e.categoryId, picked: true, paymentId: e.paymentId, date: e.date,
  time: e.time ?? '', timed: !!e.time, lent: (e.lent ?? []).map((l) => ({ ...l, amount: String(l.amount) })),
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
  const expense = d.kind === 'expense';
  const onTrip = d.categoryId?.startsWith('trip') ?? false;

  const ideas = useMemo(() => {
    if (!expense || (entry && fold(d.note) === fold(entry.note)) || due) return [];
    const list = suggest(relevant(book.entries, book.categories, onTrip), d.note, { date: d.date, time: d.time || clock() }, 6);
    return list.filter((s) => !(fold(s.note) === fold(d.note) && s.amount === money(d.amount)));
  }, [book, expense, entry, due, d.note, d.date, d.time, d.amount, onTrip]);

  const rename = (note: string) => {
    const more: Partial<Draft> = { note };
    if (!d.picked && note.trim()) {
      more.categoryId = expense ? categoryFor(note, book.entries, book.categories) : learned(book.entries).get(`income ${fold(note)}`) ?? null;
    }
    set(more);
  };
  const press = (k: string) => set({ amount: k === '⌫' ? d.amount.slice(0, -1) : cleanMoney(d.amount + k) });

  const amount = money(d.amount);
  const lent: Lent[] = d.lent.filter((l) => l.person.trim() && money(l.amount) > 0).map((l) => ({ person: l.person.trim(), amount: money(l.amount), ...(l.returnedOn && { returnedOn: l.returnedOn }) }));
  const lentOver = sum(lent.map((l) => l.amount)) > amount;
  const missing = amount <= 0 ? '輸入金額' : !d.categoryId ? '選一個分類' : d.lent.length > lent.length ? '填好誰要還多少' : lentOver ? '要還的比付的多' : null;

  const submit = () => {
    if (missing || busy.current) return;
    busy.current = true;
    const at = stamp();
    const base: Entry = entry ?? (due ? entryFor(due, at) : { id: newId(), createdAt: at, updatedAt: at, source: 'manual' } as Entry);
    const rec: Entry = { ...base, kind: d.kind, date: d.date, amount, note: d.note.trim(), categoryId: d.categoryId!, paymentId: expense ? d.paymentId : null };
    const time = d.timed || d.date === now ? d.time : '';
    if (time) rec.time = time; else delete rec.time;
    if (lent.length && expense) rec.lent = lent; else delete rec.lent;
    delete rec.check;
    // A bucket set for the old category would hold the entry in the wrong place.
    if (entry?.bucket && !entry.recurringId && entry.categoryId !== rec.categoryId) delete rec.bucket;
    if (expense && d.paymentId && !entry) localStorage.setItem(LAST_PAY, d.paymentId);
    const { undo } = save([{ kind: 'entry', rec }]);
    const name = rec.note || book.categories.find((c) => c.id === rec.categoryId)?.name || '';
    setSaved(true);
    setTimeout(() => {
      onDone?.();
      setSaved(false);
      busy.current = false;
      if (!onDone) setD(blank());
      say(`${entry ? '改好了' : '記下了'}，${name} ${yuan(rec.amount)} 元`, undo);
    }, calm() ? 0 : 420);
  };

  const remove = () => {
    const { undo } = save([{ kind: 'entry', rec: { ...entry!, deleted: true } }]);
    onDone?.();
    say(`刪掉了 ${entry!.note || '這筆'}`, undo);
  };

  const people = useMemo(() => [...new Set(book.entries.toSorted((a, b) => b.updatedAt - a.updatedAt).flatMap((e) => (e.deleted ? [] : e.lent ?? []).map((l) => l.person)))].slice(0, 6), [book.entries]);
  const setLent = (i: number, more: Partial<Draft['lent'][number]>) => set({ lent: d.lent.map((l, n) => (n === i ? { ...l, ...more } : l)) });

  return (
    <form className="entry-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="entry-top">
        <Seg label="支出或收入" options={[{ id: 'expense', name: '支出' }, { id: 'income', name: '收入' }]} value={d.kind} onChange={(kind) => set({ kind, categoryId: null, picked: false })} />
        <span className="when">
          <label className="when-pill">{dayNear(d.date, now)}<input type="date" aria-label="日期" value={d.date} onChange={(e) => e.target.value && set({ date: e.target.value })} /></label>
          <label className="when-pill">{d.timed || d.date === now ? d.time || '時間' : '時間'}<input type="time" aria-label="時間" value={d.time} onChange={(e) => set({ time: e.target.value, timed: !!e.target.value })} /></label>
        </span>
      </div>
      <div className="amount">
        <span className="sub">元</span>
        {keypad
          ? <output aria-label="金額" className={cx(!d.amount && 'empty')}><span key={d.amount}>{group(d.amount) || '0'}</span></output>
          : <MoneyInput label="金額" placeholder="0" value={d.amount} onChange={(v) => set({ amount: v })} />}
      </div>
      <input className="field" aria-label={expense ? '花在哪裡' : '從哪裡來'} placeholder={expense ? '花在哪裡？' : '從哪裡來？'} value={d.note} onChange={(e) => rename(e.target.value)} enterKeyHint="done" autoComplete="off" />
      {ideas.length > 0 && (
        <div className="scroll-row ideas" aria-label={d.note ? '記過的' : '這個時間常記的'}>
          {ideas.map((s) => (
            <button key={s.note} type="button" className="pill" onClick={() => set({ note: s.note, amount: String(s.amount), categoryId: s.categoryId, picked: true, ...(s.paymentId && { paymentId: s.paymentId }) })}>
              {s.note}<b>{yuan(s.amount)}</b>
            </button>
          ))}
        </div>
      )}
      <CategoryPicker cats={book.categories} kind={d.kind} value={d.categoryId} onChange={(categoryId) => set({ categoryId, picked: true })} />
      {expense && <PayPicker payments={book.payments} value={d.paymentId} onChange={(paymentId) => set({ paymentId })} />}
      {expense && (
        <div className="lend">
          <Switch on={d.lent.length > 0} onChange={(on) => set({ lent: on ? [{ person: '', amount: d.amount }] : [] })}>有幫別人先付</Switch>
          {d.lent.map((l, i) => (
            <div key={i} className="lend-row">
              <input className="field" aria-label="誰要還" placeholder="誰要還？" list="people" value={l.person} onChange={(e) => setLent(i, { person: e.target.value })} autoComplete="off" />
              <MoneyInput label="要還多少" placeholder="多少" className="field" value={l.amount} onChange={(v) => setLent(i, { amount: v })} />
              <button type="button" className="round clear" aria-label="拿掉這個人" onClick={() => set({ lent: d.lent.filter((_, n) => n !== i) })}><Icon name="close" size={16} /></button>
            </div>
          ))}
          {d.lent.length > 0 && (
            <div className="scroll-row">
              {people.filter((p) => !d.lent.some((l) => l.person === p)).map((p) => <button key={p} type="button" className="pill" onClick={() => setLent(Math.max(0, d.lent.findIndex((l) => !l.person)), { person: p })}>{p}</button>)}
              <button type="button" className="pill" onClick={() => set({ lent: d.lent.map((l) => ({ ...l, amount: String(Math.round(amount / (d.lent.length + 1))) })) })}>平分</button>
              <button type="button" className="pill" onClick={() => set({ lent: [...d.lent, { person: '', amount: '' }] })}>再加一個人</button>
            </div>
          )}
          <datalist id="people">{people.map((p) => <option key={p} value={p} />)}</datalist>
        </div>
      )}
      {keypad && (
        <div className="keys">
          {[...'123456789', '00', '0'].map((k) => <button key={k} type="button" onClick={() => press(k)}>{k}</button>)}
          <button type="button" className="del" aria-label="刪掉一個數字" onClick={() => press('⌫')}><Icon name="erase" size={24} width={1.6} /></button>
        </div>
      )}
      <div className="entry-end">
        {entry && <SureButton className="save-side" sure="真的刪掉" onSure={remove}>刪掉</SureButton>}
        <button type="submit" className="save" disabled={!!missing && !saved}>{saved ? <Tick size={26} /> : missing ?? (entry ? '改好了' : amount ? `記下 ${yuan(amount)} 元` : '記下')}</button>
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
