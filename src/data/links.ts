import { askServer } from './server.ts';
import { cloud } from './sync.ts';

// Links for Claude, Shortcuts and the widget. A link ends in a random token.
// The database keeps its SHA-256, and for a phone link also the token itself,
// encrypted: the server opens it for the person who signed in. A link for
// Claude is shown once.

export type Scope = 'claude' | 'phone';
export interface Link { id: string; scope: Scope; name: string; created_at: string; last_used_at: string | null }

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export function newToken(): string {
  let out = '';
  while (out.length < 40) for (const b of crypto.getRandomValues(new Uint8Array(64))) if (b < LETTERS.length * 4 && out.length < 40) out += LETTERS[b % LETTERS.length];
  return `yk_${out}`;
}
async function hashOf(token: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export const serverUrl = (route: 'mcp' | 'phone', token: string): string => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/yukue/${route}/${token}`;

export async function listLinks(): Promise<Link[]> {
  const { data, error } = await cloud().from('links').select('id,scope,name,created_at,last_used_at').order('created_at', { ascending: false });
  if (error) throw error;
  return data as Link[];
}
export async function makeLink(scope: Scope, name: string): Promise<{ id: string; token: string }> {
  const token = newToken(), { data, error } = await cloud().from('links').insert({ scope, name, token_hash: await hashOf(token) }).select('id').single();
  if (error) throw error;
  // Should this fail, the server keeps it the first time the link is used.
  if (scope === 'phone') await askServer('POST', 'links', '', { token }).catch(() => {});
  return { id: data.id as string, token };
}
/** The tokens of the phone links that can be shown again, by the link's id. */
export async function phoneTokens(): Promise<Record<string, string>> {
  return (await (await askServer('GET', 'links', '伺服器還沒更新，等幾分鐘再試')).json()) as Record<string, string>;
}
export async function deleteLink(id: string): Promise<void> {
  const { error } = await cloud().from('links').delete().eq('id', id);
  if (error) throw error;
}
