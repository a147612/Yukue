import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashOf } from './server.ts';
import { supabaseEnv } from './supabaseStore.ts';

// The links table as PostgREST answers for it, as far as the server asks.
type Row = Record<string, string | null>;
const PHONE = `yk_${'p'.repeat(40)}`, CLAUDE = `yk_${'c'.repeat(40)}`;
let rows: Row[], writes: number;
beforeEach(async () => {
  writes = 0;
  rows = [
    { id: 'l1', user_id: 'u', scope: 'phone', token_hash: await hashOf(PHONE), last_used_at: null, sealed: null },
    { id: 'l2', user_id: 'u', scope: 'claude', token_hash: await hashOf(CLAUDE), last_used_at: null, sealed: null },
  ];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    expect(url.pathname).toBe('/rest/v1/links');
    const found = rows.filter((r) => [...url.searchParams].every(([k, v]) => k === 'select' || (v === 'not.is.null' ? r[k] !== null : r[k] === v.replace(/^eq\./, ''))));
    if (init?.method === 'PATCH') { writes++; found.forEach((r) => Object.assign(r, JSON.parse(String(init.body)))); }
    return new Response(JSON.stringify(found), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
});
afterEach(() => vi.unstubAllGlobals());
const server = (key = 'key') => supabaseEnv('https://x.example', key, null);

describe('links in the database', () => {
  it('shows a phone link made earlier once it was used again', async () => {
    const env = server();
    expect(await env.phoneLinks('u')).toEqual({});
    rows[0].last_used_at = new Date().toISOString();
    expect(await env.who(await hashOf(PHONE), PHONE)).toEqual({ uid: 'u', scope: 'phone' });
    expect(await env.phoneLinks('u')).toEqual({ l1: PHONE });
    expect(await env.phoneLinks('someone')).toEqual({});
    // And writes nothing the next time.
    expect(await env.who(await hashOf(PHONE), PHONE)).toEqual({ uid: 'u', scope: 'phone' });
    expect(writes).toBe(1);
  });
  it('keeps no address that can be read from the database, and none at all for Claude', async () => {
    const env = server();
    await env.who(await hashOf(PHONE), PHONE);
    await env.who(await hashOf(CLAUDE), CLAUDE);
    expect(rows[0].sealed).toMatch(/^v1\./);
    expect(JSON.stringify(rows)).not.toContain(PHONE.slice(3, 13));
    expect(rows[1].sealed).toBeNull();
    expect(rows[1].last_used_at).not.toBeNull();
  });
  it('still works, and is kept anew, after the project got another key', async () => {
    await server().who(await hashOf(PHONE), PHONE);
    const env = server('new key');
    expect(await env.phoneLinks('u')).toEqual({});
    expect(await env.who(await hashOf(PHONE), PHONE)).toEqual({ uid: 'u', scope: 'phone' });
    expect(await env.phoneLinks('u')).toEqual({ l1: PHONE });
  });
  it('keeps one just made without counting that as use', async () => {
    const env = server();
    expect(await env.keep('u', await hashOf(PHONE), PHONE)).toBe(true);
    expect(rows[0].last_used_at).toBeNull();
    expect(await env.phoneLinks('u')).toEqual({ l1: PHONE });
    expect(await env.keep('someone', await hashOf(PHONE), PHONE)).toBe(false);
    expect(await env.keep('u', await hashOf(CLAUDE), CLAUDE)).toBe(false);
  });
});
