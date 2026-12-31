import { beforeEach, describe, expect, it } from 'vitest';
import { starterCategories } from '../core/categories.ts';
import { entry, item } from '../core/fixtures.ts';
import { toRow, type Change } from '../core/rows.ts';
import type { Entry, Payment } from '../core/types.ts';
import { clockAt, handle, hashOf, type Env } from './server.ts';
import { Desk, MemoryStore } from './store.ts';

const CLAUDE = `yk_${'c'.repeat(40)}`, PHONE = `yk_${'p'.repeat(40)}`;
const pay = (id: string, name: string, type: string, sortOrder: number) => ({ id, name, type, sortOrder, createdAt: 1, updatedAt: 1 }) as Payment;

let store: MemoryStore, env: Env;
beforeEach(async () => {
  store = new MemoryStore();
  const seed: Change[] = [
    ...starterCategories(1).map((rec) => ({ kind: 'category', rec }) as Change),
    ...[pay('cash', '現金', 'cash', 0), pay('card', '星海卡', 'card', 1), /* from before version 0.2 */ pay('linepay', 'LINE Pay', 'wallet', 2)].map((rec) => ({ kind: 'payment', rec }) as Change),
    ...[
      entry('2026-12-01', 60000, { id: 'pay', kind: 'income', categoryId: 'salary', note: '薪資' }),
      entry('2026-12-20', 110, { id: 'a', time: '12:10', categoryId: 'food/meal', note: '雞肉飯', paymentId: 'cash' }),
      entry('2026-12-21', 110, { id: 'b', time: '12:20', categoryId: 'food/meal', note: '雞肉飯', paymentId: 'cash' }),
      entry('2026-12-22', 65, { id: 'c', time: '15:00', categoryId: 'food', note: '小巷子' }),
    ].map((rec) => ({ kind: 'entry', rec }) as Change),
    { kind: 'recurring', rec: item({ id: 'rent', name: '房租', amount: 20000, categoryId: 'home/rent', rule: { every: 'month', interval: 1, day: 5 } }) },
  ];
  await store.put(seed.map((c) => toRow('u', c.kind, c.rec)));
  const links = new Map([[await hashOf(CLAUDE), { uid: 'u', scope: 'claude' as const }], [await hashOf(PHONE), { uid: 'u', scope: 'phone' as const }]]);
  env = { who: async (h) => links.get(h) ?? null, phoneLinks: async () => ({ l1: PHONE }), keep: async (uid, h) => uid === 'u' && links.get(h)?.scope === 'phone', store: () => store, backup: { userFor: async (jwt: string) => (jwt === 'signed-in' ? 'u' : null) } as Env['backup'] };
});

const call = async (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  handle(new Request(`https://x.example/functions/v1/yukue/${path}`, body === undefined ? { headers } : { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }), env);
const rpc = async (method: string, params?: object) => (await call(`mcp/${CLAUDE}`, { jsonrpc: '2.0', id: 1, method, params })).json() as Promise<{ result: any; error?: { code: number } }>;
const tool = async (name: string, args: object = {}) => { const { result } = await rpc('tools/call', { name, arguments: args }); return { text: result.content[0].text as string, bad: result.isError as boolean }; };
const get = (id: string) => { const r = store.map.get(`entry ${id}`); return r && ({ id, ...r.data, deleted: r.deleted } as Entry); };
const entries = () => [...store.map.values()].filter((r) => r.kind === 'entry' && !r.deleted);

describe('links', () => {
  it('lets each link do only its own thing', async () => {
    expect((await call('mcp/yk_wrong', {})).status).toBe(401);
    expect((await call(`mcp/yk_${'x'.repeat(40)}`, {})).status).toBe(401);
    expect((await call(`mcp/${PHONE}`, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(401);
    expect((await call(`today/${CLAUDE}`)).status).toBe(401);
    expect((await call(`today/${PHONE}`)).status).toBe(200);
    expect((await call('today', undefined, { authorization: `Bearer ${PHONE}` })).status).toBe(200);
    expect(await (await call('')).text()).toContain('ゆくえ');
  });
  it('answers bad input without breaking', async () => {
    expect((await call(`mcp/${CLAUDE}`, '{')).status).toBe(400);
    expect((await call(`quick/${PHONE}`, 'x')).status).toBe(400);
    expect((await call(`mcp/${CLAUDE}`)).status).toBe(405);
  });
  it('keeps to the day in Taiwan', () => expect(clockAt(Date.parse('2026-12-23T16:05:00Z'))).toEqual({ day: '2026-12-24', time: '00:05' }));
});

describe('phone links shown again', () => {
  const me = { authorization: 'Bearer signed-in' };
  it('are only for the person who signed in', async () => {
    expect((await call('links')).status).toBe(401);
    expect((await call('links', undefined, { authorization: 'Bearer someone' })).status).toBe(401);
    // Having a link is not being signed in.
    expect((await call('links', undefined, { authorization: `Bearer ${PHONE}` })).status).toBe(401);
    expect((await call('links', undefined, { authorization: `Bearer ${CLAUDE}` })).status).toBe(401);
    expect(await (await call('links', undefined, me)).json()).toEqual({ l1: PHONE });
  });
  it('are kept when made, unless they are not a phone link of theirs', async () => {
    expect((await call('links', { token: PHONE })).status).toBe(401);
    expect((await call('links', { token: PHONE }, me)).status).toBe(204);
    for (const body of [{ token: CLAUDE }, { token: `yk_${'x'.repeat(40)}` }, { token: 1 }, {}, 'x']) expect((await call('links', body, me)).status).toBe(404);
  });
});

describe('MCP', () => {
  it('adds 國外交易手續費 once, and finds it in a sum that holds it', async () => {
    const added = await tool('add_entries', { entries: [{ name: '海邊書店', amount: 2990, payment: '星海卡', foreign_fee: true }] });
    expect(added.text).toContain('3,034 海邊書店');
    expect(added.text).toContain('含國外手續費 44');
    const id = /id (\S+)/.exec(added.text)![1], now = () => { const { amount, fee } = get(id)!; return [amount, fee]; };
    const change = (x: object) => tool('update_entries', { changes: [{ id, ...x }] });
    await change({ foreign_fee: true });
    expect(now()).toEqual([3034, 44]);
    await change({ name: '海邊的書店' });
    expect(now()).toEqual([3034, 44]);
    await change({ amount: 1015 });
    expect(now()).toEqual([1015, 15]);
    await change({ foreign_fee: 16 });
    expect(now()).toEqual([1015, 16]);
    await change({ payment: '現金' });
    expect(now()).toEqual([999, undefined]);
    expect((await change({ foreign_fee: true })).bad).toBe(true);
    await change({ payment: '星海卡', foreign_fee: true });
    expect(now()).toEqual([1013, 14]);
    await change({ foreign_fee: null });
    expect(now()).toEqual([999, undefined]);
    // From a client with an old list of tools.
    await change({ foreign_fee: 'true' });
    expect(now()).toEqual([1013, 14]);
    await change({ foreign_fee: 'null' });
    expect(now()).toEqual([999, undefined]);
  });
  it('takes the fee on what a company pays for too', async () => {
    const add = (await tool('save_recurring', { name: '遠方工具', amount: 220, category: 'subs/tool', payment: '星海卡', every: 'month', day: 9, foreign_fee: true })).text, id = /id (\S+)/.exec(add)![1];
    const change = async (x: object) => (await tool('save_recurring', { id, ...x })).text;
    expect(add).toContain('223 (含國外手續費 3)');
    expect(await change({ covered: 2000 })).toContain('253 (含國外手續費 33, 公司補助 2,000 不在金額裡)');
    expect(await change({ day: 10 })).toContain('253 (含國外手續費 33, 公司補助 2,000');
    expect(await change({ amount: 230, foreign_fee: 'true' })).toContain('263 (含國外手續費 33, 公司補助 2,000');
    expect(await change({ covered: 'null' })).toContain('233 (含國外手續費 3)');
    expect((await tool('save_recurring', { id, foreign_fee: null, covered: 2000 })).bad).toBe(true);
  });
  it('keeps what was paid for others apart, with the fee on all of it', async () => {
    const added = await tool('add_entries', { entries: [{ name: '海邊晚餐', amount: 1000, payment: '星海卡', foreign_fee: true, fronted: [{ amount: 1500, person: '小明' }, { amount: 500 }] }] });
    expect(added.text).toContain('1,045 海邊晚餐');
    expect(added.text).toContain('幫別人墊 小明 1,500、沒寫是誰 500，不在金額裡');
    const id = /id (\S+)/.exec(added.text)![1], change = (x: object) => tool('update_entries', { changes: [{ id, ...x }] });
    expect((await tool('overview')).text).toContain('小明 1,500, 沒寫是誰 500');
    expect((await tool('list_entries', { owed: true })).text).toContain('1 entries');
    // A fee set by hand stays when a part comes back, and is worked out again when the sum changes.
    await change({ foreign_fee: 44, amount: 1044 });
    await change({ fronted: [{ amount: 1500, person: '小明', returned_on: '2026-12-23' }, { amount: 500, returned_on: '2026-12-23' }] });
    expect(get(id)).toMatchObject({ amount: 1044, fee: 44, fronted: [{ amount: 1500, person: '小明', returnedOn: '2026-12-23' }, { amount: 500, returnedOn: '2026-12-23' }] });
    expect((await tool('list_entries', { owed: true })).text).toContain('0 entries');
    // From a client with an old list of tools.
    await change({ fronted: '[{"amount": 1000}]' });
    expect(get(id)).toMatchObject({ amount: 1030, fee: 30, fronted: [{ amount: 1000 }] });
    await change({ payment: '現金' });
    expect(get(id)).toMatchObject({ amount: 1000, fronted: [{ amount: 1000 }] });
    await change({ fronted: null });
    expect(get(id)).toMatchObject({ amount: 1000 });
    expect(get(id)).not.toHaveProperty('fronted');
    expect((await change({ fronted: 'x' })).bad).toBe(true);
    expect((await tool('add_entries', { entries: [{ name: '薪水', kind: 'income', amount: 10, fronted: [{ amount: 1 }] }] })).bad).toBe(true);
    await tool('delete_entries', { ids: [id] });
  });
  it('goes by the rate of the card, also for a recurring item', async () => {
    await tool('save_payment', { payment: '星海卡', foreign_fee_rate: 2 });
    expect((await tool('get_setup')).text).toContain('國外手續費 2%');
    const saved = await tool('save_recurring', { name: '遠方月費', amount: 300, category: 'subs/member', payment: '星海卡', every: 'month', day: 9, foreign_fee: true });
    expect(saved.text).toContain('306 (含國外手續費 6)');
    const id = /id (\S+)/.exec(saved.text)![1];
    expect((await tool('save_recurring', { id, day: 10 })).text).toContain('306 (含國外手續費 6)');
    expect((await tool('save_recurring', { id, foreign_fee: null })).text).toContain('300,');
  });
  it('opens, lists its tools, and takes notifications in silence', async () => {
    expect((await rpc('initialize', { protocolVersion: '2025-06-18' })).result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'yukue' } });
    const { tools } = (await rpc('tools/list')).result;
    expect(tools.map((t: { name: string }) => t.name)).toContain('overview');
    for (const t of tools) expect(t).toMatchObject({ inputSchema: { type: 'object' }, annotations: { openWorldHint: false } });
    expect((await call(`mcp/${CLAUDE}`, { jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    expect((await rpc('nope')).error?.code).toBe(-32601);
  });

  it('says how the month stands', async () => {
    const { text } = await tool('overview');
    expect(text).toContain('收入 60,000');
    expect(text).toContain('固定花費 20,000');
    expect(text).toContain('還能花 39,715');
  });

  it('finds, adds, changes and deletes, and takes each step back', async () => {
    expect((await tool('list_entries', { category: '餐飲', from: '2026-12-21' })).text).toContain('2 entries');
    const added = await tool('add_entries', { entries: [{ name: '雞肉飯', amount: 120, payment: '星海卡' }, { name: '聚餐', amount: 900, category: '餐飲/餐廳', payment: 'LINE Pay' }] });
    expect(added.text).toContain('餐飲/飯麵便當, 星海卡');
    expect(added.text).toContain('餐飲/餐廳, 星海卡');
    expect(entries()).toHaveLength(6);

    await tool('update_entries', { changes: [{ id: 'a', amount: 130, category: '火鍋', payment: null }] });
    expect(get('a')).toMatchObject({ amount: 130, categoryId: 'food/hotpot', paymentId: null, note: '雞肉飯', time: '12:10' });
    await tool('delete_entries', { ids: ['b'] });
    expect(get('b')).toMatchObject({ deleted: true });

    expect((await tool('undo_last')).text).toContain('刪了 1 筆');
    expect(get('b')).toMatchObject({ deleted: false, amount: 110 });
    await tool('undo_last');
    expect(get('a')).toMatchObject({ amount: 110, categoryId: 'food/meal', paymentId: 'cash' });
    await tool('undo_last');
    expect(entries()).toHaveLength(4);
    expect((await tool('undo_last')).text).toContain('沒有');
  });

  it('leaves alone what was changed by hand after it', async () => {
    await tool('update_entries', { changes: [{ id: 'a', amount: 130 }, { id: 'b', amount: 130 }] });
    const row = store.map.get('entry a')!;
    await store.put([{ ...row, data: { ...row.data, amount: 140 }, updated_at: row.updated_at + 5000 }]);
    expect((await tool('undo_last')).text).toContain('1 項後來又改過');
    expect([get('a')!.amount, get('b')!.amount]).toEqual([140, 110]);
  });

  it('writes nothing when any part of a request is wrong', async () => {
    const before = entries().length;
    for (const [name, args] of [
      ['add_entries', { entries: [{ name: '好的', amount: 1 }, { name: '壞的', amount: -5 }] }], ['add_entries', { entries: [{ name: '壞的', amount: 5, date: '2026-02-30' }] }],
      ['update_entries', { changes: [{ id: 'nobody', amount: 5 }] }], ['add_entries', { entries: [{ name: 'x', amount: 5, category: '沒有這類' }] }], ['add_entries', { entries: [{ name: 'x', amount: 5, payment: '別家卡' }] }],
      ['save_category', { category: '餐飲', delete: true }], ['save_category', { name: '火鍋', parent: '餐飲' }], ['delete_entries', { ids: [] }],
    ] as const) expect((await tool(name, args)).bad, `${name} ${JSON.stringify(args)}`).toBe(true);
    expect(entries()).toHaveLength(before);
    expect([...store.map.values()].some((r) => r.kind === 'change_log')).toBe(false);
  });

  it('sorts every entry of one name, and new ones follow', async () => {
    await tool('sort_name', { name: '小巷子', category: '餐飲/餐廳' });
    expect(get('c')).toMatchObject({ categoryId: 'food/dine' });
    expect((await tool('add_entries', { entries: [{ name: '小巷子', amount: 200 }] })).text).toContain('餐飲/餐廳');
  });

  it('knows a big category from a trip’s small one of the same name', async () => {
    expect((await tool('list_entries', { category: '交通' })).bad).toBe(false);
    expect((await tool('list_entries', { category: '旅遊/交通' })).bad).toBe(false);
  });

  it('sets targets for later months, or for one month only', async () => {
    await tool('set_targets', { targets: { 餐飲: 9000, 娛樂: 2000 }, travel_fund: 3000 });
    await tool('set_targets', { targets: { 餐飲: 12000 }, only_this_month: true });
    const d = await Desk.open(store), at = (m: string) => d.book.budgets.find((b) => b.month === m);
    expect(at('2026-12')).toMatchObject({ limits: { food: 12000, fun: 2000 }, travelFund: 3000 });
    expect(at('2027-01')).toMatchObject({ limits: { food: 9000, fun: 2000 }, travelFund: 3000 });
  });

  it('takes one total as a budget', async () => {
    expect((await tool('set_targets', { total: 45000 })).text).toContain('每月總額 45,000');
    const { text } = await tool('overview');
    expect(text).toContain('每月總額 45,000');
    expect(text).toContain('還能花 24,715');
    await tool('set_targets', { total: null });
    expect((await tool('overview')).text).toContain('還能花 39,715');
  });

  it('adds a recurring bill with its real start, and does not count it twice', async () => {
    await tool('add_entries', { entries: [{ name: '電信費', amount: 750, category: '電信', date: '2026-12-18' }] });
    expect((await tool('save_recurring', { name: '電信費', amount: 750, category: '帳單/電信', every: 'month', day: 18, mode: 'auto', start: '2025-03-18' })).text).toContain('from 2025-03-18');
    expect((await tool('overview')).text).toContain('固定花費 20,750');
    const changed = await tool('save_recurring', { id: 'rent', amount: 21000 });
    expect(changed.text).toContain('房租 21,000, 每 1 個月 5 日, auto');
  });

  it('keeps 存下來 apart from spending and income, and knows what came back', async () => {
    const free = /還能花 [\d,]+\./.exec((await tool('overview')).text)![0];
    const made = await tool('save_recurring', { name: '小樹基金', kind: 'saving', amount: 5000, every: 'month', day: 1, start: '2026-01-01' });
    expect(made.text).toMatch(/^Added 小樹基金 5,000, 每 1 個月 1 日, ask/);
    expect((await tool('get_setup')).text).toContain('小樹基金 5,000, 存下來, 每 1 個月 1 日, ask, 投資');
    const added = await tool('add_entries', { entries: [{ name: '小樹基金', amount: 4731, kind: 'saving' }, { name: '小樹基金', amount: 1000, kind: 'saving', taken_back: true }, { name: '定存', amount: 200, kind: 'saving', category: '存款' }] });
    expect(added.text).toContain('4,731 小樹基金 [投資, 支付方式沒記, 存下來]');
    expect(added.text).toContain('1,000 小樹基金 [投資, 支付方式沒記, 拿回來]');
    await tool('set_targets', { total: 55000 });
    const { text } = await tool('overview');
    expect(text).toContain('存下來 3,931 (put in 4,931, taken back 1,000)');
    expect((await tool('list_entries', { kind: 'saving' })).text).toContain('3 entries, 支出 0, 收入 0, 存下來 3,931');
    expect((await tool('analyse', { kind: 'saving', by: 'name', from: '2026-12-01' })).text).toContain('小樹基金: 3,731 (2, 95%)');
    await tool('set_targets', { total: null });
    expect((await tool('overview')).text).toContain(free);

    const back = entries().map((r) => get(r.id)!).find((e) => e.back)!;
    await tool('update_entries', { changes: [{ id: back.id, amount: 1500 }] });
    expect(get(back.id)).toMatchObject({ amount: 1500, back: true });
    await tool('update_entries', { changes: [{ id: back.id, taken_back: false }] });
    expect(get(back.id)).not.toHaveProperty('back');
    expect((await tool('add_entries', { entries: [{ name: '雞肉飯', amount: 1, taken_back: true }] })).bad).toBe(true);
    expect((await tool('add_entries', { entries: [{ name: '雞肉飯', amount: 1, kind: 'savings' }] })).bad).toBe(true);
  });

  it('moves entries on when their category goes', async () => {
    await tool('save_category', { category: '餐飲/飯麵便當', delete: true });
    expect(get('a')).toMatchObject({ categoryId: 'food' });
    await tool('undo_last');
    expect(get('a')).toMatchObject({ categoryId: 'food/meal' });
  });

  it('adds up by any cut', async () => {
    expect((await tool('analyse', { by: 'name', from: '2026-12-01' })).text).toContain('雞肉飯: 220 (2, 77%)');
    expect((await tool('analyse', { by: 'payment', from: '2026-12-01' })).text).toContain('現金: 220');
    expect((await tool('get_setup')).text).toContain('房租 20,000');
  });
});

describe('the phone', () => {
  const notice = async (b: object) => (await call(`notice/${PHONE}`, b)).json() as Promise<{ saved: boolean; text: string }>;
  const quick = async (text: string) => (await call(`quick/${PHONE}`, { text })).json() as Promise<{ saved: boolean; text: string }>;
  const last = () => entries().map((r) => ({ id: r.id, ...r.data }) as unknown as Entry).at(-1)!;

  it('records a payment told by the bank, to be looked at later', async () => {
    const r = await notice({ app: '星海 Wallet', title: '消費通知', body: '您的信用卡於12/23 12:28在小巷子消費NT$320元' });
    expect(r).toMatchObject({ saved: true });
    expect(r.text).toMatch(/^記下了，小巷子 320 元。今天還能花/);
    expect(last()).toMatchObject({ amount: 320, note: '小巷子', categoryId: 'food', paymentId: 'card', date: '2026-12-23', time: '12:28', source: 'notice', check: true });
  });
  it('counts one payment once when LINE Pay and the bank both tell of it', async () => {
    await notice({ app: '星海 Wallet', body: '您的信用卡於12/23 12:28消費NT$55元' });
    expect(await notice({ app: 'LINE', title: 'LINE Pay', body: '付款完成\n付款給 好喝茶飲\nNT$ 55' })).toMatchObject({ saved: false, text: '補上店名，好喝茶飲 55 元' });
    expect(entries()).toHaveLength(5);
    expect(last()).toMatchObject({ note: '好喝茶飲', paymentId: 'card', categoryId: 'food/tea' });
  });
  describe('one payment told by several messages', () => {
    const bank = { app: '星海 Wallet', title: '星海銀行', body: '信用卡消費60元通知' };
    const line = (shop: string) => ({ app: 'LINE', title: 'LINE 錢包', body: `LINE Pay 付款 NT$ 60\n付款完成。\n商店名稱: ${shop}` });
    const change = async (more: Partial<Entry>) => { const e = last(); await store.put([toRow('u', 'entry', { ...e, ...more, updatedAt: store.map.get(`entry ${e.id}`)!.updated_at + 1 })]); };

    it('takes the shop from whichever has it, in either order', async () => {
      for (const order of [[bank, line('小巷子 車站店')], [line('小巷子 車站店'), bank]]) {
        for (const e of entries().filter((r) => r.id.startsWith('notice'))) store.map.delete(`entry ${e.id}`);
        for (const n of order) await notice(n);
        await notice({ app: 'LINE', title: '星海銀行', body: '您有一則新的消費通知' });
        expect(entries()).toHaveLength(5);
        // The branch is left out, and the category is the one 小巷子 had.
        expect(last()).toMatchObject({ amount: 60, note: '小巷子', categoryId: 'food', paymentId: 'card', check: true });
      }
    });
    it('makes one record of two that come in the same moment', async () => {
      await Promise.all([notice(bank), notice(line('好喝茶飲 車站店'))]);
      expect(entries()).toHaveLength(5);
      expect(last()).toMatchObject({ amount: 60, note: '好喝茶飲', categoryId: 'food/tea' });
      expect((await tool('list_entries', { from: '2026-12-23' })).text).toContain('1 entries');
    });
    it('leaves alone what was filled in by hand', async () => {
      await notice(bank);
      await change({ note: '請同事', categoryId: 'gift/treat', check: undefined });
      await notice(line('好喝茶飲'));
      expect(last()).toMatchObject({ note: '請同事', categoryId: 'gift/treat' });
      expect(entries()).toHaveLength(5);
    });
    it('fills in only the name when the category was picked by hand', async () => {
      await notice(bank);
      await change({ categoryId: 'gift/treat' });
      await notice(line('好喝茶飲'));
      expect(last()).toMatchObject({ note: '好喝茶飲', categoryId: 'gift/treat' });
    });
    it('tells two payments of the same sum apart', async () => {
      await notice(bank);
      await notice(line('好喝茶飲'));
      store.clock += 4 * 60_000;
      await notice(bank);
      await notice(line('小巷子 車站店'));
      expect(entries().filter((r) => r.id.startsWith('notice')).map((r) => r.data.note)).toEqual(['好喝茶飲', '小巷子']);
    });
    it('goes on calling a shop by the name it was given', async () => {
      await notice(line('海星食品有限公司'));
      expect(last()).toMatchObject({ note: '海星食品', categoryId: 'other' });
      await change({ note: '海星便當', categoryId: 'food/meal', check: undefined });
      store.clock += 24 * 3600_000;
      await notice(line('海星食品有限公司'));
      expect(entries()).toHaveLength(6);
      expect(last()).toMatchObject({ note: '海星便當', categoryId: 'food/meal', date: '2026-12-24' });
    });
  });
  describe('with a bill on the card', () => {
    const radio = item({ id: 'radio', name: '海燕電台', amount: 214, fee: 3, categoryId: 'subs/member', paymentId: 'card', createdAt: Date.parse('2026-12-01'), rule: { every: 'month', interval: 1, day: 20 } });
    const planned = entry('2026-12-20', 214, { id: 'rec-radio-2026-12-20', source: 'recurring', note: '海燕電台', categoryId: 'subs/member', bucket: 'fixed', recurringId: 'radio', occurrence: '2026-12-20', updatedAt: 1 });
    const sumOnly = { app: '星海 Wallet', title: '星海銀行', body: '信用卡消費213元通知' };
    const rec = () => store.map.get('recurring radio')!.data as unknown as { rule: object };
    beforeEach(async () => { await store.put([toRow('u', 'recurring', radio), toRow('u', 'entry', planned)]); });

    it('takes a sum without a shop for it, in place of what was written down on its day', async () => {
      const r = await notice(sumOnly);
      expect(r.text).toMatch(/^記下了，海燕電台 216 元（含國外手續費 3）。看起來是固定花費，不是的話在首頁改/);
      expect((await tool('list_entries', { name: '海燕' })).text).toContain('還沒確認, 通知原文「星海銀行 信用卡消費213元通知」');
      expect(last()).toMatchObject({ note: '海燕電台', amount: 216, fee: 3, categoryId: 'subs/member', recurringId: 'radio', occurrence: '2026-12-20', check: true });
      expect(get(planned.id)!.deleted).toBe(true);
      expect((await tool('update_entries', { changes: [{ id: last().id, checked: true }] })).bad).toBeFalsy();
      expect(rec().rule).toEqual({ every: 'month', interval: 1, day: 23 });
      await tool('undo_last');
      expect(rec().rule).toEqual({ every: 'month', interval: 1, day: 20 });
      expect(last()).toMatchObject({ check: true, occurrence: '2026-12-20' });
    });
    it('puts back what was written down when the payment is undone', async () => {
      await notice(sumOnly);
      await tool('undo_last');
      expect(get(planned.id)!.deleted).toBe(false);
      expect(entries()).toHaveLength(5);
    });
    it.each([[0, 1], [1, 0]])('believes the shop when another message names one, in any order', async (...order) => {
      const told = [sumOnly, { app: '錢包', title: '星海銀行 STAR BANK', subtitle: '小巷子, 臺北市信義區', body: '$213.00' }];
      const said = [];
      for (const i of order) said.push((await notice(told[i])).text);
      if (order[0] === 0) expect(said[1]).toBe('補上店名，小巷子 213 元');
      expect(entries()).toHaveLength(6);
      expect(last()).toMatchObject({ note: '小巷子', amount: 213, categoryId: 'food', notice: { shop: '小巷子' } });
      expect([last().fee, last().recurringId, last().bucket]).toEqual([undefined, undefined, undefined]);
      expect(get(planned.id)!.deleted).toBe(false);
    });
    it('gives way when it is named something else through Claude', async () => {
      await notice(sumOnly);
      await tool('update_entries', { changes: [{ id: last().id, name: '便當', category: '餐飲/飯麵便當', checked: true }] });
      expect(get(last().id)).toMatchObject({ note: '便當', amount: 213, categoryId: 'food/meal' });
      expect(get(planned.id)!.deleted).toBe(false);
      expect(rec().rule).toEqual({ every: 'month', interval: 1, day: 20 });
    });
  });
  describe('with a card of another bank', () => {
    beforeEach(async () => { await store.put([toRow('u', 'payment', { id: 'wave', name: '永豐海浪卡', type: 'card', sortOrder: 9, createdAt: 1, updatedAt: 1 })]); });

    it('records each payment to the card of the bank that wrote', async () => {
      await notice({ app: '永豐銀行', title: '消費通知', body: '您於12/23 12:28在小巷子消費NT$320元' });
      expect(last()).toMatchObject({ amount: 320, note: '小巷子', paymentId: 'wave' });
      await notice({ app: '星海 Wallet', body: '您的信用卡於12/23 12:29在小巷子消費NT$320元' });
      expect(last()).toMatchObject({ amount: 320, paymentId: 'card' });
      expect(entries()).toHaveLength(6);
      // One that names no bank is about the first card.
      await notice({ app: 'LINE', title: 'LINE 錢包', body: 'LINE Pay 付款 NT$ 85\n商店名稱: 好喝茶飲' });
      expect(last()).toMatchObject({ amount: 85, paymentId: 'card' });
      await notice({ app: '永豐銀行', body: '信用卡消費85元通知' });
      expect(last()).toMatchObject({ amount: 85, note: '好喝茶飲', paymentId: 'wave' });
      expect(entries()).toHaveLength(7);
    });
    it('tidies the shop of a payment service, and calls it by the name it was given the next time', async () => {
      const tell = (time: string) => notice({ app: '永豐銀行', body: `信用卡交易約NT$340元\n12月23日 ${time} 在PAYPAL *SEAGULLSHOP交易。` });
      await tell('12:20');
      expect(last()).toMatchObject({ amount: 340, note: 'Seagullshop', paymentId: 'wave', time: '12:20', notice: { shop: 'PAYPAL *SEAGULLSHOP' } });
      await store.put([toRow('u', 'entry', { ...last(), note: '海鷗商店', categoryId: 'fun/game', check: undefined, updatedAt: store.map.get(`entry ${last().id}`)!.updated_at + 1 })]);
      await tell('12:29');
      expect(last()).toMatchObject({ note: '海鷗商店', categoryId: 'fun/game', time: '12:29', check: true });
      expect(last().fee).toBeUndefined();
    });
    it('adds the fee for what is sold from abroad', async () => {
      await notice({ app: '永豐銀行', body: '信用卡交易約NT$400元\n12月23日 12:20 在STEAMGAMES.COM交易。' });
      expect(last()).toMatchObject({ amount: 406, fee: 6, note: 'Steam', categoryId: 'fun/game', paymentId: 'wave' });
    });
    it('takes UBER for a delivery, and says that a ride is one tap away', async () => {
      await store.put([toRow('u', 'entry', entry('2026-12-01', 250, { id: 'ride', note: 'Uber', categoryId: 'move/taxi', updatedAt: 1 }))]);
      const r = await notice({ app: '永豐銀行', title: '消費通知', body: '您於12/23 12:28在UBER消費NT$250元' });
      expect(r.text).toMatch(/^記下了，Uber Eats 250 元。如果是叫車，在首頁點一下。/);
      expect(last()).toMatchObject({ amount: 250, note: 'Uber Eats', categoryId: 'food/meal', paymentId: 'wave', check: true, notice: { shop: 'UBER' } });
      expect((await notice({ app: '永豐銀行', body: '信用卡交易約NT$275元\n12月23日 12:28 在UBER FORMOSA CO.,LTD.交易。' })).text).toMatch(/^記下了，Uber Eats 275 元。如果是叫車/);
      expect(last()).toMatchObject({ amount: 275, note: 'Uber Eats', categoryId: 'food/meal', time: '12:28' });
      await notice({ app: '永豐銀行', title: '消費通知', body: '您於12/23 12:29在UBER *EATS消費NT$180元' });
      expect(last()).toMatchObject({ amount: 180, note: 'Uber Eats', categoryId: 'food/meal' });
    });
  });
  it.each([[0, 1], [1, 0]])('makes one record of an Apple Pay payment told by the bank and by 錢包, in any order', async (...order) => {
    const told = [{ app: '星海 Wallet', title: '星海銀行', body: '信用卡消費112元通知' }, { app: '錢包', title: '星海銀行 STAR BANK', subtitle: '7-Eleven, 臺北市信義區', body: '$112.00' }];
    for (const i of order) await notice(told[i]);
    // Once more, with the bank's name for the app, as a shortcut may have it.
    await notice({ ...told[1], app: '星海 Wallet' });
    await notice({ app: 'LINE', title: '星海銀行', body: '您有一則新的消費通知' });
    expect(entries()).toHaveLength(5);
    expect(last()).toMatchObject({ amount: 112, note: '7-11', categoryId: 'food/store', paymentId: 'card', date: '2026-12-23', time: '12:30', check: true, notice: { shop: '7-Eleven' } });
  });
  it('reads an Apple Pay payment told by 錢包, with the shop as its title', async () => {
    await notice({ app: '星海 Wallet', title: '星海銀行', body: '信用卡消費320元通知' });
    await notice({ app: '錢包', title: '小巷子', body: 'NT$320.00' });
    expect(entries()).toHaveLength(5);
    expect(last()).toMatchObject({ amount: 320, note: '小巷子', categoryId: 'food' });
    await notice({ app: 'Wallet', title: '7-ELEVEN', body: 'NT$45' });
    expect(last()).toMatchObject({ amount: 45, note: '7-11', date: '2026-12-23' });
    await notice({ app: '錢包', title: '星海銀行 STAR BANK', subtitle: '(7-11_車站門市), 臺北市信義區', body: '$61.00' });
    expect(last()).toMatchObject({ amount: 61, note: '7-11', categoryId: 'food/store' });
    await notice({ app: 'LINE', title: 'LINE 錢包', body: '付款金額: NT$ 72\n商店名稱: \u2068(7-11_車站門市)\u2069' });
    expect(last()).toMatchObject({ amount: 72, note: '7-11', categoryId: 'food/store' });
  });
  it('keeps what it could not read, and ignores the rest', async () => {
    expect(await notice({ app: '星海 Wallet', body: '刷卡消費滿NT$3,000送100元' })).toMatchObject({ saved: false });
    expect(await notice({ app: '星海 Wallet', body: '登入成功' })).toMatchObject({ saved: false });
    expect(entries()).toHaveLength(4);
    expect((await tool('list_unread_notices')).text.split('\n')).toHaveLength(1);
  });
  it('records a line spoken to a Shortcut', async () => {
    expect((await quick('蜂蜜綠茶 65 現金')).text).toMatch(/^記下了，蜂蜜綠茶 65 元，手搖飲。今天還能花/);
    expect(last()).toMatchObject({ amount: 65, categoryId: 'food/tea', paymentId: 'cash', time: '12:30' });
    expect((await quick('雞肉飯')).text).toContain('雞肉飯 110 元');
    expect(await quick('沒聽過的東西')).toMatchObject({ saved: false });
    expect(await quick('')).toMatchObject({ saved: false });
  });
  it('gives the widget its numbers', async () => {
    const t = await (await call(`today/${PHONE}`)).json();
    expect(t).toMatchObject({ title: '這個月還能花', amount: 39715, over: false });
    expect(t.now).toMatch(/^今天還能花 /);
    expect(t.quick).toContainEqual({ name: '雞肉飯', amount: 110 });
    expect(t.quick.map((q: { name: string }) => q.name)).not.toContain('房租');
    expect(t).toMatchObject({ month: 12, day: 23, weekday: 3, planned: true, left: 39715, daysLeft: 9, spent: 285, waiting: 0 });
    expect(t.days).toHaveLength(23);
    expect([t.days[19], t.days[21], t.days[22]]).toEqual([110, 65, 0]);
  });
  it('does all of it at one address', async () => {
    expect(await (await call(`phone/${PHONE}`)).json()).toMatchObject({ title: '這個月還能花' });
    expect(await (await call(`phone/${PHONE}`, { text: '雞肉飯 120' })).json()).toMatchObject({ saved: true });
    expect(last()).toMatchObject({ amount: 120, source: 'manual' });
    expect(await (await call(`phone/${PHONE}`, { app: '星海 Wallet', title: '消費通知', body: '您的信用卡於12/23 12:28在小巷子消費NT$320元' })).json()).toMatchObject({ saved: true });
    expect(last()).toMatchObject({ amount: 320, source: 'notice' });
    expect((await call(`phone/${CLAUDE}`)).status).toBe(401);
  });
  it('says 超支 everywhere once the month is over, and nothing about today', async () => {
    await tool('set_targets', { total: 20000 });
    const t = await (await call(`today/${PHONE}`)).json();
    expect(t).toMatchObject({ title: '這個月超支', amount: 285, now: '', left: -285, over: true });
    expect((await quick('蜂蜜綠茶 65 現金')).text).toBe('記下了，蜂蜜綠茶 65 元，手搖飲。這個月超支 350');
    const { text } = await tool('overview');
    expect(text).toContain('超支 350');
    expect(text).not.toContain('還能花');
  });
});

describe('a payment abroad told by a notification', () => {
  const notice = async (body: string) => (await call(`notice/${PHONE}`, { app: '星海銀行', title: '消費通知', body })).json() as Promise<{ text: string }>;
  const last = () => entries().map((r) => r.data as unknown as Entry).find((e) => e.notice)!;
  it('has the fee added, and says so', async () => {
    expect((await notice('海外消費 JPY 14,000 約 NT$2,990 於「海邊書店」交易成功')).text).toContain('3,034 元（含國外手續費 44）');
    expect(last()).toMatchObject({ amount: 3034, fee: 44, check: true });
  });
  it('leaves one at home as it is', async () => {
    await notice('消費 NT$2,990 於「巷口書店」交易成功');
    expect(last().amount).toBe(2990);
    expect(last()).not.toHaveProperty('fee');
  });
});
