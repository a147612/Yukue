import { shortNames } from './cards.ts';
import { addDays } from './dates.ts';
import { fold } from './text.ts';
import type { Day, Payment } from './types.ts';

// 說一句就記: 「雞肉飯 110 現金」, 「昨天計程車兩百五」.

/** Ways to say that a card was charged. */
export const BY_CARD = /刷卡|信用卡|(?:line|apple|google)\s*pay|街口|全支付|悠遊付/i;

export interface Quick { note: string; amount: number | null; paymentId: string | null; date: Day }

const DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const UNIT: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 萬: 10000 };

/** 一百二 is 120, 兩千零五十 is 2050, 十五 is 15. */
export function chineseNumber(s: string): number | null {
  if (!/^[零〇一二兩三四五六七八九十百千萬]+$/.test(s)) return null;
  let total = 0, part = 0, digit = 0, last = 1, zero = false;
  for (const c of s) {
    if (c in DIGIT) { digit = DIGIT[c]; if (!digit) zero = true; continue; }
    const u = UNIT[c];
    if (u === 10000) { total = (total + part + digit) * u; part = 0; } else part += (digit || 1) * u;
    digit = 0;
    last = u;
    zero = false;
  }
  // The end of 一百二 stands for tens, but the end of 一百零二 does not.
  return total + part + (digit && last >= 100 && !zero ? digit * (last / 10) : digit);
}

export function readQuick(raw: string, now: Day, payments: Payment[]): Quick {
  let text = ` ${raw.normalize('NFKC').trim()} `, date = now;
  text = text.replace(/前天|昨天|今天/, (w) => { date = addDays(now, w === '前天' ? -2 : w === '昨天' ? -1 : 0); return ' '; });
  let paymentId: string | null = null;
  for (const p of payments.filter((x) => !x.deleted).sort((a, b) => b.name.length - a.name.length)) {
    const at = new RegExp([...p.name.replace(/\s/g, '')].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'), 'i').exec(text);
    if (at) { paymentId = p.id; text = text.replace(at[0], ' '); break; }
  }
  // 「雞肉飯 110 永豐」: the bank by itself, as a word of its own.
  for (const [id, name] of paymentId ? [] : shortNames(payments)) {
    const at = text.toLowerCase().split(/\s+/).find((w) => w.replace(/(?:刷)?卡$/, '') === name.toLowerCase());
    if (at) { paymentId = id; text = text.replace(new RegExp(at.replace(/\W/g, '\\$&'), 'i'), ' '); break; }
  }
  if (!paymentId && BY_CARD.test(text)) { paymentId = payments.find((p) => !p.deleted && p.type === 'card')?.id ?? null; text = text.replace(BY_CARD, ' '); }
  let amount: number | null = null;
  // The last number is the sum: 「7-11 85」 costs 85.
  const plain = [...text.matchAll(/(?<![\d-])(?:NT\$?|\$)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(?:元|塊錢|塊|圓)?(?=\s|$|[^\d-])/gi)].at(-1);
  const spoken = [...text.matchAll(/([零〇一二兩三四五六七八九十百千萬]+)\s*(元|塊錢|塊|圓)?(?=\s|$)/g)].at(-1);
  if (plain) { amount = +plain[1].replaceAll(',', ''); text = text.slice(0, plain.index) + ' ' + text.slice(plain.index + plain[0].length); } else if (spoken && (spoken[1].length > 1 || (spoken[2] && /\s/.test(text[spoken.index - 1])))) {
    amount = chineseNumber(spoken[1]);
    text = text.slice(0, spoken.index) + ' ' + text.slice(spoken.index + spoken[0].length);
  }
  const note = text.replace(/(?:^|\s)(?:花了|花|用|付了|付|記|買了|買)(?=\s|$)/g, ' ').replace(/[,。、]/g, ' ').replace(/(?:花了|付了)\s*$/, '').replace(/^\s*(?:買了|買)(?=\S)/, '').replace(/\s+/g, ' ').trim();
  return { note: fold(note) ? note : '', amount: amount || null, paymentId, date };
}
