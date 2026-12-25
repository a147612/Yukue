import { describe, expect, it } from 'vitest';
import { shares } from './analyse.ts';
import { categoryUse, summarize } from './budget.ts';
import { bigOf, bucketsOf, categoryFor, guess, mixedNames, nameFor, relevant, starterCategories, undecided, waysOf, withoutBranch } from './categories.ts';
import { entry, sampleBook } from './fixtures.ts';
import { suggest } from './suggest.ts';

const cats = starterCategories(0);
const TODAY = '2026-12-23';

describe('big and small categories', () => {
  it('starts with 14 big ones, each small one under one of them', () => {
    const spending = cats.filter((c) => c.kind === 'expense'), big = spending.filter((c) => !c.parentId);
    expect(big).toHaveLength(14);
    expect(new Set(cats.map((c) => c.id)).size).toBe(cats.length);
    for (const c of spending) expect(big.map((b) => b.id)).toContain(bigOf(cats).get(c.id));
  });
  it('takes the bucket of the big one unless a small one has its own', () => {
    const b = bucketsOf(cats);
    expect([b.get('home/rent'), b.get('learn/lesson'), b.get('learn/score'), b.get('trip/eat'), b.get('food/tea')]).toEqual(['fixed', 'fixed', 'daily', 'travel', 'daily']);
  });
});

describe('guessing from the name', () => {
  it.each([
    ['牛肉鍋貼', 'food/meal'], ['麻辣鍋', 'food/hotpot'], ['巷口雞肉飯', 'food/meal'], ['珍珠奶茶', 'food/tea'], ['茶葉蛋', 'food/store'], ['韓式炸雞', 'food/fast'],
    ['７－１１', 'food/store'], ['水費', 'home/utility'], ['水餃', 'food/meal'], ['Netflix', 'subs/media'], ['電影票', 'fun/film'], ['貓咪', null], ['', null],
    // One character counts at the end of a name, or before what kind of shop it is, but not inside another word.
    ['草莓牛奶冰', 'food/sweet'], ['冰敷袋', null], ['冰箱', null], ['阿姨麵店', 'food/meal'], ['炒飯加蛋', 'food/meal'], ['鍋物', 'food/hotpot'], ['平底鍋', 'goods/house'], ['酒精', 'goods/clean'], ['紅酒 2 瓶', 'food/bar'], ['藥師證書', null], ['茶小屋', 'food/tea'],
    ['味噌拉麵', 'food/ramen'], ['拉麵店', 'food/ramen'], ['沾麵', 'food/ramen'], ['牛肉麵', 'food/meal'],
    ['綜合滷味', 'food/snack'], ['滷香小站', 'food/snack'], ['滷肉飯', 'food/meal'], ['大雞排', 'food/fried'], ['炸杏鮑菇', 'food/fried'], ['炸雞桶', 'food/fast'], ['炸醬麵', 'food/meal'],
    ['日式燒肉', 'food/bbq'], ['韓式烤肉', 'food/bbq'], ['烤肉飯', 'food/meal'], ['泰式餐廳', 'food/dine'], ['麻辣燙', 'food/snack'],
    ['大腸包小腸', 'food/night'], ['加蛋蔥抓餅', 'food/night'], ['夜市小吃', 'food/night'], ['小吃店', 'food/meal'], ['韓式炸雞排', 'food/fried'],
    ['密室逃脫', 'fun/activity'], ['室內高爾夫', 'fun/activity'], ['溜冰', 'fun/activity'], ['桌遊店', 'fun/party'],
    // Short Latin names stand on their own next to Chinese, spaces and digits aside.
    ['台北 7-11', 'food/store'], ['7-11咖啡', 'food/cafe'], ['GU 外套', 'wear/clothes'], ['去ikea', 'goods/house'], ['cabinet', null], ['magnet', null],
    ['Uber', 'move/taxi'], ['Uber Eats', 'food/meal'], ['UBER EATS 飲料', 'food/meal'], ['foodpanda', 'food/meal'], ['Uber One', 'subs/member'], ['Google One', 'subs/tool'], ['one', null],
    // What only means a trip while on one.
    ['教練課', null], ['體驗課', null], ['網路費', 'bill/phone'],
  ])('%s', (name, id) => expect(guess(name)).toBe(id));
  it('keeps to the categories asked for, and reads everyday words as travel on a trip', () => {
    expect(guess('牛肉麵', ['move'])).toBeNull();
    expect(guess('味噌拉麵', ['trip'])).toBe('trip/eat');
    expect(guess('地方小路', ['trip'])).toBeNull();
  });
});

describe('guessing on a trip', () => {
  it.each([
    ['北海破冰船', 'trip/ticket'], ['流冰健行', 'trip/ticket'], ['滑雪教練', 'trip/ticket'], ['和服體驗', 'trip/ticket'], ['夕陽遊船', 'trip/ticket'], ['泰式按摩', 'trip/ticket'],
    ['抹茶冰', 'trip/eat'], ['Sunny Inn', 'trip/stay'], ['京都 APA', 'trip/stay'], ['溫泉旅館', 'trip/stay'], ['dinner', null], ['機場特快', 'trip/ride'], ['地方電車', 'trip/ride'],
    ['沖繩 7-11', 'trip/eat'], ['會場物販', 'trip/shop'], ['日本網路', 'trip/net'], ['韓國 SIM 卡', 'trip/net'],
  ])('%s', (name, id) => expect(guess(name, ['trip'])).toBe(id));
});

describe('a shop and its branches', () => {
  it.each([
    ['小巷子 車站店', '小巷子'], ['小巷子-車站門市', '小巷子'], ['小巷子（車站店）', '小巷子'], ['7-11 車站門市', '7-11'], ['Star Shop 車站店', 'Star Shop'],
    ['小巷子', '小巷子'], ['阿明 牛肉麵店', '阿明 牛肉麵店'], ['拉麵 加蛋', '拉麵 加蛋'], ['小巷子車站店', '小巷子車站店'],
  ])('%s', (name, want) => expect(withoutBranch(name)).toBe(want));

  const list = [entry('2026-12-01', 150, { note: '小巷子', categoryId: 'food/dine' }), entry('2026-12-02', 90, { note: '海星 河邊店', categoryId: 'food/meal' }), entry('2026-12-03', 40, { note: '全家', categoryId: 'food/store' })];
  it('sorts a branch like the shop, and one branch like another', () => {
    for (const name of ['小巷子 車站店', '小巷子車站店', '小巷子(車站門市)']) expect(categoryFor(name, list, cats)).toBe('food/dine');
    for (const name of ['海星', '海星 車站店']) expect(categoryFor(name, list, cats)).toBe('food/meal');
    expect(categoryFor('小巷子隔壁', list, cats)).toBeNull();
  });
  it('calls it what it was called before', () => {
    expect(['小巷子 車站店', '小巷子車站店', '海星 河邊店', '海星 車站店', '沒去過 車站店', ''].map((n) => nameFor(n, list))).toEqual(['小巷子', '小巷子', '海星 河邊店', '海星', '沒去過', '']);
    expect(nameFor('全家福鞋店', list)).toBe('全家福鞋店');
  });
  it('knows a chain by the name a card payment has for it', () => {
    expect(['FamilyMart', 'FamilyMart 車站門市', '7-Eleven', "McDonald's", 'KFC'].map((n) => nameFor(n, list))).toEqual(['全家', '全家', '7-11', '麥當勞', '肯德基']);
    expect(nameFor('7-Eleven', [...list, entry('2026-12-04', 40, { note: '小七' })])).toBe('小七');
    // What one payment there was for does not become its name.
    expect(nameFor('7-Eleven', [entry('2026-12-04', 40, { note: '御飯糰', notice: { from: '錢包', text: '', shop: '7-Eleven' } })])).toBe('7-11');
    expect(categoryFor('FamilyMart', list, starterCategories(0))).toBe('food/store');
  });
  it('keeps a name given by hand only while it is always the same', () => {
    const told = (note: string) => entry('2026-12-05', 65, { note, notice: { from: 'LINE', text: '', shop: '海風商行' } });
    expect(nameFor('海風商行', [told('海風咖啡')])).toBe('海風咖啡');
    expect(nameFor('海風商行', [told('海風咖啡'), told('御飯糰')])).toBe('海風商行');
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

describe('names recorded before', () => {
  const list = [
    ...['2026-12-01', '2026-12-02', '2026-12-03'].map((d) => entry(d, 120, { note: '阿明小館', categoryId: 'food/meal', time: '12:00' })),
    entry('2026-12-04', 480, { note: '拉麵', categoryId: 'food/dine' }),
    entry('2026-12-10', 300, { note: '拉麵', categoryId: 'trip/eat' }),
  ];
  it('uses what was recorded, then the guess, then nothing', () => {
    expect(categoryFor('阿明小館', list, cats)).toBe('food/meal');
    expect(categoryFor('芋頭牛奶冰', list, cats)).toBe('food/sweet');
    expect(categoryFor('阿華', list, cats)).toBeNull();
  });
  it('remembers one correction, also when it is made on an old record', () => {
    const fixed = list.map((e, i) => (i === 0 ? { ...e, categoryId: 'food/dine', updatedAt: 9 } : e));
    expect(categoryFor('阿明小館', fixed, cats)).toBe('food/dine');
    expect(suggest(fixed, '阿明', TODAY)[0]).toMatchObject({ categoryId: 'food/dine', amount: 120, count: 3 });
  });
  it('keeps trips and home apart', () => {
    expect(categoryFor('拉麵', list, cats)).toBe('food/dine');
    expect(categoryFor('拉麵', list, cats, true)).toBe('trip/eat');
    expect(categoryFor('不知道', list, cats, true)).toBe('trip');
    expect(suggest(relevant(list, cats, false), '拉麵', TODAY)[0]).toMatchObject({ categoryId: 'food/dine', amount: 480 });
  });
  it('falls back to the big one when a small one was deleted', () => {
    const without = cats.map((c) => (c.id === 'food/sweet' ? { ...c, deleted: true } : c));
    expect(categoryFor('豆花', [], without)).toBe('food');
  });
  it('lists names kept under more than one category', () => {
    expect(mixedNames(list)).toEqual([{ note: '拉麵', uses: [{ categoryId: 'food/dine', count: 1 }, { categoryId: 'trip/eat', count: 1 }] }]);
  });
});

describe('budgets with small categories', () => {
  const book = () => {
    const b = sampleBook();
    b.categories = cats;
    b.budgets[0].limits = { food: 14000, 'food/tea': 800 };
    b.entries = [entry('2026-12-02', 200, { categoryId: 'food/meal' }), entry('2026-12-03', 600, { categoryId: 'food/tea' }), entry('2026-12-04', 200, { categoryId: 'food' }), entry('2026-12-05', 999, { categoryId: 'move' }), entry('2026-12-06', 500, { categoryId: 'trip/eat' })];
    return b;
  };
  it('counts small ones into the big target, and a cap on its own', () => {
    expect(categoryUse(book(), TODAY).map((c) => [c.categoryId, c.spent])).toEqual([['food', 1000], ['food/tea', 600]]);
  });
  it('shows what a big one went to', () => {
    expect(shares(book(), '2026-12', true).find((x) => x.id === 'food')?.small).toEqual([
      { categoryId: 'food/tea', spent: 600, count: 1 }, { categoryId: 'food/meal', spent: 200, count: 1 }, { categoryId: 'food', spent: 200, count: 1 }]);
  });
  it('keeps travel out of daily spending', () => expect(summarize(book(), TODAY).spent).toBe(1999));
});
