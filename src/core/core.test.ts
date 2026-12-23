import { describe, expect, it } from 'vitest';
import { byPayment, compare, often, spentByMonth, statement, statementDays } from './analyse.ts';
import { budgetFor, categoryUse, summarize, weekendWeight } from './budget.ts';
import { addDays, addMonths, dayIn, daysInMonth, weekday } from './dates.ts';
import { entry, item, sampleBook } from './fixtures.ts';
import { amounts, creditHeld, dueIn, numberIn } from './instalments.ts';
import { ownShare, owedBy, sum } from './money.ts';
import { due, entryFor, occurrences, startAfter, upcoming } from './recurring.ts';
import { suggest } from './suggest.ts';

const TODAY = '2026-12-23';

describe('dates', () => {
  it('crosses months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(daysInMonth('2028-02')).toBe(29);
    expect(dayIn('2026-02', 31)).toBe('2026-02-28');
    expect(weekday(TODAY)).toBe(3);
  });
});

describe('money', () => {
  it('adds without rounding drift and takes off what others owe', () => {
    expect(sum([0.1, 0.2])).toBe(0.3);
    const e = entry(TODAY, 1950, { lent: [{ person: '甲', amount: 650 }, { person: '乙', amount: 650, returnedOn: TODAY }] });
    expect(ownShare(e)).toBe(650);
    expect(owedBy([e])).toMatchObject([{ person: '甲', total: 650 }]);
  });
});

describe('recurring', () => {
  it('finds weekly, monthly, every other month and yearly days', () => {
    expect(occurrences(item({ amount: 1, rule: { every: 'week', weekdays: [1, 3] } }), '2026-12-21', '2026-12-27')).toEqual(['2026-12-21', '2026-12-23']);
    expect(occurrences(item({ amount: 1, rule: { every: 'month', interval: 1, day: 31 } }), '2026-02-01', '2026-04-30')).toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
    expect(occurrences(item({ amount: 1, start: '2026-01-10', rule: { every: 'month', interval: 2, day: 5 } }), '2026-01-01', '2026-06-30')).toEqual(['2026-03-05', '2026-05-05']);
    expect(occurrences(item({ amount: 1, rule: { every: 'year', month: 5, day: 20 } }), '2026-01-01', '2027-12-31')).toEqual(['2026-05-20', '2027-05-20']);
  });

  it('splits what is recorded at once from what is asked, and never repeats an answer', () => {
    const b = sampleBook();
    const first = due(b.recurring, b.entries, TODAY, 13);
    expect(first.record.map((d) => d.item.id)).toEqual(['class']);
    expect(first.ask.map((d) => d.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    b.recurring.find((r) => r.id === 'bus')!.skipped = ['2026-12-21'];
    b.entries.push(entryFor(first.record[0], 1), entryFor(first.ask[1], 1, 35), { ...entryFor(first.ask[2], 1), deleted: true });
    expect(due(b.recurring, b.entries, TODAY, 13)).toEqual({ record: [], ask: [] });
    expect(entryFor(first.record[0], 1).id).toBe(entryFor(first.record[0], 2).id);
  });

  it('goes on from the last payment, however far it was from its day', () => {
    const month = (interval: number, day: number) => ({ every: 'month' as const, interval, day });
    expect(startAfter(month(1, 6), '2026-12-05')).toBe('2027-01-01');
    expect(startAfter(month(1, 5), '2026-11-07')).toBe('2026-12-01');
    expect(startAfter(month(2, 10), '2026-11-04')).toBe('2027-01-01');
    expect(startAfter(month(2, 17), '2026-09-09')).toBe('2026-11-01');
    expect(startAfter(month(1, 31), '2026-12-01')).toBe('2026-12-01'); // November's, paid a day late
    expect(startAfter(month(1, 2), '2026-10-31')).toBe('2026-12-01'); // November's, paid early
    expect(startAfter({ every: 'year', month: 1, day: 5 }, '2026-12-28')).toBe('2027-02-01');
    expect(startAfter({ every: 'week', weekdays: [1] }, '2026-12-21')).toBe('2026-12-22');
  });
  it('lists the bills still to come', () => {
    expect(upcoming(sampleBook().recurring, TODAY).map((d) => [d.item.id, d.date])).toEqual([['rent', '2027-01-05'], ['class', '2027-01-10']]);
  });
});

describe('instalments', () => {
  const phone = sampleBook().instalments[0];
  it('counts each one in its own month and frees the credit as it goes', () => {
    expect([numberIn(phone, '2026-06'), numberIn(phone, '2026-12'), numberIn(phone, '2027-07')]).toEqual([0, 6, 13]);
    expect([dueIn(phone, '2026-06'), dueIn(phone, '2026-12'), dueIn(phone, '2027-07')]).toEqual([0, 1400, 0]);
    expect([creditHeld(phone, '2026-06'), creditHeld(phone, '2026-12'), creditHeld(phone, '2027-06')]).toEqual([16800, 8400, 0]);
  });
  it('puts the remainder on the first one', () => {
    expect(amounts({ ...phone, total: 1000, count: 3 })).toEqual([334, 333, 333]);
  });
});

describe('budget', () => {
  it('carries the last targets forward', () => {
    const { budgets } = sampleBook();
    expect(budgetFor(budgets, '2026-12')?.month).toBe('2026-10');
    expect(budgetFor(budgets, '2026-09')).toBeUndefined();
  });

  it('takes fixed costs, the reserve and the travel fund off income first', () => {
    const s = summarize(sampleBook(), TODAY, 1.36);
    expect(s).toMatchObject({ income: 75000, fixed: 29000, reserve: 3000, travel: 15000, daily: 28000, spent: 19640, remain: 8360 });
    expect([s.todayAllowance, s.todaySpent, s.todayLeft]).toEqual([889, 285, 604]);
    expect(s.days).toHaveLength(9);
    expect(s.days.reduce((x, d) => x + d.allowance, 0)).toBeLessThanOrEqual(8360 + 285);
  });

  it('counts a recorded bill once, at the amount recorded', () => {
    const b = sampleBook();
    b.entries.push(entryFor({ item: b.recurring[1], date: '2026-12-05' }, 1, 22500));
    expect(summarize(b, TODAY, 1).fixed).toBe(29500);
    b.recurring[2].skipped = ['2026-12-10'];
    expect(summarize(b, TODAY, 1).fixed).toBe(23900);
  });

  it('starts saving one round before a bill is first due', () => {
    const power = item({ amount: 2000, start: '2027-01-01', rule: { every: 'month', interval: 2, day: 10 } });
    const at = (now: string) => summarize({ ...sampleBook(), recurring: [power] }, now).reserve;
    expect(['2026-10-15', '2026-11-15', '2026-12-15', '2027-01-15'].map(at)).toEqual([0, 0, 1000, 1000]);
  });

  it('pays a yearly bill from the reserve and a trip from the travel fund', () => {
    const b = sampleBook(), before = summarize(b, TODAY, 1);
    b.entries.push(entryFor({ item: b.recurring[3], date: '2026-12-01' }, 1), entry('2026-12-12', 9000, { categoryId: 'trip' }));
    expect(summarize(b, TODAY, 1)).toEqual({ ...before, travelSpent: 9000 });
  });

  it('counts only my share, and goes below zero when overspent', () => {
    const b = sampleBook();
    b.entries.push(entry(TODAY, 900, { lent: [{ person: '甲', amount: 600 }] }));
    expect(summarize(b, TODAY, 1.36)).toMatchObject({ remain: 8060, todayAllowance: 889, todayLeft: 304 });
    b.entries.push(entry(TODAY, 10000));
    expect(summarize(b, TODAY, 1.36).remain).toBe(-1940);
  });

  it('learns the weekend weight only from enough days', () => {
    const b = sampleBook();
    expect(weekendWeight(b, TODAY)).toBe(1);
    b.entries = Array.from({ length: 84 }, (_, i) => addDays(TODAY, i - 84)).map((d) => entry(d, weekday(d) % 6 === 0 ? 900 : 600));
    expect(weekendWeight(b, TODAY)).toBeCloseTo(1.5);
  });

  it('compares each category with how far the month has gone', () => {
    const b = sampleBook();
    b.entries = [entry('2026-12-10', 11420), entry('2026-12-11', 3180, { categoryId: 'fun' })];
    expect(categoryUse(b, TODAY).map((c) => [c.categoryId, c.left, c.pace])).toEqual([['food', 2580, 'fast'], ['fun', 1320, 'slow']]);
  });

  it('keeps a recorded bill when its day is moved, and drops one that was deleted', () => {
    const b = sampleBook(), rent = b.recurring[1];
    const paid = entryFor({ item: rent, date: '2026-12-05' }, 1);
    b.entries.push(paid);
    b.recurring[1] = { ...rent, rule: { every: 'month', interval: 1, day: 8 }, skipped: ['2026-12-08'] };
    expect(summarize(b, TODAY, 1).fixed).toBe(29000);
    b.recurring[1] = rent;
    b.entries[b.entries.length - 1] = { ...paid, deleted: true };
    expect(summarize(b, TODAY, 1).fixed).toBe(7000);
  });
});

describe('analysis', () => {
  it('sorts what was spent by month and bucket, instalments included', () => {
    const b = sampleBook();
    b.entries.push(entry('2026-11-20', 800, { categoryId: 'home' }), entry('2026-11-21', 5000, { categoryId: 'trip' }), entry('2026-11-22', 300, { lent: [{ person: '甲', amount: 200 }] }));
    expect(spentByMonth(b, '2026-12', 2)).toEqual([
      { month: '2026-11', daily: 100, fixed: 2200, travel: 5000, total: 7300 },
      { month: '2026-12', daily: 19640, fixed: 1400, travel: 0, total: 21040 },
    ]);
  });

  it('holds a month still going on against the same days of the ones before', () => {
    const b = sampleBook();
    b.entries = [entry('2026-12-10', 900), entry('2026-12-11', 200, { categoryId: 'fun' }), entry('2026-11-05', 600), entry('2026-11-30', 9999), entry('2026-10-03', 200), entry('2026-10-04', 700, { categoryId: 'home' })];
    expect(compare(b, '2026-12', TODAY)).toEqual([
      { categoryId: 'food', now: 900, usual: 400, diff: 500 },
      { categoryId: 'fun', now: 200, usual: 0, diff: 200 },
    ]);
  });

  it('counts the names that come back, and what each way to pay took', () => {
    const b = sampleBook();
    b.entries = [entry(TODAY, 60, { note: '紅茶', paymentId: 'cash' }), entry('2026-12-01', 50, { note: '紅茶 ', paymentId: 'card' }), entry('2026-12-02', 500, { note: '鞋', paymentId: 'card' })];
    expect(often(b, '2026-12')).toMatchObject([{ note: '紅茶', count: 2, total: 110 }]);
    expect(byPayment(b, '2026-12')).toEqual([{ paymentId: 'card', total: 550, count: 2 }, { paymentId: 'cash', total: 60, count: 1 }]);
  });

  it('gathers a card statement with its wallets and instalments', () => {
    const b = sampleBook();
    b.payments = [{ ...b.categories[0], id: 'card', name: '卡', type: 'card', statementDay: 15 }, { ...b.categories[0], id: 'line', name: 'LINE Pay', type: 'wallet', cardId: 'card' }];
    b.entries = [
      entry('2026-11-15', 1, { paymentId: 'card' }), entry('2026-11-16', 100, { paymentId: 'card', reconciledOn: TODAY }), entry('2026-12-15', 50, { paymentId: 'line' }),
      entry('2026-12-16', 1, { paymentId: 'card' }), entry('2026-12-01', 1, { paymentId: 'cash' }),
    ];
    expect(statementDays('2026-03', 31)).toEqual(['2026-03-01', '2026-03-31']);
    const s = statement(b, 'card', '2026-12', 15);
    expect([s.list.length, s.instalments.length, s.total, s.ticked]).toEqual([2, 1, 1550, 1500]);
  });
});

describe('suggest', () => {
  const list = [
    entry('2026-12-20', 110, { note: '雞肉飯', time: '12:10', paymentId: 'cash' }),
    entry('2026-12-21', 110, { note: '雞肉飯', time: '12:20' }),
    entry('2026-12-22', 130, { note: '雞肉飯 ', time: '12:05' }),
    entry('2026-12-22', 60, { note: '烤雞肉串', time: '19:00' }),
    entry('2026-12-22', 45, { note: 'Latte', time: '08:30', categoryId: 'drink' }),
  ];
  it('fills in the usual amount, category and payment', () => {
    expect(suggest(list, '雞肉', { date: TODAY, time: '12:00' })).toEqual([
      { note: '雞肉飯', amount: 110, categoryId: 'food', paymentId: 'cash', count: 3 },
      { note: '烤雞肉串', amount: 60, categoryId: 'food', paymentId: null, count: 1 },
    ]);
    expect(suggest(list, 'ＬＡＴ', { date: TODAY, time: '12:00' })[0].note).toBe('Latte');
  });
  it('goes by the time of day before anything is typed', () => {
    expect(suggest(list, '', { date: TODAY, time: '12:30' }).map((s) => s.note)).toEqual(['雞肉飯']);
    expect(suggest(list, '', { date: TODAY, time: '08:00' }).map((s) => s.note)).toEqual(['Latte']);
  });
});
