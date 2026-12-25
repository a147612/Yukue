import { describe, expect, it } from 'vitest';
import { bankOf, cardFor, cardNamed, cardsOf, shortNames } from './cards.ts';
import { readQuick } from './quick.ts';
import type { Payment } from './types.ts';

const pay = (id: string, name: string, type: Payment['type'] = 'card', i = 0): Payment => ({ id, name, type, sortOrder: i, createdAt: 0, updatedAt: 0 });
const book = (...names: string[]) => [pay('cash', '現金', 'cash', 0), ...names.map((n, i) => pay(n, n, 'card', i + 1))];
const said = (from: string, text: string, shop?: string) => ({ from, text, shop });

describe('which card a message is about', () => {
  const two = book('台新小鳥聯名卡', '永豐海浪卡');

  it('goes by a whole name', () => {
    const ways = book('星海卡', '月光信用卡');
    expect(cardsOf(ways).map((p) => p.id)).toEqual(['星海卡', '月光信用卡']);
    expect(cardNamed(said('LINE', 'LINE Pay 月光銀行 付款 NT$55'), ways)).toBe('月光信用卡');
    expect(cardNamed(said('星海銀行', '消費 NT$55'), ways)).toBe('星海卡');
    expect(cardNamed(said('', '別的銀行 消費 NT$55'), ways)).toBeNull();
  });
  it.each([
    [said('永豐行動銀行', '信用卡消費 60 元')], [said('SinoPac', '信用卡消費 60 元')], [said('LINE', '永豐銀行\n消費通知 60 元')], [said('DAWHO', '於小巷子消費 60 元')], [said('錢包', '永豐銀行 BANK SINOPAC\n小巷子\n$60.00')],
  ])('goes by the bank, whoever tells of it: %o', (told) => expect(cardNamed(told, two)).toBe('永豐海浪卡'));
  it('does not take the shop for a bank', () => {
    expect(cardNamed(said('LINE', '付款 60 元\n商店名稱: 永豐早餐店', '永豐早餐店'), two)).toBeNull();
    expect(cardNamed(said('Richart', '於永豐早餐店消費 60 元', '永豐早餐店'), two)).toBe('台新小鳥聯名卡');
  });
  it('wants 銀行 or 卡 behind a name that is an everyday word', () => {
    const ways = book('第一海浪卡', '台新小鳥卡');
    expect(cardNamed(said('LINE', '第一銀行 消費 60 元'), ways)).toBe('第一海浪卡');
    expect(cardNamed(said('LINE', '您今天第一次刷卡 60 元'), ways)).toBeNull();
    expect([bankOf('我的第一張卡'), bankOf('第一張卡'), bankOf('第一商銀 海浪卡')]).toEqual([undefined, undefined, '第一']);
  });
  it('tells two cards of one bank apart by the rest of their names', () => {
    const ways = book('台新小鳥聯名卡', '台新海浪卡');
    expect(cardNamed(said('Richart', '小鳥聯名卡 消費 60 元'), ways)).toBe('台新小鳥聯名卡');
    expect(cardNamed(said('Richart', '海浪卡 消費 60 元'), ways)).toBe('台新海浪卡');
    expect(cardNamed(said('Richart', '信用卡消費 60 元'), ways)).toBe('台新小鳥聯名卡');
  });
  it('falls back on the first card, but not when another bank wrote', () => {
    expect(cardFor(said('LINE', '付款 60 元'), two)).toBe('台新小鳥聯名卡');
    expect(cardFor(said('凱基銀行', '消費 60 元'), two)).toBeNull();
    expect(cardFor(said('凱基銀行', '消費 60 元'), book('台新小鳥聯名卡', '海浪卡'))).toBe('海浪卡');
    expect(cardFor(said('凱基銀行', '消費 60 元'), book('信用卡'))).toBe('信用卡');
    expect(cardFor(said('凱基銀行', '消費 60 元'), book())).toBeNull();
  });
});

describe('short names', () => {
  const short = (...names: string[]) => [...shortNames(book(...names)).values()];
  it('are the bank, or what sets two cards of one bank apart', () => {
    expect(short('台新小鳥聯名卡', '永豐海浪卡')).toEqual(['現金', '台新', '永豐']);
    expect(short('台新小鳥聯名卡', '台新銀行 Waves 信用卡', '永豐海浪卡')).toEqual(['現金', '小鳥', 'Waves', '永豐']);
    expect(short('國泰世華海浪卡', 'CTBC 小鳥卡')).toEqual(['現金', '國泰', '中信']);
  });
  it('stay whole where they would say too little', () => {
    expect(short('信用卡', '小鳥航空聯名卡')).toEqual(['現金', '信用卡', '小鳥航空聯名卡']);
    expect(short('台新信用卡', '台新卡')).toEqual(['現金', '台新信用卡', '台新卡']);
  });
  it('can be said in 一句話', () => {
    const ways = book('台新小鳥聯名卡', '永豐海浪卡');
    expect(readQuick('雞肉飯 110 永豐', '2026-12-23', ways)).toMatchObject({ note: '雞肉飯', amount: 110, paymentId: '永豐海浪卡' });
    expect(readQuick('雞肉飯 110 永豐卡', '2026-12-23', ways)).toMatchObject({ note: '雞肉飯', paymentId: '永豐海浪卡' });
    expect(readQuick('永豐早餐店 110', '2026-12-23', ways)).toMatchObject({ note: '永豐早餐店', paymentId: null });
  });
});
