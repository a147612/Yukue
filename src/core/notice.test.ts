import { describe, expect, it } from 'vitest';
import { entry } from './fixtures.ts';
import { fromWallet, maybeSame, readNotice, samePayment, walletShop } from './notice.ts';
import { chineseNumber, readQuick } from './quick.ts';
import type { Payment } from './types.ts';

// Made-up messages in the usual wording. No bank's own text is copied here.
const NOW = '2026-12-23';
const pay = (id: string, name: string, type: Payment['type'], sortOrder: number): Payment => ({ id, name, type, sortOrder, createdAt: 0, updatedAt: 0 });
const ways = [pay('cash', '現金', 'cash', 0), pay('card', '星海卡', 'card', 1), pay('moon', '月光信用卡', 'card', 2)];

describe('payment notifications', () => {
  it.each([
    ['您的信用卡(末四碼1234)於12/23 12:34在小巷子咖啡消費NT$1,280元。', { amount: 1280, shop: '小巷子咖啡', date: '2026-12-23', time: '12:34' }],
    ['【刷卡通知】卡號末4碼 1234 消費金額:新臺幣 85 元 特約商店:便利商店 時間:2026/12/22 08:05', { amount: 85, shop: '便利商店', date: '2026-12-22', time: '08:05' }],
    ['付款完成\n付款給 好喝茶飲\nNT$ 55', { amount: 55, shop: '好喝茶飲' }],
    ['您於 12月31日 23:50 網路消費 $390', { amount: 390, shop: '', time: '23:50' }],
    ['海外消費 JPY 1,200 於「車站便當」交易成功', { amount: null, shop: '車站便當', foreign: { currency: 'JPY', amount: 1200 } }],
    ['刷卡 USD 10.99 約新台幣 352 元', { amount: 352, foreign: { currency: 'USD', amount: 10.99 } }],
    ['LINE 錢包\nLINE Pay 付款 NT$ 60\n付款完成。\n商店名稱: 小巷子 車站店', { amount: 60, shop: '小巷子 車站店' }],
    ['付款 NT$ 90\n商店名稱: 海邊活動中心', { amount: 90, shop: '海邊活動中心' }],
    ['消費通知\n您的卡片於 UBER *EATS 有一筆 NT$250 消費', { amount: 250, shop: 'UBER *EATS' }],
    ['消費通知\nUBER TWD 250.00\n2026/12/22 18:05', { amount: 250, shop: 'UBER', date: '2026-12-22', time: '18:05' }],
    ['信用卡交易約NT$250元\n12月22日 18:05 在SEAGULL FOODS CO., LTD.交易。', { amount: 250, shop: 'SEAGULL FOODS CO. LTD.', date: '2026-12-22', time: '18:05' }],
    ['LINE Pay 付款 NT$ 250\n商店名稱: Seagull, Inc.', { amount: 250, shop: 'Seagull Inc.' }],
    ['信用卡消費 TWD250 (UBER) 12/22 18:05', { amount: 250, shop: 'UBER', date: '2026-12-22' }],
    ['您於12/23 18:05在UBER NT$250元', { amount: 250, shop: 'UBER', time: '18:05' }],
    ['信用卡消費通知\n交易金額 NT$250\n消費時間 18:05', { amount: 250, shop: '' }],
    ['您的信用卡於12/23 12:28消費NT$55元', { amount: 55, shop: '' }],
  ])('reads %s', (text, want) => expect(readNotice(text, NOW)).toMatchObject(want));

  it.each([
    ['海外消費 JPY 1,200 於「車站便當」交易成功', true], ['您的信用卡於12/23 12:34國外交易NT$1,280元', true], ['刷卡 USD 10.99 約新台幣 352 元', true],
    ['您的信用卡於12/23 12:34在小巷子咖啡消費NT$1,280元', false], ['國內外消費通知:小巷子咖啡 NT$1,280元', false],
  ])('knows whether it was abroad: %s', (text, abroad) => expect(readNotice(text, NOW)?.abroad).toBe(abroad));

  it.each([
    ['小巷子\nNT$320.00', '小巷子', { amount: 320, shop: '小巷子', abroad: false }],
    ['小巷子\n320.00', '小巷子', { amount: 320 }],
    ['駅前カフェ\n¥1,200', '駅前カフェ', { amount: null, foreign: { currency: 'JPY', amount: 1200 }, abroad: true }],
    ['Star Shop\nUS$10.99', 'Star Shop', { amount: null, foreign: { currency: 'USD', amount: 10.99 } }],
  ])('reads what 錢包 tells: %s', (text, title, want) => expect(readNotice(text, NOW, title)).toMatchObject(want));
  it.each([
    [['月光銀行 MOON BANK', 'Star Shop, 臺北市信義區', '$112.00'], 'Star Shop'],
    [['月光銀行 MOON BANK', '小巷子,臺北市信義區', 'NT$112.00'], '小巷子'],
    [['月光銀行 MOON BANK', '', '$112.00'], ''],
    [['月光御璽卡', 'Star Shop', '$112.00'], 'Star Shop'],
    // The name of a card says it is one only by what stands under it.
    [['Moonlight', 'Star Shop, 臺北市信義區', '$112.00'], 'Star Shop'],
    [['小巷子', '臺北市信義區', '$112.00'], '小巷子'],
    [['Star Shop Co., Ltd.', '$112.00'], 'Star Shop Co., Ltd.'],
  ])('finds the shop among the lines of 錢包: %j', (lines, shop) => {
    expect(walletShop(lines)).toBe(shop);
    const n = readNotice(lines.join('\n'), NOW, walletShop(lines));
    expect(n).toMatchObject({ amount: 112, shop });
    // 12.00 is no day.
    expect(n).not.toHaveProperty('date');
  });
  it('knows 錢包 by its name, or by its three lines', () => {
    expect([fromWallet('錢包'), fromWallet('Wallet'), fromWallet('星海 Wallet')]).toEqual([true, true, false]);
    expect(fromWallet('星海', ['月光銀行', '50號茶店, 臺北市信義區', '$60.00'])).toBe(true);
    expect(fromWallet('LINE', ['LINE Pay', '付款給 好喝茶飲', 'NT$ 60'])).toBe(false);
    expect(fromWallet('星海', ['消費通知', '消費 1,280 元', '$1,280'])).toBe(false);
  });
  it('takes no date from the name of a shop', () => {
    expect(readNotice('付款 NT$ 90\n商店名稱: 7-11 車站門市', '2026-07-20')).not.toHaveProperty('date');
  });

  it('takes a day still to come for no payment', () => {
    const say = (day: string, now: string) => readNotice(`${day} 自動扣款 NT$5,000`, now);
    expect([say('12/24', '2026-12-23'), say('2026/12/24', '2026-12-23'), say('1/1', '2026-12-31')]).toEqual([null, null, null]);
    expect(say('12/23', '2026-12-23')).toMatchObject({ amount: 5000, date: '2026-12-23' });
  });
  it('still reads one that names points or a shop with such a word', () => {
    expect(readNotice('信用卡消費 NT$85，本次累積點數 3 點', NOW)).toMatchObject({ amount: 85 });
    expect(readNotice('您的信用卡於12/23 12:28在抽抽樂消費NT$320元', NOW)).toMatchObject({ amount: 320, shop: '抽抽樂' });
  });
  it('puts late December in the year before when read in January', () => {
    expect(readNotice('12/31 23:50 消費 $390', '2027-01-01')).toMatchObject({ date: '2026-12-31' });
  });

  it.each(['刷卡消費滿NT$3,000送100元', '本期帳單應繳金額 NT$12,345', '退款 NT$500 已處理', '交易失敗 NT$500', '限時優惠 8 折只要 99 元', '【限時優惠】刷卡 NT$99 起', '小明轉帳給你 NT$500', 'LINE Pay Money 儲值完成 NT$1,000', '您的包裹到了', '驗證碼 123456，消費 NT$500',
    '1/15截止!月底點數抽大獎\n用 1 點換一次機會，海邊旅店 5,000元購物金等你', '刷卡天天抽 NT$5,000', '新春好禮 5,000元等你來拿'])('leaves out %s', (text) => expect(readNotice(text, NOW)).toBeNull());

  it('sees the same payment when only one of the two has the fee in it', () => {
    const line = entry(NOW, 2990, { time: '12:30', notice: { from: 'LINE', text: 'a' } });
    expect(samePayment(entry(NOW, 3034, { fee: 44, time: '12:31', notice: { from: '星海', text: 'b' } }), [line])).toBe(line);
    const typed = entry(NOW, 3034, { time: '12:30' });
    expect(maybeSame(entry(NOW, 3034, { fee: 44, time: '12:31', notice: { from: '星海', text: 'b' } }), [typed])).toBe(typed);
  });

  it('takes one payment told by two apps as one', () => {
    const line = entry(NOW, 55, { time: '12:30', notice: { from: 'LINE', text: 'a' } });
    const bank = (over: object) => entry(NOW, 55, { time: '12:31', notice: { from: '星海', text: 'b' }, ...over });
    expect(samePayment(bank({}), [line])).toBe(line);
    expect(samePayment(bank({ time: '13:30' }), [line])).toBeUndefined();
    expect(samePayment(bank({ amount: 56 }), [line])).toBeUndefined();
    // The same drink twice in a row, told by one app with different words.
    expect(samePayment(bank({ notice: { from: 'LINE', text: 'c' } }), [line])).toBeUndefined();
    expect(samePayment(bank({ time: '12:30', notice: { from: 'LINE', text: 'a' } }), [line])).toBe(line);
    // Two banks do not write about one payment.
    const moon = entry(NOW, 55, { time: '12:30', notice: { from: '月光銀行', text: 'c' } });
    expect(samePayment(bank({}), [moon], ways)).toBeUndefined();
    expect(samePayment(bank({}), [moon, line], ways)).toBe(line);
  });

  it('points at what may have been written down by hand already', () => {
    const mine = entry(NOW, 55, { time: '12:20' });
    expect(maybeSame(entry(NOW, 55, { time: '12:30', notice: { from: 'LINE', text: 'a' } }), [mine])).toBe(mine);
    expect(maybeSame(entry(NOW, 55, { time: '18:30', notice: { from: 'LINE', text: 'a' } }), [mine])).toBeUndefined();
  });
});

describe('one spoken line', () => {
  it.each([
    ['雞肉飯 110 現金', { note: '雞肉飯', amount: 110, paymentId: 'cash', date: NOW }],
    ['昨天計程車兩百五', { note: '計程車', amount: 250, date: '2026-12-22' }],
    ['昨天 計程車 兩百五', { note: '計程車', amount: 250, date: '2026-12-22' }],
    ['7-11 85 LINE Pay', { note: '7-11', amount: 85, paymentId: 'card' }],
    ['拿鐵 90 街口', { note: '拿鐵', amount: 90, paymentId: 'card' }],
    ['買咖啡花了65元', { note: '咖啡', amount: 65, paymentId: null }],
    ['火鍋 1,280 刷卡', { note: '火鍋', amount: 1280, paymentId: 'card' }],
    ['大三元', { note: '大三元', amount: null }],
    ['蜂蜜綠茶', { note: '蜂蜜綠茶', amount: null }],
  ])('reads %s', (text, want) => expect(readQuick(text, NOW, ways)).toMatchObject(want));

  it('reads Chinese numbers', () => {
    expect(['十五', '一百二', '一百零二', '兩千零五十', '三千五', '一萬兩千', '五十'].map(chineseNumber)).toEqual([15, 120, 102, 2050, 3500, 12000, 50]);
  });
});
