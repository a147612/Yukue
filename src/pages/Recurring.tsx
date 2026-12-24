import { useMemo, useState } from 'react';
import { onCard } from '../core/abroad.ts';
import { bucketsOf } from '../core/categories.ts';
import { addMonths, dayIn, dayOf, monthOf } from '../core/dates.ts';
import { findRecurring, pairs, type Found } from '../core/findRecurring.ts';
import { sum } from '../core/money.ts';
import { inMonth, monthsCovered } from '../core/recurring.ts';
import type { Book, Bucket, Category, Day, Recurring as Item, Rule } from '../core/types.ts';
import { recordDue } from '../data/daily.ts';
import { newId, save, stamp, useBook } from '../data/store.ts';
import { costOf, farFrom, PayRow, type Far } from '../entry/Abroad.tsx';
import { Icon } from '../ui/Icons.tsx';
import { dayName, monthShort, ruleText, WEEK, whole, yuan } from '../ui/format.ts';
import { useToday } from '../ui/hooks.ts';
import { Chip, LinkRow, money, MoneyInput, Panel, Seg, Sheet, SureButton, TopBar } from '../ui/parts.tsx';
import { bigs, CategoryPicker, livePayments } from '../ui/pickers.tsx';
import { say } from '../ui/toast.ts';

export type Draft = Omit<Item, 'createdAt' | 'updatedAt'>;

/** A bill or pay found in past records, as an item with the days it began and, if it has stopped, ended. */
const fromFound = (f: Found, cats: Category[]): Draft => ({
  id: newId(), name: f.name || cats.find((c) => c.id === f.categoryId)?.name || '', kind: f.kind, amount: f.amount, categoryId: f.categoryId, paymentId: null,
  bucket: f.kind !== 'expense' ? 'fixed' : bucketsOf(cats).get(f.categoryId) ?? 'fixed', rule: f.rule, mode: f.steady ? 'auto' : 'ask', start: f.start, ...(f.stopped && { end: f.lastSeen }),
});

/** Bills and pay in the records that no item covers yet. */
export function notYet(book: Book): Found[] {
  const found = findRecurring(book.entries.filter((e) => !e.recurringId), book.categories);
  const known = pairs(book.recurring.filter((r) => !r.deleted), found);
  return found.filter((f) => !known.has(f));
}

const MODE = { auto: '自動記', ask: '先問我' } as const;

export function Recurring() {
  const book = useBook(), now = useToday();
  const [draft, setDraft] = useState<{ d: Draft; isNew: boolean } | null>(null);
  const cats = new Map(book.categories.map((c) => [c.id, c]));
  const all = book.recurring.filter((r) => !r.deleted).sort((a, b) => b.amount / monthsCovered(b) - a.amount / monthsCovered(a));
  const items = all.filter((r) => !r.end || r.end >= now), over = all.filter((r) => r.end && r.end < now).sort((a, b) => b.end!.localeCompare(a.end!));
  const found = useMemo(() => (book.entries.length ? notYet(book) : []), [book]), going = found.filter((f) => !f.stopped), stopped = found.filter((f) => f.stopped);
  /** 2026/3 起，2027/2 為止. A start that is only the month it was added says nothing. */
  const span = (r: Item) => [monthOf(r.start) < addMonths(monthOf(now), -1) || r.start > now ? `${monthShort(r.start)} 起` : '', r.end && `${monthShort(r.end)} 為止`].filter(Boolean).join('，');
  const row = (r: Item) => {
    const ended = !!r.end && r.end < now;
    const note = ended ? `${ruleText(r.rule)}，${monthShort(r.start)} 到 ${monthShort(r.end!)}` : [ruleText(r.rule), MODE[r.mode], span(r)].filter(Boolean).join('，');
    return <LinkRow key={r.id} icon={<Chip cat={cats.get(r.categoryId)} />} name={r.name} note={note} value={yuan(r.amount)} onClick={() => setDraft({ d: r, isNew: false })} />;
  };
  const add = (kind: Item['kind']) => setDraft({ isNew: true, d: { id: newId(), name: '', kind, amount: 0, categoryId: '', paymentId: kind === 'expense' ? livePayments(book.payments)[0]?.id ?? null : null, bucket: 'fixed', rule: { every: 'month', interval: 1, day: dayOf(now) }, mode: 'auto', start: '', ...(kind === 'saving' && { mode: 'ask', categoryId: bigs(book.categories, kind)[0]?.id ?? '' }) } });
  const addAll = (list: Found[]) => {
    const at = stamp();
    const { undo } = save(list.map((f) => ({ kind: 'recurring', rec: { ...fromFound(f, book.categories), createdAt: at, updatedAt: at } })));
    recordDue();
    say(`加好了 ${list.length} 項`, undo);
  };
  const month = sum(items.filter((r) => r.kind === 'expense' && r.bucket === 'fixed').map((r) => r.amount / monthsCovered(r))), saved = sum(items.filter((r) => r.kind === 'saving').map((r) => r.amount / monthsCovered(r)));
  const foundPanel = (list: Found[], title: string, about: string) => list.length > 0 && (
    <Panel title={title} note={about}>
      {list.map((f) => {
        const d = fromFound(f, book.categories);
        return <LinkRow key={`${f.categoryId}${f.name}${f.amount}`} icon={<Chip cat={cats.get(f.categoryId)} />} name={d.name} note={`${ruleText(f.rule)}，${monthShort(f.start)} ${f.stopped ? `到 ${monthShort(f.lastSeen)}` : '起'}，${f.times} 次`} value={`${f.steady ? '' : '約 '}${f.kind === 'income' ? '+' : ''}${whole(f.amount)}`} onClick={() => setDraft({ d, isNew: true })} />;
      })}
      <button type="button" className="add-row" onClick={() => addAll(list)}><Icon name="plus" size={18} width={1.6} />全部加進來</button>
    </Panel>
  );
  const fromRecords = foundPanel(going, '從紀錄裡找到的', '看起來是固定的');
  return (
    <>
      <TopBar title="固定收支" />
      <div className="page-cols">
        {!items.length && fromRecords}
        <Panel title="固定支出" note={month ? `平均一個月 ${whole(month)} 元` : ''}>
          {items.filter((r) => r.kind === 'expense').map(row)}
          <button type="button" className="add-row" onClick={() => add('expense')}><Icon name="plus" size={18} width={1.6} />加一項固定支出</button>
        </Panel>
        <Panel title="固定收入">
          {items.filter((r) => r.kind === 'income').map(row)}
          <button type="button" className="add-row" onClick={() => add('income')}><Icon name="plus" size={18} width={1.6} />加一項固定收入</button>
        </Panel>
        <Panel title="存下來" note={saved ? `平均一個月 ${whole(saved)} 元` : '不算支出'}>
          {items.filter((r) => r.kind === 'saving').map(row)}
          <button type="button" className="add-row" onClick={() => add('saving')}><Icon name="plus" size={18} width={1.6} />加一項定期存的</button>
        </Panel>
        {items.length > 0 && fromRecords}
        {over.length > 0 && <Panel title="已經結束" note="不會再記">{over.map(row)}</Panel>}
        {foundPanel(stopped, '以前有，已經停了', '加進來也不會再記')}
      </div>
      <Sheet open={!!draft} onClose={() => setDraft(null)} title={draft?.isNew ? '加一項' : '改這一項'}>
        {draft && <Editor key={draft.d.id} book={book} now={now} {...draft} onDone={() => setDraft(null)} />}
      </Sheet>
    </>
  );
}

function Editor({ book, now, d: first, isNew, onDone }: { book: Book; now: Day; d: Draft; isNew: boolean; onDone: () => void }) {
  const [d, setD] = useState(first);
  const [{ amount, ...far }, setTyped] = useState(() => farFrom(first));
  const type = (more: Partial<Far & { amount: string }>) => setTyped((x) => ({ ...x, ...more }));
  const payment = d.kind === 'expense' ? book.payments.find((p) => p.id === d.paymentId) : undefined, cost = costOf(amount, far, payment);
  const set = (more: Partial<Draft>) => setD((x) => ({ ...x, ...more }));
  const { rule } = d;
  const setCategory = (categoryId: string) => set({ categoryId, ...(isNew && d.kind === 'expense' && { bucket: rule.every === 'week' ? bucketsOf(book.categories).get(categoryId) ?? 'daily' : 'fixed' }) });
  const every = (e: Rule['every']) => {
    if (e === rule.every) return;
    const day = rule.every === 'week' ? dayOf(now) : rule.day;
    if (e === 'week') set({ rule: { every: 'week', weekdays: [1, 2, 3, 4, 5] }, mode: 'ask', bucket: 'daily' });
    else set({ rule: e === 'month' ? { every: 'month', interval: 1, day } : { every: 'year', month: +now.slice(5, 7), day }, bucket: d.kind === 'expense' ? 'fixed' : d.bucket });
  };
  const missing = !d.name.trim() ? '寫個名字' : money(amount) <= 0 ? '輸入金額' : !d.categoryId ? '選一個分類' : rule.every === 'week' && !rule.weekdays.length ? '選星期幾' : null;

  const submit = () => {
    if (missing) return;
    const at = stamp(), old = book.recurring.find((r) => r.id === d.id);
    const next = { ...d, name: d.name.trim(), amount: cost.amount, start: d.start || (rule.every === 'week' ? now : `${monthOf(now)}-01`) };
    if (!next.end) delete next.end;
    if (cost.fee !== undefined) next.fee = cost.fee; else delete next.fee;
    if (cost.covered) next.covered = cost.covered; else delete next.covered;
    const rec: Item = { ...next, createdAt: old?.createdAt ?? at, updatedAt: at };
    // The day was moved after this month's was already recorded: the new day does not ask for it again.
    if (old && JSON.stringify(old.rule) !== JSON.stringify(rec.rule) && rec.rule.every !== 'week') {
      const m = monthOf(now), done = book.entries.some((e) => e.recurringId === rec.id && e.occurrence && monthOf(e.occurrence) === m);
      if (done) rec.skipped = [...new Set([...(rec.skipped ?? []), ...inMonth(rec, m)])];
    }
    const { undo } = save([{ kind: 'recurring', rec }]);
    onDone();
    const n = recordDue();
    say(n ? `改好了，順便記下 ${n} 筆` : isNew ? `加好了，${rec.name}` : '改好了', n ? undefined : undo);
  };
  const remove = () => {
    const { undo } = save([{ kind: 'recurring', rec: { ...book.recurring.find((r) => r.id === d.id)!, deleted: true } }]);
    onDone();
    say(`不再記 ${d.name}，記過的都還在`, undo);
  };
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <input className="field" aria-label="名字" placeholder={{ expense: '房租、電信、通勤…', income: '薪資、獎金…', saving: '定期定額、存款…' }[d.kind]} value={d.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" />
      <label className="line"><span>金額{d.mode === 'ask' && <span className="sub">每次記下前都能改</span>}</span><MoneyInput label="金額" placeholder="0" value={amount} onChange={(v) => type({ amount: v, fee: null })} /></label>
      <CategoryPicker cats={book.categories} kind={d.kind} value={d.categoryId || null} onChange={setCategory} />
      {d.kind === 'expense' && <PayRow payments={book.payments} value={d.paymentId} far={far} cost={cost} bill onPay={(paymentId) => { set({ paymentId }); type({ fee: null }); }} onFar={type} />}
      {!!cost.fee && <p className="note">{cost.covered ? `每次刷 ${yuan(onCard(cost))} 元，自己花的是` : '每次一共'} {yuan(cost.amount)} 元，手續費 {yuan(cost.fee)} 元在裡面。</p>}
      <Seg label="多久一次" options={[{ id: 'week', name: '每週' }, { id: 'month', name: '每月' }, { id: 'year', name: '每年' }]} value={rule.every} onChange={every} />
      {rule.every === 'week' && (
        <div role="group" aria-label="星期幾" className="weekdays">
          {[1, 2, 3, 4, 5, 6, 0].map((w) => <button key={w} type="button" className="round" aria-pressed={rule.weekdays.includes(w)} onClick={() => set({ rule: { every: 'week', weekdays: rule.weekdays.includes(w) ? rule.weekdays.filter((x) => x !== w) : [...rule.weekdays, w] } })}>{WEEK[w]}</button>)}
        </div>
      )}
      {rule.every === 'month' && <label className="line"><span>隔幾個月</span><select value={rule.interval} onChange={(e) => set({ rule: { ...rule, interval: +e.target.value } })}>{[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>{n === 1 ? '每個月' : `每 ${n} 個月`}</option>)}</select></label>}
      {rule.every === 'year' && <label className="line"><span>月份</span><select value={rule.month} onChange={(e) => set({ rule: { ...rule, month: +e.target.value } })}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1} 月</option>)}</select></label>}
      {rule.every !== 'week' && <label className="line"><span>哪一天</span><select value={rule.day} onChange={(e) => set({ rule: { ...rule, day: +e.target.value } })}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i === 30 ? '月底' : `${i + 1} 日`}</option>)}</select></label>}
      <Seg label="怎麼記" options={[{ id: 'auto', name: '到了就自動記' }, { id: 'ask', name: '到了先問我' }]} value={d.mode} onChange={(mode) => set({ mode })} />
      {d.kind === 'expense' && <label className="line"><span>從哪裡扣</span><select value={d.bucket} onChange={(e) => set({ bucket: e.target.value as Bucket })}><option value="fixed">固定花費</option><option value="daily">日常</option><option value="travel">旅遊基金</option></select></label>}
      <label className="line"><span>從哪天開始<span className="sub">以前的不會重記</span></span><input type="date" className="date" value={d.start} onChange={(e) => set({ start: e.target.value })} /></label>
      <label className="line"><span>到哪天結束<span className="sub">空著就一直記</span></span><input type="date" className="date" value={d.end ?? ''} onChange={(e) => set({ end: e.target.value || undefined })} /></label>
      {monthsCovered({ rule } as Item) > 1 && d.kind === 'expense' && cost.amount > 0 && <p className="note">每個月會先預留 {whole(cost.amount / monthsCovered({ rule } as Item))} 元，{ruleText(rule)}扣款時就不會突然少一大筆。</p>}
      {!d.start && rule.every !== 'week' && dayIn(monthOf(now), rule.day) <= now && <p className="note">這個月 {dayName(dayIn(monthOf(now), rule.day))}的如果還沒記過，會{d.mode === 'ask' ? '先問你' : '一起記下'}。</p>}
      <div className="entry-end sticky">
        {!isNew && <SureButton className="save-side" sure="真的刪掉" onSure={remove}>刪掉</SureButton>}
        <button type="submit" className="save" disabled={!!missing}>{missing ?? (isNew ? '加進來' : '改好了')}</button>
      </div>
    </form>
  );
}
