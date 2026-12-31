import { charged, likelyAbroad, rateOf } from '../core/abroad.ts';
import { asBill, billsFor, isGuess } from '../core/bills.ts';
import { isOver, summarize } from '../core/budget.ts';
import { cardFor } from '../core/cards.ts';
import { categoryFor, nameFor, relevant } from '../core/categories.ts';
import { dayIn, daysBetween, monthOf } from '../core/dates.ts';
import { cost, sum } from '../core/money.ts';
import { byHand, placer } from '../core/owner.ts';
import { fromWallet, joined, readNotice, samePayment, walletShop, withoutPlace } from '../core/notice.ts';
import { readQuick } from '../core/quick.ts';
import { due } from '../core/recurring.ts';
import { otherWays } from '../core/shops.ts';
import { suggest } from '../core/suggest.ts';
import type { Day, Entry } from '../core/types.ts';
import { seenOnly } from '../core/text.ts';
import type { Desk } from './store.ts';

// What a Shortcut and the widget on the phone talk to. They get plain answers
// that a Shortcut can show or read aloud as they are.

export interface Clock { day: Day; time: string }
const money = (n: number) => Math.round(n).toLocaleString('en-US');

/** 今天還能花多少, in one line, or by how much the month went over. */
function leftLine(d: Desk, now: Day): string {
  const s = summarize(d.book, now);
  if (isOver(s)) return `這個月超支 ${money(-s.remain)}`;
  return s.plan ? (s.todayLeft >= 0 ? `今天還能花 ${money(s.todayLeft)}` : `今天多花了 ${money(-s.todayLeft)}`) : '';
}
const nameOf = (d: Desk, id: string) => d.book.categories.find((c) => c.id === id)?.name ?? '';

/** 通知自動記帳: one notification, passed on by a Shortcut. */
export async function fromNotice(d: Desk, input: { app?: string; title?: string; subtitle?: string; body?: string }, now: Clock): Promise<{ saved: boolean; text: string }> {
  const parts = [input.title, input.subtitle, input.body].map((x) => seenOnly(String(x ?? '')).trim()).filter(Boolean);
  const text = parts.join('\n').slice(0, 1000), lines = text.split('\n'), app = String(input.app ?? '').trim().slice(0, 40), wallet = fromWallet(app, lines), from = wallet ? '錢包' : app || '通知';
  if (!text) return { saved: false, text: '通知是空的' };
  const n = readNotice(text, now.day, wallet ? walletShop(lines) : undefined);
  if (!n) {
    // Offers and parcels are none of its business; only a message with a sum in it is kept to learn from.
    if (/\d\s*元|\$\s*\d/.test(text)) await d.keepNotice(from, text, '不像消費，或讀不出金額');
    return { saved: false, text: '這則不是消費通知，沒有記' };
  }
  // Some put the shop in the line under the title.
  const shop = n.shop || (!wallet && input.subtitle && !/\d{2,}/.test(input.subtitle) ? withoutPlace(String(input.subtitle)) : ''), note = nameFor(shop, d.book.entries);
  const paymentId = cardFor({ from, text, shop }, d.book.payments), at = d.stamp();
  const known = (name: string) => categoryFor(name, d.book.entries, d.book.categories);
  const day = n.date ?? now.day, categoryId = known(note) ?? known(shop) ?? 'other', rate = rateOf(d.book.payments.find((p) => p.id === paymentId));
  // The bank tells the price alone, in 台幣 also when it was paid in 日幣. The fee comes on the statement.
  const far = n.amount !== null && rate > 0 && (n.abroad || likelyAbroad(d.book, { note, categoryId, date: day }));
  const e: Entry = {
    id: `notice-${at}-${crypto.randomUUID().slice(0, 8)}`, createdAt: at, updatedAt: at, kind: 'expense', date: day, time: n.time ?? now.time, ...(far ? charged(n.amount!, rate, false) : { amount: n.amount ?? 0 }),
    categoryId, paymentId, note, source: 'notice', notice: { from, text, ...(shop && { shop }) }, check: true,
    ...(n.foreign && { foreign: n.foreign }),
  };
  const twin = samePayment(e, d.book.entries, d.book.payments);
  if (twin) {
    const better = joined(twin, e, d.book.payments, rate);
    if (!twin.deleted && JSON.stringify(better) !== JSON.stringify(twin)) await d.save(`補上通知 ${twin.amount} 元`, [{ kind: 'entry', rec: better }]);
    return { saved: false, text: better.note !== twin.note ? `補上店名，${better.note} ${money(better.amount)} 元` : '這筆剛剛記過了' };
  }
  // Only a sum: a bill of about that sum that is due about now says what it was for.
  const bill = note ? undefined : billsFor(e, d.book).find((m) => m.sure), rec = bill ? asBill(e, bill, d.book) : e;
  await d.save(`通知記帳 ${rec.note} ${rec.amount} 元`, [{ kind: 'entry', rec }]);
  // The bank and LINE Pay write in the same second, and neither request saw the other's record.
  const all = await d.again(), mine = all.book.entries.find((x) => x.id === e.id && !x.deleted), other = mine && samePayment(mine, all.book.entries.filter((x) => !x.deleted), d.book.payments);
  if (mine && other) {
    const [kept, extra] = other.id < mine.id ? [other, mine] : [mine, other];
    await all.save(`合成同一筆 ${kept.amount} 元`, [{ kind: 'entry', rec: joined(kept, extra, d.book.payments, rate) }, { kind: 'entry', rec: { ...extra, deleted: true } }]);
    return { saved: false, text: '這筆剛剛記過了' };
  }
  const kept = d.book.entries.find((x) => x.id === e.id)!;
  const what = n.amount === null ? `${n.foreign!.currency} ${n.foreign!.amount}，台幣金額等你補` : `${money(kept.amount)} 元${kept.fee ? `（含國外手續費 ${money(kept.fee)}）` : ''}`;
  return { saved: true, text: [`記下了，${kept.note || nameOf(d, kept.categoryId)} ${what}`, isGuess(kept) && '看起來是固定花費，不是的話在首頁改', ...otherWays(e).map((w) => `如果是${w.label}，在首頁點一下`), leftLine(d, now.day)].filter(Boolean).join('。') };
}

/** 說一句就記. */
export async function fromLine(d: Desk, line: string, now: Clock): Promise<{ saved: boolean; text: string }> {
  const q = readQuick(line.slice(0, 200), now.day, d.book.payments);
  const known = q.note ? suggest(d.book.entries.filter((e) => e.kind === 'expense'), q.note, now.day, 1).find((s) => s.note.replace(/\s/g, '') === q.note.replace(/\s/g, '')) : undefined;
  const amount = q.amount ?? known?.amount ?? null;
  if (!amount) return { saved: false, text: q.note ? `「${q.note}」要多少錢？再說一次，最後加上金額` : '聽不出金額，再說一次，例如「雞肉飯 110」' };
  const at = d.stamp();
  const e: Entry = {
    id: `quick-${at}`, createdAt: at, updatedAt: at, kind: 'expense', date: q.date, ...(q.date === now.day && { time: now.time }), amount, ...(known?.fee !== undefined && !q.paymentId && amount === known.amount && { fee: known.fee }),
    categoryId: known?.categoryId ?? categoryFor(q.note, d.book.entries, d.book.categories) ?? 'other', paymentId: q.paymentId ?? known?.paymentId ?? null, note: q.note, source: 'manual',
  };
  await d.save(`快速記帳 ${q.note} ${amount} 元`, [{ kind: 'entry', rec: e }]);
  return { saved: true, text: [`記下了，${q.note || nameOf(d, e.categoryId)} ${money(amount)} 元，${nameOf(d, e.categoryId)}`, leftLine(d, now.day)].filter(Boolean).join('。') };
}

export interface Today {
  month: number; day: number; weekday: number;
  /** What the widget says, in words made here: the script on the phone was pasted there, and can't be updated from afar. */
  title: string; amount: number; now: string;
  /** The month went over: the number is shown in the warning colour. */
  over: boolean;
  /** Whether there is a total or an income to go by. Without one `left` is what was spent. A widget pasted before 0.2.2 goes by these. */
  planned: boolean;
  left: number; today: number; daysLeft: number; spent: number;
  /** What was spent on each day of the month so far. */
  days: number[];
  waiting: number;
  /** What is written down most, for a button each. */
  quick: { name: string; amount: number }[];
}

/** What the widget shows. */
export function todayFor(d: Desk, now: Day): Today {
  const s = summarize(d.book, now), m = monthOf(now), n = +now.slice(8);
  const days = Array<number>(n).fill(0), place = placer(d.book);
  for (const e of d.book.entries) {
    if (e.deleted || e.kind !== 'expense' || monthOf(e.date) !== m || e.date > now || place(e) !== 'daily') continue;
    days[+e.date.slice(8) - 1] = sum([days[+e.date.slice(8) - 1], cost(e)]);
  }
  const over = isOver(s), planned = s.plan > 0;
  return {
    title: over ? '這個月超支' : planned ? '這個月還能花' : '這個月花了', amount: Math.round(over ? -s.remain : planned ? s.remain : s.spent), now: over || !planned ? '' : leftLine(d, now), over,
    month: +m.slice(5), day: n, weekday: new Date(`${now}T00:00Z`).getUTCDay(), planned,
    left: Math.round(planned ? s.remain : s.spent), today: Math.round(s.todayLeft), daysLeft: daysBetween(now, dayIn(m, 31)) + 1, spent: Math.round(s.spent), days: days.map(Math.round),
    waiting: due(d.book.recurring, d.book.entries, now).ask.length + d.book.entries.filter((e) => e.check && !e.deleted).length,
    quick: suggest(relevant(byHand(d.book, now), d.book.categories, false), '', now, 4).map((s) => ({ name: s.note, amount: s.amount })),
  };
}
