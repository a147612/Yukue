// Entry of the Supabase Edge Function. `npm run server:build` bundles it into
// supabase/functions/yukue/bundle.js, which Deno runs. Everything else in
// src/server is plain TypeScript that the tests run in Node.
import { handle } from './server.ts';
import { supabaseEnv } from './supabaseStore.ts';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (req: Request) => Promise<Response>): unknown };

function secretKey(): string {
  // Projects on the new API keys get them as JSON: {"default": "…"}.
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    const key = keys.default ?? Object.values(keys)[0];
    if (key) return key;
  } catch { /* the older single key below */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

// For the Google Drive backup, from Supabase › Edge Functions › Secrets.
const id = Deno.env.get('GOOGLE_CLIENT_ID')?.trim(), secret = Deno.env.get('GOOGLE_CLIENT_SECRET')?.trim();
const env = supabaseEnv(Deno.env.get('SUPABASE_URL') ?? '', secretKey(), id && secret ? { id, secret } : null);

Deno.serve(async (req) => {
  try { return await handle(req, env); } catch (e) {
    // The message may name a table, never a record. The link itself is not logged.
    console.error('[yukue]', (e as Error).message);
    return new Response(JSON.stringify({ error: '伺服器出了問題，等一下再試' }), { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' } });
  }
});
