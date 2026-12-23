import type { Entry } from './types.ts';

/** Adds in 分, so 0.1 + 0.2 is 0.3. */
export function sum(xs: Iterable<number>): number {
  let cents = 0;
  for (const x of xs) cents += Math.round(x * 100);
  return cents / 100;
}

/** For sums over entries. */
export const cost = (e: Entry): number => e.amount;
