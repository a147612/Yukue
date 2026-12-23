import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { byPayment, compare, often, shares, spentByMonth, type MonthSpent, type Share } from '../core/analyse.ts';
import { addMonths, monthOf } from '../core/dates.ts';
import { dueIn, numberIn } from '../core/instalments.ts';
import { sum } from '../core/money.ts';
import { placer } from '../core/owner.ts';
import { inMonth, isOn, monthsCovered } from '../core/recurring.ts';
import type { Book, Bucket, Category, Day, Month } from '../core/types.ts';
import { useBook } from '../data/store.ts';
import { dayName, monthLong, monthName, newestFirst, ruleText, whole, yuan } from '../ui/format.ts';
import { useDesk, useToday } from '../ui/hooks.ts';
import { CategoryIcon, hue, Icon } from '../ui/Icons.tsx';
import { Bar, Chip, cx, LinkRow, Panel, Roll, Seg, Sheet } from '../ui/parts.tsx';
import { EntryRow } from './Home.tsx';
import { notYet } from './Recurring.tsx';

export function Analysis() {
  const book = useBook(), now = useToday(), desk = useDesk();
  const [end, setEnd] = useState<Month>(monthOf(now));
  const [m, setM] = useState<Month>(monthOf(now));
  const months = useMemo(() => spentByMonth(book, end), [book, end]);
  const at = months.find((x) => x.month === m) ?? months.at(-1)!;
  const turn = (n: number) => { const e = addMonths(end, n); setEnd(e); setM(e); };
  const hero = (
    <div className="hero">
      <h1 className="sub">分析，近六個月</h1>
      <div><span className="hero-label">{monthLong(at.month, now)}花費</span><Roll className="hero-num mid" value={at.total} /></div>
    </div>
  );
  const piles = <Piles months={months} m={at.month} onPick={setM} turn={turn} latest={end >= monthOf(now)} />;
  const where = <Where key={at.month} book={book} m={at.month} now={now} />;
  const rest = <><Versus book={book} m={at.month} now={now} /><Often book={book} m={at.month} /><Paid book={book} m={at.month} /></>;
  const fixed = <Fixed book={book} m={at.month} />;
  return desk
    ? <div className="cols-3 even"><div className="col">{hero}{piles}{fixed}</div><div className="col">{where}</div><div className="col">{rest}</div></div>
    : <div className="col">{hero}{piles}{where}<Versus book={book} m={at.month} now={now} />{fixed}<Often book={book} m={at.month} /><Paid book={book} m={at.month} /></div>;
}

const KINDS: [Bucket, string][] = [['daily', '日常'], ['fixed', '固定'], ['travel', '旅遊']];

/** One circle stands for a round sum, so that the largest month makes a pile of at most 52. */
function unitFor(max: number): number {
  for (let p = 100; ; p *= 10) for (const k of [1, 2.5, 5]) if (max / (p * k) <= 52) return p * k;
}

function Piles({ months, m, onPick, turn, latest }: { months: MonthSpent[]; m: Month; onPick: (m: Month) => void; turn: (n: number) => void; latest: boolean }) {
  const unit = unitFor(Math.max(1, ...months.map((x) => x.total))), at = months.find((x) => x.month === m)!;
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>每個月</h2><span className="sub">一格 {yuan(unit)} 元</span>
        <span className="turn">
          <button type="button" className="round clear" aria-label="更早的月份" onClick={() => turn(-6)}><Icon name="back" size={18} width={1.6} /></button>
          <button type="button" className="round clear" aria-label="更近的月份" disabled={latest} onClick={() => turn(6)}><Icon name="next" size={18} width={1.6} /></button>
        </span>
      </header>
      <div className="piles">
        {months.map((x, i) => (
          <button key={x.month} type="button" aria-pressed={x.month === m} aria-label={`${monthName(x.month)}，${whole(x.total)} 元`} onClick={() => onPick(x.month)}>
            <span className="pile" style={{ '--i': i } as CSSProperties}>{KINDS.flatMap(([k]) => Array.from({ length: Math.round(x[k] / unit) }, (_, n) => <i key={k + n} className={`o-${k}`} />))}</span>
            <span>{monthName(x.month)}</span>
          </button>
        ))}
      </div>
      <div className="pile-key">{KINDS.filter(([k]) => at[k] > 0 || k !== 'travel').map(([k, name]) => <span key={k}><i className={`o-${k}`} />{name} {whole(at[k])}</span>)}</div>
    </section>
  );
}

const percent = (share: number) => (share < 0.01 ? '<1' : String(Math.round(share * 100)));

/** Where a point lies on the ring, `at` going round once from 0 at the top to 1. */
const onRing = (at: number, r: number) => [50 + r * Math.sin(at * 2 * Math.PI), 50 - r * Math.cos(at * 2 * Math.PI)];
const RING = 39.5, THICK = 17;

/** The month as a ring: each category its share, with its icon where there is room. The list below holds the same as buttons. */
function Ring({ all, picked, cats, onPick, children }: { all: Share[]; picked: string | null; cats: Map<string, Category>; onPick: (id: string) => void; children: ReactNode }) {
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
            return <path key={x.id} d={`M${x1} ${y1}A${RING} ${RING} 0 ${x.b - x.a > 0.5 ? 1 : 0} 1 ${x2} ${y2}`} className={cx(x.id === picked && 'on')} style={{ stroke: hue(cat) }} strokeWidth={THICK} onClick={() => onPick(x.id)} />;
          })}
        </g>
      </svg>
      {parts.filter((x) => x.share >= 0.065).map((x) => { const [left, top] = onRing((x.a + x.b) / 2, RING); return <span key={x.id} className={cx('ring-icon', x.id === picked && 'on')} style={{ left: `${left}%`, top: `${top}%` }}><CategoryIcon cat={cats.get(x.id)} size={19} width={1.7} /></span>; })}
      <div className="ring-mid">{children}</div>
    </div>
  );
}

function Where({ book, m, now }: { book: Book; m: Month; now: Day }) {
  const cats = new Map(book.categories.map((c) => [c.id, c]));
  const [scope, setScope] = useState<'change' | 'all'>('change');
  const all = useMemo(() => shares(book, m, scope === 'all'), [book, m, scope]);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const at = all.find((x) => x.id === picked) ?? null;
  const place = useMemo(() => placer(book), [book]);
  const pick = (id: string) => setPicked(id === picked ? null : id);
  const list = open ? book.entries.filter((e) => !e.deleted && e.kind === 'expense' && e.categoryId === open && monthOf(e.date) === m && (scope === 'all' || place(e) !== 'fixed')).sort(newestFirst) : [];
  const nameOf = (id: string) => (id === at?.id && cats.get(id) && at.small.length > 1 ? `沒有細分的${cats.get(id)!.name}` : cats.get(id)?.name ?? '沒有分類');
  const top = at ? Math.max(...at.small.map((x) => x.spent), ...at.plans.map((x) => x.amount)) : 1;
  return (
    <Panel title="花在哪裡">
      <Seg label="算哪些花費" options={[{ id: 'change', name: '不含固定' }, { id: 'all', name: '全部' }]} value={scope} onChange={setScope} />
      {!all.length && <p className="none">這個月還沒有{scope === 'all' ? '' : '日常'}花費</p>}
      {all.length > 0 && (
        <>
          <Ring key={scope} all={all} picked={at?.id ?? null} cats={cats} onPick={pick}>
            <span className="sub">{at ? cats.get(at.id)?.name ?? '沒有分類' : scope === 'all' ? '全部花費' : '日常和旅遊'}</span>
            <Roll value={at ? at.spent : sum(all.map((x) => x.spent))} />
            <span className="sub">{at ? `${percent(at.share)}%` : `${all.length} 類`}</span>
          </Ring>
          <div className="ring-key" role="group" aria-label="看哪個分類">
            {all.map((x) => <button key={x.id} type="button" aria-pressed={x.id === at?.id} aria-label={`${cats.get(x.id)?.name ?? '沒有分類'}，${percent(x.share)}%，${whole(x.spent)} 元`} onClick={() => pick(x.id)}><Chip cat={cats.get(x.id)} size={28} icon={16} /><span>{cats.get(x.id)?.name ?? '沒有分類'}</span><b>{percent(x.share)}%</b></button>)}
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
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open ? `${nameOf(open)}，${monthName(m)}` : ''}>
        <div className="sheet-list">{list.map((e) => <EntryRow key={e.id} e={e} date={e.date === now ? '今天' : dayName(e.date)} />)}</div>
      </Sheet>
    </Panel>
  );
}

/** 和平常比: what went up or down against the three months before. */
function Versus({ book, m, now }: { book: Book; m: Month; now: Day }) {
  const list = useMemo(() => compare(book, m, now).filter((x) => Math.abs(x.diff) >= 100).slice(0, 5), [book, m, now]);
  if (!list.length) return null;
  const cats = new Map(book.categories.map((c) => [c.id, c])), top = Math.max(...list.map((x) => Math.abs(x.diff)));
  const all = sum(compare(book, m, now).map((x) => x.diff));
  return (
    <Panel title="和平常比" note={`${all > 0 ? '多花' : '少花'} ${whole(Math.abs(all))}`}>
      <p className="sub explain">{m === monthOf(now) ? `到 ${dayName(now)}為止，和前三個月的同一段日子比` : '和前三個月的平均比'}</p>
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

/** 每個月固定: what comes back by itself, with yearly bills as a twelfth. */
function Fixed({ book, m }: { book: Book; m: Month }) {
  const cats = new Map<string, Category>(book.categories.map((c) => [c.id, c]));
  const items = book.recurring.filter((r) => !r.deleted && r.kind === 'expense' && r.bucket === 'fixed' && isOn(r, m))
    .map((r) => { const n = monthsCovered(r); return { key: r.id, cat: r.categoryId, name: r.name, note: n > 1 ? `${ruleText(r.rule)} ${yuan(r.amount)}` : ruleText(r.rule), each: n > 1 ? r.amount / n : r.rule.every === 'week' ? r.amount * inMonth(r, m).length : r.amount }; });
  const inst = book.instalments.filter((i) => !i.deleted && dueIn(i, m) > 0).map((i) => ({ key: i.id, cat: i.categoryId, name: i.name, note: `分期，第 ${numberIn(i, m)} 期，共 ${i.count} 期`, each: dueIn(i, m) }));
  const list = [...items, ...inst].sort((a, b) => b.each - a.each);
  const found = useMemo(() => (book.entries.length ? notYet(book).length : 0), [book]);
  return (
    <Panel title="每個月固定" note={list.length ? `${whole(sum(list.map((x) => x.each)))} 元` : ''}>
      {list.map((x) => (
        <div key={x.key} className="row"><Chip cat={cats.get(x.cat)} /><span className="row-main"><span>{x.name}</span><span className="sub">{x.note}</span></span><span className="row-value">{whole(x.each)}</span></div>
      ))}
      <LinkRow href="/settings/recurring" name={found ? `紀錄裡還有 ${found} 項看起來是固定的` : list.length ? '改固定收支' : '加上房租、電信、訂閱，就能看到每個月固定要花多少'} />
    </Panel>
  );
}

function Often({ book, m }: { book: Book; m: Month }) {
  const list = often(book, m), cats = new Map(book.categories.map((c) => [c.id, c]));
  if (!list.length) return null;
  return (
    <Panel title="最常花的">
      {list.map((x) => <div key={x.note} className="row"><Chip cat={cats.get(x.categoryId)} /><span className="row-main"><span>{x.note}</span><span className="sub">{x.count} 次，一次大約 {whole(x.total / x.count)}</span></span><span className="row-value">{whole(x.total)}</span></div>)}
    </Panel>
  );
}

function Paid({ book, m }: { book: Book; m: Month }) {
  const list = byPayment(book, m), names = new Map(book.payments.map((p) => [p.id, p]));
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
