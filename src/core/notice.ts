import { onCard } from './abroad.ts';
import { addDays } from './dates.ts';
import { fold } from './text.ts';
import type { Day, Entry, Payment } from './types.ts';

// Reads the notifications that banks and LINE Pay send after a payment. Their
// wording is not published and changes, so this goes by what such a message
// has to say, not by one bank's template: a sum, and usually a shop and a time.

export interface Notice {
  /** In 台幣. Null when only a sum abroad was named. */
  amount: number | null;
  shop: string;
  date?: Day;
  time?: string;
  foreign?: { currency: string; amount: number };
  /** Paid to a shop abroad, so that a fee comes on top. */
  abroad: boolean;
}

const NT = String.raw`(?:NT\$?|NTD|TWD|新?[臺台]幣|\$)`;
const NUM = String.raw`([\d,]*\d(?:\.\d{1,2})?)`;
const ABROAD = 'JPY|USD|EUR|KRW|CNY|HKD|GBP|THB|SGD|AUD|VND|MYR';
const FAR = /(?<!國內)(?:國外|海外|境外|跨國)\s*(?:網路|線上|一般)?\s*(?:消費|交易|刷卡|付款|支付|網購|特店|商店)/;
const num = (s: string) => +s.replaceAll(',', '');

/** Offers, bills and refunds name sums too, and none of them is a purchase. */
const NOT_SPENT = /消費滿|刷滿|滿\s*(?:NT|\$|[\d,]+\s*元)|回饋|優惠|現折|折扣|抽獎|登錄|活動|贈|帳單|應繳|繳款|繳費期限|已入帳|轉入|存入|退款|退貨|退刷|取消|沖正|失敗|未成功|拒絕|驗證碼|額度(?:調整|提高)/;

export function readNotice(raw: string, now: Day): Notice | null {
  const text = raw.normalize('NFKC');
  if (NOT_SPENT.test(text)) return null;
  const twd = new RegExp(`${NT}\\s*:?\\s*${NUM}`, 'i').exec(text) ?? new RegExp(`${NUM}\\s*元`).exec(text);
  const far = new RegExp(`(${ABROAD})\\s*\\$?\\s*${NUM}`, 'i').exec(text) ?? new RegExp(`${NUM}\\s*(${ABROAD})`, 'i').exec(text);
  if (!twd && !far) return null;
  const out: Notice = { amount: twd ? num(twd[1]) : null, shop: shopIn(text), abroad: !!far || FAR.test(text) };
  if (far) out.foreign = /^[A-Z]/i.test(far[1]) ? { currency: far[1].toUpperCase(), amount: num(far[2]) } : { currency: far[2].toUpperCase(), amount: num(far[1]) };
  if (!out.amount && !out.foreign?.amount) return null;

  const day = /(?:(\d{4})[/.年-])?(\d{1,2})[/.月-](\d{1,2})(?!\d)/.exec(text), clock = /(?<!\d)([01]?\d|2[0-3]):([0-5]\d)/.exec(text);
  if (day && +day[2] <= 12 && +day[3] <= 31) {
    const md = `${day[2].padStart(2, '0')}-${day[3].padStart(2, '0')}`;
    const d = `${day[1] ?? now.slice(0, 4)}-${md}`;
    // A message in early January about late December.
    const found = d > addDays(now, 1) ? `${+now.slice(0, 4) - 1}-${md}` : d;
    if (found >= addDays(now, -30)) out.date = found;
  }
  if (clock) out.time = `${clock[1].padStart(2, '0')}:${clock[2]}`;
  return out;
}

function shopIn(text: string): string {
  const stop = String.raw`[^\s,,。;、()\[\]【】「」]`;
  const tries = [
    /(?:特約商店|商店名稱|消費地點|消費商店|商店|特店|店家|店名)\s*[:為]?\s*[「【]?([^\n,,。;」】()]{1,30})/,
    /付款給\s*[「【]?([^\n,,。;」】()]{1,30})/,
    new RegExp(`(?:於|在|至)\\s*(?:[\\d/:.年月日-]+\\s*)*[「【]?(${stop}{1,30}?)[」】]?\\s*(?:消費|刷卡|付款|支付|交易|購買|感應)`),
    /[「【]([^」】\n]{1,30})[」】]\s*(?:消費|刷卡|付款|支付|交易)/,
  ];
  for (const t of tries) {
    const m = t.exec(text)?.[1].replace(new RegExp(`\\s*(?:消費|刷卡|付款|支付)?\\s*${NT}.*$`, 'i'), '').replace(/\s+\S{1,6}:.*$/, '').replace(/^[於在]/, '').trim();
    if (m && !/^[\d\s:/.,-]+$/.test(m) && !/^(?:網路|海外|國內|國外|一般)$/.test(m)) return m;
  }
  return '';
}

export const cardsOf = (payments: Payment[]): Payment[] => payments.filter((p) => !p.deleted && p.type === 'card').sort((a, b) => a.sortOrder - b.sortOrder);

/** The card whose name is in a message, or in the name of the app it came from. */
export function cardNamed(text: string, payments: Payment[]): string | null {
  const all = fold(text);
  return cardsOf(payments).find((p) => { const n = fold(p.name).replace(/(?:信用)?卡$/, ''); return n.length > 1 && all.includes(n); })?.id ?? null;
}

const minute = (e: { date: Day; time?: string }) => Date.parse(`${e.date}T${e.time ?? '12:00'}Z`) / 60_000;

/** The same payment told by another app: LINE Pay and the bank both write when LINE Pay charges the card. */
export function samePayment(e: Entry, entries: Entry[]): Entry | undefined {
  return entries.find((x) => x.notice && e.notice && x.kind === 'expense' && onCard(x) === onCard(e) && Math.abs(minute(x) - minute(e)) <= (x.notice.from === e.notice.from ? (x.notice.text === e.notice.text ? 1 : -1) : 10));
}

/** Something written down by hand that a notification may be about. */
export function maybeSame(e: Entry, entries: Entry[]): Entry | undefined {
  return entries.find((x) => !x.deleted && x.id !== e.id && !x.notice && x.kind === 'expense' && x.date === e.date && (x.amount === e.amount || onCard(x) === onCard(e)) && (!x.time || Math.abs(minute(x) - minute(e)) <= 60));
}
