import type { SupabaseClient, User } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { changesFrom, KINDS, toRow, type ServerRow } from '../core/rows.ts';
import { getMeta, setMeta, table } from './db.ts';
import { onLocalChange, receive } from './store.ts';

// Every device holds the whole book and works without a network. Signed in, a
// pass first takes in what changed on the server since the last one, then sends
// what changed here. The newest edit of a record wins, on both sides.

const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export interface SyncStatus {
  /** off: this copy of the app has no server set up. */
  state: 'off' | 'signedOut' | 'idle' | 'syncing' | 'offline' | 'error';
  email: string | null;
  lastAt: number | null;
  error: string | null;
}
let status: SyncStatus = { state: url && key ? 'signedOut' : 'off', email: null, lastAt: null, error: null };
const subs = new Set<() => void>();
const set = (more: Partial<SyncStatus>) => { status = { ...status, ...more }; subs.forEach((f) => f()); };
export const useSync = (): SyncStatus => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => status);

let client: SupabaseClient | null = null, user: User | null = null;
/** The signed-in connection, for what is not a record. */
export const cloud = (): SupabaseClient => { if (!client || !user) throw new Error('還沒登入'); return client; };
let running = false, again = false, timer = 0;
const PAGE = 500;

/** Reads a little further back than last time: a write that started earlier may have landed later. Reading twice does no harm. */
const since = (cursor: string) => new Date(Date.parse(cursor) - 10_000).toISOString();

async function pull() {
  let saved = await getMeta<string>('cursor'), from = saved ? since(saved) : '1970-01-01T00:00:00Z';
  for (;;) {
    const { data, error } = await client!.from('records').select('kind,id,data,updated_at,deleted,server_updated_at').gt('server_updated_at', from).order('server_updated_at').limit(PAGE);
    if (error) throw error;
    const rows = data as ServerRow[];
    await receive(changesFrom(rows));
    if (rows.length) await setMeta('cursor', from = saved = rows.at(-1)!.server_updated_at!);
    if (rows.length < PAGE) return;
  }
}

async function push() {
  for (const kind of KINDS) {
    const dirty = await table(kind).where('dirty').equals(1).toArray();
    for (let i = 0; i < dirty.length; i += 200) {
      const chunk = dirty.slice(i, i + 200);
      const { error } = await client!.from('records').upsert(chunk.map((r) => toRow(user!.id, kind, r)), { onConflict: 'user_id,kind,id' });
      if (error) throw error;
      // Still dirty if it was changed while it was on its way.
      const sent = new Map(chunk.map((r) => [r.id, r.updatedAt]));
      await table(kind).where('id').anyOf([...sent.keys()]).modify((r) => { if (r.updatedAt === sent.get(r.id)) r.dirty = 0; });
    }
  }
}

/** How many records changed here are not on the server yet. */
export const unsent = async (): Promise<number> => (await Promise.all(KINDS.map((k) => table(k).where('dirty').equals(1).count()))).reduce((a, b) => a + b, 0);

export async function syncNow(): Promise<void> {
  if (!client || !user) return;
  if (running) { again = true; return; }
  if (!navigator.onLine) { set({ state: 'offline' }); return; }
  running = true;
  set({ state: 'syncing', error: null });
  try {
    await pull();
    await push();
    const lastAt = Date.now();
    await setMeta('lastSync', lastAt);
    set({ state: 'idle', lastAt });
  } catch (e) {
    console.error('[sync]', e);
    set({ state: navigator.onLine ? 'error' : 'offline', error: (e as Error)?.message ?? String(e) });
  } finally {
    running = false;
    if (again) { again = false; soon(500); }
  }
}
function soon(ms: number) { clearTimeout(timer); timer = window.setTimeout(() => void syncNow(), ms); }

async function signedIn(u: User) {
  const before = await getMeta<string>('syncUser');
  // Another account: send it everything, and read it from the start.
  if (before !== u.id) {
    await setMeta('cursor', null);
    if (before) for (const k of KINDS) await table(k).toCollection().modify({ dirty: 1 });
    await setMeta('syncUser', u.id);
  }
  user = u;
  set({ state: 'idle', email: u.email ?? null, lastAt: (await getMeta<number>('lastSync')) ?? null });
  void syncNow();
}

export async function startSync(): Promise<void> {
  if (!url || !key) return;
  const { createClient } = await import('@supabase/supabase-js');
  client = createClient(url, key, { auth: { storageKey: 'yukue.auth' } });
  client.auth.onAuthStateChange((_, session) => {
    // Supabase must not be called from inside this callback, so the work starts after it.
    setTimeout(() => {
      if (!session?.user) { user = null; set({ state: 'signedOut', email: null, error: null }); } else if (user?.id !== session.user.id) void signedIn(session.user);
    });
  });
  onLocalChange(() => soon(2000));
  addEventListener('online', () => soon(0));
  addEventListener('offline', () => user && set({ state: 'offline' }));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && soon(0));
  setInterval(() => document.visibilityState === 'visible' && soon(0), 90_000);
}

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await client!.auth.signInWithPassword({ email, password });
  if (error) throw new Error(say(error.message));
}
/** 'confirm' when a letter with a link was sent first. */
export async function signUp(email: string, password: string): Promise<'in' | 'confirm'> {
  const { data, error } = await client!.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) throw new Error(say(error.message));
  return data.session ? 'in' : 'confirm';
}
export const signOut = async (): Promise<void> => { await client!.auth.signOut({ scope: 'local' }); };

function say(m: string): string {
  if (/invalid login/i.test(m)) return '信箱或密碼不對';
  if (/not confirmed/i.test(m)) return '先點信裡的確認連結，再回來登入';
  if (/already registered/i.test(m)) return '這個信箱註冊過了，直接登入就好';
  if (/signups? (is|are)? ?(not allowed|disabled)/i.test(m)) return '這裡已經關閉註冊，請用現有的帳號登入';
  if (/at least/i.test(m)) return '密碼要長一點，至少 6 個字';
  if (/fetch|network/i.test(m)) return '連不上網路，等等再試';
  return m;
}
