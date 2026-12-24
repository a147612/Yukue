import { bigOf } from './categories.ts';
import { frontedIn } from './money.ts';
import type { Book, Entry } from './types.ts';

// The two files a person can keep: everything, to put back later, and every
// entry as a table. The app and the Google Drive backup write the same ones.

const newestFirst = (a: Entry, b: Entry) => b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? '') || b.createdAt - a.createdAt;
const cell = (x: string | number): string => { const s = String(x); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };

/** Every entry as a table that Excel and Google Sheets open. */
export function toCsv(b: Book): string {
  const names = new Map(b.categories.map((c) => [c.id, c.name])), ways = new Map(b.payments.map((p) => [p.id, p.name])), big = bigOf(b.categories);
  const head = ['日期', '時間', '類型', '金額', '大分類', '小分類', '名稱', '支付方式', '來源', '其中國外手續費', '幫別人墊', '墊給誰'];
  const kinds = { expense: '支出', income: '收入', saving: '存下來' };
  const from = { manual: '手動', import: '匯入', recurring: '固定收支', notice: '通知', claude: 'Claude' };
  const rows = b.entries.filter((e) => !e.deleted).sort(newestFirst).map((e) => {
    const up = big.get(e.categoryId) ?? e.categoryId;
    return [
      e.date, e.time ?? '', e.back ? '拿回來' : kinds[e.kind], e.amount, names.get(up) ?? '', up === e.categoryId ? '' : names.get(e.categoryId) ?? '', e.note,
      (e.paymentId && ways.get(e.paymentId)) || '', from[e.source], e.fee ?? '', frontedIn(e) || '', (e.fronted ?? []).map((f) => `${f.person ?? '沒寫是誰'} ${f.amount}${f.returnedOn ? '（還了）' : ''}`).join('、'),
    ];
  });
  return '\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

export interface Backup { app: 'yukue'; version: 1; savedAt: string; book: Book }
export const toBackup = (b: Book, at = Date.now()): string => JSON.stringify({ app: 'yukue', version: 1, savedAt: new Date(at).toISOString(), book: b } satisfies Backup);

/** The book in a backup file. */
export function readBackup(text: string): Partial<Book> {
  let file: Partial<Backup> | null = null;
  try { file = JSON.parse(text) as Partial<Backup>; } catch { /* said below */ }
  if (file?.app !== 'yukue' || !file.book) throw new Error('這不是ゆくえ的備份檔');
  return file.book;
}
