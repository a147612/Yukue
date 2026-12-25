import type { Day, Entry, Fronted } from './types.ts';

/** Adds in 分, so 0.1 + 0.2 is 0.3. */
export function sum(xs: Iterable<number>): number {
  let cents = 0;
  for (const x of xs) cents += Math.round(x * 100);
  return cents / 100;
}

/** For sums over entries. */
export const cost = (e: Entry): number => e.amount;

/** Each part of the whole in percent, rounded so that together they are 100: what falls short goes to the ones cut most. */
export function percents(parts: number[]): number[] {
  const all = sum(parts), exact = parts.map((x) => (all > 0 ? (x / all) * 100 : 0)), out = exact.map(Math.floor);
  const cut = exact.map((_, i) => i).sort((a, b) => exact[b] - out[b] - (exact[a] - out[a]));
  for (let i = 0, short = Math.round(sum(exact)) - sum(out); i < short; i++) out[cut[i]]++;
  return out;
}

/** What an entry adds to what is put aside: less than nothing when it was taken back. */
export const aside = (e: Entry): number => (e.back ? -e.amount : e.amount);

/** All that an entry holds of 幫別人墊, back already or not. */
export const frontedIn = (e: { fronted?: Fronted[] }): number => sum((e.fronted ?? []).map((f) => f.amount));
/** What went through the card or out of the purse: my part, and what someone else pays for. */
export const paidOut = (e: { amount: number; covered?: number; fronted?: Fronted[] }): number => sum([e.amount, e.covered ?? 0, frontedIn(e)]);

/** One part of an entry that was paid for someone, and where in its list it stands. */
export interface Owed { entry: Entry; at: number; amount: number; person: string; returnedOn?: Day }
/** Everything paid for others, the newest payment first. */
export const allFronted = (entries: Entry[]): Owed[] =>
  entries.filter((e) => !e.deleted && e.kind === 'expense' && e.fronted?.length)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? '') || b.createdAt - a.createdAt)
    .flatMap((entry) => entry.fronted!.map((f, at) => ({ entry, at, amount: f.amount, person: f.person ?? '', ...(f.returnedOn && { returnedOn: f.returnedOn }) })));

/** 還沒還的, by person: who owes most first, and those not named last. */
export const owedBy = (entries: Entry[]): { person: string; total: number; list: Owed[] }[] =>
  [...Map.groupBy(allFronted(entries).filter((o) => !o.returnedOn), (o) => o.person)]
    .map(([person, list]) => ({ person, total: sum(list.map((o) => o.amount)), list }))
    .sort((a, b) => +!a.person - +!b.person || b.total - a.total);

/** An entry with one part of it marked as paid back on a day, or as not paid back. */
export const returned = ({ entry, at }: Owed, on: Day | undefined): Entry =>
  ({ ...entry, fronted: entry.fronted!.map(({ returnedOn, ...f }, i) => (i !== at ? { ...f, ...(returnedOn && { returnedOn }) } : { ...f, ...(on && { returnedOn: on }) })) });
