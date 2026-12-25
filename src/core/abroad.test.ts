import { describe, expect, it } from 'vitest';
import { charged, feeOn, feeWithin, likelyAbroad, onCard, price, rateOf } from './abroad.ts';
import { statement } from './analyse.ts';
import { starterCategories } from './categories.ts';
import { entry, item } from './fixtures.ts';
import { frontedIn, paidOut } from './money.ts';
import { entryFor } from './recurring.ts';
import { emptyBook } from './rows.ts';
import { suggest } from './suggest.ts';
import type { Entry, Payment } from './types.ts';

const pay = (id: string, type: Payment['type'], over: Partial<Payment> = {}): Payment => ({ id, name: id, type, sortOrder: 0, createdAt: 0, updatedAt: 0, ...over });

describe('國外交易手續費', () => {
  it('goes by the card: 1.5% unless set, none for cash', () => {
    expect([pay('a', 'card'), pay('a', 'card', { feeRate: 1 }), pay('a', 'card', { feeRate: 0 }), pay('a', 'cash'), undefined].map(rateOf)).toEqual([1.5, 1, 0, 0, 0]);
  });
  it.each([[2990, 44], [1000, 15], [200, 3], [30, 0], [0, 0], [100000, 1500]])('on %i is %i, without what is below one 元', (sum, fee) => expect(feeOn(sum, 1.5)).toBe(fee));
  it('is added once, or found in a sum that holds it', () => {
    expect(charged(2990, 1.5, false)).toEqual({ amount: 3034, fee: 44 });
    expect(charged(3034, 1.5, true)).toEqual({ amount: 3034, fee: 44 });
    expect(charged(2990, 1.5, false, 45)).toEqual({ amount: 3035, fee: 45 });
    expect(charged(10, 1.5, true, 45)).toEqual({ amount: 10, fee: 10 });
    expect(price({ amount: 3034, fee: 44 })).toBe(2990);
  });
  it('is taken on what someone else pays too, and is all mine', () => {
    const mine = { amount: 253, fee: 33, covered: 2000 };
    expect(charged(220, 1.5, false, undefined, 2000)).toEqual({ amount: 253, fee: 33 });
    expect(charged(253, 1.5, true, undefined, 2000)).toEqual({ amount: 253, fee: 33 });
    expect([price(mine), onCard(mine)]).toEqual([220, 2220]);
    const plan = item({ id: 's', name: '月費', ...mine, rule: { every: 'month', interval: 1, day: 5 } });
    expect(entryFor({ item: plan, date: '2026-12-05' }, 1)).toMatchObject(mine);
  });
  it('shows on the statement as the bank does', () => {
    const list = [entry('2026-12-05', 253, { fee: 33, covered: 2000, paymentId: 'card', reconciledOn: '2026-12-23' }), entry('2026-12-06', 100, { paymentId: 'card' })];
    expect(statement({ ...emptyBook(), entries: list }, 'card', '2026-12', 15)).toMatchObject({ total: 2353, ticked: 2253 });
  });
  it('is all mine too when part of it was for others, even all of it', () => {
    // 3,000 at the shop, 2,000 of it for someone else.
    expect(charged(1000, 1.5, false, undefined, 2000)).toEqual({ amount: 1045, fee: 45 });
    expect(charged(1045, 1.5, true, undefined, 2000)).toEqual({ amount: 1045, fee: 45 });
    expect(charged(0, 1.5, false, undefined, 3000)).toEqual({ amount: 45, fee: 45 });
    const e = entry('2026-12-05', 1045, { fee: 45, fronted: [{ amount: 1500, person: '小明' }, { amount: 500 }], paymentId: 'card' });
    expect([price(e), onCard(e), paidOut(e), frontedIn(e)]).toEqual([1000, 3000, 3045, 2000]);
    expect(statement({ ...emptyBook(), entries: [e] }, 'card', '2026-12', 15).total).toBe(3045);
  });
  it('gives the same two parts both ways, for every sum and rate', () => {
    const wrong: unknown[] = [];
    for (const rate of [0.5, 1, 1.5, 2, 3]) for (let base = 1; base <= 20000; base += 7) { const fee = feeOn(base, rate); if (feeWithin(base + fee, rate) !== fee) wrong.push([base, rate]); }
    expect(wrong).toEqual([]);
  });
  it('stays with a planned item and with a suggestion', () => {
    const sub = item({ id: 's', name: '月費', amount: 304, fee: 4, rule: { every: 'month', interval: 1, day: 5 } });
    expect(entryFor({ item: sub, date: '2026-12-05' }, 1)).toMatchObject({ amount: 304, fee: 4 });
    expect(entryFor({ item: sub, date: '2026-12-05' }, 1, 300)).not.toHaveProperty('fee');
    expect(suggest([entry('2026-12-01', 304, { note: '月費', fee: 4 })], '月費', '2026-12-23')[0]).toMatchObject({ amount: 304, fee: 4 });
    expect(suggest([entry('2026-12-01', 304, { note: '月費' })], '月費', '2026-12-23')[0]).not.toHaveProperty('fee');
  });

  const far = (entries: Entry[], x: Partial<Parameters<typeof likelyAbroad>[1]>) =>
    likelyAbroad({ entries, categories: starterCategories(1), payments: [pay('card', 'card'), pay('cash', 'cash')] }, { note: '', categoryId: null, date: '2026-12-23', ...x });
  it('is expected for what had one last time', () => {
    const list = [entry('2026-11-05', 304, { note: '月費', fee: 4, paymentId: 'card' }), entry('2026-12-05', 300, { note: '便當', paymentId: 'card' })];
    expect(far(list, { note: '月費' })).toBe(true);
    expect(far(list, { note: '便當' })).toBe(false);
    expect(far(list, { note: '' })).toBe(false);
    expect(far([...list, entry('2026-12-05', 300, { note: '月費', paymentId: 'card' })], { note: '月費' })).toBe(false);
  });
  it('is expected for what is sold from abroad, until it had none', () => {
    const was = (amount: number, fee?: number) => entry('2026-12-05', amount, { note: 'Steam', paymentId: 'card', ...(fee !== undefined && { fee }) });
    expect([far([], { note: 'Steam' }), far([], { note: 'Steampunk 展' })]).toEqual([true, false]);
    // 40 has no fee to speak of, so nothing was said by leaving it out.
    expect([far([was(40)], { note: 'Steam' }), far([was(400)], { note: 'Steam' }), far([was(400), { ...was(812, 12), date: '2026-12-06' }], { note: 'Steam' })]).toEqual([true, false, true]);
  });
  it('is expected on a trip once a card payment there had one', () => {
    const list = [entry('2026-12-20', 1015, { note: '晚餐', categoryId: 'trip/eat', fee: 15, paymentId: 'card' }), entry('2026-12-21', 5000, { categoryId: 'trip/cash', paymentId: 'cash' })];
    expect(far(list, { note: '車票', categoryId: 'trip/ride' })).toBe(true);
    expect(far(list, { note: '車票', categoryId: 'move/rail' })).toBe(false);
    expect(far(list, { categoryId: 'trip/ride', date: '2026-12-30' })).toBe(false);
  });
});
