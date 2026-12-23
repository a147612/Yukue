import type { DriveStatus } from '../server/backup.ts';
import { cloud } from './sync.ts';

// The app's side of the Google Drive backup. The work is done by the server,
// so it also happens on days when the app is not opened.
export type { DriveStatus };

async function ask(method: 'GET' | 'POST', path: string, body?: object): Promise<Response> {
  const { data } = await cloud().auth.getSession();
  let r: Response;
  try {
    r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/yukue/backup/${path}`, {
      method, headers: { Authorization: `Bearer ${data.session?.access_token}`, ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }),
    });
  } catch { throw new Error('連不上網路，等一下再試'); }
  if (r.ok) return r;
  const said = ((await r.json().catch(() => null)) as { error?: string } | null)?.error;
  throw new Error(said ?? (r.status === 404 ? '備份的伺服器還沒放上去' : '伺服器沒有回應，等一下再試'));
}
const status = async (method: 'GET' | 'POST', path: string) => (await ask(method, path)).json() as Promise<DriveStatus>;

export const driveStatus = () => status('GET', 'status');
export const backUpNow = () => status('POST', 'run');
export const disconnect = () => status('POST', 'disconnect');
export const backupText = async (id: string): Promise<string> => (await ask('GET', `file/${encodeURIComponent(id)}`)).text();
/** Leaves for Google's sign-in, which comes back to this page. */
export async function connect(): Promise<void> {
  const { url } = (await (await ask('POST', 'connect', { back: `${location.origin}${location.pathname}#/settings/drive` })).json()) as { url: string };
  location.assign(url);
}
