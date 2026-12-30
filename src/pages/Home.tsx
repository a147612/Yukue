import { useMemo, useState, type ReactNode } from 'react';
import { isGuess, unguessed } from '../core/bills.ts';
import { summarize } from '../core/budget.ts';
import { categoryFor, relevant } from '../core/categories.ts';
import { addDays, addMonths, dayIn, daysBetween, daysInMonth, monthOf, weekday } from '../core/dates.ts';
import { cost, owedBy, sum } from '../core/money.ts';
import { maybeSame } from '../core/notice.ts';
import { placer } from '../core/owner.ts';
import { due, entryFor, upcoming, type Due } from '../core/recurring.ts';
import { otherWays } from '../core/shops.ts';
import { namesFor, suggest } from '../core/suggest.ts';
import { fold } from '../core/text.ts';
import type { Book, Category, Day, Entry, Month } from '../core/types.ts';
import { save, stamp, useBook, type Change } from '../data/store.ts';
import { EntryForm } from '../entry/EntryForm.tsx';
import { EntryRow } from '../entry/EntryRow.tsx';
import { openEntry } from '../entry/sheet.ts';
import { Icon, Tick } from '../ui/Icons.tsx';
import { dayLong, dayName, dayNear, monthLong, movedLine, newestFirst, WEEK, whole, yuan } from '../ui/format.ts';
import { calm, useDesk, useNear, useToday } from '../ui/hooks.ts';
import { MARKS, markOf, steps } from '../ui/marks.ts';
import { useLook } from '../ui/theme.ts';
import { Chip, cx, LinkRow, money, MoneyInput, Panel, Roll } from '../ui/parts.tsx';
import { Tinted } from '../ui/pickers.tsx';
import { say } from '../ui/toast.ts';
import { putAway } from '../ui/typing.ts';
import { Split } from './Budget.tsx';
import { Hero } from './Hero.tsx';

export function Home() {
  const book = useBook(), now = useToday(), desk = useDesk();
  const s = useMemo(() => summarize(book, now), [book, now]);
  const left = daysBetween(now, dayIn(monthOf(now), 31)) + 1;
  const planned = s.plan > 0;
  // What waits for an answer comes before what was spent, since an answer may add to it.
  const top = <><Hero s={s} now={now} left={left} /><Begin book={book} /><Checks book={book} now={now} /><Pending book={book} now={now} /><Today book={book} now={now} /></>;
  if (desk) {
    return (
      <div className="cols-3">
        <div className="col">{top}{planned && <Split s={s} />}<Owing book={book} /><Soon book={book} now={now} /></div>
        <Calendar book={book} now={now} perDay={s.daily / daysInMonth(s.month)} />
        <Panel title="記一筆" className="form-panel"><EntryForm /></Panel>
      </div>
    );
  }
  return <div className="col">{top}<Calendar book={book} now={now} perDay={s.daily / daysInMonth(s.month)} /><Owing book={book} /><Soon book={book} now={now} /></div>;
}

/** 今天花了: all that was spent today, with bills and trips, since the sum is that of the list. What each took is told once there is more than one of them: 今天還能花 goes by 日常 alone. Before the first record of the day, the last day with any stands under it. */
function Today({ book, now }: { book: Book; now: Day }) {
  const [all, setAll] = useState(false);
  const cats = useMemo(() => new Map(book.categories.map((c) => [c.id, c])), [book.categories]);
  const list = useMemo(() => book.entries.filter((e) => !e.deleted && e.kind === 'expense' && e.date === now && (e.amount > 0 || e.fronted)).sort(newestFirst), [book.entries, now]);
  const place = useMemo(() => placer(book), [book]);
  const parts = ([['daily', '日常'], ['fixed', '固定'], ['travel', '旅遊']] as const).map(([id, name]) => ({ name, spent: sum(list.filter((e) => place(e) === id).map(cost)) })).filter((x) => x.spent > 0);
  const last = useMemo(() => {
    const before = list.length ? [] : book.entries.filter((e) => !e.deleted && e.kind === 'expense' && e.date < now && cost(e) > 0);
    const date = before.reduce((d, e) => (e.date > d ? e.date : d), '');
    return date && { date, spent: sum(before.filter((e) => e.date === date).map(cost)) };
  }, [book.entries, list, now]);
  // One more than fits is shown rather than counted.
  const shown = all || list.length <= 6 ? list : list.slice(0, 5);
  return (
    <section className={cx('panel today-list', !list.length && 'today-empty')} aria-label="今天花了">
      <header className="tally"><h2>今天花了</h2><Roll value={sum(list.map(cost))} /></header>
      {parts.length > 1 && <p className="sub">{parts.map((x) => `${x.name} ${whole(x.spent)}`).join('，')}</p>}
      {last && <p className="last"><span>{dayNear(last.date, now)}花了</span><span>{whole(last.spent)}</span></p>}
      {shown.map((e) => <EntryRow key={e.id} e={e} cat={cats.get(e.categoryId)} />)}
      {shown.length < list.length && <button type="button" className="add-here" onClick={() => setAll(true)}>還有 {list.length - shown.length} 筆</button>}
    </section>
  );
}

/** 先做這幾件事: what a new book still needs before 「還能花」 means anything. */
function Begin({ book }: { book: Book }) {
  const any = (xs: { deleted?: boolean }[]) => xs.some((x) => !x.deleted);
  const todo = [
    !any(book.entries) && { href: '/settings/data', icon: 'down' as const, name: '搬以前的紀錄進來', note: '罐頭記帳匯出的檔案可以直接用' },
    !any(book.recurring) && { href: '/settings/recurring', icon: 'repeat' as const, name: '加上固定收支', note: '薪資、房租、訂閱，會先從還能花的錢扣掉' },
    !any(book.budgets) && { href: '/budget', icon: 'budget' as const, name: '設每個月的目標', note: '先設一個總額就好，之後每個月自動延續' },
  ].filter((x) => x !== false);
  if (!todo.length) return null;
  return <Panel title="開始之前">{todo.map((t) => <LinkRow key={t.href} href={t.href} icon={<span className="chip"><Icon name={t.icon} size={19} /></span>} name={t.name} note={t.note} />)}</Panel>;
}

/** 通知記的: recorded from a notification, and not looked at yet. One that says two things, like UBER, is taken for what it mostly is, and one that says only a sum for the bill it goes with. What else it may have been is one tap away. */
function Checks({ book, now }: { book: Book; now: Day }) {
  const [gone, setGone] = useState<Record<string, 'yes' | 'no'>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const list = useMemo(() => book.entries.filter((e) => e.check && !e.deleted).sort(newestFirst), [book.entries]);
  const cats = new Map(book.categories.map((c) => [c.id, c])), ways = new Map(book.payments.map((p) => [p.id, p.name]));
  if (!list.length) return null;
  const looked = ({ check: _, ...e }: Entry): Entry => e;
  const answer = (es: Entry[], yes: boolean) => {
    putAway();
    setGone((g) => ({ ...g, ...Object.fromEntries(es.map((e) => [e.id, yes ? 'yes' : 'no'])) }));
    setTimeout(() => {
      const { undo, saved } = save(es.map((e) => ({ kind: 'entry', rec: yes ? looked(e) : { ...e, deleted: true } })));
      setGone({});
      setNotes({});
      // A name may bring a fee along.
      const one = yes ? saved.find((c) => c.rec.id === es[0].id)!.rec as Entry : es[0], what = es.length > 1 ? `${es.length} 筆` : `${one.note ? `「${one.note}」` : '這筆'} ${yuan(one.amount)} 元`;
      say(yes ? `確認了，${what}${es.length > 1 ? '' : movedLine(saved)}` : `拿掉了${what}`, undo);
    }, calm() ? 0 : 460);
  };
  const ready = list.filter((e) => e.amount > 0), shown = list.slice(0, 3), asked = shown.find((e) => (!e.note || isGuess(e) || otherWays(e).length > 0) && e.amount > 0 && !gone[e.id]);
  return (
    <section aria-label="通知記的，等你看過" className="pending">
      {shown.map((e) => {
        const twin = maybeSame(e, book.entries), g = gone[e.id], typed = (notes[e.id] ?? '').trim(), guess = typed ? categoryFor(typed, book.entries, book.categories) : null;
        // Called something else than the bill it was taken for, it is only the sum again.
        const x = typed && fold(typed) !== fold(e.note) ? unguessed(e) : e;
        const cat = cats.get(guess ?? e.categoryId), name = typed || e.note || (e.categoryId === 'other' ? '' : cat?.name ?? ''), called = name || '這筆';
        const about = !e.amount && e.foreign ? `${e.foreign.currency} ${yuan(e.foreign.amount)}，補上台幣金額` : twin ? `和你記的「${twin.note || '一筆'}」一樣金額，是同一筆嗎？` : `${isGuess(x) ? '看起來是固定花費' : ways.get(e.paymentId ?? '') ?? e.notice?.from ?? ''}，${dayNear(e.date, now)} ${e.time ?? ''}${x.fee ? `，含國外手續費 ${yuan(x.fee)} 元` : ''}`;
        const yes = () => {
          if (!e.amount) openEntry({ is: 'edit', entry: e });
          // A new name that says nothing: its category is one tap away in the form.
          else if (typed && !guess) { openEntry({ is: 'edit', entry: { ...e, note: typed } }); setNotes({}); }
          else answer([{ ...e, ...(typed && { note: typed, categoryId: guess! }) }], true);
        };
        return (
          <div key={e.id} className={cx('ask', g && `ask-${g}`)}>
            <button type="button" className="ask-body" onClick={() => openEntry({ is: 'edit', entry: e })}>
              <Chip cat={cat} size={40} icon={21} />
              <span className="row-main"><span>{[name || (!x.amount && '一筆消費'), x.amount > 0 && `${yuan(x.amount)} 元`].filter(Boolean).join('　')}</span><span className="sub">{about}</span></span>
            </button>
            <button type="button" className="round big soft" aria-label={`拿掉 ${called}`} disabled={!!g} onClick={() => answer([e], false)}><Icon name="close" size={18} width={1.6} /></button>
            <button type="button" className="round big ink" aria-label={`確認 ${called}`} disabled={!!g} onClick={yes}>{g === 'yes' ? <Tick size={20} /> : <Icon name="check" size={20} width={1.9} />}</button>
            {e === asked && <Where entry={e} book={book} now={now} note={notes[e.id] ?? ''} onNote={(v) => setNotes((x) => ({ ...x, [e.id]: v }))} onEnter={yes} onPick={(s) => answer([{ ...e, ...s }], true)} />}
          </div>
        );
      })}
      {list.length > 3 && <div className="ask-rest"><span className="sub">通知還記了 {list.length - 3} 筆</span>{ready.length > 0 && <button type="button" className="pill" onClick={() => answer(ready, true)}>全部確認</button>}</div>}
    </section>
  );
}

/** 花在哪裡: a card paid with by itself sends no name, so it is filled in on the spot, mostly with one tap. For a delivery it is what was eaten. */
function Where({ entry, book, now, note, onNote, onEnter, onPick }: { entry: Entry; book: Book; now: Day; note: string; onNote: (v: string) => void; onEnter: () => void; onPick: (s: { note: string; categoryId: string }) => void }) {
  const cats = new Map(book.categories.map((c) => [c.id, c]));
  const ideas = useMemo(() => (note.trim() ? suggest(relevant(book.entries, book.categories, false), note, now, 6) : namesFor(entry, book, now)), [entry, book, now, note]);
  const ask = isGuess(entry) ? '不是的話，花在哪裡' : entry.note ? '吃了什麼' : '花在哪裡', taps = ideas.length > 0 && <div className="scroll-row ideas" aria-label="點一下就確認">{ideas.map((s) => <button key={s.note} type="button" className="pill" onClick={() => onPick({ note: s.note, categoryId: s.categoryId })}><Tinted cat={cats.get(s.categoryId)} size={17} />{s.label ?? s.note}</button>)}</div>;
  return (
    <form className="ask-where" onSubmit={(e) => { e.preventDefault(); if (note.trim()) onEnter(); }}>
      <input className="field" aria-label={ask} placeholder={`${ask}？`} value={note} onChange={(e) => onNote(e.target.value)} enterKeyHint="done" autoComplete="off" />
      {taps}
    </form>
  );
}

/** 等你確認: planned items that ask first. What was put aside is never quite the planned sum, so its amount is typed right here, and it comes first: 全部記下 further down does not ask. */
function Pending({ book, now }: { book: Book; now: Day }) {
  const [gone, setGone] = useState<Record<string, 'yes' | 'no'>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const list = useMemo(() => due(book.recurring, book.entries, now).ask.toReversed().sort((a, b) => +(b.item.kind === 'saving') - +(a.item.kind === 'saving')), [book, now]);
  const cats = new Map(book.categories.map((c) => [c.id, c]));
  const keyOf = (d: Due) => `${d.item.id} ${d.date}`;
  const amountOf = (d: Due) => money(typed[keyOf(d)] ?? String(d.item.amount));
  if (!list.length) return null;

  const answer = (ds: Due[], yes: boolean) => {
    putAway();
    setGone((g) => ({ ...g, ...Object.fromEntries(ds.map((d) => [keyOf(d), yes ? 'yes' : 'no'])) }));
    setTimeout(() => {
      const at = stamp();
      // Several days of one item go into one change of that item.
      const changes: Change[] = yes
        ? ds.map((d) => ({ kind: 'entry', rec: entryFor(d, at, amountOf(d)) }))
        : [...Map.groupBy(ds, (d) => d.item)].map(([item, xs]) => ({ kind: 'recurring', rec: { ...item, skipped: [...(item.skipped ?? []), ...xs.map((x) => x.date)].filter((d) => d > addDays(now, -120)) } }));
      const { undo } = save(changes);
      setGone({});
      const what = ds.length > 1 ? `${ds.length} 筆` : ds[0].item.name;
      say(yes ? `記下了，${what} ${yuan(sum(ds.map(amountOf)))} 元` : `略過了 ${what}`, undo);
    }, calm() ? 0 : 460);
  };
  const shown = list.slice(0, 3), rest = list.slice(3);
  return (
    <section aria-label="等你確認" className="pending">
      {shown.map((d) => {
        const g = gone[keyOf(d)], saving = d.item.kind === 'saving';
        return (
          <div key={keyOf(d)} className={cx('ask', g && `ask-${g}`)}>
            <button type="button" className="ask-body" onClick={() => openEntry({ is: 'due', due: d })}>
              <Chip cat={cats.get(d.item.categoryId)} size={40} icon={21} />
              <span className="row-main"><span>{d.item.name}{!saving && `　${yuan(d.item.amount)} 元`}</span><span className="sub">{dayNear(d.date, now)}，{saving ? '實際扣了多少？' : '要記嗎？'}</span></span>
            </button>
            <button type="button" className="round big soft" aria-label={`略過 ${d.item.name}`} disabled={!!g} onClick={() => answer([d], false)}><Icon name="close" size={18} width={1.6} /></button>
            <button type="button" className="round big ink" aria-label={`記下 ${d.item.name}`} disabled={!!g || amountOf(d) <= 0} onClick={() => answer([d], true)}>{g === 'yes' ? <Tick size={20} /> : <Icon name="check" size={20} width={1.9} />}</button>
            {saving && (
              <form className="ask-where" onSubmit={(e) => { e.preventDefault(); if (!g && amountOf(d) > 0) answer([d], true); }}>
                <label className="field sum-field"><MoneyInput label={`${d.item.name}實際扣了多少`} placeholder={yuan(d.item.amount)} value={typed[keyOf(d)] ?? String(d.item.amount)} onChange={(v) => setTyped((x) => ({ ...x, [keyOf(d)]: v }))} /><span className="sub">元</span></label>
              </form>
            )}
          </div>
        );
      })}
      {rest.length > 0 && (
        <div className="ask-rest"><span className="sub">還有 {rest.length} 筆</span><button type="button" className="pill" onClick={() => answer(list, false)}>全部略過</button><button type="button" className="pill" onClick={() => answer(list, true)}>全部記下</button></div>
      )}
    </section>
  );
}

function Calendar({ book, now, perDay }: { book: Book; now: Day; perDay: number }) {
  const [m, setM] = useState<Month>(monthOf(now));
  const [back, setBack] = useState(false);
  const [open, setOpen] = useState<Day | null>(null);
  const cats = useMemo(() => new Map(book.categories.map((c) => [c.id, c])), [book.categories]);
  const byDay = useMemo(() => {
    const list = book.entries.filter((e) => !e.deleted && monthOf(e.date) === m);
    return Map.groupBy(list.sort(newestFirst), (e) => e.date);
  }, [book.entries, m]);
  const place = useMemo(() => placer(book), [book]);
  const dailyOf = (d: Day) => sum((byDay.get(d) ?? []).filter((e) => e.kind === 'expense' && place(e) === 'daily').map(cost));
  const s = steps(perDay), marks = MARKS[useLook()];
  const first = weekday(`${m}-01`), count = daysInMonth(m);
  const weeks = Array.from({ length: Math.ceil((first + count) / 7) }, (_, w) =>
    Array.from({ length: 7 }, (_, i) => { const n = w * 7 + i - first + 1; return n >= 1 && n <= count ? dayIn(m, n) : null; }));
  const total = sum([...byDay.keys()].map(dailyOf));
  const [near, over] = useNear<Day>(), told = near && near <= now && monthOf(near) === m ? near : null;
  const turn = (n: number) => { setBack(n < 0); setOpen(null); setM(addMonths(m, n)); };

  return (
    <section className="panel cal">
      <header className="panel-head">
        <h2>{monthLong(m, now)}</h2>
        <span className="sub">{told && `${+m.slice(5)}/${+told.slice(8)} `}日常花了 {whole(told ? dailyOf(told) : total)}</span>
        <span className="turn">
          <button type="button" className="round clear" aria-label="上個月" onClick={() => turn(-1)}><Icon name="back" size={18} width={1.6} /></button>
          <button type="button" className="round clear" aria-label="下個月" onClick={() => turn(1)}><Icon name="next" size={18} width={1.6} /></button>
        </span>
      </header>
      <div className="week-names" aria-hidden="true">{WEEK.map((w) => <span key={w}>{w}</span>)}</div>
      <div key={m} className={cx('month', back && 'back')}>
        {weeks.map((days, w) => {
          const here = days.includes(open) ? open : null;
          return (
            <div key={w}>
              <div className="week">
                {days.map((d, i) => {
                  if (!d) return <span key={i} />;
                  const spent = dailyOf(d), k = markOf(spent, s), later = d > now;
                  return (
                    <button key={i} type="button" className={cx('day', later && 'later', d === now && 'today')} aria-expanded={d === open} aria-label={`${dayName(d)}，花了 ${whole(spent)} 元`} onClick={() => setOpen(d === open ? null : d)} {...over(d)}>
                      <svg viewBox="-1 -1 26 26" aria-hidden="true"><path key={k} d={marks[k]} className={k ? 'mark' : 'mark none'} style={{ animationDelay: `${(w * 7 + i) * 14}ms` }} /></svg>
                      <span>{+d.slice(8)}</span>
                    </button>
                  );
                })}
              </div>
              <Fold>{here && <DayList key={here} day={here} now={now} list={byDay.get(here) ?? []} cats={cats} />}</Fold>
            </div>
          );
        })}
      </div>
      <Legend s={s} marks={marks} />
    </section>
  );
}

/** Opens and closes in place. What was inside stays there while it closes. */
function Fold({ children }: { children: ReactNode }) {
  const [kept, setKept] = useState(children);
  if (children && children !== kept) setKept(children);
  return <div className={cx('fold', !!children && 'open')} inert={!children}><div>{children || kept}</div></div>;
}

function DayList({ day, now, list, cats }: { day: Day; now: Day; list: Entry[]; cats: Map<string, Category> }) {
  const spent = sum(list.filter((e) => e.kind === 'expense').map(cost));
  return (
    <section className="day-list" aria-label={dayName(day)}>
      <header><span>{dayLong(day)}</span><span>{whole(spent)} 元</span></header>
      {list.map((e) => <EntryRow key={e.id} e={e} cat={cats.get(e.categoryId)} />)}
      {!list.length && <p>{day > now ? '還沒到這天' : '這天沒有花錢'}</p>}
      <button type="button" className="add-here" onClick={() => openEntry({ is: 'new', date: day })}><Icon name="plus" size={18} width={1.6} />記在{dayNear(day, now)}</button>
    </section>
  );
}

const Legend = ({ s, marks }: { s: [number, number, number]; marks: string[] }) => (
  <div className="legend">
    {['沒花錢', `不到 ${yuan(s[0])}`, `不到 ${yuan(s[1])}`, `不到 ${yuan(s[2])}`, '更多'].map((t, k) =>
      <span key={k}><svg viewBox="-1 -1 26 26" aria-hidden="true"><path d={marks[k]} className={k ? 'mark' : 'mark none'} /></svg>{t}</span>)}
  </div>
);

/** 還沒還的, once something was paid for others. */
function Owing({ book }: { book: Book }) {
  const open = useMemo(() => owedBy(book.entries), [book.entries]);
  if (!open.length) return null;
  const who = open.map((x) => x.person).filter(Boolean), more = who.length > 3 ? `等 ${who.length} 人` : '';
  return <Panel><LinkRow href="/owed" icon={<span className="chip"><Icon name="people" size={19} /></span>} name="幫別人墊，還沒還的" note={who.length ? who.slice(0, 3).join('、') + more : undefined} value={yuan(sum(open.map((x) => x.total)))} /></Panel>;
}

/** 接下來會扣: what is planned for the next three weeks. */
function Soon({ book, now }: { book: Book; now: Day }) {
  const list = upcoming(book.recurring, now).slice(0, 4), cats = new Map(book.categories.map((c) => [c.id, c]));
  if (!list.length) return null;
  return (
    <Panel title="接下來會扣">
      {list.map((d) => (
        <LinkRow key={`${d.item.id}${d.date}`} href="/settings/recurring" icon={<Chip cat={cats.get(d.item.categoryId)} />} name={d.item.name} note={`${dayName(d.date)}，${daysBetween(now, d.date)} 天後`} value={yuan(d.item.amount)} />
      ))}
    </Panel>
  );
}
