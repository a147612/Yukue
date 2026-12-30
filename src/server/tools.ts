import { byPayment, compare, often, savedOver, spentByMonth } from '../core/analyse.ts';
import { charged, price, rateOf } from '../core/abroad.ts';
import { budgetFor, categoryUse, FUND_SINCE, isOver, spare, summarize } from '../core/budget.ts';
import { cardsOf, shortNames } from '../core/cards.ts';
import { bigOf, bucketsOf, categoryFor } from '../core/categories.ts';
import { addMonths, dayIn, monthOf, weekday } from '../core/dates.ts';
import { amounts, numberIn } from '../core/instalments.ts';
import { aside, cost, frontedIn, owedBy, sum } from '../core/money.ts';
import { placer } from '../core/owner.ts';
import { BY_CARD } from '../core/quick.ts';
import { due, movedBy } from '../core/recurring.ts';
import type { Change } from '../core/rows.ts';
import { fold } from '../core/text.ts';
import type { Bucket, Budget, Category, Day, Entry, EntryKind, Fronted, Instalment, Month, Payment, Recurring, Rule } from '../core/types.ts';
import type { Clock } from './phone.ts';
import type { Desk } from './store.ts';

// The tools Claude sees. Descriptions are written for Claude, answers are short
// plain text with the ids the next call needs. Every change can be undone.

type Json = Record<string, unknown>;
export interface Tool { name: string; title: string; description: string; inputSchema: Json; annotations?: Json; run: (d: Desk, a: Json, now: Clock) => Promise<string> | string }

class Wrong extends Error {}
const money = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const text = (v: unknown, what: string): string => { if (typeof v !== 'string' || !v.trim()) throw new Wrong(`${what} is required`); return v.trim(); };
const amountOf = (v: unknown, what = 'amount'): number => { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 1e8) throw new Wrong(`${what} must be a number of 台幣元`); return Math.round(n * 100) / 100; };
const isDay = (v: unknown): v is Day => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && dayIn(v.slice(0, 7), +v.slice(8)) === v && +v.slice(5, 7) <= 12 && +v.slice(5, 7) > 0 && +v.slice(8) > 0;
const dayOr = (v: unknown, other: Day): Day => { if (v === undefined || v === null || v === '') return other; if (!isDay(v)) throw new Wrong(`"${String(v)}" is not a date like 2026-12-23`); return v; };
const isMonth = (v: unknown): v is Month => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const monthOr = (v: unknown, other: Month): Month => { if (v === undefined || v === null || v === '') return other; if (!isMonth(v)) throw new Wrong(`"${String(v)}" is not a month like 2026-12`); return v; };
const KINDS: EntryKind[] = ['expense', 'income', 'saving'];
const kindOr = (v: unknown, other: EntryKind): EntryKind => { if (v === undefined || v === null || v === '') return other; if (!KINDS.includes(v as EntryKind)) throw new Wrong(`kind must be one of ${KINDS.join(', ')}`); return v as EntryKind; };
const live = <T extends { deleted?: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted);

function path(d: Desk, id: string): string {
  const c = d.book.categories.find((x) => x.id === id), up = c?.parentId && d.book.categories.find((x) => x.id === c.parentId);
  return c ? (up ? `${up.name}/${c.name}` : c.name) : id;
}
/** Takes an id, 「餐飲/手搖飲」, or a name that only one category has. */
function category(d: Desk, v: unknown, kind?: Category['kind']): Category {
  const s = text(v, 'category'), all = live(d.book.categories).filter((c) => !kind || c.kind === kind);
  const byId = all.find((c) => c.id === s);
  if (byId) return byId;
  const want = fold(s).replace(/[›>／]/g, '/');
  const hits = all.filter((c) => fold(path(d, c.id)) === want || fold(c.name) === want);
  // 「交通」 is a big one, and also what a trip's own small one is called.
  const pick = hits.length > 1 ? hits.filter((c) => !c.parentId) : hits;
  if (pick.length === 1) return pick[0];
  throw new Wrong(hits.length ? `"${s}" could be ${hits.map((c) => path(d, c.id)).join(' or ')}` : `No category "${s}". There are: ${all.map((c) => path(d, c.id)).join(', ')}`);
}
const ways = (d: Desk) => live(d.book.payments).sort((a, b) => a.sortOrder - b.sortOrder);
function payment(d: Desk, v: unknown): string | null {
  if (v === null || v === undefined || v === '' || v === 'none') return null;
  const short = shortNames(d.book.payments), want = fold(String(v));
  const p = ways(d).find((x) => x.id === v || fold(x.name) === want) ?? ways(d).find((x) => fold(short.get(x.id)!) === want) ?? (BY_CARD.test(String(v)) ? cardsOf(d.book.payments)[0] : undefined);
  if (!p) throw new Wrong(`No way to pay "${String(v)}". There are: ${ways(d).map((x) => x.name).join(', ')}`);
  return p.id;
}
/** A client that read the list of tools before a field was in it sends everything as text. */
const plain = (v: unknown) => (v === 'true' ? true : v === 'false' || v === 'null' || v === '' ? null : v);
function frontedOf(given: unknown): Fronted[] {
  let v = plain(given);
  if (typeof v === 'string') try { v = JSON.parse(v); } catch { /* said below */ }
  if (v === null) return [];
  if (!Array.isArray(v)) throw new Wrong('fronted must be a list of { amount, person?, returned_on? }');
  return (v as Json[]).map((f) => ({ amount: amountOf(f?.amount, 'fronted amount'), ...(typeof f.person === 'string' && f.person.trim() && { person: f.person.trim() }), ...(f.returned_on ? { returnedOn: dayOr(f.returned_on, '') } : {}) })).filter((f) => f.amount > 0);
}
/** What `foreign_fee`, `covered` and `fronted` ask for, on an entry or a recurring item. `amount` is the new one if one was given. */
function withFee<T extends { kind: Entry['kind']; amount: number; fee?: number; covered?: number; fronted?: Fronted[]; paymentId: string | null }>(d: Desk, x: T, given: { foreign_fee?: unknown; covered?: unknown; fronted?: unknown }, amount?: number): T {
  const asked = plain(given.foreign_fee), cover = plain(given.covered), { fee: old, covered: was, fronted: had, ...rest } = x;
  const fronted = (given.fronted === undefined ? had : frontedOf(given.fronted)) ?? [], others = frontedIn({ fronted }), split = x.kind === 'expense' && fronted.length > 0 && { fronted };
  if (given.fronted !== undefined && fronted.length && x.kind !== 'expense') throw new Wrong('fronted is for an expense');
  const way = d.book.payments.find((p) => p.id === x.paymentId), rate = rateOf(way), byCard = x.kind === 'expense' && way?.type === 'card';
  if (asked === null || asked === false || (asked === undefined && (old === undefined || !byCard))) {
    if (cover) throw new Wrong('covered goes together with foreign_fee');
    return { ...rest, amount: amount ?? price(x), ...split } as T;
  }
  if (!byCard) throw new Wrong('foreign_fee is for an expense paid by credit card');
  const covered = cover === undefined ? was ?? 0 : cover === null ? 0 : amountOf(cover, 'covered'), besides = sum([covered, others]), more = { ...(covered > 0 && { covered }), ...split };
  // Only a different sum changes the fee, not who it was for or that it came back.
  if (asked === true || (asked === undefined && amount === undefined && (cover !== undefined || others !== frontedIn(x)))) return { ...rest, ...charged(amount ?? price(x), rate, false, undefined, besides), ...more } as T;
  if (asked === undefined) return { ...rest, ...(amount === undefined ? { amount: x.amount, fee: old } : charged(amount, rate, true, undefined, besides)), ...more } as T;
  const whole = amount ?? x.amount, fee = amountOf(asked, 'foreign_fee');
  if (fee > whole) throw new Wrong('foreign_fee cannot be more than the amount it is part of');
  return { ...rest, ...charged(whole, rate, true, fee, besides), ...more } as T;
}
const feeLine = (r: Recurring) => (r.fee === undefined ? '' : ` (含國外手續費 ${money(r.fee)}${r.covered ? `, 公司補助 ${money(r.covered)} 不在金額裡` : ''})`);
const COVERED: Json = { type: ['number', 'null'], description: '公司補助: 台幣元 that the same card payment took besides, paid back by someone else such as an employer. Not part of amount and not counted as spent, but the foreign_fee is worked out on it too, and the card statement shows it. Goes together with foreign_fee. null: none.' };
const FRONTED: Json = { type: ['array', 'null'], description: '幫別人墊: what the same payment took besides for other people, who are to pay it back. Not part of amount and not counted as spent. The whole payment is amount + fronted: for 3,000 of which 2,000 was for a friend, amount is 1000 and fronted [{amount: 2000}]. With foreign_fee true the fee is worked out on the whole payment and is all the user\'s. When someone pays back, set returned_on instead of recording income. Replaces the whole list, so send every part again. null: none.', items: { type: 'object', properties: { amount: { type: 'number' }, person: { type: 'string', description: 'Who, if the user said so.' }, returned_on: { type: ['string', 'null'], description: 'YYYY-MM-DD, the day it was paid back.' } }, required: ['amount'] } };
const frontedText = (e: Entry) => (e.fronted ?? []).map((f) => `${f.person ?? '沒寫是誰'} ${money(f.amount)}${f.returnedOn ? ` (${f.returnedOn} 還了)` : ''}`).join('、');
const FEE: Json = { type: ['number', 'boolean', 'null'], description: '國外交易手續費, for a credit card payment abroad or to a foreign website. true: amount is the price without it, so the fee is worked out from the card\'s rate and added. A number: how much of amount was the fee; amount holds it already and stays. null: takes a fee off again, also out of amount. Ask when it is not clear whether an amount holds the fee.' };
const payName = (d: Desk, id: string | null) => (id && d.book.payments.find((p) => p.id === id)?.name) || '支付方式沒記';

function line(d: Desk, e: Entry): string {
  const more = [
    e.kind === 'saving' && (e.back ? '拿回來' : '存下來'), e.foreign && `${e.foreign.currency} ${money(e.foreign.amount)}`, e.fee !== undefined && `含國外手續費 ${money(e.fee)}`, e.covered && `公司補助 ${money(e.covered)} 不在金額裡`, e.fronted?.length && `幫別人墊 ${frontedText(e)}，不在金額裡`, e.notice && `${e.notice.from} 的通知${e.notice.shop ? `，店名是「${e.notice.shop}」` : '，沒有店名'}`, e.check && '還沒確認', e.check && e.notice && `通知原文「${e.notice.text.replace(/\s+/g, ' ').slice(0, 300)}」`, e.recurringId && '固定收支',
  ].filter(Boolean);
  return `${e.date}${e.time ? ` ${e.time}` : ''} ${e.kind === 'income' ? '+' : ''}${money(e.amount)} ${e.note || '（沒有名字）'} [${path(d, e.categoryId)}, ${payName(d, e.paymentId)}${more.length ? `, ${more.join(', ')}` : ''}] id ${e.id}`;
}
const newest = (a: Entry, b: Entry) => (b.date + (b.time ?? '')).localeCompare(a.date + (a.time ?? '')) || b.createdAt - a.createdAt;
const ruleLine = (r: Rule) => (r.every === 'week' ? `每週${r.weekdays.map((n) => '日一二三四五六'[n]).join('')}` : r.every === 'year' ? `每年 ${r.month}/${r.day}` : `每 ${r.interval} 個月 ${r.day} 日`);

function clockOf(v: unknown): string { if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new Wrong('time must look like 18:30'); return v; }

const FIELDS: Json = {
  date: { type: 'string', description: 'YYYY-MM-DD. Default: today in Taiwan.' },
  time: { type: 'string', description: 'HH:mm, if known.' },
  kind: { type: 'string', enum: KINDS, description: 'Default: expense. saving is 存下來: money put aside that is still the user\'s own, such as a monthly purchase of a fund (定期定額), stocks or a deposit. It is neither spending nor income and changes nothing about 還能花.' },
  taken_back: { type: 'boolean', description: '拿回來, for a saving only: what was put aside came back, for example by selling. amount stays above 0. Use the same name as when it was put in. Not income.' },
  amount: { type: 'number', description: '台幣元, 0 or more. What the user themselves spent: what was for others goes in fronted.' },
  name: { type: 'string', description: 'What it was: a dish, a shop, a bill.' },
  category: { type: 'string', description: 'Small category as 「餐飲/手搖飲」 or its id. For a new entry, leave it out to use what this name was given last time.' },
  payment: { type: ['string', 'null'], description: '現金 or the name of a credit card, or null when not known. LINE Pay and Apple Pay are the credit card.' },
  foreign_fee: FEE,
  covered: COVERED,
  fronted: FRONTED,
  bucket: { type: ['string', 'null'], enum: ['fixed', 'daily', 'travel', null], description: 'Only to count this one entry elsewhere than its category does.' },
};
const read = { readOnlyHint: true, openWorldHint: false }, write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, harsh = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
const obj = (properties: Json, required: string[] = []): Json => ({ type: 'object', properties, required });
const list = (v: unknown, what: string, max = 200): Json[] => { if (!Array.isArray(v) || !v.length) throw new Wrong(`${what} must be a list with something in it`); if (v.length > max) throw new Wrong(`At most ${max} ${what} at a time`); return v as Json[]; };

export const TOOLS: Tool[] = [
  {
    name: 'overview', title: '看這個月', annotations: read,
    description: 'How a month stands: the total set for it, income, fixed costs, what is put aside, what is left to spend (this month and today), each category against its target, and items waiting for an answer. Start here for questions such as 「這個月還能花多少」.',
    inputSchema: obj({ month: { type: 'string', description: 'YYYY-MM. Default: this month.' } }),
    run(d, a, now) {
      const m = monthOr(a.month, monthOf(now.day)), current = m === monthOf(now.day), s = summarize(d.book, now.day, undefined, m), out: string[] = [];
      out.push(`${m}: ${budgetFor(d.book.budgets, m)?.total ? `每月總額 ${money(s.plan)}, ` : ''}收入 ${money(s.income)}, 固定花費 ${money(s.fixed)}, 年繳預留 ${money(s.reserve)}, 旅遊基金 ${money(s.travel)}, 日常可花 ${money(s.daily)}, 日常花了 ${money(s.spent)}, ${isOver(s) ? `超支 ${money(-s.remain)}` : `還能花 ${money(s.remain)}`}.`);
      const left = spare(d.book, s), put = savedOver(d.book, m);
      if (s.saving || put.items.length) out.push(`存下來 ${money(put.net)}${put.back ? ` (put in ${money(put.put)}, taken back ${money(put.back)})` : ''}${sum([s.saving, -put.net]) ? `, ${money(s.saving)} with what is planned for the rest of the month` : ''}. Neither spending nor income, not part of 還能花.${left === null ? '' : ` 收入 less 每月總額 less 存下來: ${left < 0 ? `${money(-left)} short` : `${money(left)} left`}.`}`);
      if (s.travelSpent) out.push(`旅遊花了 ${money(s.travelSpent)} (not part of 還能花 or 超支).`);
      if (s.travel || s.travelBefore) out.push(`旅遊基金 held ${money(s.travelBefore)} before this month and holds ${money(sum([s.travelBefore, s.travel, -s.travelSpent]))} after it. Since ${FUND_SINCE} it carries over, also below zero.`);
      if (current) out.push(`今天 (${now.day}) ${isOver(s) ? '' : `還能花 ${money(s.todayLeft)}, 今天`}花了 ${money(s.todaySpent)}.`);
      const owed = current ? owedBy(d.book.entries) : [];
      if (owed.length) out.push(`幫別人墊, not paid back yet (list_entries with owed): ${owed.map((o) => `${o.person || '沒寫是誰'} ${money(o.total)}`).join(', ')}.`);
      const use = categoryUse(d.book, now.day, m);
      out.push(use.length ? `Targets: ${use.map((u) => `${path(d, u.categoryId)} ${money(u.spent)}/${money(u.limit)}`).join(', ')}` : 'No targets set.');
      if (current) {
        const asks = due(d.book.recurring, d.book.entries, now.day).ask, checks = live(d.book.entries).filter((e) => e.check);
        if (asks.length) out.push(`Planned items waiting for an answer in the app: ${asks.map((x) => `${x.item.name} ${x.date}`).join(', ')}`);
        if (checks.length) out.push(`From notifications, not looked at yet:\n${checks.map((e) => `- ${line(d, e)}`).join('\n')}`);
      }
      return out.join('\n');
    },
  },
  {
    name: 'list_entries', title: '找紀錄', annotations: read,
    description: 'Entries, newest first, with the ids that update_entries and delete_entries need. Filters combine. A big category includes its small ones.',
    inputSchema: obj({
      from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' }, name: { type: 'string', description: 'Part of the name.' }, category: { type: 'string' },
      payment: { type: 'string', description: 'A way to pay, or "none" for entries without one.' }, kind: { type: 'string', enum: KINDS }, min_amount: { type: 'number' }, max_amount: { type: 'number' },
      owed: { type: 'boolean', description: 'Only those with 幫別人墊 that has not been paid back.' },
      not_sorted: { type: 'boolean', description: 'Only those that sit in a big category without a small one.' }, limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Default 50.' },
    }),
    run(d, a) {
      const cat = a.category ? category(d, a.category).id : null, big = bigOf(d.book.categories), pay = a.payment ? payment(d, a.payment) : undefined;
      const from = dayOr(a.from, '0000'), to = dayOr(a.to, '9999'), want = a.name ? fold(String(a.name)) : '', bigs = new Set(d.book.categories.map((c) => c.parentId).filter(Boolean));
      const all = live(d.book.entries).filter((e) => e.date >= from && e.date <= to && (!want || fold(e.note).includes(want)) && (!cat || e.categoryId === cat || big.get(e.categoryId) === cat)
        && (pay === undefined || e.paymentId === pay) && (!a.kind || e.kind === a.kind) && (a.min_amount === undefined || e.amount >= Number(a.min_amount)) && (a.max_amount === undefined || e.amount <= Number(a.max_amount)) && (!a.not_sorted || bigs.has(e.categoryId)) && (!a.owed || e.fronted?.some((f) => !f.returnedOn)));
      const shown = all.sort(newest).slice(0, Math.min(500, Number(a.limit ?? 50)));
      const spent = sum(all.filter((e) => e.kind === 'expense').map(cost)), got = sum(all.filter((e) => e.kind === 'income').map((e) => e.amount)), kept = all.filter((e) => e.kind === 'saving');
      return [`${all.length} entries${shown.length < all.length ? ` (newest ${shown.length} shown)` : ''}, 支出 ${money(spent)}, 收入 ${money(got)}${kept.length ? `, 存下來 ${money(sum(kept.map(aside)))}` : ''}`, ...shown.map((e) => `- ${line(d, e)}`)].join('\n');
    },
  },
  {
    name: 'add_entries', title: '記帳', annotations: write,
    description: 'Record one or more entries, for example from a receipt or a list the user gives. Look with list_entries first when they may be there already.',
    inputSchema: obj({ entries: { type: 'array', items: obj(FIELDS, ['amount', 'name']) } }, ['entries']),
    async run(d, a, now) {
      const at = d.stamp();
      const recs = list(a.entries, 'entries').map((x, i): Entry => {
        const kind = kindOr(x.kind, 'expense'), name = String(x.name ?? '').trim();
        const known = kind === 'expense' ? categoryFor(name, d.book.entries, d.book.categories) : null;
        const categoryId = x.category ? category(d, x.category, kind).id : known ?? { expense: 'other', income: 'in', saving: 'invest' }[kind];
        if (x.taken_back && kind !== 'saving') throw new Wrong('taken_back is for a saving');
        return withFee(d, { id: `claude-${at}-${i}`, createdAt: at, updatedAt: at, kind, date: dayOr(x.date, now.day), ...(x.time ? { time: clockOf(x.time) } : {}), amount: amountOf(x.amount), categoryId, paymentId: payment(d, x.payment), note: name, source: 'claude',
          ...(x.bucket ? { bucket: x.bucket as Bucket } : {}), ...(x.taken_back ? { back: true } : {}) } as Entry, x);
      });
      await d.save(`記了 ${recs.length} 筆`, recs.map((rec) => ({ kind: 'entry', rec })));
      return `Recorded ${recs.length}:\n${recs.map((e) => `- ${line(d, e)}`).join('\n')}`;
    },
  },
  {
    name: 'update_entries', title: '改紀錄', annotations: write,
    description: 'Change entries by id. Only the fields given change. Set checked true for a notification entry the user has confirmed.',
    inputSchema: obj({ changes: { type: 'array', items: obj({ id: { type: 'string' }, ...FIELDS, checked: { type: 'boolean' } }, ['id']) } }, ['changes']),
    async run(d, a) {
      const recs = list(a.changes, 'changes').map((x): Entry => {
        const e = live(d.book.entries).find((y) => y.id === x.id);
        if (!e) throw new Wrong(`No entry with id ${String(x.id)}`);
        const kind = kindOr(x.kind, e.kind), { check, bucket, back, ...rest } = e, isBack = x.taken_back === undefined ? !!back && kind === 'saving' : !!plain(x.taken_back);
        if (isBack && kind !== 'saving') throw new Wrong('taken_back is for a saving');
        if (kind !== e.kind && !x.category) throw new Wrong('Changing the kind needs a category too');
        const nextBucket = x.bucket === undefined ? bucket : (x.bucket as Bucket | null) ?? undefined;
        return withFee(d, { ...rest, kind, ...(isBack && { back: true }), ...(check && !x.checked && { check }), ...(nextBucket && { bucket: nextBucket }),
          ...(x.date !== undefined && { date: dayOr(x.date, e.date) }), ...(x.time !== undefined && { time: clockOf(x.time) }), ...(x.name !== undefined && { note: String(x.name).trim() }),
          ...(x.category !== undefined && { categoryId: category(d, x.category, kind).id }), ...(x.payment !== undefined && { paymentId: payment(d, x.payment) }) } as Entry, x, x.amount === undefined ? undefined : amountOf(x.amount));
      });
      await d.save(`改了 ${recs.length} 筆`, recs.map((rec) => ({ kind: 'entry', rec })));
      return `Changed ${recs.length}:\n${recs.slice(0, 50).map((e) => `- ${line(d, e)}`).join('\n')}`;
    },
  },
  {
    name: 'sort_name', title: '把同名的一起改', annotations: write,
    description: 'Give every expense with exactly this name one category, or rename them all, or both. New entries with that name follow. Trips are left out unless trips is true.',
    inputSchema: obj({ name: { type: 'string' }, category: { type: 'string' }, new_name: { type: 'string' }, trips: { type: 'boolean' } }, ['name']),
    async run(d, a) {
      const want = fold(text(a.name, 'name')), place = placer(d.book);
      if (!a.category && !a.new_name) throw new Wrong('Give a category or a new_name');
      const cat = a.category ? category(d, a.category, 'expense').id : null;
      const recs = live(d.book.entries).filter((e) => e.kind === 'expense' && fold(e.note) === want && (a.trips || place(e) !== 'travel')).map((e) => ({ ...e, ...(cat && { categoryId: cat }), ...(a.new_name ? { note: String(a.new_name).trim() } : {}) }));
      if (!recs.length) return `No expense is named "${String(a.name)}".`;
      await d.save(`整理「${String(a.name)}」${recs.length} 筆`, recs.map((rec) => ({ kind: 'entry', rec })));
      return `Changed ${recs.length} entries named ${String(a.name)}${cat ? ` to ${path(d, cat)}` : ''}${a.new_name ? `, renamed to ${String(a.new_name)}` : ''}.`;
    },
  },
  {
    name: 'delete_entries', title: '刪紀錄', annotations: harsh,
    description: 'Delete entries by id. undo_last brings them back.',
    inputSchema: obj({ ids: { type: 'array', items: { type: 'string' } } }, ['ids']),
    async run(d, a) {
      const ids = list(a.ids, 'ids') as unknown as string[], recs = ids.map((id) => { const e = live(d.book.entries).find((x) => x.id === id); if (!e) throw new Wrong(`No entry with id ${id}`); return e; });
      await d.save(`刪了 ${recs.length} 筆`, recs.map((e) => ({ kind: 'entry', rec: { ...e, deleted: true } })));
      return `Deleted ${recs.length}:\n${recs.map((e) => `- ${line(d, e)}`).join('\n')}`;
    },
  },
  {
    name: 'analyse', title: '分析', annotations: read,
    description: 'Totals over any span of days, grouped as asked. For a month as a whole it also says how it compares with the three before.',
    inputSchema: obj({ from: { type: 'string', description: 'YYYY-MM-DD. Default: six months back.' }, to: { type: 'string', description: 'Default: today.' }, by: { type: 'string', enum: ['month', 'category', 'small_category', 'name', 'payment', 'weekday', 'bucket'], description: 'Default: month. bucket is 固定, 日常 or 旅遊.' }, category: { type: 'string', description: 'Only this category.' }, kind: { type: 'string', enum: KINDS, description: 'Default: expense. For saving, what was taken back is taken off.' }, limit: { type: 'integer', minimum: 1, maximum: 200 } }),
    run(d, a, now) {
      const m = monthOf(now.day), from = dayOr(a.from, `${addMonths(m, -5)}-01`), to = dayOr(a.to, now.day), kind = kindOr(a.kind, 'expense'), by = String(a.by ?? 'month');
      const big = bigOf(d.book.categories), place = placer(d.book), cat = a.category ? category(d, a.category).id : null;
      const rows = live(d.book.entries).filter((e) => e.kind === kind && e.date >= from && e.date <= to && (!cat || e.categoryId === cat || big.get(e.categoryId) === cat));
      const key: Record<string, (e: Entry) => string> = {
        month: (e) => monthOf(e.date), category: (e) => path(d, big.get(e.categoryId) ?? e.categoryId), small_category: (e) => path(d, e.categoryId), name: (e) => e.note.trim() || '（沒有名字）',
        payment: (e) => payName(d, e.paymentId), weekday: (e) => `週${'日一二三四五六'[weekday(e.date)]}`, bucket: (e) => ({ fixed: '固定', daily: '日常', travel: '旅遊' })[place(e)],
      };
      if (!key[by]) throw new Wrong(`by must be one of ${Object.keys(key).join(', ')}`);
      const groups = [...Map.groupBy(rows, key[by])].map(([k, xs]) => ({ k, total: sum(xs.map(kind === 'saving' ? aside : cost)), n: xs.length }));
      groups.sort((x, y) => (by === 'month' ? x.k.localeCompare(y.k) : y.total - x.total));
      const total = sum(groups.map((g) => g.total)), out = [`${from} to ${to}, ${kind}${cat ? ` in ${path(d, cat)}` : ''}: ${money(total)} in ${rows.length} entries, by ${by}`];
      out.push(...groups.slice(0, Number(a.limit ?? 60)).map((g) => `- ${g.k}: ${money(g.total)} (${g.n}${total ? `, ${Math.round((g.total / total) * 100)}%` : ''})`));
      if (from === `${monthOf(to)}-01` && kind === 'expense' && !cat) {
        const c = compare(d.book, monthOf(to), now.day).slice(0, 5), x = spentByMonth(d.book, monthOf(to), 1)[0];
        out.push(`With instalments: 日常 ${money(x.daily)}, 固定 ${money(x.fixed)}, 旅遊 ${money(x.travel)}.`);
        if (c.length) out.push(`Against the same days of the three months before: ${c.map((y) => `${path(d, y.categoryId)} ${y.diff > 0 ? '+' : ''}${money(Math.round(y.diff))}`).join(', ')}`);
        out.push(`Most often: ${often(d.book, monthOf(to)).map((o) => `${o.note} ${o.count}×`).join(', ')}. Paid by: ${byPayment(d.book, monthOf(to)).map((p) => `${payName(d, p.paymentId)} ${money(p.total)}`).join(', ')}.`);
      }
      return out.join('\n');
    },
  },
  {
    name: 'get_setup', title: '看設定', annotations: read,
    description: 'Categories with their ids, ways to pay, recurring items, instalments, and the monthly targets.',
    inputSchema: obj({}),
    run(d, _, now) {
      const cats = live(d.book.categories).sort((x, y) => x.sortOrder - y.sortOrder), m = monthOf(now.day), b = budgetFor(d.book.budgets, m);
      const tree = cats.filter((c) => !c.parentId).map((c) => `- ${c.name} (${c.id}${c.kind !== 'expense' ? `, ${c.kind}` : `, ${c.bucket ?? 'daily'}`})${cats.some((s) => s.parentId === c.id) ? `: ${cats.filter((s) => s.parentId === c.id).map((s) => `${s.name} (${s.id}${s.bucket ? `, ${s.bucket}` : ''})`).join(', ')}` : ''}`);
      return [
        'Categories:', ...tree,
        'Ways to pay:', ...ways(d).map((p) => `- ${p.name} (${p.id}, ${p.type}${p.statementDay ? `, 結帳日 ${p.statementDay}` : ''}${p.creditLimit ? `, 額度 ${money(p.creditLimit)}` : ''}${p.type === 'card' ? `, 國外手續費 ${rateOf(p)}%` : ''})`),
        'Recurring:', ...live(d.book.recurring).map((r) => `- ${r.name} ${r.kind === 'income' ? '+' : ''}${money(r.amount)}${feeLine(r)}${r.kind === 'saving' ? ', 存下來' : ''}, ${ruleLine(r.rule)}, ${r.mode}, ${path(d, r.categoryId)}, ${payName(d, r.paymentId)}, from ${r.start}${r.end ? ` to ${r.end}` : ''} id ${r.id}`),
        'Instalments:', ...live(d.book.instalments).map((i) => `- ${i.name} ${money(i.total)} in ${i.count} from ${i.firstMonth}, now ${numberIn(i, m)}, each ${money(amounts(i).at(-1)!)}, ${payName(d, i.paymentId)} id ${i.id}`),
        b ? `Targets since ${b.month}: 每月總額 ${b.total ? money(b.total) : 'not set'}, 收入 ${b.income ? money(b.income) : 'worked out from the records'}, 旅遊基金 ${money(b.travelFund)}, ${Object.entries(b.limits).map(([id, n]) => `${path(d, id)} ${money(n)}`).join(', ')}` : 'No targets set.',
      ].join('\n');
    },
  },
  {
    name: 'set_targets', title: '設預算', annotations: write,
    description: 'Set the monthly budget. total alone is enough: all that may go out in a month, fixed costs included. Targets for categories are for when the user wants more detail. It holds for later months until changed, or for one month with only_this_month. Only what is given changes; 0 takes a target away.',
    inputSchema: obj({ month: { type: 'string', description: 'YYYY-MM. Default: this month.' }, total: { type: ['number', 'null'], description: '每月總額. null goes back to using the income.' }, targets: { type: 'object', description: 'Category to 台幣元, for example {"餐飲": 9000}.', additionalProperties: { type: 'number' } }, travel_fund: { type: 'number' }, income: { type: ['number', 'null'], description: 'Expected income. null goes back to working it out.' }, only_this_month: { type: 'boolean' } }),
    async run(d, a, now) {
      const m = monthOr(a.month, monthOf(now.day)), before = budgetFor(d.book.budgets, m), at = d.stamp();
      const limits: Record<string, number> = { ...before?.limits };
      for (const [k, v] of Object.entries((a.targets ?? {}) as Json)) { const id = category(d, k, 'expense').id, n = amountOf(v, k); if (n) limits[id] = n; else delete limits[id]; }
      const make = (month: Month, x: Pick<Budget, 'total' | 'income' | 'travelFund' | 'limits'>): Change => ({ kind: 'budget', rec: { id: `budget-${month}`, createdAt: d.book.budgets.find((b) => b.id === `budget-${month}`)?.createdAt ?? at, updatedAt: at, month, ...x } });
      const income = a.income === undefined ? before?.income : a.income === null ? undefined : amountOf(a.income, 'income');
      const total = a.total === undefined ? before?.total : a.total === null ? undefined : amountOf(a.total, 'total');
      const next = { ...(total && { total }), ...(income && { income }), travelFund: a.travel_fund === undefined ? before?.travelFund ?? 0 : amountOf(a.travel_fund, 'travel_fund'), limits }, changes = [make(m, next)], after = addMonths(m, 1);
      if (a.only_this_month && before && !d.book.budgets.some((b) => !b.deleted && b.month === after)) changes.push(make(after, { ...(before.total && { total: before.total }), ...(before.income && { income: before.income }), travelFund: before.travelFund, limits: before.limits }));
      await d.save(`改 ${m} 的預算`, changes);
      const s = summarize(d.book, now.day, undefined, m), given = sum(Object.values(limits));
      return `Targets for ${m}${a.only_this_month ? ' only' : ' and later'}: 每月總額 ${total ? money(total) : 'not set'}, by category: ${Object.entries(limits).map(([id, n]) => `${path(d, id)} ${money(n)}`).join(', ') || 'none'}. Together ${money(given)} of the ${money(s.daily)} there is for daily spending.`;
    },
  },
  {
    name: 'save_recurring', title: '固定收支', annotations: write,
    description: 'Add a recurring bill, income, or 定期定額 and the like (kind saving), or change one by id. mode auto records it on its day; ask shows it in the app to confirm, with the amount open to change. end stops it.',
    inputSchema: obj({
      id: { type: 'string', description: 'Leave out to add.' }, name: { type: 'string' }, kind: { type: 'string', enum: KINDS, description: 'saving is 存下來: neither spending nor income. With mode ask the app asks for the sum really taken each time.' }, amount: { type: 'number' }, category: { type: 'string' }, payment: { type: ['string', 'null'] }, foreign_fee: FEE, covered: COVERED,
      every: { type: 'string', enum: ['week', 'month', 'year'] }, weekdays: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'For week: 0 is Sunday.' }, interval: { type: 'integer', minimum: 1, maximum: 12, description: 'For month: every how many months.' }, month: { type: 'integer', minimum: 1, maximum: 12 }, day: { type: 'integer', minimum: 1, maximum: 31, description: '31 is the last day of any month.' },
      mode: { type: 'string', enum: ['auto', 'ask'] }, bucket: { type: 'string', enum: ['fixed', 'daily', 'travel'], description: 'fixed is taken off before 還能花 is worked out.' }, start: { type: 'string', description: 'YYYY-MM-DD, the first time it was paid. It may lie in the past: nothing is recorded for months before the item was added, nor for a bill that is in the records already. Default: this month.' }, end: { type: ['string', 'null'], description: 'YYYY-MM-DD, the last time it was paid, for one that has stopped.' }, delete: { type: 'boolean' },
    }),
    async run(d, a, now) {
      const old = a.id ? live(d.book.recurring).find((r) => r.id === a.id) : undefined, at = d.stamp();
      if (a.id && !old) throw new Wrong(`No recurring item with id ${String(a.id)}`);
      if (old && a.delete) { await d.save(`刪掉固定收支「${old.name}」`, [{ kind: 'recurring', rec: { ...old, deleted: true } }]); return `Deleted ${old.name}. What it recorded stays.`; }
      const kind = kindOr(a.kind, old?.kind ?? 'expense'), name = a.name === undefined && old ? old.name : text(a.name, 'name');
      if (old && kind !== old.kind && !a.category && kind !== 'saving') throw new Wrong('Changing the kind needs a category too');
      const cat = a.category === undefined && old?.kind === kind ? old.categoryId : category(d, a.category ?? (kind === 'saving' ? 'invest' : undefined), kind).id;
      const every = a.every ?? old?.rule.every, was = old?.rule;
      let rule: Rule;
      if (every === 'week') { const w = (a.weekdays as number[] | undefined) ?? (was?.every === 'week' ? was.weekdays : []); if (!w.length) throw new Wrong('weekdays is required'); rule = { every, weekdays: [...new Set(w)].sort() }; } else {
        const dayNo = Number(a.day ?? (was && was.every !== 'week' ? was.day : NaN));
        if (!(dayNo >= 1 && dayNo <= 31)) throw new Wrong('day is required');
        if (every === 'year') { const mo = Number(a.month ?? (was?.every === 'year' ? was.month : NaN)); if (!(mo >= 1 && mo <= 12)) throw new Wrong('month is required'); rule = { every, month: mo, day: dayNo }; } else if (every === 'month') rule = { every, interval: Number(a.interval ?? (was?.every === 'month' ? was.interval : 1)), day: dayNo }; else throw new Wrong('every is required: week, month or year');
      }
      const start = a.start !== undefined ? dayOr(a.start, now.day) : old?.start ?? (rule.every === 'week' ? now.day : `${monthOf(now.day)}-01`);
      const { end: _, ...kept } = old ?? ({} as Recurring), end = a.end === undefined ? old?.end : a.end === null ? undefined : dayOr(a.end, '');
      const made: Recurring = withFee(d, { ...kept, id: old?.id ?? `claude-${at}`, createdAt: old?.createdAt ?? at, updatedAt: at, name, kind, amount: old?.amount ?? amountOf(a.amount), categoryId: cat, paymentId: a.payment === undefined ? old?.paymentId ?? null : payment(d, a.payment),
        bucket: (a.bucket as Bucket | undefined) ?? old?.bucket ?? (rule.every === 'week' ? bucketsOf(d.book.categories).get(cat) ?? 'daily' : 'fixed'), rule, mode: a.mode === undefined ? old?.mode ?? 'ask' : a.mode === 'auto' ? 'auto' : 'ask', start, ...(end && { end }) } as Recurring, a, a.amount === undefined ? undefined : amountOf(a.amount)), rec = movedBy(old, made, d.book.entries, monthOf(now.day));
      await d.save(`${old ? '改' : '加'}固定收支「${name}」`, [{ kind: 'recurring', rec }]);
      return `${old ? 'Changed' : 'Added'} ${rec.name} ${money(rec.amount)}${feeLine(rec)}, ${ruleLine(rec.rule)}, ${rec.mode}, from ${rec.start}${rec.end ? ` to ${rec.end}` : ''} id ${rec.id}`;
    },
  },
  {
    name: 'save_instalment', title: '分期', annotations: write,
    description: 'Add something bought in instalments, or change one by id. Each one counts in its own month as a fixed cost and holds credit on the card. first_month may lie in the past: an instalment that is in the records already is not counted again.',
    inputSchema: obj({ id: { type: 'string' }, name: { type: 'string' }, total: { type: 'number' }, count: { type: 'integer', minimum: 2, maximum: 60 }, first_month: { type: 'string', description: 'YYYY-MM' }, category: { type: 'string' }, card: { type: 'string' }, delete: { type: 'boolean' } }),
    async run(d, a, now) {
      const old = a.id ? live(d.book.instalments).find((i) => i.id === a.id) : undefined, at = d.stamp();
      if (a.id && !old) throw new Wrong(`No instalment with id ${String(a.id)}`);
      if (old && a.delete) { await d.save(`刪掉分期「${old.name}」`, [{ kind: 'instalment', rec: { ...old, deleted: true } }]); return `Deleted ${old.name}.`; }
      const card = a.card === undefined ? old?.paymentId ?? ways(d).find((p) => p.type === 'card')?.id : payment(d, a.card), count = Number(a.count ?? old?.count);
      if (!card || d.book.payments.find((p) => p.id === card)?.type !== 'card') throw new Wrong('card must be a credit card');
      if (!(count >= 2 && count <= 60)) throw new Wrong('count must be 2 to 60');
      const rec: Instalment = { id: old?.id ?? `claude-${at}`, createdAt: old?.createdAt ?? at, updatedAt: at, name: a.name === undefined && old ? old.name : text(a.name, 'name'), total: a.total === undefined && old ? old.total : amountOf(a.total, 'total'), count, firstMonth: monthOr(a.first_month, old?.firstMonth ?? monthOf(now.day)), categoryId: a.category === undefined && old ? old.categoryId : category(d, a.category, 'expense').id, paymentId: card };
      await d.save(`${old ? '改' : '加'}分期「${rec.name}」`, [{ kind: 'instalment', rec }]);
      return `${old ? 'Changed' : 'Added'} ${rec.name}: ${money(rec.total)} in ${rec.count}, first ${money(amounts(rec)[0])}, then ${money(amounts(rec)[1])}, from ${rec.firstMonth} id ${rec.id}`;
    },
  },
  {
    name: 'save_category', title: '分類', annotations: write,
    description: 'Add a category, or rename, move or remove one. A small one names its big one in parent. When a small one is removed its entries go to move_to, or to the big one.',
    inputSchema: obj({ category: { type: 'string', description: 'The one to change. Leave out to add.' }, name: { type: 'string' }, parent: { type: 'string' }, kind: { type: 'string', enum: KINDS }, bucket: { type: 'string', enum: ['fixed', 'daily', 'travel'] }, icon: { type: 'string', description: 'Id of a category whose icon to borrow.' }, delete: { type: 'boolean' }, move_to: { type: 'string' } }),
    async run(d, a) {
      const old = a.category ? category(d, a.category) : undefined, at = d.stamp();
      if (old && a.delete) {
        if (live(d.book.categories).some((c) => c.parentId === old.id)) throw new Wrong(`${old.name} still has small categories`);
        const uses = [...live(d.book.entries), ...live(d.book.recurring), ...live(d.book.instalments)].filter((x) => x.categoryId === old.id);
        const to = a.move_to ? category(d, a.move_to, old.kind).id : old.parentId;
        if (uses.length && (!to || to === old.id)) throw new Wrong(`${old.name} is used ${uses.length} times: say where they go in move_to`);
        const move = <K extends 'entry' | 'recurring' | 'instalment'>(kind: K, xs: { categoryId: string; deleted?: boolean }[]) => xs.filter((x) => !x.deleted && x.categoryId === old.id).map((x) => ({ kind, rec: { ...x, categoryId: to! } }) as unknown as Change);
        await d.save(`拿掉分類「${old.name}」`, [{ kind: 'category', rec: { ...old, deleted: true } }, ...move('entry', d.book.entries), ...move('recurring', d.book.recurring), ...move('instalment', d.book.instalments)]);
        return `Removed ${old.name}${uses.length ? `; ${uses.length} moved to ${path(d, to!)}` : ''}.`;
      }
      const parent = a.parent ? category(d, a.parent) : undefined;
      if (parent?.parentId) throw new Wrong('There are two levels only: parent must be a big category');
      if (parent && old && (parent.id === old.id || live(d.book.categories).some((c) => c.parentId === old.id))) throw new Wrong('A big category with small ones cannot go under another');
      const parentId = parent?.id ?? old?.parentId, name = a.name === undefined && old ? old.name : text(a.name, 'name'), icon = a.icon ? category(d, a.icon) : undefined;
      if (live(d.book.categories).some((c) => c.id !== old?.id && c.parentId === parentId && fold(c.name) === fold(name))) throw new Wrong(`There is a ${name} already`);
      const rec: Category = { ...(old ?? { id: `claude-${at}`, createdAt: at, sortOrder: Math.max(0, ...d.book.categories.map((c) => c.sortOrder)) + 1 }), kind: old?.kind ?? parent?.kind ?? kindOr(a.kind, 'expense'), name, updatedAt: at, ...(parentId && { parentId }), ...(a.bucket ? { bucket: a.bucket as Bucket } : {}), ...(icon && { icon: icon.icon ?? icon.id }) };
      await d.save(`${old ? '改' : '加'}分類「${name}」`, [{ kind: 'category', rec }]);
      return `${old ? 'Changed' : 'Added'} ${path(d, rec.id)} (${rec.id}).`;
    },
  },
  {
    name: 'save_payment', title: '支付方式', annotations: write,
    description: 'Add a credit card, or change a way to pay: its name, 結帳日, credit limit and 國外交易手續費. LINE Pay and Apple Pay are not ways to pay of their own.',
    inputSchema: obj({ payment: { type: 'string', description: 'The one to change. Leave out to add.' }, name: { type: 'string' }, type: { type: 'string', enum: ['cash', 'card'] }, statement_day: { type: 'integer', minimum: 1, maximum: 31 }, credit_limit: { type: 'number' }, foreign_fee_rate: { type: 'number', minimum: 0, maximum: 20, description: 'In %, 1.5 unless set. 0: the card takes none.' }, delete: { type: 'boolean' } }),
    async run(d, a) {
      const old = a.payment ? d.book.payments.find((p) => p.id === payment(d, a.payment)) : undefined, at = d.stamp();
      if (old && a.delete) { await d.save(`拿掉支付方式「${old.name}」`, [{ kind: 'payment', rec: { ...old, deleted: true } }]); return `Removed ${old.name}. Entries keep it.`; }
      const type: Payment['type'] = a.type === undefined ? old?.type ?? 'card' : a.type === 'cash' ? 'cash' : 'card';
      const rec: Payment = { ...(old ?? { id: `claude-${at}`, createdAt: at, sortOrder: Math.max(0, ...d.book.payments.map((p) => p.sortOrder)) + 1 }), updatedAt: at, type, name: a.name === undefined && old ? old.name : text(a.name, 'name'),
        ...(a.statement_day ? { statementDay: Number(a.statement_day) } : {}), ...(a.credit_limit ? { creditLimit: amountOf(a.credit_limit) } : {}), ...(a.foreign_fee_rate === undefined || type !== 'card' ? {} : { feeRate: Math.min(20, amountOf(a.foreign_fee_rate, 'foreign_fee_rate')) }) };
      await d.save(`${old ? '改' : '加'}支付方式「${rec.name}」`, [{ kind: 'payment', rec }]);
      return `${old ? 'Changed' : 'Added'} ${rec.name} (${rec.id}).`;
    },
  },
  {
    name: 'list_unread_notices', title: '讀不出來的通知', annotations: read,
    description: 'Payment notifications from the phone that held a sum but were not recorded, with their words. Use add_entries for those that were real payments.',
    inputSchema: obj({}),
    run: (d) => d.notices().map((n) => `- ${new Date(n.at).toISOString().slice(0, 16)}Z ${n.from}: ${n.text.replaceAll('\n', ' ')}`).join('\n') || 'None.',
  },
  {
    name: 'undo_last', title: '復原', annotations: write,
    description: 'Undo the last change made through these tools, by notification or by voice. Call again to go further back. What was changed in the app since then is left alone.',
    inputSchema: obj({}),
    run: (d) => d.undo(),
  },
];

export async function callTool(d: Desk, name: string, args: Json, now: Clock): Promise<{ text: string; isError?: boolean }> {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) return { text: `No tool named ${name}`, isError: true };
  try { return { text: await t.run(d, args, now) }; } catch (e) {
    if (e instanceof Wrong) return { text: e.message, isError: true };
    throw e;
  }
}
