import { describe, expect, it } from 'vitest';
import { nameFor } from './categories.ts';
import { entry } from './fixtures.ts';
import { plainName, undecided, waysOf } from './shops.ts';

describe('what a payment puts around a name', () => {
  it.each([
    ['WL *SEAGULL PURCHASE', 'Seagull'], ['PAYPAL *SEAGULLINC', 'Seagullinc'], ['PayPal *Seagull Shop', 'Seagull Shop'], ['SQ *SEA GULL CAFE', 'Sea Gull Cafe'], ['Seagull.com 4255550100', 'Seagull'], ['SEAGULL.COM/BILL', 'Seagull'],
    ['SEAGULL TAIPEI CITY TWN', 'Seagull'], ['GOOGLE *YOUTUBEPREMIUM', 'YouTube Premium'], ['OPENAI *CHATGPT SUBSCR', 'ChatGPT'],
    ['綠界－小巷子', '小巷子'], ['連加＊小巷子 車站店', '小巷子 車站店'], ['LINE Pay*小巷子', '小巷子'], ['街口電支－海星', '海星'],
    // These are names as they stand.
    ['IKEA', 'IKEA'], ['Made in Taiwan', 'Made in Taiwan'], ['小巷子', '小巷子'], ['A-MAY 小館', 'A-MAY 小館'], ['Paypal', 'Paypal'], ['街口早餐', '街口早餐'], ['', ''],
  ])('%s is %s', (shop, want) => expect(plainName(shop)).toBe(want));
});

describe('a name given by hand', () => {
  let at = 0;
  const told = (note: string, shop = 'WL *SEAGULL PURCHASE') => entry('2026-12-05', 340, { note, updatedAt: ++at, notice: { from: '', text: '', shop } });
  it('comes back the next time, however the payment writes the shop', () => {
    expect(['WL *SEAGULL PURCHASE', 'SEAGULL PURCHASE', 'Seagull.com'].map((s) => nameFor(s, [told('海鷗')]))).toEqual(['海鷗', '海鷗', '海鷗']);
  });
  it('counts more than what was only looked at before', () => {
    expect(nameFor('WL *SEAGULL PURCHASE', [told('WL *SEAGULL PURCHASE'), told('Seagull'), told('海鷗')])).toBe('海鷗');
    expect(nameFor('WL *SEAGULL PURCHASE', [told('海鷗'), told('Seagull')])).toBe('Seagull');
    // Written by hand like that elsewhere, so 海鷗 was what one payment was for.
    expect(nameFor('WL *SEAGULL PURCHASE', [entry('2026-12-01', 90, { note: 'Seagull' }), told('海鷗')])).toBe('Seagull');
  });
  it('does not hold for a shop that sells all sorts', () => {
    expect(['WL *STEAM GAMES', 'STEAMGAMES.COM 4255550100', 'PAYPAL *STEAM'].map((s) => nameFor(s, [told('海鷗大冒險', 'WL *STEAM GAMES')]))).toEqual(['Steam', 'Steam', 'Steam']);
  });
});

describe('a name that says two things', () => {
  const rode = entry('2026-12-01', 250, { note: 'Uber', categoryId: 'move/taxi' });
  it('is not taken for the ride it was last time', () => {
    for (const s of ['UBER', 'Uber *', 'UBER *PENDING', 'UBER TAIWAN', 'uber help.uber.com']) expect([nameFor(s, [rode]), waysOf(s).map((w) => w.label)]).toEqual(['', ['叫車', '外送']]);
  });
  it('is settled when more was said', () => {
    expect(['UBER *EATS', 'UBER * EATS PENDING', '優食', 'UBER *TRIP', 'Ubertopia'].map((s) => [nameFor(s, [rode]), waysOf(s).length])).toEqual([['Uber Eats', 0], ['Uber Eats', 0], ['Uber Eats', 0], ['Uber', 0], ['Ubertopia', 0]]);
  });
  it('stays open until it has a name or was looked at', () => {
    const e = entry('2026-12-23', 250, { check: true, notice: { from: '', text: '', shop: 'UBER' } });
    expect([undecided(e), undecided({ ...e, note: '拉麵' }), undecided({ ...e, check: undefined }), undecided({ ...e, notice: { from: '', text: '', shop: '小巷子' } })]).toEqual([true, false, false, false]);
  });
});
