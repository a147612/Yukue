import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { byPayment, compare, compareYears, fixedCosts, frontedOver, often, sameDays, savedOver, shares, spentByMonth, type MonthSpent, type Period, type Share } from '../core/analyse.ts';
import { addMonths, monthOf } from '../core/dates.ts';
import { dueIn, numberIn } from '../core/instalments.ts';
import { percents, sum } from '../core/money.ts';
import { placer } from '../core/owner.ts';
import { inMonth, isOn, monthsCovered } from '../core/recurring.ts';
import type { Book, Bucket, Category, Day, Month } from '../core/types.ts';
import { useBook } from '../data/store.ts';
import { dayName, monthLong, monthName, newestFirst, ruleText, whole, yuan } from '../ui/format.ts';
import { useDesk, useNear, useToday, type Near } from '../ui/hooks.ts';
import { CategoryIcon, hue, Icon } from '../ui/Icons.tsx';
import { Bar, Chip, cx, LinkRow, Panel, Roll, Seg, Sheet } from '../ui/parts.tsx';
import { EntryRow } from '../entry/EntryRow.tsx';
import { notYet } from './Recurring.tsx';

/** What the page looks at: a month (2026-12) or a year (2026), called by name, and the last month in it that counts. */
interface View { p: Period; name: string; now: Day; until: Month }

export function Analysis() {
  const book = useBook(), now = useToday(), desk = useDesk(), here = monthOf(now);
  const [by, setBy] = useState<'month' | 'year'>('month');
  const [m, setM] = useState<Month>(here);
  const year = by === 'year', p = year ? m.slice(0, 4) : m, current = here.startsWith(p);
  const first = useMemo(() => book.entries.reduce((d, e) => (!e.deleted && e.date < d ? e.date : d), now), [book.entries, now]);
  const at: View = { p, name: year ? `${p} 年` : monthLong(m, now), now, until: here };
  const months = useMemo(() => (year ? spentByMonth(book, `${p}-12`, 12) : spentByMonth(book, p, 1)).map((x) => (x.month > here && year ? { month: x.month, daily: 0, fixed: 0, travel: 0, total: 0 } : x)), [book, p, year, here]);
  const total = sum(months.map((x) => x.total)), whole12 = months.filter((x) => x.month < here && x.total > 0);
  const turn = (n: number) => { const to = addMonths(m, year ? n * 12 : n); setM(to > here ? here : to); };
  const hero = (
    <div className="hero">
      <Seg label="看一個月或一整年" options={[{ id: 'month', name: '月' }, { id: 'year', name: '年' }]} value={by} onChange={setBy} />
      <div className="period">
        <h1>{at.name}花費</h1>
        {!current && <button type="button" className="pill" onClick={() => setM(here)}>回到{year ? '今年' : '這個月'}</button>}
        <span className="turn">
          <button type="button" className="round clear" aria-label={year ? '前一年' : '前一個月'} disabled={first.slice(0, p.length) >= p} onClick={() => turn(-1)}><Icon name="back" size={18} width={1.6} /></button>
          <button type="button" className="round clear" aria-label={year ? '後一年' : '後一個月'} disabled={current} onClick={() => turn(1)}><Icon name="next" size={18} width={1.6} /></button>
        </span>
      </div>
      <Roll className="hero-num mid" value={total} />
      {year && whole12.length > 0 && <div className="hero-side"><span><small>平均一個月{current && '（不含這個月）'}</small><Roll value={sum(whole12.map((x) => x.total)) / whole12.length} /></span></div>}
    </div>
  );
  const kinds = year ? <Months months={months} here={here} onPick={(x) => { setM(x); setBy('month'); }} /> : <Kinds x={months[0]} name={current ? '這個月' : at.name} />;
  const where = <Where key={p} book={book} at={at} />;
  const fixed = year ? <FixedYear book={book} at={at} /> : <Fixed book={book} m={m} />;
  const rest = <><Aside book={book} at={at} /><Often book={book} at={at} /><Paid book={book} at={at} /><ForOthers book={book} at={at} /></>;
  const versus = <Versus book={book} at={at} />;
  return desk
    ? <div className="cols-3 even"><div className="col">{hero}{kinds}{fixed}</div><div className="col">{where}</div><div className="col">{versus}{rest}</div></div>
    : <div className="col">{hero}{kinds}{where}{versus}{fixed}{rest}</div>;
}

const KINDS: [Bucket, string][] = [['daily', '日常'], ['fixed', '固定'], ['travel', '旅遊']];

const kindsIn = (x: Omit<MonthSpent, 'month'>) => KINDS.filter(([k]) => x[k] > 0 || k !== 'travel');

/** One month as it was paid: daily, fixed and travel, each a bar out of the whole month. What is fixed in a usual month is another sum: see Fixed. */
function Kinds({ x, name }: { x: MonthSpent; name: string }) {
  const kinds = kindsIn(x), parts = percents(kinds.map(([k]) => x[k]));
  return (
    <Panel title={`${name}實付`}>
      <div className="kinds">
        {kinds.map(([k, kind], i) => (
          <div key={k}>
            <span className="use-line"><span>{kind}{x[k] > 0 && <span className="sub">　{parts[i] || '<1'}%</span>}</span><b>{whole(x[k])}</b></span>
            <Bar share={x.total > 0 ? x[k] / x.total : 0} />
          </div>
        ))}
      </div>
    </Panel>
  );
}

/** Round sums to draw lines at, four at most. */
function linesUpTo(max: number): number[] {
  for (let p = 100; ; p *= 10) for (const k of [1, 2.5, 5]) if (max / (p * k) < 5) return Array.from({ length: Math.floor(max / (p * k)) }, (_, i) => (i + 1) * p * k);
}

/** A year: its months next to each other. A tap goes to that month. */
function Months({ months, here, onPick }: { months: MonthSpent[]; here: Month; onPick: (m: Month) => void }) {
  const top = Math.max(1, ...months.map((x) => x.total)), of = (k: Bucket) => sum(months.map((x) => x[k]));
  const [near, over] = useNear<Month>(), at = months.find((x) => x.month === near && x.month <= here);
  const year = { daily: of('daily'), fixed: of('fixed'), travel: of('travel'), total: 0 };
  return (
    <Panel title="每個月" note={at && `${monthName(at.month)} ${whole(at.total)} 元`}>
      <div className="piles">
        <span className="pile-lines" aria-hidden="true">{linesUpTo(top).map((n) => <i key={n} style={{ bottom: `${(n / top) * 100}%` }}>{whole(n)}</i>)}</span>
        {months.map((x, i) => (
          <button key={x.month} type="button" className={cx(x.month === here && 'here')} disabled={x.month > here} aria-label={`看 ${monthName(x.month)}，${whole(x.total)} 元`} onClick={() => onPick(x.month)} {...over(x.month)}>
            <span className="pile"><span style={{ '--i': i, height: `${(x.total / top) * 100}%` } as CSSProperties}>{KINDS.map(([k]) => x[k] > 0 && <i key={k} className={`o-${k}`} style={{ flexGrow: x[k] }} />)}</span></span>
            <span>{+x.month.slice(5)}</span>
          </button>
        ))}
      </div>
      <div className="pile-key">{kindsIn(year).map(([k, name]) => <span key={k}><span><i className={`o-${k}`} />{name}</span><b>{whole(year[k])}</b></span>)}</div>
    </Panel>
  );
}

const percent = (share: number) => (share < 0.01 ? '<1' : String(Math.round(share * 100)));

/** Where a point lies on the ring, `at` going round once from 0 at the top to 1. */
const onRing = (at: number, r: number) => [50 + r * Math.sin(at * 2 * Math.PI), 50 - r * Math.cos(at * 2 * Math.PI)];
const RING = 39.5, THICK = 17;

/** A month or a year as a ring: each category its share, with its icon where there is room. The list below holds the same as buttons. */
function Ring({ all, picked, near, over, cats, onPick, children }: { all: Share[]; picked: string | null; near: string | null; over: Near<string>; cats: Map<string, Category>; onPick: (id: string) => void; children: ReactNode }) {
  const gap = all.length > 1 ? 0.8 / (2 * Math.PI * RING) : 0;
  let from = 0;
  const parts = all.map((x) => { const a = from; from += x.share; return { ...x, a: a + gap / 2, b: Math.max(a + gap / 2 + 0.002, from - gap / 2) }; });
  return (
    <div className={cx('ring', picked && 'one')}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <mask id="ring-in" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><circle className="ring-in" cx="50" cy="50" r={RING} pathLength={1} /></mask>
        <g mask="url(#ring-in)">
          {parts.map((x) => {
            const [x1, y1] = onRing(x.a, RING), [x2, y2] = onRing(Math.min(x.b, x.a + 0.9999), RING), cat = cats.get(x.id);
            return <path key={x.id} d={`M${x1} ${y1}A${RING} ${RING} 0 ${x.b - x.a > 0.5 ? 1 : 0} 1 ${x2} ${y2}`} className={cx(x.id === picked && 'on', x.id === near && 'near')} style={{ stroke: hue(cat) }} strokeWidth={THICK} onClick={() => onPick(x.id)} {...over(x.id)} />;
          })}
        </g>
      </svg>
      {parts.filter((x) => x.share >= 0.065).map((x) => { const [left, top] = onRing((x.a + x.b) / 2, RING); return <span key={x.id} className={cx('ring-icon', x.id === picked && 'on')} style={{ left: `${left}%`, top: `${top}%` }}><CategoryIcon cat={cats.get(x.id)} size={19} width={1.7} /></span>; })}
      <div className="ring-mid">{children}</div>
    </div>
  );
}

function Where({ book, at: { p, name, now, until } }: { book: Book; at: View }) {
  const cats = new Map(book.categories.map((c) => [c.id, c]));
  const [scope, setScope] = useState<'change' | 'all'>('change');
  const all = useMemo(() => shares(book, p, scope === 'all', until), [book, p, scope, until]);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [near, over] = useNear<string>();
  const at = all.find((x) => x.id === picked) ?? null, told = all.find((x) => x.id === near) ?? at;
  const place = useMemo(() => placer(book), [book]);
  const pick = (id: string) => setPicked(id === picked ? null : id);
  const list = open ? book.entries.filter((e) => !e.deleted && e.kind === 'expense' && e.categoryId === open && e.date.startsWith(p) && (scope === 'all' || place(e) !== 'fixed')).sort(newestFirst) : [];
  const nameOf = (id: string) => (id === at?.id && cats.get(id) && at.small.length > 1 ? `沒有細分的${cats.get(id)!.name}` : cats.get(id)?.name ?? '沒有分類');
  const top = at ? Math.max(...at.small.map((x) => x.spent), ...at.plans.map((x) => x.amount)) : 1;
  return (
    <Panel title="花在哪裡">
      <Seg label="算哪些花費" options={[{ id: 'change', name: '不含固定' }, { id: 'all', name: '全部' }]} value={scope} onChange={setScope} />
      {!all.length && <p className="none">{name}沒有{scope === 'all' ? '' : '日常'}花費</p>}
      {all.length > 0 && (
        <>
          <Ring key={scope} all={all} picked={at?.id ?? null} near={near} over={over} cats={cats} onPick={pick}>
            <span className="sub">{told ? cats.get(told.id)?.name ?? '沒有分類' : scope === 'all' ? '全部花費' : '日常和旅遊'}</span>
            <Roll value={told ? told.spent : sum(all.map((x) => x.spent))} />
            <span className="sub">{told ? `${percent(told.share)}%` : `${all.length} 類`}</span>
          </Ring>
          <div className="ring-key" role="group" aria-label="看哪個分類">
            {all.map((x) => <button key={x.id} type="button" className={cx(x.id === near && 'near')} aria-pressed={x.id === at?.id} {...over(x.id)} aria-label={`${cats.get(x.id)?.name ?? '沒有分類'}，${percent(x.share)}%，${whole(x.spent)} 元`} onClick={() => pick(x.id)}><Chip cat={cats.get(x.id)} size={28} icon={16} /><span>{cats.get(x.id)?.name ?? '沒有分類'}</span><b>{percent(x.share)}%</b></button>)}
          </div>
        </>
      )}
      {at && (
        <div key={at.id} className="where-list">
          {at.small.map((x) => (
            <button key={x.categoryId} type="button" className="row" onClick={() => setOpen(x.categoryId)}>
              <Chip cat={cats.get(x.categoryId) ?? cats.get(at.id)} />
              <span className="row-main"><span className="use-line"><span>{nameOf(x.categoryId)}<span className="sub">　{x.count} 次</span></span><b>{whole(x.spent)}</b></span><Bar share={x.spent / top} /></span>
            </button>
          ))}
          {at.plans.map((x) => (
            <div key={x.id} className="row">
              <Chip cat={cats.get(at.id)} />
              <span className="row-main"><span className="use-line"><span>{x.name}<span className="sub">　分期</span></span><b>{whole(x.amount)}</b></span><Bar share={x.amount / top} /></span>
            </div>
          ))}
        </div>
      )}
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open ? `${nameOf(open)}，${name}` : ''}>
        <div className="sheet-list dated">{list.map((e) => <EntryRow key={e.id} e={e} date={e.date === now ? '今天' : dayName(e.date)} />)}</div>
      </Sheet>
    </Panel>
  );
}

/** 和平常比: what went up or down, for a month against the three before it, for a year against the same days of the last one. */
function Versus({ book, at: { p, now } }: { book: Book; at: View }) {
  const year = p.length === 4, span = useMemo(() => (year ? sameDays(book, p, now) : null), [book, p, now, year]);
  const all = useMemo(() => (year ? compareYears(book, p, now) : compare(book, p, now)), [book, p, now, year]);
  const list = all.filter((x) => Math.abs(x.diff) >= 100).slice(0, 5);
  if (!list.length) return null;
  const cats = new Map(book.categories.map((c) => [c.id, c])), top = Math.max(...list.map((x) => Math.abs(x.diff))), diff = sum(all.map((x) => x.diff));
  const day = (d: string) => dayName(`2024-${d}`), going = now.startsWith(p);
  const how = !span ? (going ? `到 ${dayName(now)}為止，和前三個月的同一段日子比` : '和前三個月的平均比')
    : span[0] === '01-01' && span[1] === '12-31' ? `日常花費，和 ${+p - 1} 年整年比` : `日常花費，和 ${+p - 1} 年的 ${day(span[0])}到 ${day(span[1])}比`;
  return (
    <Panel title={year ? '和去年比' : '和平常比'} note={`${diff > 0 ? '多花' : '少花'} ${whole(Math.abs(diff))}`}>
      <p className="sub explain">{how}</p>
      {list.map((x) => (
        <div key={x.categoryId} className="row">
          <Chip cat={cats.get(x.categoryId)} />
          <span className="row-main"><span className="use-line"><span>{cats.get(x.categoryId)?.name}</span><b>{x.diff > 0 ? '+' : '−'}{whole(Math.abs(x.diff))}</b></span>
            <span className="versus" aria-hidden="true"><i className={x.diff > 0 ? 'more' : 'less'} style={{ width: `${(Math.abs(x.diff) / top) * 50}%` }} /></span>
          </span>
        </div>
      ))}
    </Panel>
  );
}

/**
 * 平常每月固定: what comes back by itself, at the amounts that were set. Bills
 * paid once in several months count for their share of each, and are listed
 * apart, since no month pays that sum.
 */
function Fixed({ book, m }: { book: Book; m: Month }) {
  const cats = new Map<string, Category>(book.categories.map((c) => [c.id, c]));
  const items = book.recurring.filter((r) => !r.deleted && r.kind === 'expense' && r.bucket === 'fixed' && isOn(r, m))
    .map((r) => { const n = monthsCovered(r); return { key: r.id, cat: r.categoryId, name: r.name, months: n, note: n > 1 ? `${ruleText(r.rule)} ${yuan(r.amount)}` : ruleText(r.rule), each: n > 1 ? r.amount / n : r.rule.every === 'week' ? r.amount * inMonth(r, m).length : r.amount }; });
  const inst = book.instalments.filter((i) => !i.deleted && dueIn(i, m) > 0).map((i) => ({ key: i.id, cat: i.categoryId, name: i.name, months: 1, note: `分期，第 ${numberIn(i, m)} 期，共 ${i.count} 期`, each: dueIn(i, m) }));
  const list = [...items, ...inst].sort((a, b) => b.each - a.each), total = (xs: typeof list) => whole(sum(xs.map((x) => x.each)));
  const shared = list.filter((x) => x.months > 1), monthly = list.filter((x) => x.months === 1);
  const parts = [{ name: '每月付', list: monthly }, { name: shared.every((x) => x.months === 12) ? '年繳攤提' : '年繳和隔月繳攤提', list: shared }].filter((x) => x.list.length);
  const found = useMemo(() => (book.entries.length ? notYet(book).length : 0), [book]);
  return (
    <Panel title="平常每月固定" note={list.length ? `${total(list)} 元` : ''}>
      {list.length > 0 && <p className="sub explain">照固定收支設定的金額算，和上面實付的會有出入</p>}
      {parts.map((p) => (
        <section key={p.name} aria-label={p.name}>
          {shared.length > 0 && <h3 className="part"><span>{p.name}</span><span>{total(p.list)}</span></h3>}
          {p.list.map((x) => (
            <div key={x.key} className="row"><Chip cat={cats.get(x.cat)} /><span className="row-main"><span>{x.name}</span><span className="sub">{x.note}</span></span><span className="row-value">{whole(x.each)}</span></div>
          ))}
        </section>
      ))}
      <LinkRow href="/settings/recurring" name={found ? `紀錄裡還有 ${found} 項看起來是固定的` : list.length ? '改固定收支' : '加上房租、電信、訂閱，就能看到每個月固定要花多少'} />
    </Panel>
  );
}

/** 固定花費 of a year, as it was paid. */
function FixedYear({ book, at: { p, until } }: { book: Book; at: View }) {
  const [all, setAll] = useState(false);
  const list = useMemo(() => fixedCosts(book, p, until), [book, p, until]), cats = new Map(book.categories.map((c) => [c.id, c]));
  if (!list.length) return null;
  const shown = all || list.length <= 9 ? list : list.slice(0, 8), top = list[0].total;
  return (
    <Panel title="固定花費" note={`${whole(sum(list.map((x) => x.total)))} 元`}>
      {shown.map((x) => (
        <div key={x.id} className="row"><Chip cat={cats.get(x.categoryId)} />
          <span className="row-main"><span className="use-line"><span>{x.name || cats.get(x.categoryId)?.name}<span className="sub">　{x.count} 次</span></span><b>{whole(x.total)}</b></span><Bar share={x.total / top} /></span>
        </div>
      ))}
      {shown.length < list.length && <button type="button" className="add-here" onClick={() => setAll(true)}>還有 {list.length - shown.length} 項</button>}
    </Panel>
  );
}

function Often({ book, at: { p } }: { book: Book; at: View }) {
  const list = often(book, p, p.length === 4 ? 8 : 5), cats = new Map(book.categories.map((c) => [c.id, c]));
  if (!list.length) return null;
  return (
    <Panel title="最常花的">
      {list.map((x) => <div key={x.note} className="row"><Chip cat={cats.get(x.categoryId)} /><span className="row-main"><span>{x.note}</span><span className="sub">{x.count} 次，一次大約 {whole(x.total / x.count)}</span></span><span className="row-value">{whole(x.total)}</span></div>)}
    </Panel>
  );
}

/** 存下來: what was put aside, and how much that is of what came in. A month says how far the year is too. */
function Aside({ book, at: { p, now } }: { book: Book; at: View }) {
  const x = savedOver(book, p), cats = new Map(book.categories.map((c) => [c.id, c]));
  if (!x.items.length) return null;
  const year = p.length > 4 ? savedOver(book, p.slice(0, 4)) : null, more = year && sum(year.items.map((i) => i.count)) > sum(x.items.map((i) => i.count)) ? year : null;
  const of = (s: typeof x) => (s.share === null ? '' : `收入的 ${percent(s.share)}%${s.since && s.since !== p ? `，從 ${monthName(s.since)}算起` : ''}`);
  return (
    <Panel title="存下來" note={of(x) || '沒有算進上面的花費'}>
      {x.items.map((i) => (
        <div key={i.name || i.categoryId} className="row"><Chip cat={cats.get(i.categoryId)} />
          <span className="row-main"><span>{i.name || cats.get(i.categoryId)?.name}</span><span className="sub">{i.back ? `放進 ${whole(i.put)}，拿回來 ${whole(i.back)}` : `${i.count} 次`}</span></span><span className="row-value">{i.net < 0 ? '−' : ''}{whole(Math.abs(i.net))}</span>
        </div>
      ))}
      {more && <div className="row total-row"><span className="row-main"><span>{now.startsWith(p.slice(0, 4)) ? '今年' : `${p.slice(0, 4)} 年`}一共</span><span className="sub">{of(more)}</span></span><span className="row-value">{more.net < 0 ? '−' : ''}{whole(Math.abs(more.net))}</span></div>}
    </Panel>
  );
}

function ForOthers({ book, at: { p } }: { book: Book; at: View }) {
  const x = frontedOver(book, p);
  if (!x.count) return null;
  return <Panel><LinkRow href="/owed" icon={<span className="chip"><Icon name="people" size={19} /></span>} name="幫別人墊" note={`${x.count} 筆，沒有算進上面的花費`} value={whole(x.total)} /></Panel>;
}

function Paid({ book, at: { p } }: { book: Book; at: View }) {
  const list = byPayment(book, p), names = new Map(book.payments.map((p) => [p.id, p]));
  if (!list.some((x) => x.paymentId)) return null;
  const top = list[0].total;
  return (
    <Panel title="用什麼付">
      {list.map((x) => (
        <div key={x.paymentId ?? ''} className="row"><span className="chip"><Icon name={names.get(x.paymentId ?? '')?.type === 'cash' ? 'cash' : 'card'} size={19} /></span>
          <span className="row-main"><span className="use-line"><span className={cx(!x.paymentId && 'sub')}>{x.paymentId ? names.get(x.paymentId)?.name ?? '已刪掉的方式' : '沒有記'}<span className="sub">　{x.count} 筆</span></span><b>{whole(x.total)}</b></span><Bar share={x.total / top} /></span>
        </div>
      ))}
      <LinkRow href="/cards" name="對信用卡帳單" />
    </Panel>
  );
}
