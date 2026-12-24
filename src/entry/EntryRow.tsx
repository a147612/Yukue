import { frontedIn } from '../core/money.ts';
import type { Category, Entry } from '../core/types.ts';
import { cx } from '../ui/parts.tsx';
import { yuan } from '../ui/format.ts';
import { Tinted } from '../ui/pickers.tsx';
import { openEntry } from './sheet.ts';

/** 幫小明、小華墊 800, or 幫別人墊 when it does not say who for all of it. */
export function frontedLine(e: Entry): string {
  if (!e.fronted?.length) return '';
  const who = e.fronted.map((f) => f.person);
  return `幫${who.every(Boolean) ? [...new Set(who)].join('、') : '別人'}墊 ${yuan(frontedIn(e))}${e.fronted.every((f) => f.returnedOn) ? '，還了' : ''}`;
}

/** One record in a list. A tap opens it. */
export function EntryRow({ e, cat, date }: { e: Entry; cat?: Category; date?: string }) {
  const name = e.note || cat?.name || '沒有分類', saving = e.kind === 'saving';
  return (
    <button type="button" className="entry" onClick={() => openEntry({ is: 'edit', entry: e })}>
      <Tinted cat={cat} />
      <span className="entry-name"><span>{name}</span><span className="sub">{[date, saving && (e.back ? '拿回來' : '存下來'), frontedLine(e) || (e.note ? cat?.name : ''), !date && !e.fronted?.length && e.time].filter(Boolean).join('　')}</span></span>
      <span className={cx('entry-amt', saving && 'aside')}>{e.kind === 'income' ? '+' : ''}{yuan(e.amount)}</span>
    </button>
  );
}
