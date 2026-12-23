import type { Category, Entry } from '../core/types.ts';
import { yuan } from '../ui/format.ts';
import { Tinted } from '../ui/pickers.tsx';
import { openEntry } from './sheet.ts';

/** One record in a list. A tap opens it. */
export function EntryRow({ e, cat, date }: { e: Entry; cat?: Category; date?: string }) {
  const name = e.note || cat?.name || '沒有分類';
  return (
    <button type="button" className="entry" onClick={() => openEntry({ is: 'edit', entry: e })}>
      <Tinted cat={cat} />
      <span className="entry-name"><span>{name}</span><span className="sub">{[date, e.note ? cat?.name : '', !date && e.time].filter(Boolean).join('　')}</span></span>
      <span className="entry-amt">{e.kind === 'income' ? '+' : ''}{yuan(e.amount)}</span>
    </button>
  );
}
