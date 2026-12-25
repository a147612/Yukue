import { isOver, type Summary } from '../core/budget.ts';
import { sum } from '../core/money.ts';
import type { Day } from '../core/types.ts';
import { dayLong, whole } from '../ui/format.ts';
import { useDesk } from '../ui/hooks.ts';
import { Roll } from '../ui/parts.tsx';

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
