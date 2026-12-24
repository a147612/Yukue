import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ServerRow } from '../core/rows.ts';
import { blankState, type About, type DriveState, type DriveStore } from './backup.ts';
import { seal, unseal } from './drive.ts';
import type { Env, Scope } from './server.ts';
import { Desk, type Store } from './store.ts';

// The server's way to the database. It runs inside Supabase with the project's
// own secret key, which Supabase hands to it and nobody types anywhere. That
// key passes Row Level Security, so every query here names the person.

const PAGE = 1000;

class SupabaseStore implements Store {
  constructor(private db: SupabaseClient, private uid: string) {}

  async rows(): Promise<ServerRow[]> {
    const out: ServerRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.db.from('records').select('kind,id,data,updated_at,deleted').eq('user_id', this.uid).order('kind').order('id').range(from, from + PAGE - 1);
      if (error) throw new Error(`read failed: ${error.message}`);
      out.push(...(data as ServerRow[]).map((r) => ({ ...r, updated_at: Number(r.updated_at) })));
      if (data.length < PAGE) return out;
    }
  }
  async put(rows: ServerRow[]): Promise<void> {
    // One statement, so either all of a change is written or none of it.
    const { error } = await this.db.from('records').upsert(rows.map((r) => ({ ...r, user_id: this.uid })), { onConflict: 'user_id,kind,id' });
    if (error) throw new Error(`write failed: ${error.message}`);
  }
  async remove(kind: string, ids: string[]): Promise<void> {
    const { error } = await this.db.from('records').delete().eq('user_id', this.uid).eq('kind', kind).in('id', ids);
    if (error) throw new Error(`delete failed: ${error.message}`);
  }
  now = () => Date.now();
}

interface DriveRow { user_id: string; refresh_token: string | null; about: About | null; running_until: string | null; sign_in_hash: string | null; sign_in: { until: number; back: string } | null }

class SupabaseDriveStore implements DriveStore {
  constructor(private db: SupabaseClient, private secret: string) {}
  private table = () => this.db.from('drive_backup');

  private async state(r: DriveRow | null): Promise<DriveState | null> {
    if (!r) return null;
    const none = blankState(r.user_id), refresh = r.refresh_token && (await unseal(r.refresh_token, this.secret)), about = { ...none.about, ...r.about };
    return {
      ...none, refresh, about: r.refresh_token && !refresh ? { ...about, reconnect: true } : about,
      runningUntil: r.running_until ? Date.parse(r.running_until) : null, signIn: r.sign_in_hash && r.sign_in ? { hash: r.sign_in_hash, ...r.sign_in } : null,
    };
  }
  private async one(column: string, value: string): Promise<DriveState | null> {
    const { data, error } = await this.table().select('user_id,refresh_token,about,running_until,sign_in_hash,sign_in').eq(column, value).maybeSingle();
    if (error) throw new Error(`backup state: ${error.message}`);
    return this.state(data as DriveRow | null);
  }
  get = (uid: string) => this.one('user_id', uid);
  bySignIn = (hash: string) => this.one('sign_in_hash', hash);
  async save(uid: string, c: Partial<Pick<DriveState, 'refresh' | 'about' | 'signIn'>>): Promise<void> {
    const { error } = await this.table().upsert({
      user_id: uid, updated_at: new Date().toISOString(),
      ...(c.refresh !== undefined && { refresh_token: c.refresh && (await seal(c.refresh, this.secret)) }),
      ...(c.about && { about: c.about }),
      ...(c.signIn !== undefined && { sign_in_hash: c.signIn?.hash ?? null, sign_in: c.signIn && { until: c.signIn.until, back: c.signIn.back } }),
    }, { onConflict: 'user_id' });
    if (error) throw new Error(`backup state: ${error.message}`);
  }
  async connected(): Promise<string[]> {
    const { data, error } = await this.table().select('user_id').not('refresh_token', 'is', null);
    if (error) throw new Error(`backup state: ${error.message}`);
    return data.map((r) => r.user_id as string);
  }
  async lock(uid: string, until: number, now: number): Promise<boolean> {
    const { data, error } = await this.table().update({ running_until: new Date(until).toISOString() }).eq('user_id', uid).or(`running_until.is.null,running_until.lt.${new Date(now).toISOString()}`).select('user_id');
    if (error) throw new Error(`backup state: ${error.message}`);
    return data.length > 0;
  }
  async unlock(uid: string): Promise<void> { await this.table().update({ running_until: null }).eq('user_id', uid); }
}

export function supabaseEnv(url: string, secretKey: string, google: { id: string; secret: string } | null): Env {
  const db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } }), lock = `links:${secretKey}`;
  return {
    async who(hash, token) {
      const { data, error } = await db.from('links').select('id,user_id,scope,last_used_at,sealed').eq('token_hash', hash).maybeSingle();
      if (error) throw new Error(`link lookup failed: ${error.message}`);
      if (!data) return null;
      const keep = data.scope === 'phone' && !(data.sealed && (await unseal(data.sealed as string, lock)));
      if (keep || !data.last_used_at || Date.now() - Date.parse(data.last_used_at as string) > 10 * 60_000) {
        await db.from('links').update({ last_used_at: new Date().toISOString(), ...(keep && { sealed: await seal(token, lock) }) }).eq('id', data.id);
      }
      return { uid: data.user_id as string, scope: data.scope as Scope };
    },
    async phoneLinks(uid) {
      const { data, error } = await db.from('links').select('id,sealed').eq('user_id', uid).eq('scope', 'phone').not('sealed', 'is', null);
      if (error) throw new Error(`links: ${error.message}`);
      const all = await Promise.all(data.map(async (l) => [l.id as string, await unseal(l.sealed as string, lock)] as const));
      return Object.fromEntries(all.filter((x): x is readonly [string, string] => !!x[1]));
    },
    async keep(uid, hash, token) {
      const { data, error } = await db.from('links').update({ sealed: await seal(token, lock) }).eq('user_id', uid).eq('scope', 'phone').eq('token_hash', hash).select('id');
      if (error) throw new Error(`links: ${error.message}`);
      return data.length > 0;
    },
    store: (uid) => new SupabaseStore(db, uid),
    backup: {
      google: google && { clientId: google.id, clientSecret: google.secret, redirectUri: `${url}/functions/v1/yukue/backup/oauth` },
      fetch: (u, init) => fetch(u, init),
      states: new SupabaseDriveStore(db, google?.secret ?? ''),
      book: async (uid) => (await Desk.open(new SupabaseStore(db, uid))).book,
      userFor: async (jwt) => (await db.auth.getUser(jwt)).data.user?.id ?? null,
      now: () => Date.now(),
    },
  };
}
