import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The repo is public. These stop a slip before it is published.
const files = existsSync('.git')
  ? execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter((f) => f && existsSync(f))
  : [];
const text = files.filter((f) => /\.(ts|tsx|js|mjs|json|yml|sql|md|html|css|env|toml|txt)$|\.env/.test(f));

describe('what may go into the public repo', () => {
  it('holds no exported records or backups', () => {
    expect(files.filter((f) => /\.(csv|xlsx?)$/i.test(f) || /yukue-\d{4}-\d{2}-\d{2}/.test(f))).toEqual([]);
  });
  it('holds no secret keys', () => {
    const secret = new RegExp(['sb_' + 'secret_', 'sbp_' + '[0-9a-f]{20}', 'GOCSPX' + '-', 'eyJ' + '[\\w-]{20,}\\.eyJ', 'BEGIN [A-Z ]*PRIVATE' + ' KEY'].join('|'));
    expect(text.filter((f) => secret.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
  it('uses the publishable key only', () => {
    const key = /^VITE_SUPABASE_PUBLISHABLE_KEY=(.*)$/m.exec(readFileSync('.env', 'utf8'))![1].trim();
    expect(key === '' || key.startsWith('sb_publishable_')).toBe(true);
  });
});
