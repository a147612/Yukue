import { charged, onCard, price } from './abroad.ts';
import { isGuess, unguessed } from './bills.ts';
import { bankOf, cardNamed } from './cards.ts';
import { addDays } from './dates.ts';
import { frontedIn, sum } from './money.ts';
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

const NT = String.raw`(?:NT\$?|NTD|TWD|新?[臺台]幣|(?<![A-Z])\$)`;
const NUM = String.raw`([\d,]*\d(?:\.\d{1,2})?)`;
const ABROAD = 'JPY|USD|EUR|KRW|CNY|HKD|GBP|THB|SGD|AUD|VND|MYR';
/** Signs that Apple Pay writes instead of a code. */
const SIGNS: [RegExp, string][] = [[/US\$/gi, 'USD '], [/HK\$/gi, 'HKD '], [/S\$/g, 'SGD '], [/A\$/g, 'AUD '], [/(?:JP)?¥/gi, 'JPY '], [/₩/g, 'KRW '], [/€/g, 'EUR '], [/£/g, 'GBP '], [/฿/g, 'THB ']];
const FAR = /(?<!國內)(?:國外|海外|境外|跨國)\s*(?:網路|線上|一般)?\s*(?:消費|交易|刷卡|付款|支付|網購|特店|商店)/;
const num = (s: string) => +s.replaceAll(',', '');

/** Offers, bills and refunds name sums too, and none of them is a purchase. */
const NOT_SPENT = /消費滿|刷滿|滿\s*(?:NT|\$|[\d,]+\s*元)|回饋|優惠|現折|折扣|(?:可|來|再|天天|週週|點數?)抽|抽(?:獎|大獎|中|萬)|中獎|好手氣|截止|(?:購物|刷卡|抵用)金|抵用券|登錄|活動|贈|帳單|應繳|繳款|繳費期限|已入帳|轉入|存入|退款|退貨|退刷|取消|沖正|失敗|未成功|拒絕|驗證碼|轉帳給[你您]|(?:儲值|加值)(?:成功|完成)|額度(?:調整|提高)/;

/** What a message about a payment says somewhere, unless it is 錢包 or a shop with a sum. */
const PAID = /消費|刷卡|付款|支付|交易|扣款|扣繳|感應|授權|購買|簽帳|\b(?:paid|purchase|payment|spent|transaction|charged?)\b/i;

/** Without the place behind it: 「小巷子, 臺北市信義區」 is 小巷子. */
export const withoutPlace = (shop: string): string => shop.normalize('NFKC').replace(/\s*,(?!\s*(?:\d|(?:ltd|inc|co|llc)\b))[^,\n]+$/i, '').trim();

const named = (lines: string[]) => lines.map((x) => x.normalize('NFKC').trim()).filter((x) => x && !/^\D{0,4}[\d,]+(?:\.\d+)?\s*元?$/.test(x));

/** Whether 錢包 tells of an Apple Pay payment. The shortcut may pass on another name for the app, so the three lines of walletShop will do too. */
export function fromWallet(app: string, lines: string[] = []): boolean {
  const said = named(lines);
  return /^(?:錢包|钱包|wallet|apple\s*pay|com\.apple\.passbook)$/i.test(app.trim()) || (lines.length === 3 && said.length === 2 && withoutPlace(said[1]) !== said[1]);
}

/**
 * The shop in what 錢包 tells: the card first, then the shop with its place,
 * then the sum. Some cards leave the card out. Empty when no line is a shop.
 */
export function walletShop(lines: string[]): string {
  const [first = '', second = ''] = named(lines);
  const card = /銀行|信用卡|金融卡|簽帳|聯名|卡$|\b(?:bank|card|visa|master\s?card|jcb|amex)\b/i.test(first) || (!!second && !!bankOf(first));
  return withoutPlace(second && (card || withoutPlace(second) !== second) ? second : card ? '' : first);
}

/** Reads one message. `called` is the shop where the message says it without a word before it. */
export function readNotice(raw: string, now: Day, called?: string): Notice | null {
  const text = SIGNS.reduce((t, [sign, code]) => t.replace(sign, code), raw.normalize('NFKC')).replace(COMMA, ' '), shopAt = called?.normalize('NFKC').trim() ?? '';
  // A shop may well be called 活動中心 or 7-11, and neither is about the payment.
  const without = (shop?: string) => (shop ? text.replace(shop, ' ') : text);
  if (NOT_SPENT.test(without(shopAt || LABELLED.exec(text)?.[1]))) return null;
  const shop = shopAt || shopIn(text), said = without(shop);
  if (!shop && called === undefined && !PAID.test(said)) return null;
  const twd = new RegExp(`${NT}\\s*:?\\s*${NUM}`, 'i').exec(said) ?? new RegExp(`${NUM}\\s*元`).exec(said);
  const far = new RegExp(`(${ABROAD})\\s*\\$?\\s*${NUM}`, 'i').exec(said) ?? new RegExp(`${NUM}\\s*(${ABROAD})`, 'i').exec(said);
  // A sum on a line of its own, passed on without its sign.
  const plain = shopAt && !twd && !far ? new RegExp(`^\\s*${NUM}\\s*$`, 'm').exec(said) : null, home = twd ?? plain;
  if (!home && !far) return null;
  const out: Notice = { amount: home ? num(home[1]) : null, shop, abroad: !!far || FAR.test(said) };
  if (far) out.foreign = /^[A-Z]/i.test(far[1]) ? { currency: far[1].toUpperCase(), amount: num(far[2]) } : { currency: far[2].toUpperCase(), amount: num(far[1]) };
  if (!out.amount && !out.foreign?.amount) return null;

  // 112.00 元 is no day in December.
  const when = [home, far].reduce((t, m) => (m ? t.replace(m[0], ' ') : t), said);
  const day = /(?:(\d{4})[/.年-])?(\d{1,2})[/.月-](\d{1,2})(?!\d)/.exec(when), clock = /(?<!\d)([01]?\d|2[0-3]):([0-5]\d)/.exec(when);
  if (day && +day[2] >= 1 && +day[2] <= 12 && +day[3] >= 1 && +day[3] <= 31) {
    const md = `${day[2].padStart(2, '0')}-${day[3].padStart(2, '0')}`;
    const d = `${day[1] ?? now.slice(0, 4)}-${md}`;
    // Nothing was paid tomorrow: a deadline, or money that is yet to be taken.
    if (d === addDays(now, 1) || (!day[1] && addDays(now, 1) === `${+now.slice(0, 4) + 1}-${md}`)) return null;
    // A message in early January about late December.
    const found = d > now ? `${+now.slice(0, 4) - 1}-${md}` : d;
    if (found >= addDays(now, -30)) out.date = found;
  }
  if (clock) out.time = `${clock[1].padStart(2, '0')}:${clock[2]}`;
  return out;
}

/** 「CO., LTD.」 is one name, though a comma ends one elsewhere. */
const COMMA = /\s*,\s*(?=(?:ltd|inc|llc|corp)\b)/gi;
const LABELLED = /(?:特約商店|商店名稱|消費地點|消費商店|商店|特店|店家|店名)\s*(?:[:為]\s*[「【(]?|[「【]?)([^\n,,。;」】()]{1,30})/;

function shopIn(text: string): string {
  // Words with a space between them only in Latin letters: 「UBER *EATS」, but not 「小巷子 消費」.
  const stop = String.raw`(?:[^\s,,。;、()\[\]【】「」]|(?<=[\w*.&'-]) (?=[\w*.&'-]))`;
  const tries = [
    LABELLED,
    /付款給\s*[「【]?([^\n,,。;」】()]{1,30})/,
    new RegExp(`(?:於|在|至)\\s*(?:[\\d/:.年月日-]+\\s*)*[「【]?(${stop}{1,30}?)[」】]?\\s*(?:有[一1]?筆|成功)?\\s*(?:消費|刷卡|付款|支付|交易|購買|感應|${NT}\\s*[\\d,.]+)`),
    /[「【]([^」】\n]{1,30})[」】]\s*(?:消費|刷卡|付款|支付|交易)/,
    // Nothing but a name before the sum: 「小巷子 NT$ 320」.
    new RegExp(`^(?!.*(?:卡|金額|通知|交易|銀行|您|你))([^\\d\\s:,][^\\n:,]{0,29}?)\\s*(?:消費|刷卡|付款)?\\s*${NT}\\s*[\\d,.]+`, 'im'),
    // Or in brackets after it: 「NT$ 320 (小巷子)」.
    new RegExp(`${NT}\\s*[\\d,.]+\\s*元?\\s*\\(([^()\\d]{2,30})\\)`, 'i'),
  ];
  for (const [, found] of tries.flatMap((t) => [...text.matchAll(new RegExp(t, `g${t.flags}`))])) {
    const m = found.replace(new RegExp(`\\s*(?:消費|刷卡|付款|支付)?\\s*${NT}.*$`, 'i'), '').replace(/\s+\S{1,6}:.*$/, '').replace(/^[於在]/, '').trim();
    if (m && !/^[\d\s:/.,-]+$/.test(m) && !/^(?:網路|海外|國內|國外|一般|消費|刷卡|付款|支付|交易|感應|成功)+$/.test(m)) return m;
  }
  return '';
}

const minute = (e: { date: Day; time?: string }) => Date.parse(`${e.date}T${e.time ?? '12:00'}Z`) / 60_000;

/**
 * The same payment told by another app: LINE Pay and the bank both write when
 * LINE Pay charges the card. After two payments of one sum, a message that
 * names the shop belongs to the one that lacks it, and otherwise to the nearest.
 * Two that name different cards are two payments.
 */
export function samePayment(e: Entry, entries: Entry[], payments: Payment[] = []): Entry | undefined {
  const card = (x: Entry) => x.notice && cardNamed(x.notice, payments), mine = card(e);
  const apart = (x: Entry) => Math.abs(minute(x) - minute(e)), rank = (x: Entry) => (x.deleted ? 2 : 0) + (e.notice?.shop && x.note ? 1 : 0);
  return entries.filter((x) => x.id !== e.id && x.notice && e.notice && x.kind === 'expense' && onCard(x) === onCard(e) && apart(x) <= (x.notice.from === e.notice.from ? (x.notice.text === e.notice.text ? 1 : -1) : 10) && (!mine || (card(x) ?? mine) === mine))
    .sort((a, b) => rank(a) - rank(b) || apart(a) - apart(b))[0];
}

/**
 * One record out of what two messages told of a payment. The second may know
 * the shop, the card or the fee. What was filled in by hand stays as it is,
 * and the bill it was taken for only until a shop is named.
 */
export function joined(one: Entry, two: Entry, payments: Payment[], rate: number): Entry {
  const second = unguessed(two), first = isGuess(one) && second.notice?.shop ? unguessed(one) : one;
  const n = second.notice!, card = cardNamed(n, payments);
  return {
    ...first,
    ...(!first.note && second.note && { note: second.note, ...(first.categoryId === 'other' && { categoryId: second.categoryId }) }),
    ...(first.notice && !first.notice.shop && n.shop && !first.note && { notice: { ...first.notice, shop: n.shop } }),
    ...(((first.check && card) || !first.paymentId) && second.paymentId && { paymentId: card ?? second.paymentId }),
    ...(first.check && first.fee === undefined && second.fee !== undefined && charged(price(first), rate, false, undefined, sum([first.covered ?? 0, frontedIn(first)]))),
  };
}

/** Something written down by hand that a notification may be about. */
export function maybeSame(e: Entry, entries: Entry[]): Entry | undefined {
  return entries.find((x) => !x.deleted && x.id !== e.id && !x.notice && x.kind === 'expense' && x.date === e.date && (x.amount === e.amount || onCard(x) === onCard(e)) && (!x.time || Math.abs(minute(x) - minute(e)) <= 60));
}
