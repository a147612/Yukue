import { monthIndex } from './dates.ts';
import { sum } from './money.ts';
import type { Instalment, Month } from './types.ts';

/** Each instalment in 元. What does not divide evenly goes on the first one. */
export function amounts(i: Instalment): number[] {
  const each = Math.floor(i.total / i.count);
  return Array.from({ length: i.count }, (_, n) => (n === 0 ? sum([i.total, -each * (i.count - 1)]) : each));
}

/** 1 for the first instalment; 0 before it starts; count + 1 once it is over. */
export function numberIn(i: Instalment, m: Month): number {
  return Math.max(0, Math.min(i.count + 1, monthIndex(m) - monthIndex(i.firstMonth) + 1));
}

export function dueIn(i: Instalment, m: Month): number {
  return amounts(i)[numberIn(i, m) - 1] ?? 0;
}

/** 還佔用的額度: what is not billed yet after month m. */
export function creditHeld(i: Instalment, m: Month): number {
  return sum(amounts(i).slice(numberIn(i, m)));
}
