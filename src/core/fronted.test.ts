import { describe, expect, it } from 'vitest';
import { byPayment, frontedOver, often, shares, spentByMonth } from './analyse.ts';
import { toCsv } from './backup.ts';
import { summarize } from './budget.ts';
import { entry, sampleBook } from './fixtures.ts';
import { allFronted, owedBy, returned } from './money.ts';
import { maybeSame } from './notice.ts';
import { suggest } from './suggest.ts';
import { tidy } from './tidy.ts';

const NOW = '2026-12-23';
const list = [
  entry('2026-12-20', 400, { id: 'dinner', note: '聚餐', paymentId: 'card', fronted: [{ amount: 400, person: '小明' }, { amount: 300, person: '小華' }, { amount: 100 }] }),
  entry('2026-12-21', 0, { id: 'gift', note: '蛋糕', fronted: [{ amount: 500, person: '小明', returnedOn: '2026-12-22' }] }),
  entry('2026-12-22', 60, { id: 'tea', note: '奶茶', fronted: [{ amount: 60, person: '小明' }] }),
];
const book = { ...sampleBook(), entries: [...sampleBook().entries, ...list] };

describe('幫別人墊', () => {
  it('leaves only my own part in what was spent', () => {
    const before = summarize(sampleBook(), NOW), after = summarize(book, NOW);
    expect(after.spent - before.spent).toBe(460);
    expect(after.income).toBe(before.income);
    expect(spentByMonth(book, '2026-12', 1)[0].daily).toBe(20100);
    expect(byPayment(book, '2026-12').find((x) => x.paymentId === 'card')!.total).toBe(400);
    expect(shares(book, '2026-12', false)[0].spent).toBe(20100);
    expect(frontedOver(book, '2026-12')).toEqual({ total: 1360, count: 3 });
    expect(frontedOver(book, '2026-11')).toEqual({ total: 0, count: 0 });
  });
  it('says who still owes how much, those not named last', () => {
    expect(owedBy(list).map((x) => [x.person, x.total, x.list.map((o) => o.entry.id)])).toEqual([['小明', 460, ['tea', 'dinner']], ['小華', 300, ['dinner']], ['', 100, ['dinner']]]);
    expect(owedBy([{ ...list[0], deleted: true }])).toEqual([]);
  });
  it('takes back one part of a payment, and nothing else of it', () => {
    const part = allFronted(list).find((o) => o.entry.id === 'dinner' && o.person === '小華')!, back = returned(part, NOW);
    expect(back).toEqual({ ...list[0], fronted: [{ amount: 400, person: '小明' }, { amount: 300, person: '小華', returnedOn: NOW }, { amount: 100 }] });
    expect(returned({ ...part, entry: back }, undefined)).toEqual(list[0]);
    expect(summarize({ ...book, entries: book.entries.map((e) => (e.id === 'dinner' ? back : e)) }, NOW).spent).toBe(summarize(book, NOW).spent);
  });
  it('offers my own part again, and nothing for what was all for others', () => {
    expect(suggest(list, '', NOW).map((s) => [s.note, s.amount])).toEqual([['奶茶', 60], ['聚餐', 400]]);
    expect(suggest(list, '蛋糕', NOW)[0]).toMatchObject({ note: '蛋糕', amount: 0 });
    const abroad = suggest([entry('2026-12-20', 1045, { note: '晚餐', fee: 45, fronted: [{ amount: 2000 }] })], '晚餐', NOW)[0];
    expect(abroad.amount).toBe(1000);
    expect(abroad).not.toHaveProperty('fee');
    expect(often({ ...book, entries: [list[1], { ...list[1], id: 'g2' }] }, '2026-12')).toEqual([]);
  });
  it('knows the notification of the whole sum for the same payment', () => {
    const told = entry('2026-12-20', 1200, { notice: { from: '銀行', text: '' }, paymentId: 'card' });
    expect(maybeSame(told, list)?.id).toBe('dinner');
  });
  it('is in the table, and older versions of the shape stay apart from it', () => {
    expect(toCsv(book)).toContain(',800,小明 400、小華 300、沒寫是誰 100');
    expect(toCsv(book)).toContain(',500,小明 500（還了）');
    expect(tidy({ ...book, recurring: [], instalments: [] }).filter((c) => c.kind === 'entry')).toEqual([]);
  });
});
