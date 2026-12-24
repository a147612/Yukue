import type { DriveStatus } from '../server/backup.ts';
import { askServer } from './server.ts';

// The app's side of the Google Drive backup. The work is done by the server,
// so it also happens on days when the app is not opened.
export type { DriveStatus };

const ask = (method: 'GET' | 'POST', path: string, body?: object) => askServer(method, `backup/${path}`, '備份的伺服器還沒放上去', body);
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
