import { summarize } from '../core/budget.ts';
import { categoryFor } from '../core/categories.ts';
import { dayIn, daysBetween, monthOf } from '../core/dates.ts';
import { ownShare, sum } from '../core/money.ts';
import { paymentIn, readNotice, samePayment } from '../core/notice.ts';
import { readQuick } from '../core/quick.ts';
import { due } from '../core/recurring.ts';
import { suggest } from '../core/suggest.ts';
import type { Day, Entry } from '../core/types.ts';
import type { Desk } from './store.ts';

// What a Shortcut and the widget on the phone talk to. They get plain answers
// that a Shortcut can show or read aloud as they are.

export interface Clock { day: Day; time: string }
const money = (n: number) => Math.round(n).toLocaleString('en-US');

/** 今天還能花多少, in one line. */
function leftLine(d: Desk, now: Day): string {
  const s = summarize(d.book, now);
  return s.income ? (s.todayLeft >= 0 ? `今天還能花 ${money(s.todayLeft)}` : `今天多花了 ${money(-s.todayLeft)}`) : '';
}
const nameOf = (d: Desk, id: string) => d.book.categories.find((c) => c.id === id)?.name ?? '';

/** 通知自動記帳: one notification, passed on by a Shortcut. */
export async function fromNotice(d: Desk, input: { app?: string; title?: string; subtitle?: string; body?: string }, now: Clock): Promise<{ saved: boolean; text: string }> {
  const parts = [input.title, input.subtitle, input.body].map((x) => String(x ?? '').trim()).filter(Boolean);
  const text = parts.join('\n').slice(0, 1000), from = String(input.app ?? '').trim().slice(0, 40) || '通知';
  if (!text) return { saved: false, text: '通知是空的' };
  const n = readNotice(text, now.day);
  if (!n) {
    // Offers and parcels are none of its business; only a message with a sum in it is kept to learn from.
    if (/\d\s*元|\$\s*\d/.test(text)) await d.keepNotice(from, text, '不像消費，或讀不出金額');
    return { saved: false, text: '這則不是消費通知，沒有記' };
  }
  // Apple Pay puts the shop in the line under the title.
  const shop = n.shop || (input.subtitle && !/\d{2,}/.test(input.subtitle) ? String(input.subtitle).trim() : '');
  const paymentId = paymentIn(`${from}\n${text}`, d.book.payments), at = d.stamp();
  const e: Entry = {
    id: `notice-${at}`, createdAt: at, updatedAt: at, kind: 'expense', date: n.date ?? now.day, time: n.time ?? now.time, amount: n.amount ?? 0,
    categoryId: categoryFor(shop, d.book.entries, d.book.categories) ?? 'other', paymentId, note: shop, source: 'notice', notice: { from, text }, check: true,
    ...(n.foreign && { foreign: n.foreign }),
  };
  const twin = samePayment(e, d.book.entries);
  if (twin) {
    // The second message may know the shop, or that a wallet was used.
    const wallet = d.book.payments.find((p) => p.id === paymentId)?.type === 'wallet';
    const better = { ...twin, ...(!twin.note && shop && { note: shop, categoryId: e.categoryId }), ...((!twin.paymentId || wallet) && paymentId && { paymentId }) };
    if (!twin.deleted && JSON.stringify(better) !== JSON.stringify(twin)) await d.save(`補上通知 ${twin.amount} 元`, [{ kind: 'entry', rec: better }]);
    return { saved: false, text: '這筆剛剛記過了' };
  }
  await d.save(`通知記帳 ${shop} ${e.amount} 元`, [{ kind: 'entry', rec: e }]);
  const what = n.amount === null ? `${n.foreign!.currency} ${n.foreign!.amount}，台幣金額等你補` : `${money(e.amount)} 元`;
  return { saved: true, text: [`記下了，${shop || nameOf(d, e.categoryId)} ${what}`, leftLine(d, now.day)].filter(Boolean).join('。') };
}

/** 說一句就記. */
export async function fromLine(d: Desk, line: string, now: Clock): Promise<{ saved: boolean; text: string }> {
  const q = readQuick(line.slice(0, 200), now.day, d.book.payments);
  const known = q.note ? suggest(d.book.entries.filter((e) => e.kind === 'expense'), q.note, { date: now.day, time: now.time }, 1).find((s) => s.note.replace(/\s/g, '') === q.note.replace(/\s/g, '')) : undefined;
  const amount = q.amount ?? known?.amount ?? null;
  if (!amount) return { saved: false, text: q.note ? `「${q.note}」要多少錢？再說一次，最後加上金額` : '聽不出金額，再說一次，例如「雞肉飯 110」' };
  const at = d.stamp();
  const e: Entry = {
    id: `quick-${at}`, createdAt: at, updatedAt: at, kind: 'expense', date: q.date, ...(q.date === now.day && { time: now.time }), amount,
    categoryId: known?.categoryId ?? categoryFor(q.note, d.book.entries, d.book.categories) ?? 'other', paymentId: q.paymentId ?? known?.paymentId ?? null, note: q.note, source: 'manual',
  };
  await d.save(`快速記帳 ${q.note} ${amount} 元`, [{ kind: 'entry', rec: e }]);
  return { saved: true, text: [`記下了，${q.note || nameOf(d, e.categoryId)} ${money(amount)} 元，${nameOf(d, e.categoryId)}`, leftLine(d, now.day)].filter(Boolean).join('。') };
}

export interface Today {
  month: number; day: number; weekday: number;
  /** Whether there is an income to go by. Without one `left` is what was spent. */
  planned: boolean;
  left: number; today: number; daysLeft: number; spent: number;
  /** What was spent on each day of the month so far. */
  days: number[];
  waiting: number;
}

/** What the widget shows. */
export function todayFor(d: Desk, now: Day): Today {
  const s = summarize(d.book, now), m = monthOf(now), n = +now.slice(8);
  const days = Array<number>(n).fill(0), fixed = new Map(d.book.categories.map((c) => [c.id, c.bucket ?? d.book.categories.find((p) => p.id === c.parentId)?.bucket ?? 'daily']));
  for (const e of d.book.entries) {
    if (e.deleted || e.kind !== 'expense' || monthOf(e.date) !== m || e.date > now || (e.bucket ?? fixed.get(e.categoryId)) !== 'daily') continue;
    days[+e.date.slice(8) - 1] = sum([days[+e.date.slice(8) - 1], ownShare(e)]);
  }
  return {
    month: +m.slice(5), day: n, weekday: new Date(`${now}T00:00Z`).getUTCDay(), planned: s.income > 0,
    left: Math.round(s.income > 0 ? s.remain : s.spent), today: Math.round(s.todayLeft), daysLeft: daysBetween(now, dayIn(m, 31)) + 1, spent: Math.round(s.spent), days: days.map(Math.round),
    waiting: due(d.book.recurring, d.book.entries, now).ask.length + d.book.entries.filter((e) => e.check && !e.deleted).length,
  };
}
