// Google's sign-in and the few Drive calls that the backup needs, over fetch.
//
// drive.file is the only thing asked for: ゆくえ sees nothing in the Drive but
// the folder and files it made itself.

export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FIELDS = 'id,name,createdTime,trashed,appProperties';

export interface GoogleApp { clientId: string; clientSecret: string; redirectUri: string }
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export interface DriveFile { id: string; name: string; createdTime?: string; trashed?: boolean; appProperties?: Record<string, string> }

/** Google no longer accepts the saved connection. */
export class Reconnect extends Error { constructor(m = 'Google 的連線失效了，要重新連接') { super(m); } }

export function signInUrl(app: GoogleApp, state: string, email: string | null): string {
  // Always asking for consent is what makes Google hand out a lasting token each time.
  const p = new URLSearchParams({ client_id: app.clientId, redirect_uri: app.redirectUri, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state, ...(email && { login_hint: email }) });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

interface Tokens { access_token?: string; refresh_token?: string; scope?: string; error?: string; error_description?: string }
async function tokens(f: Fetch, app: GoogleApp, more: Record<string, string>): Promise<Tokens> {
  const r = await f('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, ...more }).toString() });
  const j = (await r.json().catch(() => ({}))) as Tokens;
  if (j.error === 'invalid_grant') throw new Reconnect();
  if (j.error === 'invalid_client' || j.error === 'unauthorized_client') throw new Error('Google 用戶端的 ID 或密鑰不對');
  if (!r.ok || j.error || !j.access_token) throw new Error(`Google 登入沒有成功：${j.error_description ?? j.error ?? r.status}`);
  return j;
}
/** What Google sent back, exchanged for a lasting token and one for right now. */
export async function firstTokens(f: Fetch, app: GoogleApp, code: string): Promise<{ refresh: string; access: string }> {
  const j = await tokens(f, app, { code, redirect_uri: app.redirectUri, grant_type: 'authorization_code' });
  if (!(j.scope ?? '').split(' ').includes(SCOPE)) throw new Error('沒有勾選雲端硬碟的權限，再連接一次並勾起來');
  if (!j.refresh_token) throw new Error('Google 沒有給長期的連線，再連接一次');
  return { refresh: j.refresh_token, access: j.access_token! };
}
export const accessToken = async (f: Fetch, app: GoogleApp, refresh: string): Promise<string> => (await tokens(f, app, { refresh_token: refresh, grant_type: 'refresh_token' })).access_token!;
export async function revoke(f: Fetch, token: string): Promise<void> {
  await f(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
}

const quoted = (s: string) => `'${s.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

export class Drive {
  constructor(private f: Fetch, private token: string, private wait = 700) {}

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    for (let i = 0; ; i++) {
      const r = await this.f(url, { ...init, headers: { Authorization: `Bearer ${this.token}`, ...(init.headers as Record<string, string>) } });
      if (r.ok || r.status === 404) return r;
      const text = await r.text();
      if (r.status === 401) throw new Reconnect();
      if (/storageQuotaExceeded/.test(text)) throw new Error('Google 雲端硬碟滿了');
      if (/accessNotConfigured|SERVICE_DISABLED/.test(text)) throw new Error('Google Cloud 的專案還沒啟用 Google Drive API');
      if (i >= 2 || !(r.status === 429 || r.status >= 500 || /rateLimit/i.test(text))) throw new Error(`Google 雲端硬碟回應 ${r.status}`);
      await new Promise((done) => setTimeout(done, this.wait * 2 ** i));
    }
  }

  async email(): Promise<string | null> {
    const r = await this.call('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
    return ((await r.json()) as { user?: { emailAddress?: string } }).user?.emailAddress ?? null;
  }
  /** Null when it is gone or in the bin. */
  async get(id: string): Promise<DriveFile | null> {
    const r = await this.call(`${API}/${encodeURIComponent(id)}?fields=${FIELDS}`);
    if (r.status === 404) return null;
    const file = (await r.json()) as DriveFile;
    return file.trashed ? null : file;
  }
  /** Files that ゆくえ marked as `what`, oldest first. */
  async find(what: string, parent?: string): Promise<DriveFile[]> {
    const q = [`appProperties has { key='yukue' and value=${quoted(what)} }`, 'trashed = false', ...(parent ? [`${quoted(parent)} in parents`] : [])].join(' and ');
    const out: DriveFile[] = [];
    let page = '';
    do {
      const r = await this.call(`${API}?${new URLSearchParams({ q, fields: `nextPageToken,files(${FIELDS})`, pageSize: '1000', ...(page && { pageToken: page }) })}`);
      const j = (await r.json()) as { files?: DriveFile[]; nextPageToken?: string };
      out.push(...(j.files ?? []));
      page = j.nextPageToken ?? '';
    } while (page);
    return out.sort((a, b) => (a.createdTime ?? '').localeCompare(b.createdTime ?? ''));
  }
  async folder(name: string, what: string): Promise<string> {
    const r = await this.call(`${API}?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', appProperties: { yukue: what } }) });
    return ((await r.json()) as { id: string }).id;
  }
  async add(parent: string, name: string, type: string, props: Record<string, string>, text: string): Promise<string> {
    const line = `yukue${crypto.randomUUID().replaceAll('-', '')}`, about = JSON.stringify({ name, mimeType: type, parents: [parent], appProperties: props });
    const body = `--${line}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${about}\r\n--${line}\r\nContent-Type: ${type}; charset=UTF-8\r\n\r\n${text}\r\n--${line}--\r\n`;
    const r = await this.call(`${UPLOAD}?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${line}` }, body });
    if (r.status === 404) throw new Error('雲端硬碟裡的備份資料夾不見了，再試一次');
    return ((await r.json()) as { id: string }).id;
  }
  /** New contents for a file. False when the file is gone. */
  async write(id: string, type: string, text: string): Promise<boolean> {
    return (await this.call(`${UPLOAD}/${encodeURIComponent(id)}?uploadType=media&fields=id`, { method: 'PATCH', headers: { 'Content-Type': `${type}; charset=UTF-8` }, body: text })).ok;
  }
  async read(id: string): Promise<string> {
    const r = await this.call(`${API}/${encodeURIComponent(id)}?alt=media`);
    if (r.status === 404) throw new Error('雲端硬碟裡找不到這份備份，可能被刪掉了');
    return r.text();
  }
  /** Into the bin, where Google keeps it for another 30 days. */
  async bin(id: string): Promise<void> {
    await this.call(`${API}/${encodeURIComponent(id)}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' });
  }
}

// Google's lasting token is stored encrypted, with a key made from the client
// secret. That secret is only in the function's settings, so a copy of the
// database alone opens nobody's Drive.
async function lockKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`yukue-drive:${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(text: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)), out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lockKey(secret), new TextEncoder().encode(text)));
  return `v1.${btoa(String.fromCharCode(...iv, ...out))}`;
}
/** Null when it cannot be opened, because the client secret was changed: connect again. */
export async function unseal(sealed: string, secret: string): Promise<string | null> {
  try {
    const all = Uint8Array.from(atob(sealed.slice(3)), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await lockKey(secret), all.slice(12)));
  } catch { return null; }
}
