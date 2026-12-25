import { fold } from './text.ts';
import type { Bucket, Category, Entry } from './types.ts';

type Small = [id: string, name: string, bucket?: Bucket];
type Big = { id: string; name: string; bucket: Bucket; small: Small[] };

/**
 * 大分類和小分類. Budgets sit on the big ones; the small ones show what the
 * money went to. The ids are fixed, so a phone and a computer that both start
 * from nothing end up with one set, and a rename keeps its records.
 */
export const EXPENSE_TREE: Big[] = [
  { id: 'food', name: '餐飲', bucket: 'daily', small: [['meal', '飯麵便當'], ['ramen', '拉麵'], ['tea', '手搖飲'], ['dine', '餐廳'], ['bbq', '燒肉'], ['hotpot', '火鍋'], ['light', '健康餐'], ['store', '超商超市'], ['snack', '滷味'], ['fried', '鹹酥雞'], ['night', '夜市小吃'], ['fast', '速食炸雞'], ['cafe', '早餐咖啡'], ['sweet', '甜點零食'], ['drink', '箱裝飲料'], ['bar', '酒']] },
  { id: 'move', name: '交通', bucket: 'daily', small: [['commute', '通勤'], ['taxi', '計程車'], ['rail', '高鐵台鐵']] },
  { id: 'goods', name: '日用品', bucket: 'daily', small: [['clean', '清潔衛生'], ['house', '居家用品'], ['misc', '雜貨']] },
  { id: 'wear', name: '服飾美容', bucket: 'daily', small: [['clothes', '衣服'], ['shoes', '鞋子'], ['care', '保養品'], ['hair', '剪髮']] },
  { id: 'gear', name: '3C', bucket: 'daily', small: [['part', '配件'], ['device', '設備']] },
  { id: 'fun', name: '娛樂', bucket: 'daily', small: [['live', '演唱會與偶像'], ['game', '遊戲'], ['film', '電影'], ['party', '唱歌聚會'], ['activity', '體驗活動'], ['lottery', '彩券']] },
  { id: 'learn', name: '學習', bucket: 'fixed', small: [['lesson', '鋼琴課'], ['score', '樂器樂譜', 'daily']] },
  { id: 'health', name: '醫療', bucket: 'daily', small: [['visit', '看診'], ['drug', '藥品'], ['check', '健檢']] },
  { id: 'gift', name: '人情', bucket: 'daily', small: [['present', '禮物'], ['treat', '請客'], ['donate', '捐款']] },
  { id: 'trip', name: '旅遊', bucket: 'travel', small: [['ride', '交通'], ['stay', '住宿'], ['cash', '換現金'], ['ticket', '門票活動'], ['shop', '購物伴手禮'], ['eat', '吃喝'], ['net', '網路保險']] },
  { id: 'home', name: '住家', bucket: 'fixed', small: [['rent', '房租'], ['utility', '水電瓦斯', 'daily']] },
  { id: 'bill', name: '帳單', bucket: 'fixed', small: [['phone', '電信'], ['insure', '保險'], ['tax', '稅']] },
  { id: 'subs', name: '訂閱', bucket: 'fixed', small: [['tool', 'AI 與工具'], ['media', '影音'], ['member', '會員']] },
  { id: 'other', name: '其他', bucket: 'daily', small: [] },
];
export const INCOME_NAMES: [id: string, name: string][] = [['salary', '薪資'], ['bonus', '獎金'], ['aid', '補助'], ['prize', '中獎'], ['in', '其他收入']];
/** 存下來. Added to the books of earlier versions by tidy.ts. */
export const SAVING_NAMES: [id: string, name: string][] = [['invest', '投資'], ['stash', '存款']];

/** The categories a new book starts with. */
export function starterCategories(at: number): Category[] {
  let sortOrder = 0;
  const make = (id: string, name: string, more: Partial<Category>): Category =>
    ({ id, name, kind: 'expense', sortOrder: sortOrder++, createdAt: at, updatedAt: at, ...more });
  return [
    ...EXPENSE_TREE.flatMap((b) => [
      make(b.id, b.name, { bucket: b.bucket }),
      ...b.small.map(([id, name, bucket]) => make(`${b.id}/${id}`, name, { parentId: b.id, ...(bucket && { bucket }) })),
    ]),
    ...INCOME_NAMES.map(([id, name]) => make(id, name, { kind: 'income' })),
    ...SAVING_NAMES.map(([id, name]) => make(id, name, { kind: 'saving' })),
  ];
}

/** Each category's big one; a big one's is itself. */
export const bigOf = (cats: Category[]): Map<string, string> => new Map(cats.map((c) => [c.id, c.parentId ?? c.id]));

/** Where each category's money comes from. A small one without its own follows its big one. */
export function bucketsOf(cats: Category[]): Map<string, Bucket> {
  const own = new Map(cats.map((c) => [c.id, c.bucket]));
  return new Map(cats.map((c) => [c.id, c.bucket ?? own.get(c.parentId ?? '') ?? 'daily']));
}

/**
 * Words that give a new name away, by small category. Only everyday words and
 * chains found all over Taiwan: this file is public. A shop of one's own is
 * learned from the records instead.
 */
const WORDS: Record<string, string> = {
  'food/meal': '飯 麵 便當 餃 粥 米粉 米粉湯 冬粉 粿 油飯 飯糰 羹 鍋貼 涼麵 意麵 牛肉湯 牛肉麵 小吃 外送 義大利麵 抄手 燒肉飯 烤肉飯 燒肉丼 八方雲集 ubereats foodpanda',
  'food/tea': '茶 奶茶 綠茶 紅茶 青茶 鮮奶茶 奶蓋 珍奶 手搖 果汁 五十嵐 清心福全 可不可 麻古 迷客夏 得正 龜記 大苑子 comebuy coco都可 茶湯會 春水堂',
  'food/ramen': '拉麵 沾麵 つけ麵 ラーメン 一蘭 一風堂',
  'food/dine': '餐廳 壽司 牛排 排餐 韓式 泰式 越式 日式 印度 熱炒 居酒屋 鐵板燒 鰻魚飯 定食 吃到飽 自助餐廳 聚餐 壽司郎 藏壽司 爭鮮 すき家 瓦城 饗食天堂 大戶屋 福勝亭 丸龜',
  'food/bbq': '燒肉 烤肉 焼肉 燒烤',
  'food/hotpot': '鍋 火鍋 麻辣鍋 小火鍋 壽喜燒 涮涮鍋 鍋燒 薑母鴨 羊肉爐 石二鍋 築間 涮乃葉',
  'food/light': '健康餐 沙拉 舒肥 水煮餐 低卡',
  'food/store': '超商 超市 便利商店 茶葉蛋 販賣機 休息站 全家 7-11 711 小七 萊爾富 ok超商 全聯 家樂福 美廉社 lopia lawson',
  'food/snack': '滷 滷味 滷蛋 豆干 鴨頭 麻辣燙',
  'food/fried': '炸 鹹酥雞 鹽酥雞 雞排 炸物',
  'food/night': '夜市 夜市小吃 大腸包小腸 香腸 脆腸 臭豆腐 抓餅 蔥抓餅 蔥油餅 胡椒餅 蚵仔煎 章魚燒 地瓜球 鳥蛋',
  'food/fast': '漢堡 披薩 pizza 炸雞 薯條 速食 麥當勞 肯德基 摩斯 漢堡王 達美樂 必勝客 頂呱呱 subway',
  'food/cafe': '早餐 早午餐 三明治 吐司 蛋餅 豆漿 麵包 咖啡 拿鐵 美式 麥味登 美而美 星巴克 路易莎 cama 85度c',
  'food/sweet': '蛋糕 甜點 甜甜圈 布丁 豆花 餅乾 零食 冰淇淋 霜淇淋 冰 剉冰 蛋塔 巧克力 大福 鬆餅 糖果 洋芋片',
  'food/drink': '礦泉水 可樂 汽水 整箱 箱裝 烏龍茶一箱 運動飲料',
  'food/bar': '酒 啤酒 紅酒 威士忌 調酒 酒吧 清酒 燒酎',
  'move/commute': '公車 捷運 通勤 悠遊卡 一卡通 月票 youbike ubike 停車 加油 油錢',
  'move/taxi': '計程車 uber 小黃 taxi 55688',
  'move/rail': '高鐵 台鐵 火車 客運 統聯',
  'goods/clean': '衛生紙 洗衣 洗衣精 洗衣球 洗碗精 清潔劑 垃圾袋 酒精 牙膏 牙刷 洗髮精 沐浴乳 口罩 濕紙巾',
  'goods/house': '收納 衣架 電風扇 除濕 枕頭 棉被 床單 毛巾 燈泡 濾芯 五金 鍋具 平底鍋 不沾鍋 炒鍋 電鍋 快煮鍋 氣炸鍋 餐具 鞋架 鞋櫃 傢俱 家具 ikea 宜得利 無印良品',
  'goods/misc': '雜貨 文具 電池 大創 daiso 小北百貨 寶雅',
  'wear/clothes': '衣服 上衣 外套 褲 裙 襪 內衣 帽 uniqlo gu zara net',
  'wear/shoes': '鞋',
  'wear/care': '乳液 保養 防曬 面膜 化妝 精華 洗面乳 護手霜 香水 按摩',
  'wear/hair': '剪髮 剪頭髮 染髮 燙髮 理髮 髮廊 護髮',
  'gear/part': '充電 傳輸線 滑鼠 鍵盤 耳機 airpods 保護貼 手機殼 記憶卡 隨身碟 行動電源 轉接',
  'gear/device': '手機 電腦 筆電 平板 iphone ipad mac 螢幕 相機 手錶 switch ps5',
  'fun/live': '演唱會 演出 應援 周邊 週邊 海報 粉絲 見面會 會場 抖內',
  'fun/game': '遊戲 steam dlc 課金 儲值 點數',
  'fun/film': '電影 影城 爆米花 威秀 秀泰',
  'fun/party': '唱歌 ktv 錢櫃 好樂迪 桌遊 夾娃娃',
  'fun/activity': '密室 密室逃脫 實境遊戲 實境解謎 高爾夫 保齡球 溜冰 滑冰 攀岩 射箭 漆彈 卡丁車 陶藝 手作課 展覽',
  'fun/lottery': '彩券 樂透 大樂透 威力彩 刮刮樂 bingo 賓果 今彩',
  'learn/lesson': '鋼琴課 學費 課程 補習 家教',
  'learn/score': '樂譜 鋼琴 吉他 琴弦 琴椅 節拍器',
  'health/visit': '診所 看診 掛號 醫院 牙醫 復健 看醫生',
  'health/drug': '藥 藥局 口罩一盒 維他命 保健食品 ok繃 棉花棒',
  'health/check': '健檢 健康檢查',
  'gift/present': '禮物 生日 紅包 禮金 奠儀 卡片 花束',
  'gift/treat': '請客',
  'gift/donate': '捐款 捐贈',
  'trip/ride': '機票 船票 租車 纜車 jrpass 西瓜卡 suica 機場 新幹線',
  'trip/stay': '住宿 飯店 旅館 酒店 民宿 hotel 東橫 apa 青旅 airbnb',
  'trip/cash': '日幣 換匯 外幣 換錢 韓元 美金',
  'trip/ticket': '門票 滑雪 御守 樂園 博物館 一日遊',
  'trip/shop': '伴手禮 免稅 藥妝 唐吉訶德',
  'trip/net': 'esim 網卡 不便險 旅平險 漫遊',
  'home/rent': '房租 租金 管理費 房貸',
  'home/utility': '電費 水費 瓦斯 瓦斯費',
  'bill/phone': '電信 電話費 網路費 手機費 中華電信 台灣大哥大 遠傳',
  'bill/insure': '保險 保費',
  'bill/tax': '稅 稅金 所得稅 牌照稅 燃料稅 地價稅 房屋稅',
  'subs/tool': 'claude chatgpt github icloud notion adobe googleone',
  'subs/media': 'netflix spotify youtube yt disney kkbox 動畫瘋 applemusic',
  'subs/member': '會員 年費 uberone costco 酷澎',
};
/** Words that say this only on a trip: at home 教練 is a gym and 網路 a bill. */
const AWAY: Record<string, string> = {
  'trip/ride': '特快 電車 地鐵 巴士 列車 渡輪 周遊券',
  'trip/stay': 'inn 溫泉 膠囊',
  'trip/ticket': '破冰船 流冰 遊船 觀光船 遊覽 導覽 體驗 教練 雪具 雪票 浮潛 潛水 衝浪 展望台 動物園 水族館 美術館 神社 城堡 入場 入園 按摩',
  'trip/shop': '物販 紀念品 土產 名產',
  'trip/net': '網路 sim',
};
/** On a trip everyday words sort by what they are for there. */
const ON_TRIP: Record<string, string> = { food: 'trip/eat', move: 'trip/ride', goods: 'trip/shop', wear: 'trip/shop', gear: 'trip/shop', fun: 'trip/ticket', bill: 'trip/net' };

const read = (words: Record<string, string>, away: boolean) => Object.entries(words).flatMap(([id, list]) => list.split(' ').map((w) => ({ id, big: id.split('/')[0], word: fold(w), away })));
const LOOKUP = [...read(AWAY, true), ...read(WORDS, false)];
/** Words of one character that say it anywhere in a name: tea shops have 茶 in front as often as at the end, and 滷 and 炸 come before what was cooked. */
const ANYWHERE = '茶滷炸';
/** What may follow any other word of one character for it to still say what the thing is: 鍋物, 麵店, 飯加蛋. */
const AFTER = /^($|[店館所屋攤鋪坊品物類飲湯子條線加]|\P{Script=Han})/u;

/** Where a word last ends in a name, not counting spaces, or -1 when the name does not hold it. */
function endOf(word: string, name: string, spaced: string): number {
  if (/^[a-z0-9-]{1,4}$/.test(word)) {
    // Short Latin words must stand alone, or `net` would be found in `netflix`.
    const at = [...spaced.matchAll(new RegExp(`(?<![a-z0-9])${word}(?![a-z0-9])`, 'g'))].at(-1);
    return at ? fold(spaced.slice(0, at.index)).length + word.length : -1;
  }
  const end = name.lastIndexOf(word) + word.length;
  // One character is part of another word more often than not, unless it comes last: 破冰船 is no 冰.
  return end < word.length || (word.length === 1 && !ANYWHERE.includes(word) && !AFTER.test(name.slice(end))) ? -1 : end;
}

/**
 * Guesses the category of a name never recorded before. The longest word it
 * holds decides, and of two as long the later one, since what a thing is comes
 * last in Chinese: 牛肉鍋貼 is 鍋貼. With `within`, only those big categories.
 */
export function guess(note: string, within?: readonly string[]): string | null {
  const name = fold(note), spaced = note.normalize('NFKC').toLowerCase(), trip = within?.includes('trip');
  let best: { id: string; big: string; size: number; end: number } | null = null;
  for (const w of LOOKUP) {
    // A trip's own words are looked at together with everyday ones.
    if (w.away ? !trip : within && !within.includes(w.big) && !(trip && ON_TRIP[w.big])) continue;
    const end = endOf(w.word, name, spaced);
    if (end < 0) continue;
    // A short Latin name says no more than a Chinese one of two characters: 7-11 咖啡 is coffee, like 全家咖啡.
    const size = /^[a-z0-9-]{3,4}$/.test(w.word) && name !== w.word ? 2 : w.word.length;
    if (!best || size > best.size || (size === best.size && end > best.end)) best = { id: w.id, big: w.big, size, end };
  }
  if (!best) return null;
  return within && !within.includes(best.big) ? ON_TRIP[best.big] : best.id;
}

/**
 * The category each name was last given, so one correction is enough. What was
 * changed last counts, and among records made at once the newest day.
 */
export function learned(entries: Entry[]): Map<string, string> {
  const last = new Map<string, Entry>();
  for (const e of entries) {
    const name = fold(e.note);
    if (e.deleted || !name) continue;
    const key = `${e.kind} ${name}`, before = last.get(key);
    if (!before || later(e, before) > 0) last.set(key, e);
  }
  return new Map([...last].map(([k, e]) => [k, e.categoryId]));
}

const later = (a: Entry, b: Entry) => a.updatedAt - b.updatedAt || (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? ''));

const BRANCH = /^(.{2,}?)[\s\-_~(【[]+([^\s()【】[\]]{1,8}(?:店|門市|館|櫃|分公司))[)】\]]?$/u;
/** The same with nothing in between. Only for a name known already, since where it ends can't be told. */
const TIGHT = /^(?:\p{Script=Han}{2}店|\p{Script=Han}{1,6}(?:門市|分店))$/u;
const bare = new Map<string, string>();

/** 「小巷子 車站店」 is 「小巷子」. What comes last may also say what a shop sells, as in 「阿明 牛肉麵店」, and then it stays. */
export function withoutBranch(name: string): string {
  let s = bare.get(name);
  if (s === undefined) {
    const m = BRANCH.exec(name.normalize('NFKC').trim());
    bare.set(name, s = m && !guess(m[2]) ? m[1].trim() : name.trim());
  }
  return s;
}

/** What chains are called here, and what a card payment may call them. The first is what to write where none was written before. */
const CHAINS = new Map([
  '7-11 711 7-eleven 7eleven 統一超商 小七 セブン-イレブン セブンイレブン', '全家 familymart 全家familymart 全家便利商店 ファミリーマート', '萊爾富 hi-life hilife 萊爾富便利商店', 'OK超商 okmart ok-mart ok便利商店',
  '全聯 pxmart px-mart 全聯福利中心', '家樂福 carrefour', '好市多 costco costcowholesale', '麥當勞 mcdonald\'s mcdonald’s mcdonalds', '肯德基 kfc', '摩斯 mosburger 摩斯漢堡', '漢堡王 burgerking', '星巴克 starbucks starbuckscoffee',
  '路易莎 louisa louisacoffee 路易莎咖啡', '屈臣氏 watsons watson\'s', '康是美 cosmed', '寶雅 poya', '大創 daiso', '無印良品 muji', '宜得利 nitori', '高鐵 thsr 台灣高鐵 台灣高速鐵路',
  'foodpanda 富胖達',
].flatMap((line) => line.split(' ').map((name, _, [first]) => [fold(name), first] as const)));
/** Names that a card payment goes on with whatever it likes: UBER *EATS PENDING. */
const GOES_ON: [RegExp, string][] = [[/^(?:uber\*?eats[a-z.*]*|優食(?:台灣|臺灣)?.*)$/, 'Uber Eats'], [/^(?:uber\*?trip[a-z.*]*|優步.*)$/, 'Uber']];
const chainName = (folded: string): string | undefined => CHAINS.get(folded) ?? GOES_ON.find(([is]) => is.test(folded))?.[1];
const chain = (folded: string): string => fold(chainName(folded) ?? folded);

/** What a payment may have been for when the name says two things. */
export interface Way { label: string; note: string; categoryId: string }
/** Companies that write one name for all they sell. Which it was only the person knows, and no record from before tells. */
const TWO_WAYS: { is: RegExp; ways: Way[] }[] = [
  { is: /^uber(?:\*?(?:taiwan|tw|b\.?v\.?|pending|help\.uber\.com|\.com))*\*?$/, ways: [{ label: '叫車', note: 'Uber', categoryId: 'move/taxi' }, { label: '外送', note: 'Uber Eats', categoryId: 'food/meal' }] },
];
export const waysOf = (shop: string): Way[] => TWO_WAYS.find((x) => x.is.test(fold(shop)))?.ways ?? [];
/** A payment that waits to be told which of two it was. */
export const undecided = (e: Entry): boolean => !!e.check && !e.note.trim() && waysOf(e.notice?.shop ?? '').length > 0;

/** The last record of the same shop at another branch, with the branch left out, or by another name of the chain. */
export function otherBranch(shop: string, entries: Entry[]): Entry | undefined {
  const all = fold(shop), base = chain(fold(withoutBranch(shop)));
  let last: Entry | undefined;
  if (!all) return last;
  for (const e of entries) {
    if (e.deleted || e.kind !== 'expense' || !e.note.trim()) continue;
    const name = fold(withoutBranch(e.note)), rest = name.length > 1 && all.startsWith(name) ? all.slice(name.length) : '';
    if ((chain(name) === base || (TIGHT.test(rest) && !guess(rest))) && (!last || later(e, last) > 0)) last = e;
  }
  return last;
}

/**
 * What to call a shop that a message named: as it was called before, or else
 * by its name without the branch, or what the chain is called here. One that was given another name by hand keeps
 * it, as long as that was the same each time: it may have been what was bought.
 * Empty when the name says two things.
 */
export function nameFor(shop: string, entries: Entry[]): string {
  if (waysOf(shop).length) return '';
  const want = fold(shop), live = entries.filter((e) => !e.deleted && e.kind === 'expense' && e.note.trim()).sort(later);
  if (!want) return '';
  const exact = live.findLast((e) => fold(e.note) === want);
  if (exact) return exact.note.trim();
  // A chain sells all sorts, so what one payment there was called is not its name.
  const bareName = fold(withoutBranch(shop)), told = chainName(bareName) ? [] : live.filter((e) => e.notice?.shop && fold(e.notice.shop) === want);
  if (told.length && told.every((e) => fold(e.note) === fold(told[0].note))) return told.at(-1)!.note.trim();
  const before = otherBranch(shop, live);
  return before ? withoutBranch(before.note) : chainName(bareName) ?? withoutBranch(shop);
}

/**
 * The records to learn from: those of trips while on one, and otherwise the
 * rest, so ramen in Sapporo does not turn ramen at home into travel.
 */
export function relevant(entries: Entry[], cats: Category[], onTrip: boolean): Entry[] {
  const buckets = bucketsOf(cats);
  return entries.filter((e) => ((e.bucket ?? buckets.get(e.categoryId)) === 'travel') === onTrip);
}

/** 輸入名稱時帶出大小分類: what it was given last time, at any branch, or else a guess. Null when there is nothing to go by. */
export function categoryFor(note: string, entries: Entry[], cats: Category[], onTrip = false): string | null {
  const usable = new Set(cats.filter((c) => !c.deleted).map((c) => c.id));
  const past = relevant(entries, cats, onTrip), known = learned(past).get(`expense ${fold(note)}`) ?? otherBranch(note, past)?.categoryId;
  const id = known && usable.has(known) ? known : onTrip ? guess(note, ['trip']) ?? 'trip' : guess(note);
  if (!id) return null;
  return usable.has(id) ? id : usable.has(id.split('/')[0]) ? id.split('/')[0] : null;
}

export interface Mixed {
  note: string;
  /** Most used first. */
  uses: { categoryId: string; count: number }[];
}

/** Names recorded under more than one category, to be put right together. */
export function mixedNames(entries: Entry[]): Mixed[] {
  const live = entries.filter((e) => !e.deleted && e.kind === 'expense' && e.note.trim());
  return [...Map.groupBy(live, (e) => fold(e.note)).values()]
    .map((list) => ({
      note: list[0].note.trim(),
      uses: [...Map.groupBy(list, (e) => e.categoryId)].map(([categoryId, xs]) => ({ categoryId, count: xs.length })).sort((a, b) => b.count - a.count),
    }))
    .filter((m) => m.uses.length > 1);
}
