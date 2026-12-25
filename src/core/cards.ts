import { fold } from './text.ts';
import type { Payment } from './types.ts';

// Which card a message is about, and what to call a card where there is little
// room. Both go by the bank, since that is what a card is called in speech, and
// what every message and every bank's app has in it.

/**
 * What a bank is called on cards, in messages and by its apps. The first is
 * what people say. One with a ? is an everyday word too: it has to come first
 * in a name, and right before 銀行 or 卡 in a message.
 */
const BANKS = [
  '玉山 e.sun esun', '星展 dbs', '國泰? 國泰世華 cathay cathaybk', '中信? 中國信託 ctbc', '台新 臺新 taishin richart', '富邦? 台北富邦 fubon', '永豐 sinopac dawho', '聯邦? ubot',
  '第一? firstbank ileo', '華南? hncb', '兆豐 megabank', '合庫 合作金庫', '滙豐 匯豐 hsbc', '渣打', '凱基 kgi', '元大? yuanta', '新光? skbank', '遠東? 遠銀 feib bankee',
  '樂天? rakuten', '花旗 citi citibank', '美國運通 amex', '彰銀 彰化銀行', '土銀 土地銀行', '台銀 台灣銀行 臺灣銀行', '台企銀 台灣企銀 臺灣企銀', '上海? scsb', '王道 o-bank', '將來? nextbank', 'LINE銀行 linebank 連線商業', '郵局 中華郵政',
].map((line) => ({ name: line.split(/[? ]/)[0], words: line.split(' ').map((w) => ({ is: w.replace('?', '').toLowerCase(), vague: w.endsWith('?') })) }));

type Word = (typeof BANKS)[number]['words'][number];
const plain = (word: string, text: string) => (/^[a-z]/.test(word) ? new RegExp(`(?<![a-z])${word.replace(/\W/g, '\\$&')}(?![a-z])`).test(text) : text.includes(word));
const inName = (w: Word, name: string) => (w.vague ? new RegExp(`^\\s*${w.is}(?![張次])`).test(name) : plain(w.is, name));
/** The bank in a card's or an app's name. */
export const bankOf = (name: string): string | undefined => { const s = name.normalize('NFKC').toLowerCase(); return BANKS.find((b) => b.words.some((w) => inName(w, s)))?.name; };
/** The bank a message speaks of. */
function bankIn(text: string): string | undefined {
  const s = text.normalize('NFKC').toLowerCase();
  return BANKS.find((b) => b.words.some((w) => (w.vague ? new RegExp(`${w.is}(?:國際|商業|商)*(?:銀|信用卡|金融卡|卡)`).test(s) : plain(w.is, s))))?.name;
}

/** What a card has in its name besides the bank: 「台新 小鳥 聯名卡」 is 小鳥. */
function ownPart(name: string): string {
  const s = name.normalize('NFKC').trim(), low = s.toLowerCase(), bank = bankOf(s);
  const cut = BANKS.find((b) => b.name === bank)?.words.filter((w) => inName(w, low)).map((w) => w.is).sort((a, b) => b.length - a.length)[0], at = cut ? low.indexOf(cut) : -1;
  return (at < 0 ? s : `${s.slice(0, at)} ${s.slice(at + cut!.length)}`).replace(/^\s*(?:世華|國際|商業|商)*(?:銀行|銀)/, '').replace(/(?:聯名)?(?:信用)?卡?\s*$/, '').trim();
}

/** What to write on a button: 現金, 台新, 永豐. Two cards of one bank go by the rest of their names. */
export function shortNames(payments: Payment[]): Map<string, string> {
  const live = payments.filter((p) => !p.deleted), banks = live.map((p) => (p.type === 'card' ? bankOf(p.name) : undefined));
  const short = live.map((p, i) => (!banks[i] ? p.name : banks.indexOf(banks[i]) === banks.lastIndexOf(banks[i]) ? banks[i] : ownPart(p.name) || p.name));
  return new Map(live.map((p, i) => [p.id, short.indexOf(short[i]) === short.lastIndexOf(short[i]) ? short[i] : p.name]));
}

export const cardsOf = (payments: Payment[]): Payment[] => payments.filter((p) => !p.deleted && p.type === 'card').sort((a, b) => a.sortOrder - b.sortOrder);

/** A message, the app it came from, and the shop in it: that may be called like a bank. */
export interface Told { from: string; text: string; shop?: string }
const without = (t: Told) => { const s = t.text.normalize('NFKC'), shop = t.shop?.normalize('NFKC'); return shop ? s.replace(shop, ' ') : s; };

/** The card that a message names: by its whole name, or by its bank. */
export function cardNamed(told: Told, payments: Payment[]): string | null {
  const cards = cardsOf(payments), said = without(told), all = fold(`${told.from}\n${said}`), has = (s: string) => fold(s).length > 1 && all.includes(fold(s));
  const whole = cards.find((p) => has(p.name.trim().replace(/(?:信用)?卡$/, '')));
  if (whole) return whole.id;
  const bank = bankOf(told.from) ?? bankIn(said), its = bank ? cards.filter((p) => bankOf(p.name) === bank) : [];
  return (its.find((p) => has(ownPart(p.name))) ?? its[0])?.id ?? null;
}

/**
 * The card to write a message down to. One that names no bank is about the
 * first card, the one used most. A bank that none of the cards is from leaves
 * the one card whose name says no bank, or else nobody's guess.
 */
export function cardFor(told: Told, payments: Payment[]): string | null {
  const named = cardNamed(told, payments), cards = cardsOf(payments);
  if (named || cards.length < 2 || !(bankOf(told.from) ?? bankIn(without(told)))) return named ?? cards[0]?.id ?? null;
  const unsaid = cards.filter((p) => !bankOf(p.name));
  return unsaid.length === 1 ? unsaid[0].id : null;
}
