/**
 * The records ゆくえ keeps. Every record syncs on its own, newest change wins,
 * so nothing here holds a value that can be worked out from other records.
 * Amounts are 台幣元, with at most two decimals.
 */

/** 'YYYY-MM-DD', the day on the phone's own clock. */
export type Day = string;
/** 'YYYY-MM' */
export type Month = string;

export interface Base {
  id: string;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

/**
 * Where money goes before 「這個月還能花」 is worked out.
 * fixed 固定花費, daily 日常, travel 旅遊 (paid from the travel fund).
 */
export type Bucket = 'fixed' | 'daily' | 'travel';

/** saving 存下來: put aside, such as a monthly purchase of a fund. The money is still mine, so it is no spending, and taking it back is no income. */
export type EntryKind = 'expense' | 'income' | 'saving';

export interface Category extends Base {
  name: string;
  kind: EntryKind;
  /** Set on a small category: the big one it belongs to. There are two levels, no more. */
  parentId?: string;
  /** Absent on a small one: the same as its big one. On a big one: daily. */
  bucket?: Bucket;
  /** Id of a category that came with the app, to borrow its icon. */
  icon?: string;
  sortOrder: number;
}

export interface Payment extends Base {
  /** 現金, 星海卡… LINE Pay and Apple Pay are the card they charge. */
  name: string;
  type: 'cash' | 'card';
  /** Cards only: 結帳日, and the credit limit. */
  statementDay?: number;
  creditLimit?: number;
  /** Cards only: 國外交易手續費 in %. Absent: FEE_RATE in abroad.ts. 0: the card takes none. */
  feeRate?: number;
  sortOrder: number;
}

export type EntrySource = 'manual' | 'import' | 'recurring' | 'notice' | 'claude';

/** 幫別人墊: a part of a payment that someone else is to pay back. */
export interface Fronted {
  amount: number;
  /** Who. Absent: not said. */
  person?: string;
  /** The day it came back. That is no income. */
  returnedOn?: Day;
}

export interface Entry extends Base {
  kind: EntryKind;
  date: Day;
  /** 'HH:mm' */
  time?: string;
  /** What it cost me, a fee for paying abroad included. */
  amount: number;
  /** 拿回來: what was put aside came back, by selling some. Only on a saving, and the amount stays above zero. */
  back?: boolean;
  /** How much of the amount was 國外交易手續費. Present, if only as 0, on a card payment abroad. */
  fee?: number;
  /** 公司補助: what the card was charged besides, and someone else pays. It is not in the amount, but the fee is taken on it too. */
  covered?: number;
  /** 幫別人墊: paid along with it for others. Like `covered`, not in the amount, and the fee on it is mine. */
  fronted?: Fronted[];
  /** A small category, or a big one when it is not sorted further. */
  categoryId: string;
  /** null: not known, as in every record from the old app. */
  paymentId: string | null;
  note: string;
  source: EntrySource;
  /** Overrides the category's bucket for this one entry. */
  bucket?: Bucket;
  /** Set when a recurring item made it: which item, and for which day. */
  recurringId?: string;
  occurrence?: Day;
  tripId?: string;
  /** What was charged abroad. `amount` stays in 台幣. */
  foreign?: { currency: string; amount: number };
  /** Written from a notification: which app sent it, its words, and the shop as it was named in one of them. */
  notice?: { from: string; text: string; shop?: string };
  /** Recorded without anyone looking. Counts as spent, and asks to be looked at. */
  check?: boolean;
  /** The day it was ticked off against a card statement. */
  reconciledOn?: Day;
}

/** day and month count from 1; weekdays from 0 (Sunday). Day 31 means the last day in shorter months. */
export type Rule =
  | { every: 'week'; weekdays: number[] }
  | { every: 'month'; interval: number; day: number }
  | { every: 'year'; month: number; day: number };

export interface Recurring extends Base {
  name: string;
  kind: EntryKind;
  amount: number;
  /** Both as on an entry. */
  fee?: number;
  covered?: number;
  categoryId: string;
  paymentId: string | null;
  bucket: Bucket;
  rule: Rule;
  /** auto: recorded without asking. ask: waits for a yes, and the amount can be changed. */
  mode: 'auto' | 'ask';
  /** The first day it was paid, which may be long before it was added here, and the last if it has stopped. */
  start: Day;
  end?: Day;
  /** Days answered with 略過. */
  skipped?: Day[];
}

export interface Instalment extends Base {
  name: string;
  total: number;
  count: number;
  /** The month of the first instalment. */
  firstMonth: Month;
  categoryId: string;
  paymentId: string;
}

/** The targets set in one month. They hold until a later month sets new ones. */
export interface Budget extends Base {
  month: Month;
  /** 總額: all that may go out in the month, fixed costs included. Absent: as much as comes in. */
  total?: number;
  /** Expected income. Absent: worked out from recurring income and what came in. */
  income?: number;
  /** Put aside for travel each month. */
  travelFund: number;
  /** Category id to monthly target. A small category can have a cap of its own inside its big one. */
  limits: Record<string, number>;
}

export interface Book {
  entries: Entry[];
  categories: Category[];
  payments: Payment[];
  recurring: Recurring[];
  instalments: Instalment[];
  budgets: Budget[];
}
