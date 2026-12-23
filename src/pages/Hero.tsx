import { useMemo, useState } from 'react';
import { FUND_SINCE, isOver, travelFund, type Summary } from '../core/budget.ts';
import { monthOf } from '../core/dates.ts';
import { cost, sum } from '../core/money.ts';
import { placer } from '../core/owner.ts';
import type { Book, Day } from '../core/types.ts';
import { EntryRow } from '../entry/EntryRow.tsx';
import { dayLong, dayName, monthLong, monthName, newestFirst, whole } from '../ui/format.ts';
import { useDesk, useGlide } from '../ui/hooks.ts';
import { CATEGORY_PATHS } from '../ui/iconPaths.ts';
import { cx, Roll, Sheet } from '../ui/parts.tsx';

/** What the month still has for daily spending. Once it has nothing, the whole of it changes: see Over. */
export function Hero({ s, now, left }: { s: Summary; now: Day; left: number }) {
  const desk = useDesk(), planned = s.plan > 0;
  const date = !desk && <span className="sub">{dayLong(now)}</span>;
  if (isOver(s)) return <div className="hero">{date}<Over s={s} left={left} /></div>;
  return (
    <div className="hero">
      {date}
      <div><span className="hero-label">{planned ? '這個月還能花' : '這個月日常花了'}</span><Roll className="hero-num" value={planned ? s.remain : s.spent} /></div>
      {planned && (
        <div className="hero-side">
          <span><small>{s.todayLeft < 0 ? '今天多花了' : '今天還能花'}</small><Roll value={Math.abs(s.todayLeft)} /></span>
          <span><small>離月底</small><b>{left} 天</b></span>
        </div>
      )}
    </div>
  );
}

/** 超支: the number in the warning colour, and a bar that runs on past what there was to spend. */
function Over({ s, left }: { s: Summary; left: number }) {
  const had = Math.max(0, s.daily), over = -s.remain;
  return (
    <section className="over" aria-label={`這個月超支 ${whole(over)} 元`}>
      <header><span className="over-tag">這個月超支</span><span>離月底 {left} 天</span></header>
      <Roll className="hero-num" value={over} />
      <div className="over-bar" aria-hidden="true"><span style={{ flexGrow: had }} /><i style={{ flexGrow: sum([s.spent, -had]) }} /></div>
      {s.daily >= 0
        ? <div className="over-ends"><span>日常可以花 <b>{whole(had)}</b></span><span>花了 <b>{whole(s.spent)}</b></span></div>
        : <div className="over-ends"><span>固定花費和預留就比總額多 <b>{whole(-s.daily)}</b></span><span>日常花了 <b>{whole(s.spent)}</b></span></div>}
    </section>
  );
}

// The route of Trip: a flat arc, drawn from left to right. x runs evenly along it, so a share of the way is a share of the width.
const FROM = [11, 29], BEND = [150, -9], TO = [289, 29];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const blend = (t: number, u: number) => [0, 1].map((k) => mix(mix(FROM[k], BEND[k], t), mix(BEND[k], TO[k], t), u));
const point = (t: number) => blend(t, t);
/** The piece of the route from t to u. */
const leg = (t: number, u: number) => `M${point(t)}Q${blend(t, u)} ${point(u)}`;
const heading = (t: number) => (Math.atan2(mix(BEND[1] - FROM[1], TO[1] - BEND[1], t), mix(BEND[0] - FROM[0], TO[0] - BEND[0], t)) * 180) / Math.PI;

/**
 * 旅遊: the travel fund as a route, with a plane as far along as the money has
 * gone. Past the fund it flies on, in the warning colour. Trips are counted
 * apart from daily spending, so they are shown apart from it too.
 */
export function Trip({ s, book, now }: { s: Summary; book: Book; now: Day }) {
  const [open, setOpen] = useState(false);
  const has = hasFund(s), fund = has ? sum([s.travelBefore, s.travel]) : 0, spent = s.travelSpent, left = sum([fund, -spent]), over = has && left < 0;
  const end = Math.max(fund, spent), stop = over ? Math.max(0, fund) / end : 1;
  const t = useGlide(end > 0 && has ? spent / end : 1);
  if (spent <= 0) return null;
  const [x, y] = point(t), ends = [<span key="spent">花了 <b>{whole(spent)}</b></span>, <span key="fund">基金 <b>{whole(fund).replace('-', '−')}</b></span>];
  return (
    <>
      <button type="button" className={cx('panel trip', over && 'beyond')} onClick={() => setOpen(true)}>
        <span className="trip-head"><span>旅遊</span><span className="sub">{!has ? '這個月花了' : over ? '超過基金' : '基金還有'}</span><b>{whole(has ? Math.abs(left) : spent)}</b></span>
        <svg viewBox="0 -3 300 42" aria-hidden="true">
          <path className="trip-rest" d={leg(0, 1)} />
          {stop > 0 && <path className="trip-gone" d={leg(0, Math.min(t, stop))} />}
          {t > stop && <path className="trip-over" d={leg(stop, t)} />}
          {has && <circle className="trip-stop" cx={point(stop)[0]} cy={point(stop)[1]} r={4.5} />}
          <path className="trip-plane" d={CATEGORY_PATHS.trip[0]} transform={`translate(${x} ${y}) rotate(${heading(t) + 45}) scale(1.15) translate(-12 -12)`} />
        </svg>
        {has && <span className="trip-ends"><span style={{ width: `${(over ? stop : spent / end) * 100}%` }}>{ends[+over]}</span>{ends[+!over]}</span>}
      </button>
      <TripSheet open={open} onClose={() => setOpen(false)} s={s} book={book} now={now} />
    </>
  );
}

/** Whether there is a travel fund to go by. */
export const hasFund = (s: Summary): boolean => s.travel > 0 || s.travelBefore !== 0;

/** 旅遊基金: how it came to what it holds, month by month, and what this month's trips took. */
export function TripSheet({ open, onClose, s, book, now }: { open: boolean; onClose: () => void; s: Summary; book: Book; now: Day }) {
  const list = useMemo(() => { const place = placer(book); return book.entries.filter((e) => !e.deleted && e.kind === 'expense' && monthOf(e.date) === s.month && place(e) === 'travel').sort(newestFirst); }, [book, s.month]);
  const fund = useMemo(() => travelFund(book, s.month).toReversed().slice(0, 12), [book, s.month]);
  const cats = new Map(book.categories.map((c) => [c.id, c])), has = hasFund(s), carries = s.month >= FUND_SINCE;
  return (
    <Sheet open={open} onClose={onClose} title={has ? '旅遊基金' : `旅遊，${monthName(s.month)}`}>
      <p className="explain">
        {!has ? '旅遊和日常還能花的錢分開算。在預算裡可以設每個月的旅遊基金。'
          : `每個月存 ${whole(s.travel)}，和日常還能花的錢分開算。${carries ? '' : `${monthLong(FUND_SINCE, now)}開始累積：`}沒用完的存到下個月，超過的從後面的月份補回來。`}
      </p>
      {has && (
        <table className="fund">
          <thead><tr><th scope="col">月份</th><th scope="col">存入</th><th scope="col">花了</th><th scope="col">剩下</th></tr></thead>
          <tbody>{fund.map((x) => <tr key={x.month}><th scope="row">{monthLong(x.month, now)}</th><td>{whole(x.put)}</td><td>{whole(x.spent)}</td><td className={cx(x.left < 0 && 'minus')}>{whole(x.left).replace('-', '−')}</td></tr>)}</tbody>
        </table>
      )}
      {list.length > 0 && <h3 className="sheet-part"><span>{monthName(s.month)}花的</span><span className="sub">{list.length} 筆，{whole(sum(list.map(cost)))} 元</span></h3>}
      <div className="sheet-list">{list.map((e) => <EntryRow key={e.id} e={e} cat={cats.get(e.categoryId)} date={e.date === now ? '今天' : dayName(e.date)} />)}</div>
    </Sheet>
  );
}
