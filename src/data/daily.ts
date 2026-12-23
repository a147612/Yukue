import { today } from '../core/dates.ts';
import { due, entryFor } from '../core/recurring.ts';
import { getBook, saveAsPlanned, type Change } from './store.ts';

/** Records what is set to be recorded without asking. Runs on opening, on coming back, and on a new day. */
export function recordDue(): number {
  const b = getBook();
  const { record } = due(b.recurring, b.entries, today());
  if (record.length) void saveAsPlanned(record.map((d) => ({ kind: 'entry', rec: entryFor(d, Date.parse(d.date)) }) as Change));
  return record.length;
}
