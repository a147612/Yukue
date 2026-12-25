import { undecided } from '../core/categories.ts';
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

/** What to call a record: a payment still waiting to be told what it was for goes by what the message said. */
export const nameOf = (e: Entry, cat?: Category): string => e.note || (undecided(e) && e.notice?.shop) || cat?.name || '沒有分類';

/** One record in a list. A tap opens it. With `date` it is a line of a `dated` list, where dates and categories each have a column of their own. */
export function EntryRow({ e, cat, date }: { e: Entry; cat?: Category; date?: string }) {
  const name = nameOf(e, cat), saving = e.kind === 'saving';
  const about = [saving && (e.back ? '拿回來' : '存下來'), frontedLine(e) || (e.note ? cat?.name : '')];
  return (
    <button type="button" className="entry" onClick={() => openEntry({ is: 'edit', entry: e })}>
      <Tinted cat={cat} />
      {date
        ? <><span className="entry-name">{name}</span><span className="sub">{date}</span><span className="sub">{about.filter(Boolean).join('　')}</span></>
        : <span className="entry-name"><span>{name}</span><span className="sub">{[...about, !e.fronted?.length && e.time].filter(Boolean).join('　')}</span></span>}
      <span className={cx('entry-amt', saving && 'aside')}>{e.kind === 'income' ? '+' : ''}{yuan(e.amount)}</span>
    </button>
  );
}
