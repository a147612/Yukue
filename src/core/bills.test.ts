import { describe, expect, it } from 'vitest';
import { asBill, billsFor, follow, isGuess } from './bills.ts';
import { summarize } from './budget.ts';
import { cat, entry, item } from './fixtures.ts';
import { due } from './recurring.ts';
import { changesFrom, emptyBook, toRow, withChanges, type Change } from './rows.ts';
import { namesFor } from './suggest.ts';
import { tidy } from './tidy.ts';
import type { Book, Day, Entry, Recurring } from './types.ts';

// Names and sums are made up.
const monthly = (day: number) => ({ every: 'month', interval: 1, day }) as const;
const radio = item({ id: 'radio', name: '海燕電台', amount: 214, fee: 3, categoryId: 'fun', paymentId: 'card', rule: monthly(5), createdAt: Date.parse('2026-10-02') });
const phone = item({ id: 'phone', name: '電信費', amount: 688, categoryId: 'home', paymentId: 'card', rule: monthly(12), createdAt: Date.parse('2026-10-02') });
const book = (over: Partial<Book> = {}): Book => ({
  ...emptyBook(), categories: [cat('food'), cat('fun'), cat('home', 'fixed'), cat('other')], recurring: [radio, phone],
  payments: [{ id: 'card', name: '星海卡', type: 'card', sortOrder: 0, createdAt: 0, updatedAt: 0 }, { id: 'wave', name: '海浪卡', type: 'card', sortOrder: 1, createdAt: 0, updatedAt: 0 }], ...over,
});
let n = 0;
const told = (date: Day, amount: number, over: Partial<Entry> = {}): Entry =>
  entry(date, amount, { id: `notice-${++n}`, time: '15:20', categoryId: 'other', paymentId: 'card', source: 'notice', check: true, notice: { from: '星海銀行', text: `消費 ${amount} 元` }, ...over });
const auto = (r: Recurring, date: Day, over: Partial<Entry> = {}): Entry =>
  entry(date, r.amount, { id: `rec-${r.id}-${date}`, source: 'recurring', note: r.name, categoryId: r.categoryId, bucket: 'fixed', recurringId: r.id, occurrence: date, updatedAt: 1, ...over });
const names = (b: Book, e: Entry) => billsFor(e, b).map((m) => `${m.item.name} ${m.due}${m.sure ? '' : '?'}`);
const get = <T,>(b: Book, id: string) => [...b.entries, ...b.recurring].find((x) => x.id === id) as T;
const looked = ({ check: _, ...e }: Entry): Entry => e;
const say = (b: Book, ...recs: Entry[]) => withChanges(b, follow(b, recs.map((rec) => ({ kind: 'entry', rec }) as Change)));
const tidied = (b: Book) => withChanges(b, tidy(b));

describe('a payment that told only its sum', () => {
  it('is the bill of about that sum that is due about then', () => {
    const b = book();
    expect(names(b, told('2026-12-30', 214))).toEqual(['海燕電台 2027-01-05']);
    expect(names(b, told('2026-12-08', 209))).toEqual(['海燕電台 2026-12-05']);
    // The rate moves a little, and a bill in 台幣 does not.
    expect(names(b, told('2026-12-08', 220))).toEqual([]);
    expect(names(b, told('2026-12-13', 688))).toEqual(['電信費 2026-12-12']);
    expect(names(b, told('2026-12-13', 690))).toEqual([]);
    // Too far from its day to be written down, but offered.
    expect(names(b, told('2026-12-20', 211))).toEqual(['海燕電台 2026-12-05?']);
    // Another card, and what is over.
    expect(names(b, told('2026-12-08', 211, { paymentId: 'wave' }))).toEqual([]);
    expect(names(book({ recurring: [{ ...radio, end: '2026-11-30' }] }), told('2026-12-08', 211))).toEqual([]);
  });

  it('is not when that month is paid, or such a sum is usual at that hour', () => {
    const paid = told('2026-12-06', 212, { note: '海燕電台', check: undefined });
    expect(names(book({ entries: [paid] }), told('2026-12-08', 211))).toEqual([]);
    expect(names(book({ entries: [entry('2026-12-05', 214, { note: '海燕電台' })] }), told('2026-12-08', 211))).toEqual(['海燕電台 2026-12-05?']);
    expect(names(book({ recurring: [{ ...radio, skipped: ['2026-12-05'] }] }), told('2026-12-08', 211))).toEqual(['海燕電台 2026-12-05?']);
    const lunch = Array.from({ length: 27 }, (_, i) => entry(`2026-11-${String(1 + i).padStart(2, '0')}`, 210, { note: '便當', time: '12:10' }));
    expect(names(book({ entries: lunch }), told('2026-12-08', 211, { time: '12:30' }))).toEqual(['海燕電台 2026-12-05?']);
    expect(names(book({ entries: lunch }), told('2026-12-08', 211, { time: '15:30' }))).toEqual(['海燕電台 2026-12-05']);
  });

  it('is looked for close to the day and hour once those are known', () => {
    const b = book({ recurring: [{ ...radio, rule: monthly(30) }], entries: [told('2026-11-30', 206, { note: '海燕電台', check: undefined, recurringId: 'radio', occurrence: '2026-11-30' })] });
    expect(names(b, told('2026-12-29', 207))).toEqual(['海燕電台 2026-12-30']);
    expect(names(b, told('2026-12-30', 207, { time: '08:00' }))).toEqual(['海燕電台 2026-12-30?']);
    expect(names(b, told('2026-12-25', 207))).toEqual(['海燕電台 2026-12-30?']);
    expect(names(b, told('2026-12-20', 207))).toEqual([]);
    // What it cost the last time counts too.
    expect(names(b, told('2026-12-30', 201))).toEqual(['海燕電台 2026-12-30']);
  });

  it('gets the fee and 公司補助 of the bill', () => {
    const tool = item({ id: 'tool', name: '繪圖軟體', amount: 540, fee: 40, covered: 2200, categoryId: 'fun', paymentId: 'card', rule: monthly(9) }), b = book({ recurring: [tool] });
    const e = told('2026-12-09', 2700), [m] = billsFor(e, b);
    expect(asBill(e, m, b)).toMatchObject({ note: '繪圖軟體', categoryId: 'fun', bucket: 'fixed', amount: 540, fee: 40, covered: 2200, recurringId: 'tool', occurrence: '2026-12-09', check: true });
  });

  it('is written down as it once, and offered first where it is not sure', () => {
    const e = told('2026-12-30', 213), b = tidied(book({ entries: [e, told('2026-12-20', 688)] }));
    expect(get<Entry>(b, e.id)).toMatchObject({ note: '海燕電台', amount: 216, fee: 3, recurringId: 'radio', check: true });
    expect(tidy(b)).toEqual([]);
    // Two such payments are not both the bill.
    const two = tidied(book({ entries: [told('2026-12-30', 213), told('2026-12-31', 213)] }));
    expect(two.entries.map((x) => x.note)).toEqual(['海燕電台', '']);
    expect(namesFor(b.entries[1], b, '2026-12-30')[0]).toMatchObject({ note: '電信費', categoryId: 'home' });
    expect(namesFor(b.entries[0], b, '2026-12-30').map((s) => s.note)).not.toContain('海燕電台');
  });

  it('moves the bill to the day it was really paid, once someone said so', () => {
    const e = told('2026-12-30', 213), start = tidied(book({ entries: [auto(radio, '2026-11-05'), e] })), b = say(start, looked(get<Entry>(start, e.id)));
    expect(get<Recurring>(b, 'radio').rule).toEqual(monthly(30));
    expect(get<Entry>(b, e.id)).toMatchObject({ occurrence: '2026-12-30', recurringId: 'radio' });
    // Neither December nor November is asked for again, and January is.
    expect(due(b.recurring, b.entries, '2027-01-29').record.filter((d) => d.item.id === 'radio')).toEqual([]);
    expect(due(b.recurring, b.entries, '2027-01-30').record.filter((d) => d.item.id === 'radio').map((d) => d.date)).toEqual(['2027-01-30']);
    // A day or two later the next time is no new day.
    const next = told('2027-02-01', 214), c = tidied(withChanges(b, [{ kind: 'entry', rec: next }]));
    expect(get<Entry>(c, next.id)).toMatchObject({ occurrence: '2027-01-30' });
    expect(get<Recurring>(say(c, looked(get<Entry>(c, next.id))), 'radio').rule).toEqual(monthly(30));
  });

  it('asks for no month twice when the new day lies before the old one', () => {
    const late = { ...radio, mode: 'ask' as const, rule: monthly(30) }, e = told('2027-01-02', 212), b0 = tidied(book({ recurring: [late], entries: [auto(late, '2026-11-30'), e] }));
    expect(get<Entry>(b0, e.id)).toMatchObject({ occurrence: '2026-12-30' });
    const b = say(b0, looked(get<Entry>(b0, e.id)));
    expect(get<Recurring>(b, 'radio').rule).toEqual(monthly(2));
    expect(due(b.recurring, b.entries, '2027-02-01').ask).toEqual([]);
    expect(due(b.recurring, b.entries, '2027-02-02').ask.map((d) => d.date)).toEqual(['2027-02-02']);
  });

  it('takes the place of what the app wrote down on the due day, and gives it back', () => {
    const planned = auto(radio, '2026-12-05'), e = told('2026-12-06', 212);
    const b = tidied(book({ entries: [planned, e] }));
    expect(get<Entry>(b, planned.id).deleted).toBe(true);
    expect(summarize(b, '2026-12-06').fixed).toBe(215 + 688);
    const other = say(b, { ...looked(get<Entry>(b, e.id)), note: '便當', categoryId: 'food' });
    expect(get<Entry>(other, planned.id).deleted).toBeUndefined();
    const lunch = get<Entry>(other, e.id);
    expect(lunch).toMatchObject({ note: '便當', amount: 212 });
    expect([lunch.fee, lunch.bucket, lunch.recurringId, lunch.occurrence]).toEqual([undefined, undefined, undefined, undefined]);
    const gone = say(b, { ...get<Entry>(b, e.id), deleted: true });
    expect(get<Entry>(gone, planned.id).deleted).toBeUndefined();
    expect(due(gone.recurring, gone.entries, '2026-12-06').record.filter((d) => d.date >= '2026-12-01')).toEqual([]);
  });

  it('leaves the month open again when nothing was written down for it yet', () => {
    const e = told('2026-12-30', 213), b = tidied(book({ entries: [e] }));
    expect(due(b.recurring, b.entries, '2027-01-05').record.filter((d) => d.date === '2027-01-05')).toEqual([]);
    for (const rec of [{ ...looked(get<Entry>(b, e.id)), note: '便當' }, { ...get<Entry>(b, e.id), deleted: true }]) {
      const c = say(b, rec);
      expect(due(c.recurring, c.entries, '2027-01-05').record.map((d) => `${d.item.id} ${d.date}`)).toContain('radio 2027-01-05');
      expect(get<Recurring>(c, 'radio').rule).toEqual(monthly(5));
    }
  });

  it('pays the bill when it is given its name, also long before or after the day', () => {
    const e = told('2026-12-20', 211), b = say(book({ entries: [auto(radio, '2026-12-05'), e] }), { ...looked(e), note: '海燕電台', categoryId: 'fun' });
    expect(get<Entry>(b, e.id)).toMatchObject({ amount: 214, fee: 3, recurringId: 'radio', occurrence: '2026-12-20', bucket: 'fixed' });
    expect(get<Entry>(b, 'rec-radio-2026-12-05').deleted).toBe(true);
    expect(get<Recurring>(b, 'radio').rule).toEqual(monthly(20));
    // The right one takes it from a guess.
    const guess = tidied(book({ entries: [told('2026-12-30', 210, { id: 'g' }), e] })), right = told('2026-12-31', 213, { id: 'r' });
    const c = say(withChanges(guess, [{ kind: 'entry', rec: right }]), { ...looked(right), note: '海燕電台', categoryId: 'fun' });
    expect(get<Entry>(c, 'g')).toMatchObject({ note: '', amount: 210, categoryId: 'other' });
    expect(get<Entry>(c, 'g').recurringId).toBeUndefined();
    expect(tidy(c)).toEqual([]);
  });

  it('leaves a sum alone that is nothing like the bill, or was set by hand', () => {
    const b = book({ recurring: [item({ id: 'ride', name: '叫車會員', amount: 1500, paymentId: 'card', rule: { every: 'year', month: 3, day: 2 } }), radio] });
    const ride = told('2026-12-20', 180, { note: '叫車會員', notice: { from: '星海銀行', text: '', shop: '叫車會員' } });
    expect(get<Entry>(say(b, ride), ride.id).recurringId).toBeUndefined();
    expect(names(withChanges(b, [{ kind: 'entry', rec: looked(ride) }]), told('2027-03-01', 180))).toEqual([]);
    const e = told('2026-12-05', 211), rec = get<Entry>(say(withChanges(b, [{ kind: 'entry', rec: e }]), { ...looked(e), note: '海燕電台', amount: 190 }), e.id);
    expect(rec).toMatchObject({ amount: 190, recurringId: 'radio' });
    expect(rec.fee).toBeUndefined();
  });

  it('knows a guess, and survives the trip to the server', () => {
    const b = tidied(book({ entries: [told('2026-12-30', 213)] })), [e] = b.entries;
    expect(isGuess(e)).toBe(true);
    expect(isGuess(looked(e))).toBe(false);
    expect(changesFrom([toRow('u', 'entry', e)])[0].rec).toEqual(e);
  });
});
