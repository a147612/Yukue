import { cloud } from './sync.ts';

/** Asks ゆくえ's own server something as the person who signed in. `missing`: what to say when it does not know the question yet. */
export async function askServer(method: 'GET' | 'POST', path: string, missing: string, body?: object): Promise<Response> {
  const { data } = await cloud().auth.getSession();
  let r: Response;
  try {
    r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/yukue/${path}`, {
      method, headers: { Authorization: `Bearer ${data.session?.access_token}`, ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }),
    });
  } catch { throw new Error('連不上網路，等一下再試'); }
  if (r.ok) return r;
  const said = ((await r.json().catch(() => null)) as { error?: string } | null)?.error;
  throw new Error(said ?? (r.status === 404 ? missing : '伺服器沒有回應，等一下再試'));
}
