import type { DriveFile, Fetch } from './drive.ts';

/** Google for the tests: its sign-in, and a Drive kept in memory. */
export class FakeGoogle {
  files = new Map<string, DriveFile & { parents: string[]; text: string; mimeType?: string }>();
  email = 'me@example.com';
  /** The lasting tokens it still accepts. */
  tokens = new Set<string>();
  scope = 'https://www.googleapis.com/auth/drive.file';
  /** Answers to give before working again, such as [500, 429]. */
  trouble: number[] = [];
  calls: string[] = [];
  private n = 0;
  list = () => [...this.files.values()].filter((f) => !f.trashed);

  fetch: Fetch = async (url, init = {}) => {
    const u = new URL(url), method = init.method ?? 'GET', send = (x: unknown, status = 200) => new Response(typeof x === 'string' ? x : JSON.stringify(x), { status });
    if (u.hostname === 'oauth2.googleapis.com') {
      if (u.pathname === '/revoke') { this.tokens.delete(u.searchParams.get('token')!); return send({}); }
      const p = new URLSearchParams(String(init.body));
      if (p.get('client_secret') !== 'secret') return send({ error: 'invalid_client' }, 401);
      if (p.get('grant_type') === 'refresh_token') return this.tokens.has(p.get('refresh_token')!) ? send({ access_token: 'now' }) : send({ error: 'invalid_grant' }, 400);
      if (p.get('code') !== 'good') return send({ error: 'invalid_grant' }, 400);
      const refresh = `lasting-${++this.n}`;
      this.tokens.add(refresh);
      return send({ access_token: 'now', refresh_token: refresh, scope: this.scope });
    }
    this.calls.push(`${method} ${u.pathname}`);
    if (new Headers(init.headers).get('authorization') !== 'Bearer now') return send({}, 401);
    const trouble = this.trouble.shift();
    if (trouble) return send({ error: 'x' }, trouble);
    if (u.pathname.endsWith('/about')) return send({ user: { emailAddress: this.email } });
    const id = /\/files\/([^/]+)$/.exec(u.pathname)?.[1], file = id && this.files.get(id);
    if (id) {
      if (!file) return send({}, 404);
      if (method === 'PATCH') { if (u.pathname.startsWith('/upload/')) file.text = String(init.body); else Object.assign(file, JSON.parse(String(init.body))); return send({ id }); }
      return u.searchParams.get('alt') === 'media' ? send(file.text) : send(file);
    }
    if (method === 'POST') {
      const at = `file${++this.n}`, base = { id: at, createdTime: new Date(1.8e12 + this.n * 1000).toISOString(), parents: [] as string[], text: '' };
      if (u.searchParams.get('uploadType') !== 'multipart') { this.files.set(at, { ...base, ...JSON.parse(String(init.body)) }); return send({ id: at }); }
      const line = /boundary=(.+)$/.exec(new Headers(init.headers).get('content-type')!)![1], [, head, body] = String(init.body).split(`--${line}`);
      const inside = (s: string) => s.slice(s.indexOf('\r\n\r\n') + 4, -2), about = JSON.parse(inside(head)) as { parents: string[] };
      if (!about.parents.every((p) => this.files.has(p))) return send({}, 404);
      this.files.set(at, { ...base, name: '', ...about, text: inside(body) });
      return send({ id: at });
    }
    const q = u.searchParams.get('q')!, what = /value='(\w+)'/.exec(q)![1], parent = /'(\w+)' in parents/.exec(q)?.[1];
    return send({ files: this.list().filter((f) => f.appProperties?.yukue === what && (!parent || f.parents.includes(parent))) });
  };
}
