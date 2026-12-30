import { describe, expect, it } from 'vitest';
import { byPayment, compare, compareYears, fixedCosts, monthsOf, often, sameDays, shares, spentByMonth, statement, statementDays } from './analyse.ts';
import { budgetFor, categoryUse, dailyUse, fundNow, isOver, summarize, travelFund, weekendWeight } from './budget.ts';
import { addDays, addMonths, dayIn, daysInMonth, weekday } from './dates.ts';
import { entry, item, sampleBook } from './fixtures.ts';
import { amounts, creditHeld, dueIn, numberIn } from './instalments.ts';
import { percents, sum } from './money.ts';
import { due, dueFor, entryFor, movedBy, occurrences, upcoming } from './recurring.ts';
import { byHand } from './owner.ts';
import { forAmount, namesFor, suggest } from './suggest.ts';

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
  it('adds without rounding drift', () => expect(sum([0.1, 0.2])).toBe(0.3));
  it('gives shares that are 100 together', () => {
    expect(percents([305, 425, 270])).toEqual([31, 42, 27]);
    expect(percents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(percents([9990, 10, 0])).toEqual([100, 0, 0]);
    expect(percents([0, 0])).toEqual([0, 0]);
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

  it('knows which due day a payment was for, late or early', () => {
    const month = (interval: number, day: number, start = '2026-01-01') => ({ rule: { every: 'month' as const, interval, day }, start });
    expect(dueFor(month(1, 6), '2026-12-05')).toBe('2026-12-06');
    expect(dueFor(month(1, 5), '2026-11-07')).toBe('2026-11-05');
    expect(dueFor(month(2, 17), '2026-09-09')).toBe('2026-09-17');
    expect(dueFor(month(1, 31), '2026-12-01')).toBe('2026-11-30'); // November's, paid a day late
    expect(dueFor(month(1, 2), '2026-10-31')).toBe('2026-11-02'); // November's, paid early
    expect(dueFor({ rule: { every: 'year', month: 1, day: 5 }, start: '2025-01-05' }, '2026-12-28')).toBe('2027-01-05');
  });
  it('never writes down again what the records hold, or what came before it was added', () => {
    const createdAt = Date.parse('2026-12-23T04:00Z');
    const rent = item({ createdAt, name: '房租', amount: 22000, start: '2024-03-05', rule: { every: 'month', interval: 1, day: 5 } });
    const days = (over: Partial<typeof rent>, ...paid: ReturnType<typeof entry>[]) => due([{ ...rent, ...over }], paid, TODAY).record.map((d) => d.date);
    expect(days({})).toEqual(['2026-12-05']);
    expect(days({}, entry('2026-12-04', 22500, { note: '房租', categoryId: 'fun' }))).toEqual([]);
    expect(days({}, entry('2026-12-08', 21000, { categoryId: 'home' }))).toEqual([]);
    expect(days({}, entry('2026-12-08', 900, { categoryId: 'home' }), entry('2026-12-05', 22000, { categoryId: 'home', note: '沙發' }))).toEqual(['2026-12-05']);
    expect(days({}, entry('2026-11-06', 22000, { note: '房租' }))).toEqual(['2026-12-05']);
    expect(days({ end: '2026-09-05' })).toEqual([]);
  });
  it('takes a small sum by the name of a yearly bill for something else', () => {
    const club = item({ name: '海風會員', amount: 1500, start: '2025-12-20', rule: { every: 'year', month: 12, day: 20 } });
    expect(due([club], [entry('2026-12-18', 160, { note: '海風會員' })], TODAY).record).toHaveLength(1);
    expect(due([club], [entry('2026-12-18', 1400, { note: '海風會員' })], TODAY).record).toEqual([]);
  });
  it('answers a month once, also when its day is moved by hand', () => {
    const rent = item({ id: 'r', name: '房租', amount: 22000, createdAt: Date.parse('2026-12-01T04:00Z'), rule: { every: 'month', interval: 1, day: 5 } }), to20 = { ...rent, rule: { ...rent.rule, day: 20 } } as typeof rent;
    const open = (r: typeof rent, ...es: ReturnType<typeof entry>[]) => due([r], es, TODAY).record.map((d) => d.date), made = entryFor({ item: rent, date: '2026-12-05' }, 1), typed = entry('2026-12-05', 22000, { note: '房租' });
    expect(open(to20, made)).toEqual([]);
    expect(open(to20, typed)).toEqual(['2026-12-20']);
    expect(open(movedBy(rent, to20, [typed], '2026-12'), typed)).toEqual([]);
    // Not paid yet: the new day asks.
    expect(movedBy(rent, to20, [], '2026-12')).toBe(to20);
    expect(movedBy(rent, { ...rent, amount: 1 }, [typed], '2026-12').skipped).toBeUndefined();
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
    expect(isOver(s)).toBe(false);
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
    expect(fundNow(summarize(b, TODAY, 1))).toEqual({ held: 15000, left: 6000 });
    expect(fundNow({ ...before, travelSpent: 15001 })).toEqual({ held: 15000, left: -1 });
  });

  it('carries the travel fund over since 2027, what is left and what is missing', () => {
    const b = sampleBook();
    b.budgets = [{ ...b.budgets[0], month: '2026-12', travelFund: 10000 }];
    b.entries = [entry('2026-12-10', 21000, { categoryId: 'trip' }), entry('2027-02-10', 4000, { categoryId: 'trip' }), entry('2027-04-02', 50000, { categoryId: 'trip' })];
    const at = (now: string) => { const s = summarize(b, now, 1); return [s.travelBefore, s.travel, s.travelSpent]; };
    // December stands on its own: what it took too much does not go into the new year.
    expect(at('2026-12-23')).toEqual([0, 10000, 21000]);
    expect([at('2027-01-15'), at('2027-02-15'), at('2027-03-15'), at('2027-04-15'), at('2027-05-15')]).toEqual([[0, 10000, 0], [10000, 10000, 4000], [16000, 10000, 0], [26000, 10000, 50000], [-14000, 10000, 0]]);
    expect(travelFund(b, '2027-05').map((x) => x.left)).toEqual([10000, 16000, 26000, -14000, -4000]);
    expect(fundNow(summarize(b, '2027-03-15', 1))).toEqual({ held: 26000, left: 26000 });
    expect(fundNow(summarize(b, '2027-05-15', 1))).toEqual({ held: -4000, left: -4000 });
    // Only the month's own share comes off what can be spent day to day.
    expect(summarize(b, '2027-05-15', 1).daily).toBe(sum([summarize(b, '2027-05-15', 1).plan, -10000, -summarize(b, '2027-05-15', 1).fixed, -summarize(b, '2027-05-15', 1).reserve]));
    // Trips before there was a fund owe it nothing.
    b.budgets[0].month = '2027-04';
    expect(travelFund(b, '2027-05').map((x) => x.month)).toEqual(['2027-04', '2027-05']);
  });

  it('goes below zero when overspent', () => {
    const b = sampleBook();
    b.entries.push(entry(TODAY, 300));
    expect(summarize(b, TODAY, 1.36)).toMatchObject({ remain: 8060, todayAllowance: 889, todayLeft: 304 });
    b.entries.push(entry(TODAY, 10000));
    expect(summarize(b, TODAY, 1.36).remain).toBe(-1940);
    expect(isOver(summarize(b, TODAY, 1.36))).toBe(true);
  });

  it('goes by the total that was set, whatever comes in', () => {
    const b = sampleBook();
    b.budgets = [{ ...b.budgets[0], total: 60000, travelFund: 0, limits: {} }];
    const s = summarize(b, TODAY, 1.36);
    expect(s).toMatchObject({ income: 75000, plan: 60000, daily: 28000, remain: 8360 });
    expect(dailyUse(s, TODAY)).toMatchObject({ limit: 28000, spent: 19640, left: 8360, pace: 'slow' });
    expect(summarize({ ...b, recurring: [], budgets: [] }, TODAY)).toMatchObject({ income: 0, plan: 0 });
  });

  it('counts a bill that is in the records already once, wherever it was sorted', () => {
    const b = sampleBook(), before = summarize(b, TODAY, 1);
    const paid = [entry('2026-12-05', 22500, { note: '房租', categoryId: 'fun' }), entry('2026-12-10', 1400, { note: '手機', categoryId: 'fun' }), entry('2026-12-02', 36000, { note: '保險', categoryId: 'fun' })];
    const s = summarize({ ...b, entries: [...b.entries, ...paid] }, TODAY, 1);
    expect(s).toMatchObject({ fixed: before.fixed + 500, reserve: before.reserve, spent: before.spent });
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
    b.entries.push(entry('2026-11-20', 800, { categoryId: 'home' }), entry('2026-11-21', 5000, { categoryId: 'trip' }), entry('2026-11-22', 100));
    expect(spentByMonth(b, '2026-12', 2)).toEqual([
      { month: '2026-11', daily: 100, fixed: 2200, travel: 5000, total: 7300 },
      { month: '2026-12', daily: 19640, fixed: 1400, travel: 0, total: 21040 },
    ]);
  });

  it('shows where a month went, with or without what is fixed', () => {
    const b = sampleBook();
    b.entries = [entry('2026-12-01', 300), entry('2026-12-02', 100, { categoryId: 'fun' }), entry('2026-12-05', 1600, { categoryId: 'home' }), entry('2026-11-02', 999)];
    expect(shares(b, '2026-12', false).map((x) => [x.id, x.spent, x.share])).toEqual([['food', 300, 0.75], ['fun', 100, 0.25]]);
    const all = shares(b, '2026-12', true);
    expect(all.map((x) => [x.id, x.spent])).toEqual([['home', 3000], ['food', 300], ['fun', 100]]);
    expect(all[0]).toMatchObject({ small: [{ categoryId: 'home', spent: 1600, count: 1 }], plans: [{ name: '手機', amount: 1400 }] });
    // Once the instalment is among the records it is not added to them.
    const paid = shares({ ...b, entries: [...b.entries, entry('2026-12-08', 1400, { note: '手機', categoryId: 'home' })] }, '2026-12', true);
    expect(paid[0]).toMatchObject({ spent: 3000, plans: [] });
    expect(spentByMonth(b, '2026-12', 1)[0].total).toBe(sum(all.map((x) => x.spent)));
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

  it('adds up a whole year, with the instalments that have come due', () => {
    const b = sampleBook(), until = '2026-12';
    b.entries = [entry('2025-12-31', 77), entry('2026-01-01', 300, { note: '紅茶' }), entry('2026-12-02', 100, { note: '紅茶' }), entry('2026-10-05', 1600, { categoryId: 'home' })];
    expect([monthsOf('2026', '2026-03'), monthsOf('2026-05'), monthsOf('2026').length]).toEqual([['2026-01', '2026-02', '2026-03'], ['2026-05'], 12]);
    const months = spentByMonth(b, until, 12), all = shares(b, '2026', true, until);
    expect(sum(all.map((x) => x.spent))).toBe(sum(months.map((x) => x.total)));
    expect(sum(fixedCosts(b, '2026', until).map((x) => x.total))).toBe(sum(months.map((x) => x.fixed)));
    expect(shares(b, '2026', false).map((x) => [x.id, x.spent])).toEqual([['food', 400]]);
    expect(often(b, '2026')).toMatchObject([{ note: '紅茶', count: 2, total: 400 }]);
    expect(byPayment(b, '2026')[0].count).toBe(3);
    // Instalments of months still to come are not spent yet.
    expect(sum(shares(b, '2026', true, '2026-11').map((x) => x.spent))).toBeLessThan(sum(all.map((x) => x.spent)));
  });

  it('gathers what each bill and instalment took over a period, in the records or not', () => {
    const b = sampleBook();
    b.recurring = [item({ id: 'rent', name: '房租', amount: 9000, categoryId: 'home', start: '2026-01-05', rule: { every: 'month', interval: 1, day: 5 } })];
    b.entries = [entry('2026-10-05', 9000, { note: '房租', categoryId: 'home' }), entry('2026-11-05', 9100, { note: '房租', categoryId: 'home' }), entry('2026-11-09', 500, { note: '管理費', categoryId: 'home' }), entry('2026-12-08', 1400, { note: '手機', categoryId: 'home' })];
    const of = (p: string) => Object.fromEntries(fixedCosts(b, p, '2026-12').map((x) => [x.name, [x.count, x.total]]));
    expect(of('2026-11')).toMatchObject({ 房租: [1, 9100], 管理費: [1, 500], 手機: [1, 1400] });
    expect(of('2026')).toMatchObject({ 房租: [2, 18100], 管理費: [1, 500] });
    expect(of('2026-12')).toEqual({ 手機: [1, 1400] });
  });

  it('holds a year against the same days of the one before, as far as the records go', () => {
    const b = sampleBook();
    b.entries = [entry('2025-03-10', 999), entry('2025-05-01', 200), entry('2025-12-30', 5000), entry('2026-01-02', 700), entry('2026-06-01', 350), entry('2026-07-01', 60, { categoryId: 'fun' }), entry('2026-07-02', 9000, { categoryId: 'home' })];
    expect(sameDays(b, '2026', TODAY)).toEqual(['03-10', '12-23']);
    expect(sameDays(b, '2025', TODAY)).toBeNull();
    expect(compareYears(b, '2026', TODAY)).toEqual([{ categoryId: 'food', now: 350, usual: 1199, diff: -849 }, { categoryId: 'fun', now: 60, usual: 0, diff: 60 }]);
    expect(compareYears(b, '2025', TODAY)).toEqual([]);
  });

  it('gathers a card statement with its instalments', () => {
    const b = sampleBook();
    b.payments = [{ ...b.categories[0], id: 'card', name: '卡', type: 'card', statementDay: 15 }];
    b.entries = [
      entry('2026-11-15', 1, { paymentId: 'card' }), entry('2026-11-16', 100, { paymentId: 'card', reconciledOn: TODAY }), entry('2026-12-15', 50, { paymentId: 'card' }),
      entry('2026-12-16', 1, { paymentId: 'card' }), entry('2026-12-01', 1, { paymentId: 'cash' }),
    ];
    expect(statementDays('2026-03', 31)).toEqual(['2026-03-01', '2026-03-31']);
    const s = statement(b, 'card', '2026-12', 15);
    expect([s.list.length, s.instalments.length, s.total, s.ticked]).toEqual([2, 1, 1550, 1500]);
  });
});

describe('suggest', () => {
  it('names a payment without one by what cost the same, then by what is usual', () => {
    const book = { ...sampleBook(), entries: [
      ...['2026-12-01', '2026-12-02', '2026-12-03'].map((d) => entry(d, 65, { note: '綠茶', paymentId: 'card' })),
      entry('2026-12-04', 320, { note: '小巷子', paymentId: 'card' }), entry('2026-12-05', 320, { note: '市場', paymentId: 'cash' }), entry('2026-12-06', 320, { note: '破冰船', categoryId: 'trip' }),
    ] };
    expect(namesFor(entry('2026-12-23', 320, { paymentId: 'card' }), book, '2026-12-23').map((s) => s.note)).toEqual(['小巷子', '綠茶']);
    // UBER is taken for a meal: the ride first, then only what cost the same.
    const uber = entry('2026-12-23', 320, { note: 'Uber Eats', paymentId: 'card', check: true, notice: { from: '', text: '', shop: 'UBER' } });
    expect(namesFor(uber, book, '2026-12-23').map((s) => [s.label, s.note])).toEqual([['是叫車', 'Uber'], [undefined, '小巷子']]);
  });
  const list = [
    entry('2026-12-20', 110, { note: '雞肉飯', time: '12:10', paymentId: 'cash' }),
    entry('2026-12-21', 110, { note: '雞肉飯', time: '12:20' }),
    entry('2026-12-22', 130, { note: '雞肉飯 ', time: '12:05' }),
    entry('2026-12-22', 60, { note: '烤雞肉串', time: '19:00' }),
    entry('2026-12-22', 45, { note: 'Latte', time: '08:30', categoryId: 'drink' }),
  ];
  it('fills in the usual amount, category and payment', () => {
    expect(suggest(list, '雞肉', TODAY)).toEqual([
      { note: '雞肉飯', amount: 110, categoryId: 'food', paymentId: 'cash', count: 3 },
      { note: '烤雞肉串', amount: 60, categoryId: 'food', paymentId: null, count: 1 },
    ]);
    expect(suggest(list, 'ＬＡＴ', TODAY)[0].note).toBe('Latte');
  });
  it('offers what is recorded most before anything is typed, at any hour', () => {
    const more = [...list, ...['2026-10-01', '2026-10-05', '2026-10-09', '2026-10-13'].map((d) => entry(d, 90, { note: '早餐店' })), entry(TODAY, 1200, { note: '遊戲', time: '23:50' })];
    expect(suggest(more, '', TODAY, 3).map((s) => s.note)).toEqual(['雞肉飯', '早餐店', '遊戲']);
  });
  it('looks up what goes with an amount typed first', () => {
    const more = [...list, entry('2026-12-19', 60, { note: '雞肉飯', categoryId: 'drink' }), entry('2026-12-18', 1015, { note: '國外的書', fee: 15 }), entry('2026-12-17', 60, { note: '搬家', kind: 'income' })];
    const found = (n: number) => { const f = forAmount(more, n, TODAY); return f && [f.fit, ...f.list.map((s) => `${s.note} ${s.amount}`)]; };
    expect(found(110)).toEqual(['same', '雞肉飯 110']);
    // The price it had then, and the category it has now.
    expect(found(60)).toEqual(['same', '烤雞肉串 60', '雞肉飯 60']);
    expect(forAmount(more, 60, TODAY)!.list[1].categoryId).toBe('food');
    expect(found(1)).toEqual(['begins', '雞肉飯 110', '國外的書 1015']);
    expect(found(13)).toEqual(['begins', '雞肉飯 130']);
    expect(found(1000)).toEqual(['same', '國外的書 1015']);
    expect(found(48)).toEqual(['near', 'Latte 45']);
    expect(found(7000)).toBeNull();
  });
  it('leaves out what the app records or asks about by itself', () => {
    const at = { time: '12:10' }, b = { ...sampleBook(), entries: [...list,
      entry('2026-12-05', 22000, { ...at, note: '房租', categoryId: 'home' }), entry('2026-12-06', 900, { ...at, note: '修水管', categoryId: 'home' }),
      entry('2026-12-21', 20, { ...at, note: '回程公車' }), entry('2026-12-12', 1400, { ...at, note: '手機', categoryId: 'home' })] };
    expect(suggest(byHand(b, TODAY), '', TODAY).map((s) => s.note)).toEqual(['雞肉飯', '烤雞肉串', 'Latte']);
  });
});
