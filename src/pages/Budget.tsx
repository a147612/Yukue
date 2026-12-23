import { useMemo, useState } from 'react';
import { budgetFor, categoryUse, summarize, type CategoryUse, type Summary } from '../core/budget.ts';
import { bigOf, bucketsOf } from '../core/categories.ts';
import { addMonths, dayOf, daysInMonth, monthOf } from '../core/dates.ts';
import { ownShare, sum } from '../core/money.ts';
import type { Book, Budget as BudgetRecord, Category, Day, Month } from '../core/types.ts';
import { save, stamp, useBook, type Change } from '../data/store.ts';
import { Icon } from '../ui/Icons.tsx';
import { monthName, whole } from '../ui/format.ts';
import { useDesk, useToday } from '../ui/hooks.ts';
import { Chip, cx, money, MoneyInput, Panel, Roll, Seg, Sheet } from '../ui/parts.tsx';
import { bigs, smalls } from '../ui/pickers.tsx';
import { say } from '../ui/toast.ts';

const PARTS = [['fixed', '固定花費'], ['reserve', '年繳預留'], ['travel', '旅遊基金'], ['daily', '日常']] as const;

/** 分成四份: where this month's income goes. */
export function Split({ s }: { s: Summary }) {
  return (
    <Panel title="分成四份">
      <div className="split-bar" aria-hidden="true">{PARTS.map(([k]) => <span key={k} className={`p-${k}`} style={{ flexGrow: Math.max(0, s[k]) }} />)}</div>
      <div className="split-list">{PARTS.map(([k, name]) => <span key={k}><i className={`p-${k}`} /><span className="sub">{name}</span><b>{whole(s[k])}</b></span>)}</div>
      {s.daily < 0 && <p className="note">固定花費、預留和旅遊加起來，比收入多 {whole(-s.daily)} 元。</p>}
    </Panel>
  );
}

export function Budget() {
  const book = useBook(), now = useToday(), desk = useDesk(), m = monthOf(now);
  const [editing, setEditing] = useState(false);
  const s = useMemo(() => summarize(book, now), [book, now]);
  const use = useMemo(() => categoryUse(book, now), [book, now]);
  const target = budgetFor(book.budgets, m);
  const cats = new Map(book.categories.map((c) => [c.id, c]));
  const hero = (
    <div className="hero">
      <h1 className="sub">預算，{monthName(m)}</h1>
      <div><span className="hero-label">這個月的收入</span><Roll className="hero-num mid" value={s.income} /></div>
      <div className="hero-act">
        <button type="button" className="pill" onClick={() => setEditing(true)}>{target ? '改目標' : '設目標'}</button>
        {target && target.month !== m && <span className="sub">延續 {monthName(target.month)}的目標</span>}
      </div>
    </div>
  );
  const daily = use.filter((u) => bucketsOf(book.categories).get(u.categoryId) === 'daily' || cats.get(u.categoryId)?.parentId);
  const list = (
    <Panel title="各分類還剩多少" note={daily.length ? `今天走到第 ${Math.max(1, Math.ceil((dayOf(now) / daysInMonth(m)) * 10))} 個圓` : ''}>
      {daily.map((u) => <Use key={u.categoryId} u={u} cat={cats.get(u.categoryId)} up={cats.get(cats.get(u.categoryId)?.parentId ?? '')} />)}
      {!daily.length && (
        <div className="invite">
          <p>設好每個分類一個月想花多少，這裡就會顯示還剩多少。之後每個月自動延續。</p>
          <button type="button" className="save" onClick={() => setEditing(true)}>設目標</button>
        </div>
      )}
    </Panel>
  );
  return (
    <>
      {desk ? <div className="cols-2"><div className="col">{hero}<Split s={s} /></div>{list}</div> : <div className="col">{hero}<Split s={s} />{list}</div>}
      <Sheet open={editing} onClose={() => setEditing(false)} title={`${monthName(m)}的目標`}>{editing && <Targets book={book} now={now} s={s} onDone={() => setEditing(false)} />}</Sheet>
    </>
  );
}

const PACE: Record<CategoryUse['pace'], string> = { over: '超過了', fast: '花得比較快', even: '照進度', slow: '還很寬裕' };

function Use({ u, cat, up }: { u: CategoryUse; cat?: Category; up?: Category }) {
  const cells = Array.from({ length: 10 }, (_, i) => Math.max(0, Math.min(1, u.used * 10 - i)));
  return (
    <div className="use">
      <Chip cat={cat} size={46} icon={24} />
      <div>
        <div className="use-line"><span>{up && <span className="sub">{up.name}　</span>}{cat?.name}</span><b>{u.left < 0 ? `多花 ${whole(-u.left)}` : whole(u.left)}</b></div>
        <div className="use-line"><span className="cells" role="img" aria-label={`用了 ${Math.round(u.used * 100)}%`}>{cells.map((x, i) => <i key={i}><i style={{ scale: x, animationDelay: `${i * 35}ms` }} /></i>)}</span><span className={cx('sub', (u.pace === 'over' || u.pace === 'fast') && 'strong')}>{PACE[u.pace]}</span></div>
      </div>
    </div>
  );
}

/** What each big category usually takes: the mean of the last three months that have records. */
function usual(book: Book, m: Month): Map<string, number> {
  const big = bigOf(book.categories), months = [1, 2, 3].map((n) => addMonths(m, -n));
  const live = book.entries.filter((e) => !e.deleted && e.kind === 'expense' && months.includes(monthOf(e.date)));
  const n = new Set(live.map((e) => monthOf(e.date))).size || 1;
  const out = new Map<string, number>();
  for (const [id, list] of Map.groupBy(live, (e) => big.get(e.categoryId) ?? e.categoryId)) out.set(id, Math.round(sum(list.map(ownShare)) / n / 100) * 100);
  return out;
}

/** 設目標. Income and travel first, then what is left goes out over the daily categories. */
function Targets({ book, now, s, onDone }: { book: Book; now: Day; s: Summary; onDone: () => void }) {
  const m = monthOf(now), old = budgetFor(book.budgets, m);
  const [income, setIncome] = useState(old?.income !== undefined ? String(old.income) : '');
  const [travel, setTravel] = useState(old ? String(old.travelFund) : '');
  const [limits, setLimits] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(old?.limits ?? {}).map(([k, v]) => [k, String(v)])));
  const [scope, setScope] = useState<'on' | 'once'>('on');
  const [open, setOpen] = useState<string | null>(() => null);
  const mean = useMemo(() => usual(book, m), [book, m]);
  const buckets = bucketsOf(book.categories);
  const daily = bigs(book.categories).filter((c) => buckets.get(c.id) === 'daily');
  const auto = useMemo(() => summarize({ ...book, budgets: [] }, now).income, [book, now]);
  const toShare = sum([income ? money(income) : auto, -s.fixed, -s.reserve, -money(travel)]);
  const given = sum(daily.map((c) => money(limits[c.id] ?? '')));
  const set = (id: string, v: string) => setLimits((x) => ({ ...x, [id]: v }));

  const submit = () => {
    const at = stamp();
    const kept = Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, money(v)]).filter(([, v]) => (v as number) > 0)) as Record<string, number>;
    const record = (month: Month, more: Pick<BudgetRecord, 'income' | 'travelFund' | 'limits'>): Change => {
      const before = book.budgets.find((b) => b.id === `budget-${month}`);
      return { kind: 'budget', rec: { id: `budget-${month}`, createdAt: before?.createdAt ?? at, updatedAt: at, month, ...more } };
    };
    const changes = [record(m, { ...(income && { income: money(income) }), travelFund: money(travel), limits: kept })];
    // Only this month: next month goes back to what held before, unless it has its own already.
    const next = addMonths(m, 1);
    if (scope === 'once' && old && !book.budgets.some((b) => !b.deleted && b.month === next)) {
      const { income: i, travelFund, limits: l } = old;
      changes.push(record(next, { ...(i !== undefined && { income: i }), travelFund, limits: l }));
    }
    const { undo } = save(changes);
    onDone();
    say(scope === 'once' ? '改好了，下個月會回到原本的目標' : '改好了，之後每個月都照這樣', undo);
  };

  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label className="line"><span>這個月的收入{!income && auto > 0 && <span className="sub">空著就用記到的和固定的收入</span>}</span><MoneyInput label="這個月的收入" placeholder={whole(auto)} value={income} onChange={setIncome} /></label>
      <label className="line"><span>旅遊基金<span className="sub">先留起來，不算進日常</span></span><MoneyInput label="旅遊基金" placeholder="0" value={travel} onChange={setTravel} /></label>
      <p className="share-out">
        <span>扣掉固定和預留，日常有 <b>{whole(Math.max(0, toShare))}</b></span>
        <span className={cx(given > toShare && 'strong')}>{given > toShare ? `多分了 ${whole(given - toShare)}` : `還沒分 ${whole(toShare - given)}`}</span>
      </p>
      {mean.size > 0 && <button type="button" className="pill wide" onClick={() => setLimits((x) => ({ ...x, ...Object.fromEntries(daily.filter((c) => mean.get(c.id)).map((c) => [c.id, String(mean.get(c.id))])) }))}>照近三個月的平均填</button>}
      {daily.map((c) => {
        const small = smalls(book.categories, c.id), isOpen = open === c.id;
        return (
          <div key={c.id}>
            <div className="line">
              <button type="button" className="line-name" aria-expanded={small.length ? isOpen : undefined} disabled={!small.length} onClick={() => setOpen(isOpen ? null : c.id)}>
                <Chip cat={c} /><span>{c.name}{mean.get(c.id) ? <span className="sub">平均 {whole(mean.get(c.id)!)}</span> : null}</span>{small.length > 0 && <Icon name="next" size={14} width={1.6} />}
              </button>
              <MoneyInput label={`${c.name}的目標`} placeholder="不設" value={limits[c.id] ?? ''} onChange={(v) => set(c.id, v)} />
            </div>
            {isOpen && small.map((x) => <label key={x.id} className="line inner"><span>{x.name}</span><MoneyInput label={`${x.name}的上限`} placeholder="不設" value={limits[x.id] ?? ''} onChange={(v) => set(x.id, v)} /></label>)}
          </div>
        );
      })}
      {old && <Seg label="改多久" options={[{ id: 'on', name: '從這個月起' }, { id: 'once', name: '只改這個月' }]} value={scope} onChange={setScope} />}
      <div className="entry-end sticky"><button type="submit" className="save">{old ? '改好了' : '開始用'}</button></div>
    </form>
  );
}

