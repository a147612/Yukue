import { useMemo, useState } from 'react';
import { spentByMonth } from '../core/analyse.ts';
import { budgetFor, categoryUse, dailyUse, spare, summarize, travelUse, type CategoryUse, type Summary } from '../core/budget.ts';
import { bigOf, bucketsOf } from '../core/categories.ts';
import { addMonths, dayOf, daysInMonth, monthOf } from '../core/dates.ts';
import { cost, sum } from '../core/money.ts';
import type { Book, Budget as BudgetRecord, Category, Day, Month } from '../core/types.ts';
import { save, stamp, useBook, type Change } from '../data/store.ts';
import { Icon } from '../ui/Icons.tsx';
import { monthName, whole } from '../ui/format.ts';
import { useDesk, useToday } from '../ui/hooks.ts';
import { Chip, cx, money, MoneyInput, Panel, Roll, Seg, Sheet, Switch } from '../ui/parts.tsx';
import { bigs, smalls } from '../ui/pickers.tsx';
import { say } from '../ui/toast.ts';
import { hasFund, TripSheet } from './Hero.tsx';

const PARTS = [['fixed', '固定花費'], ['reserve', '年繳預留'], ['travel', '旅遊基金'], ['daily', '日常']] as const;

/** 分到哪裡: what the total, or else the income, goes to. */
export function Split({ s }: { s: Summary }) {
  const parts = PARTS.filter(([k]) => k === 'daily' || s[k] > 0);
  if (!s.plan) return null;
  return (
    <Panel title="分到哪裡">
      <div className="split-bar" aria-hidden="true">{parts.map(([k]) => <span key={k} className={`p-${k}`} style={{ flexGrow: Math.max(0, s[k]) }} />)}</div>
      <div className="split-list">{parts.map(([k, name]) => <span key={k}><i className={`p-${k}`} /><span className="sub">{name}</span><b>{whole(s[k])}</b></span>)}</div>
      {s.daily < 0 && <p className="note">{parts.filter(([k]) => k !== 'daily').map((x) => x[1]).join('、')}加起來，就比總額多 {whole(-s.daily)} 元。</p>}
    </Panel>
  );
}

/** 收入夠嗎: whether what comes in covers the budget and what is put aside. Shown once something is. */
function Enough({ book, s }: { book: Book; s: Summary }) {
  const left = spare(book, s);
  if (left === null || !s.saving) return null;
  const parts = [['收入', s.income], ['預算', -s.plan], [s.saving < 0 ? '拿回來' : '存下來', -s.saving]] as const;
  return (
    <Panel title="收入夠嗎" note={`${left < 0 ? '不夠' : '還剩'} ${whole(Math.abs(left))} 元`}>
      <div className="thirds">{parts.map(([name, n]) => <span key={name}><span className="sub">{name}</span><b>{n < 0 ? '−' : ''}{whole(Math.abs(n))}</b></span>)}</div>
    </Panel>
  );
}

export function Budget() {
  const book = useBook(), now = useToday(), desk = useDesk(), m = monthOf(now);
  const [editing, setEditing] = useState<boolean | 'fine'>(false);
  const [fund, setFund] = useState(false);
  const s = useMemo(() => summarize(book, now), [book, now]);
  const use = useMemo(() => categoryUse(book, now), [book, now]);
  const target = budgetFor(book.budgets, m);
  const cats = new Map(book.categories.map((c) => [c.id, c]));
  const total = target?.total;
  const hero = (
    <div className="hero">
      <h1 className="sub">預算，{monthName(m)}</h1>
      <div><span className="hero-label">{total ? '這個月總共可以花' : '這個月的收入'}</span><Roll className="hero-num mid" value={s.plan} /></div>
      <div className="hero-act">
        <button type="button" className="pill" onClick={() => setEditing(true)}>{total ? '改預算' : '設總額'}</button>
        {target && target.month !== m && <span className="sub">延續 {monthName(target.month)}的預算</span>}
      </div>
    </div>
  );
  const daily = use.filter((u) => bucketsOf(book.categories).get(u.categoryId) === 'daily' || cats.get(u.categoryId)?.parentId);
  const list = (
    <Panel title="還剩多少" note={s.plan ? `今天走到第 ${Math.max(1, Math.ceil((dayOf(now) / daysInMonth(m)) * 10))} 格` : ''}>
      {s.plan > 0 && <Use u={dailyUse(s, now)} name="日常" />}
      {daily.map((u) => <Use key={u.categoryId} u={u} cat={cats.get(u.categoryId)} up={cats.get(cats.get(u.categoryId)?.parentId ?? '')} />)}
      {hasFund(s) && <Use u={travelUse(s, now)} cat={cats.get('trip')} name="旅遊基金" pace={s.travel > 0 ? `每月 +${whole(s.travel)}` : ''} onClick={() => setFund(true)} />}
      {!daily.length && (
        <div className="invite">
          <p>{s.plan ? '這樣就能用了。想管得更細，再分給各個分類。' : '輸入一個月總共想花多少就好，扣掉固定花費之後，這裡會顯示還能花多少。之後每個月自動延續。'}</p>
          <button type="button" className={s.plan ? 'pill' : 'save'} onClick={() => setEditing(s.plan ? 'fine' : true)}>{s.plan ? '分給各分類' : '設總額'}</button>
        </div>
      )}
    </Panel>
  );
  return (
    <>
      {desk ? <div className="cols-2"><div className="col">{hero}<Split s={s} /><Enough book={book} s={s} /></div>{list}</div> : <div className="col">{hero}<Split s={s} /><Enough book={book} s={s} />{list}</div>}
      <Sheet open={!!editing} onClose={() => setEditing(false)} title="每個月的預算">{editing && <Targets book={book} now={now} s={s} fine={editing === 'fine'} onDone={() => setEditing(false)} />}</Sheet>
      <TripSheet open={fund} onClose={() => setFund(false)} s={s} book={book} now={now} />
    </>
  );
}

const PACE: Record<CategoryUse['pace'], string> = { over: '超過了', fast: '花得比較快', even: '照進度', slow: '還很寬裕' };

function Use({ u, cat, up, name, pace = PACE[u.pace], onClick }: { u: CategoryUse; cat?: Category; up?: Category; name?: string; pace?: string; onClick?: () => void }) {
  const cells = Array.from({ length: 10 }, (_, i) => Math.max(0, Math.min(1, u.used * 10 - i)));
  const all = (
    <>
      {name && !cat ? <span className="chip whole"><Icon name="budget" size={24} /></span> : <Chip cat={cat} size={46} icon={24} />}
      <span className="use-main">
        <span className="use-line"><span>{up && <span className="sub">{up.name}　</span>}{name ?? cat?.name}</span><b>{u.left < 0 ? `超支 ${whole(-u.left)}` : whole(u.left)}</b></span>
        <span className="use-line"><span className="cells" role="img" aria-label={`用了 ${Math.round(u.used * 100)}%`}>{cells.map((x, i) => <i key={i}><i style={{ scale: x, animationDelay: `${i * 35}ms` }} /></i>)}</span><span className={cx('sub', (u.pace === 'over' || u.pace === 'fast') && 'strong')}>{pace}</span></span>
      </span>
    </>
  );
  const className = cx('use', u.pace === 'over' && 'past');
  return onClick ? <button type="button" className={className} onClick={onClick}>{all}</button> : <div className={className}>{all}</div>;
}

/** What each category usually takes, a big one with its small ones: the mean of the last three months that have records. */
function usual(book: Book, m: Month): Map<string, number> {
  const big = bigOf(book.categories), months = [1, 2, 3].map((n) => addMonths(m, -n));
  const live = book.entries.filter((e) => !e.deleted && e.kind === 'expense' && months.includes(monthOf(e.date)));
  const n = new Set(live.map((e) => monthOf(e.date))).size || 1;
  const out = new Map<string, number>();
  for (const [id, list] of [...Map.groupBy(live, (e) => e.categoryId), ...Map.groupBy(live, (e) => big.get(e.categoryId) ?? e.categoryId)]) out.set(id, Math.round(sum(list.map(cost)) / n / 100) * 100);
  return out;
}

/** 設預算: one total is enough. Sharing it out over the categories is there for who wants it. */
function Targets({ book, now, s, fine: start, onDone }: { book: Book; now: Day; s: Summary; fine: boolean; onDone: () => void }) {
  const m = monthOf(now), old = budgetFor(book.budgets, m);
  const [total, setTotal] = useState(String(old?.total ?? old?.income ?? ''));
  const [fine, setFine] = useState(start || !!old?.travelFund || Object.values(old?.limits ?? {}).some((n) => n > 0));
  const [travel, setTravel] = useState(old?.travelFund ? String(old.travelFund) : '');
  const [limits, setLimits] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(old?.limits ?? {}).map(([k, v]) => [k, String(v)])));
  const [scope, setScope] = useState<'on' | 'once'>('on');
  const [open, setOpen] = useState<string | null>(() => null);
  const mean = useMemo(() => usual(book, m), [book, m]);
  /** What a month usually takes in all, bills and instalments too. */
  const before = useMemo(() => { const xs = spentByMonth(book, addMonths(m, -1), 3).filter((x) => x.total > 0); return xs.length ? Math.round(sum(xs.map((x) => x.total)) / xs.length / 100) * 100 : 0; }, [book, m]);
  const income = useMemo(() => summarize({ ...book, budgets: [] }, now).income, [book, now]);
  const buckets = bucketsOf(book.categories);
  // A small one that is daily under a big one that is not, such as 水電瓦斯 under 住家, gets a row of its own.
  const daily = bigs(book.categories).flatMap((c) => (buckets.get(c.id) === 'daily' ? [c] : smalls(book.categories, c.id).filter((x) => buckets.get(x.id) === 'daily')));
  const plan = money(total), fund = fine ? money(travel) : 0;
  const toShare = sum([plan || income, -s.fixed, -s.reserve, -fund]);
  const given = sum(daily.map((c) => money(limits[c.id] ?? '')));
  const set = (id: string, v: string) => setLimits((x) => ({ ...x, [id]: v }));

  const submit = () => {
    const at = stamp();
    const kept = Object.fromEntries((fine ? Object.entries(limits) : []).map(([k, v]) => [k, money(v)]).filter(([, v]) => (v as number) > 0)) as Record<string, number>;
    const record = (month: Month, more: Pick<BudgetRecord, 'total' | 'income' | 'travelFund' | 'limits'>): Change => {
      const before = book.budgets.find((b) => b.id === `budget-${month}`);
      return { kind: 'budget', rec: { id: `budget-${month}`, createdAt: before?.createdAt ?? at, updatedAt: at, month, ...more } };
    };
    const changes = [record(m, { ...(plan > 0 && { total: plan }), travelFund: fund, limits: kept })];
    // Only this month: next month goes back to what held before, unless it has its own already.
    const next = addMonths(m, 1);
    if (scope === 'once' && old && !book.budgets.some((b) => !b.deleted && b.month === next)) {
      const { total: t, income: i, travelFund, limits: l } = old;
      changes.push(record(next, { ...(t !== undefined && { total: t }), ...(i !== undefined && { income: i }), travelFund, limits: l }));
    }
    const { undo } = save(changes);
    onDone();
    say(scope === 'once' ? '改好了，下個月會回到原本的預算' : '改好了，之後每個月都照這樣', undo);
  };

  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label className="total">
        <span>一個月總共想花多少<span className="sub">房租、訂閱這些固定的也算在內</span></span>
        <span className="amount"><MoneyInput label="一個月總共想花多少" placeholder="0" value={total} onChange={setTotal} /><span className="sub">元</span></span>
      </label>
      {(before > 0 || income > 0) && (
        <div className="wrap-row">
          {before > 0 && <button type="button" className="pill" onClick={() => setTotal(String(before))}>近三個月平均 {whole(before)}</button>}
          {income > 0 && <button type="button" className="pill" onClick={() => setTotal(String(income))}>這個月收入 {whole(income)}</button>}
        </div>
      )}
      <div className="sums">
        <span><span>固定花費</span><b>−{whole(s.fixed)}</b></span>
        {s.reserve > 0 && <span><span>年繳預留</span><b>−{whole(s.reserve)}</b></span>}
        {fund > 0 && <span><span>旅遊基金</span><b>−{whole(fund)}</b></span>}
        <span className="strong"><span>日常可以花</span><b>{plan || income ? (toShare < 0 ? `不夠 ${whole(-toShare)}` : whole(toShare)) : '輸入總額就會算'}</b></span>
      </div>
      <Switch on={fine} onChange={setFine}>再分給各分類</Switch>
      {fine && <>
      <label className="line"><span>旅遊基金<span className="sub">先留起來，沒用完存到下個月</span></span><MoneyInput label="旅遊基金" placeholder="0" value={travel} onChange={setTravel} /></label>
      <p className="share-out">
        <span>日常 <b>{whole(Math.max(0, toShare))}</b></span>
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
      </>}
      {old && <Seg label="改多久" options={[{ id: 'on', name: '從這個月起' }, { id: 'once', name: '只改這個月' }]} value={scope} onChange={setScope} />}
      <div className="entry-end sticky"><button type="submit" className="save" disabled={!plan && !old && !income}>{!plan && !old && !income ? '輸入總額' : old ? '改好了' : '開始用'}</button></div>
    </form>
  );
}

