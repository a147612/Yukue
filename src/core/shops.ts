import { fold, seenOnly } from './text.ts';
import type { Entry } from './types.ts';

// What a shop is called in a message about a payment, and what people call it.

/** Services that take the money for a shop and put their own name in front: 「WL *」, 「PAYPAL *」, 「綠界－」. */
const COLLECTS = /^(?:[a-z]{2,3}\s*\*|(?:paypal|paddle(?:\.net)?|stripe|google|openai|klarna|line\s?pay|jko\s?pay|2c2p|連加(?:網路商業)?|街口(?:電支|支付)?|綠界(?:科技)?|藍新(?:科技|金流)?|全支付|全盈(?:\+?pay|支付)|悠遊付|icash\s?pay)\s*[*_-])\s*(?=\S)/i;
/** What a card payment writes behind a name in Latin letters: 「PURCHASE」, a web address, a phone number. */
const BEHIND = /(?:\s+(?:purchase|help\.\S+|www\.\S+|https?:\S+|\+?[\d-]{7,})|(?<=[a-z]{3})\.(?:com|net|ai)(?:\/bill)?)$/i;
/** What kind of company it is: 「CO., LTD.」, 「股份有限公司」. */
const COMPANY = /(?:(?:\s*,\s*|\s+)(?:co\s?[.,]+\s*,?\s*ltd|co\s+ltd|pte\.?\s+ltd|ltd|inc|corp|llc|gmbh|b\.v)\.?|(?<=\p{Script=Han}{2})(?:股份)?有限公司)$/iu;
/** And in a name all in capitals, which nobody wrote by hand. */
const BEHIND_CAPS = /\s+(?:PAYMENT|SUBSCRIPTION|SUBSCR|TAIPEI(?:\s+CITY)?|TAIWAN|TWN?)$/;
/** Names that are written neither in capitals nor with only the first letter as one. */
const SPELLED = new Map(['YouTube', 'YouTube Premium', 'ChatGPT', 'OpenAI', 'iCloud', 'GitHub', 'PlayStation', 'UNIQLO', 'foodpanda', 'Google One', 'KKBOX', 'agoda', 'iHerb'].map((s) => [fold(s), s]));

/** Without brackets around all of it: 「(小巷子)」 is 小巷子, and 「(小)巷子」 stays. */
export const unwrapped = (name: string): string => name.replace(/^\s*[(「『【[]([^()「」『』【】[\]]+)[)」』】\]]\s*$/, '$1').trim();

/** A shop's name without what the payment put around it, and not all in capitals. */
export function plainName(shop: string): string {
  let s = unwrapped(unwrapped(seenOnly(shop).normalize('NFKC').replace(/\s+/g, ' ')).replace(COLLECTS, '')).replace(COMPANY, '');
  if (/\p{Script=Han}|\p{Script=Katakana}|\p{Script=Hiragana}/u.test(s)) return s;
  const cut = () => { const t = s.replace(BEHIND, '').replace(COMPANY, ''); return /[a-z]/.test(t) ? t : t.replace(BEHIND_CAPS, ''); };
  for (let t = cut(); t !== s; t = cut()) s = t;
  if (/[a-z]/.test(s)) return s;
  // IKEA and KFC stay as they are, STEAM becomes Steam.
  return SPELLED.get(fold(s)) ?? s.replace(/\s/.test(s) ? /[A-Z]{3,}/g : /[A-Z]{5,}/g, (w) => w[0] + w.slice(1).toLowerCase());
}

/** What chains are called here, and what a card payment may call them. The first is what to write where none was written before. */
const CHAINS = new Map([
  '7-11 711 7-eleven 7eleven 統一超商 小七 セブン-イレブン セブンイレブン', '全家 familymart 全家familymart 全家便利商店 ファミリーマート', '萊爾富 hi-life hilife 萊爾富便利商店', 'OK超商 okmart ok-mart ok便利商店',
  '全聯 pxmart px-mart 全聯福利中心', '家樂福 carrefour', '好市多 costco costcowholesale', '麥當勞 mcdonald\'s mcdonald’s mcdonalds', '肯德基 kfc', '摩斯 mosburger 摩斯漢堡', '漢堡王 burgerking', '星巴克 starbucks starbuckscoffee',
  '路易莎 louisa louisacoffee 路易莎咖啡', '屈臣氏 watsons watson\'s', '康是美 cosmed', '寶雅 poya', '大創 daiso', '無印良品 muji', '宜得利 nitori', '高鐵 thsr 台灣高鐵 台灣高速鐵路',
  'foodpanda 富胖達', 'Steam steamgames steampowered', 'PlayStation playstationnetwork', 'Nintendo',
].flatMap((line) => line.split(' ').map((name, _, [first]) => [fold(name), first] as const)));
/** Names that a card payment goes on with whatever it likes: UBER *EATS PENDING. */
const GOES_ON: [RegExp, string][] = [[/^(?:uber\*?eats[a-z.*]*|優食(?:台灣|臺灣)?.*)$/, 'Uber Eats'], [/^(?:uber\*?trip[a-z.*]*|優步.*)$/, 'Uber']];
export const chainName = (folded: string): string | undefined => CHAINS.get(folded) ?? GOES_ON.find(([is]) => is.test(folded))?.[1];
/** Whether a name begins with a chain's and goes on with a branch right away: 「統一超商車站門市」. Gives that beginning. */
export function chainInFront(name: string): string | undefined {
  for (let i = 2; i < name.length; i++) if (CHAINS.has(fold(name.slice(0, i))) && /^\p{Script=Han}{1,6}(?:門市|分店)$/u.test(name.slice(i))) return name.slice(0, i).trim();
}
/** One key for all the names of a chain. */
export const chain = (folded: string): string => fold(chainName(folded) ?? folded);

/** What a payment may have been for when the name says two things. */
export interface Way { label: string; note: string; categoryId: string }
/** Companies that write one name for all they sell, with what it mostly is first. Which it was only the person knows. */
const TWO_WAYS: { is: RegExp; ways: Way[] }[] = [
  // 優步福爾摩沙 takes the money for rides and for meals alike: https://www.uber.com/tw/en/legal/payments-terms-of-service/
  { is: /^(?:uber(?:\*?(?:formosa|taiwan|tw|b\.?v\.?|pending|help\.uber\.com|\.com))*\*?|優步福爾摩沙)$/, ways: [{ label: '外送', note: 'Uber Eats', categoryId: 'food/meal' }, { label: '叫車', note: 'Uber', categoryId: 'move/taxi' }] },
];
export const waysOf = (shop: string): Way[] => TWO_WAYS.find((x) => x.is.test(fold(shop)) || x.is.test(fold(plainName(shop))))?.ways ?? [];
/** What else a payment nobody looked at yet may have been. */
export const otherWays = (e: Entry): Way[] => (e.check ? waysOf(e.notice?.shop ?? '').filter((w) => fold(w.note) !== fold(e.note)) : []);
