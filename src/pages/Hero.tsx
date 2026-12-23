import { useMemo, useState } from 'react';
import { isOver, type Summary } from '../core/budget.ts';
import { monthOf } from '../core/dates.ts';
import { cost, sum } from '../core/money.ts';
import { placer } from '../core/owner.ts';
import type { Book, Day } from '../core/types.ts';
import { EntryRow } from '../entry/EntryRow.tsx';
import { dayLong, dayName, monthName, newestFirst, whole } from '../ui/format.ts';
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
 * 旅遊: the month's travel fund as a route, with a plane as far along as the
 * money has gone. Past the fund it flies on, in the warning colour. Trips are
 * counted apart from daily spending, so they are shown apart from it too.
 */
export function Trip({ s, book, now }: { s: Summary; book: Book; now: Day }) {
  const [open, setOpen] = useState(false);
  const fund = s.travel, spent = s.travelSpent, over = fund > 0 && spent > fund, end = Math.max(fund, spent);
  const t = useGlide(end > 0 && fund > 0 ? spent / end : 1), stop = over ? fund / end : 1;
  const list = useMemo(() => { const place = placer(book); return book.entries.filter((e) => !e.deleted && e.kind === 'expense' && monthOf(e.date) === s.month && place(e) === 'travel').sort(newestFirst); }, [book, s.month]);
  const cats = new Map(book.categories.map((c) => [c.id, c]));
  if (spent <= 0) return null;
  const [x, y] = point(t), ends = [<span key="spent">花了 <b>{whole(spent)}</b></span>, <span key="fund">基金 <b>{whole(fund)}</b></span>];
  return (
    <>
      <button type="button" className={cx('panel trip', over && 'beyond')} onClick={() => setOpen(true)}>
        <span className="trip-head"><span>旅遊</span><span className="sub">{!fund ? '這個月花了' : over ? '比基金多花' : '基金還有'}</span><b>{whole(fund ? Math.abs(fund - spent) : spent)}</b></span>
        <svg viewBox="0 -3 300 42" aria-hidden="true">
          <path className="trip-rest" d={leg(0, 1)} />
          <path className="trip-gone" d={leg(0, Math.min(t, stop))} />
          {t > stop && <path className="trip-over" d={leg(stop, t)} />}
          {fund > 0 && <circle className="trip-stop" cx={point(stop)[0]} cy={point(stop)[1]} r={4.5} />}
          <path className="trip-plane" d={CATEGORY_PATHS.trip[0]} transform={`translate(${x} ${y}) rotate(${heading(t) + 45}) scale(1.15) translate(-12 -12)`} />
        </svg>
        {fund > 0 && <span className="trip-ends"><span style={{ width: `${(over ? stop : spent / end) * 100}%` }}>{ends[+over]}</span>{ends[+!over]}</span>}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`旅遊，${monthName(s.month)}`}>
        <p className="sub explain">{fund ? '旅遊從旅遊基金出，和日常還能花的錢分開算。' : '旅遊和日常還能花的錢分開算。在預算裡可以設每個月的旅遊基金。'}</p>
        <div className="sheet-list">{list.map((e) => <EntryRow key={e.id} e={e} cat={cats.get(e.categoryId)} date={e.date === now ? '今天' : dayName(e.date)} />)}</div>
        <p className="sub explain">一共 {list.length} 筆，{whole(sum(list.map(cost)))} 元</p>
      </Sheet>
    </>
  );
}
