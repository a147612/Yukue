import { dayOf, daysBetween, weekday } from '../core/dates.ts';
import type { Change } from '../core/rows.ts';
import type { Day, Entry, Month, Rule } from '../core/types.ts';

export const yuan = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
/** To the nearest dollar, for sums and averages. A record itself keeps its cents. */
export const whole = (n: number): string => yuan(Math.round(n));
export const WEEK = [...'日一二三四五六'];
export const monthName = (m: Month): string => `${+m.slice(5, 7)} 月`;
/** With the year, when it is not this year. */
export const monthLong = (m: Month, now: Day): string => (m.slice(0, 4) === now.slice(0, 4) ? monthName(m) : `${m.slice(0, 4)} 年 ${monthName(m)}`);
/** 2026/3, for the span of a bill. */
export const monthShort = (d: Day): string => `${d.slice(0, 4)}/${+d.slice(5, 7)}`;
export const dayName = (d: Day): string => `${+d.slice(5, 7)} 月 ${dayOf(d)} 日`;
export const dayLong = (d: Day): string => `${dayName(d)}，星期${WEEK[weekday(d)]}`;

export function dayNear(d: Day, now: Day): string {
  const n = daysBetween(now, d);
  const near = ({ '-2': '前天', '-1': '昨天', '0': '今天', '1': '明天', '2': '後天' } as Record<string, string>)[n];
  return near ?? (d.slice(0, 4) === now.slice(0, 4) ? dayName(d) : `${d.slice(0, 4)} 年 ${dayName(d)}`);
}

/** The same for a column of dates, where another year is written short. */
export const dayInList = (d: Day, now: Day): string => (d.slice(0, 4) === now.slice(0, 4) ? dayNear(d, now) : d.split('-').map(Number).join('/'));

export function ruleText(r: Rule): string {
  if (r.every === 'week') {
    const days = [...r.weekdays].sort();
    if (days.length === 7) return '每天';
    if (days.join() === '1,2,3,4,5') return '週一到週五';
    if (days.join() === '0,6') return '週末';
    return `每週${days.map((d) => WEEK[d]).join('、')}`;
  }
  const day = r.day >= 31 ? '月底' : `${r.day} 日`;
  if (r.every === 'year') return `每年 ${r.month} 月 ${day}`;
  const often = r.interval === 1 ? '每月' : r.interval === 12 ? '每年' : `每 ${r.interval} 個月`;
  return r.day >= 31 ? `${often}${r.interval === 1 ? '' : '的'}月底` : `${often} ${day}`;
}

/** Said along with 確認了 when that moved a bill to the day it was really paid. */
export const movedLine = (saved: Change[]): string => saved.flatMap((c) => (c.kind === 'recurring' && !c.rec.deleted ? [`，以後算在${ruleText(c.rec.rule)}`] : []))[0] ?? '';

export const clock = (d = new Date()): string => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Newest first: by day, then by the clock, then by when it was written down. */
export const newestFirst = (a: Entry, b: Entry): number =>
  b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? '') || b.createdAt - a.createdAt;
