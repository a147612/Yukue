import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readBackup } from '../core/backup.ts';
import { entry } from '../core/fixtures.ts';
import { emptyBook } from '../core/rows.ts';
import type { Book } from '../core/types.ts';
import { backup, blankState, fileNameAt, isDue, thin, type BackupEnv, type DriveState, type DriveStatus, type DriveStore } from './backup.ts';
import { seal, unseal } from './drive.ts';
import { FakeGoogle } from './fakeGoogle.ts';

class States implements DriveStore {
  map = new Map<string, DriveState>();
  get = async (uid: string) => structuredClone(this.map.get(uid) ?? null);
  bySignIn = async (hash: string) => structuredClone([...this.map.values()].find((s) => s.signIn?.hash === hash) ?? null);
  save = async (uid: string, c: Partial<DriveState>) => { this.map.set(uid, { ...(this.map.get(uid) ?? blankState(uid)), ...structuredClone(c) }); };
  connected = async () => [...this.map.values()].filter((s) => s.refresh).map((s) => s.uid);
  lock = async (uid: string, until: number, now: number) => { const s = this.map.get(uid); if (!s || (s.runningUntil ?? 0) > now) return false; s.runningUntil = until; return true; };
  unlock = async (uid: string) => { this.map.get(uid)!.runningUntil = null; };
}

const T0 = Date.parse('2026-12-23T03:30:00+08:00'), HOUR = 3_600_000, DAY = 24 * HOUR;
let google: FakeGoogle, states: States, book: Book, now: number, env: BackupEnv;
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  google = new FakeGoogle(); states = new States(); now = T0;
  book = { ...emptyBook(), entries: [entry('2026-12-22', 65, { id: 'a', note: '綠茶' }), entry('2026-12-21', 90, { id: 'b', deleted: true })] };
  env = { google: { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://x.example/oauth' }, fetch: (u, i) => google.fetch(u, i), states, book: async () => book, userFor: async (jwt) => (jwt === 'mine' ? 'u' : null), now: () => now };
});
const call = (method: string, path: string, body?: object, jwt = 'mine') => {
  const u = new URL(`https://x.example/${path}`);
  return backup(new Request(u, { method, headers: { authorization: `Bearer ${jwt}` }, ...(body && { body: JSON.stringify(body) }) }), u.pathname.split('/').filter(Boolean), env);
};
const status = async (method: string, path: string) => (await call(method, path)).json() as Promise<DriveStatus>;
const BACK = 'https://me.example/app/#/settings/drive';
const signIn = async (answer = 'code=good') => {
  const { url } = await (await call('POST', 'connect', { back: BACK })).json() as { url: string };
  const r = await call('GET', `oauth?${answer}&state=${new URL(url).searchParams.get('state')}`, undefined, '');
  return r.headers.get('location');
};
const names = () => google.list().map((f) => f.name).sort();

describe('connecting', () => {
  it('signs in, comes back, and writes everything and a table', async () => {
    expect(await status('GET', 'status')).toMatchObject({ ready: true, connected: false, kept: [] });
    expect(await signIn()).toBe(`${BACK}?google=ok`);
    expect(await status('GET', 'status')).toMatchObject({ connected: true, email: 'me@example.com', lastRunAt: null });
    const s = await status('POST', 'run');
    expect(s).toMatchObject({ error: null, lastOkAt: T0, kept: [{ at: T0, entries: 1 }] });
    expect(names()).toEqual(['ゆくえ 備份', 'ゆくえ 備份 2026-12-23 03.30.json', 'ゆくえ 全部紀錄.csv']);
    expect(readBackup(await (await call('GET', `file/${s.kept[0].id}`)).text())).toEqual(book);
    expect(google.list().find((f) => f.name.endsWith('.csv'))!.text).toContain('綠茶');
  });
  it('comes back empty-handed when the person says no, or forgets the tick', async () => {
    expect(await signIn('error=access_denied')).toBe(`${BACK}?google=no`);
    google.scope = 'openid';
    expect(await signIn()).toBe(`${BACK}?google=no`);
    expect(await status('GET', 'status')).toMatchObject({ connected: false, error: expect.stringContaining('勾') });
  });
  it('accepts each sign-in once, and only for twenty minutes', async () => {
    const { url } = await (await call('POST', 'connect', { back: BACK })).json() as { url: string }, state = new URL(url).searchParams.get('state');
    now += 21 * 60_000;
    expect((await call('GET', `oauth?code=good&state=${state}`)).status).toBe(400);
    expect((await call('GET', 'oauth?code=good&state=made-up')).status).toBe(400);
    expect((await call('POST', 'connect', { back: 'javascript:alert(1)' })).status).toBe(400);
  });
  it('answers nobody who is not signed in', async () => {
    for (const [m, p] of [['GET', 'status'], ['POST', 'run'], ['GET', 'file/x'], ['POST', 'disconnect']]) expect((await call(m, p, undefined, 'other')).status).toBe(401);
  });
  it('says so while the Google client is not set up', async () => {
    env.google = null;
    expect(await status('GET', 'status')).toMatchObject({ ready: false });
    expect((await call('POST', 'connect', { back: BACK })).status).toBe(503);
  });
  it('disconnects, and carries on with the same folder later', async () => {
    await signIn(); await status('POST', 'run');
    expect(await status('POST', 'disconnect')).toMatchObject({ connected: false, kept: [{ entries: 1 }] });
    expect(google.tokens.size).toBe(0);
    book = { ...book, entries: [...book.entries, entry('2026-12-23', 40, { id: 'c' })] };
    now += HOUR; await signIn();
    expect((await status('POST', 'run')).kept).toHaveLength(2);
    expect(names().filter((n) => n === 'ゆくえ 備份')).toHaveLength(1);
  });
});

describe('every day', () => {
  beforeEach(async () => { await signIn(); await status('POST', 'run'); });
  const cron = async () => { await call('POST', 'cron', undefined, ''); return (await states.get('u'))!.about; };

  it('writes nothing new when nothing changed', async () => {
    now += DAY;
    const about = await cron();
    expect(about).toMatchObject({ lastOkAt: now, error: null });
    expect(about.kept).toHaveLength(1);
  });
  it('waits until a day has passed, then writes what changed and updates the table', async () => {
    book = { ...book, entries: [...book.entries, entry('2026-12-23', 40, { id: 'c', note: '公車' })] };
    now += 5 * HOUR;
    expect((await cron()).kept).toHaveLength(1);
    now += 16 * HOUR;
    expect((await cron()).kept).toHaveLength(2);
    expect(google.list().filter((f) => f.name.endsWith('.csv')).map((f) => f.text.includes('公車'))).toEqual([true]);
  });
  it('gets over trouble at Google, and tries again later when it lasts', async () => {
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void) => { f(); return 0; }) as never);
    book = { ...book, entries: [] };
    now += DAY; google.trouble = [500, 429];
    expect(await cron()).toMatchObject({ error: null });
    book = { ...book, entries: [entry('2026-12-24', 1, { id: 'd' })] };
    now += DAY; google.trouble = [500, 500, 500];
    expect(await cron()).toMatchObject({ error: 'Google 雲端硬碟回應 500' });
    now += HOUR;
    expect((await cron()).error).not.toBeNull();
    now += 2 * HOUR;
    expect((await cron()).error).toBeNull();
  });
  it('asks to connect again when Google drops the connection, and stops trying', async () => {
    google.tokens.clear();
    now += DAY;
    expect(await cron()).toMatchObject({ reconnect: true });
    now += DAY;
    const calls = google.calls.length;
    await cron();
    expect(google.calls.length).toBe(calls);
  });
  it('makes a new folder when the old one was thrown away', async () => {
    for (const f of google.files.values()) f.trashed = true;
    now += DAY;
    expect((await cron()).kept).toHaveLength(1);
    expect(names()).toHaveLength(3);
  });
  it('leaves out a backup that was deleted by hand', async () => {
    const first = (await states.get('u'))!.about.kept[0].id;
    google.files.get(first)!.trashed = true;
    now += DAY;
    const { kept } = await cron();
    expect(kept.map((k) => k.id)).not.toContain(first);
    expect(kept).toHaveLength(1);
  });
  it('does not run twice at once', async () => {
    (states.map.get('u')!).runningUntil = now + DAY + 1000;
    book = { ...book, entries: [] };
    now += DAY;
    expect((await cron()).kept).toHaveLength(1);
  });
});

describe('how long backups are kept', () => {
  const kept = (...days: number[]) => days.map((d) => ({ id: String(d), at: T0 - d * DAY, entries: 1 }));
  it('keeps all of three days, one a day for a month, then one a month', () => {
    const { keep, drop } = thin([...kept(0, 0.1, 1, 2, 5, 5.1, 20, 40, 41, 42, 80, 400)], T0);
    expect(keep.map((k) => +k.id)).toEqual([0, 0.1, 1, 2, 5, 20, 40, 80, 400]);
    expect(drop.map((k) => +k.id)).toEqual([5.1, 41, 42]);
  });
  it('never drops the newest', () => expect(thin(kept(500), T0).keep).toHaveLength(1));
  it('settles: running it again drops nothing more', () => {
    const once = thin(kept(...Array.from({ length: 400 }, (_, i) => i)), T0).keep;
    expect(thin(once, T0).drop).toEqual([]);
    expect(once.length).toBeLessThan(50);
  });
});

it('names files by the clock in Taiwan', () => expect(fileNameAt(T0)).toBe('ゆくえ 備份 2026-12-23 03.30.json'));
it('is not due while disconnected', () => expect(isDue(blankState('u'), T0)).toBe(false));
it('seals the token so that only the client secret opens it', async () => {
  const s = await seal('lasting', 'secret');
  expect(s).not.toContain('lasting');
  expect(await unseal(s, 'secret')).toBe('lasting');
  expect(await unseal(s, 'other')).toBeNull();
});
