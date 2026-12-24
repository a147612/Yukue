import { useMemo, useState } from 'react';
import { bigOf } from '../core/categories.ts';
import { cost, sum } from '../core/money.ts';
import { fold } from '../core/text.ts';
import type { Book, Bucket, Category, Entry } from '../core/types.ts';
import { newId, save, stamp, useBook, type Change } from '../data/store.ts';
import { CategoryIcon, hue, Icon } from '../ui/Icons.tsx';
import { yuan } from '../ui/format.ts';
import { Chip, LinkRow, Panel, Seg, Sheet, SureButton, TopBar } from '../ui/parts.tsx';
import { bigs, categoryName, CategoryPicker, smalls, Tinted } from '../ui/pickers.tsx';
import { say } from '../ui/toast.ts';

export function Categories() {
  const book = useBook();
  const [draft, setDraft] = useState<Category | null>(null);
  const loose = useMemo(() => unsorted(book), [book]);
  const make = (more: Partial<Category>): Category => ({ id: newId(), createdAt: 0, updatedAt: 0, name: '', kind: 'expense', sortOrder: Math.max(0, ...book.categories.map((c) => c.sortOrder + 1)), ...more });
  return (
    <>
      <TopBar title="分類" />
      <div className="page-cols">
        {loose.length > 0 && <Panel className="slim"><LinkRow href="/settings/categories/sort" icon={<span className="chip"><Icon name="tag" size={19} /></span>} name="整理沒有細分的名字" note="選一次，同樣名字的全部一起改" value={loose.length} /></Panel>}
        {bigs(book.categories).map((c) => (
          <Panel key={c.id} className="cat-panel">
            <button type="button" className="row link" onClick={() => setDraft(c)}><Chip cat={c} /><span className="row-main"><span>{c.name}</span><span className="sub">{{ daily: '從日常扣', fixed: '算固定花費', travel: '從旅遊基金扣' }[c.bucket ?? 'daily']}</span></span><Icon name="next" size={16} width={1.6} /></button>
            <div className="wrap-row">
              {smalls(book.categories, c.id).map((s) => <button key={s.id} type="button" className="pill" onClick={() => setDraft(s)}><Tinted cat={s} size={16} />{s.name}</button>)}
              <button type="button" className="pill clear" aria-label={`在${c.name}加小分類`} onClick={() => setDraft(make({ parentId: c.id }))}><Icon name="plus" size={16} width={1.6} />加</button>
            </div>
          </Panel>
        ))}
        {([['income', '收入'], ['saving', '存下來']] as const).map(([kind, title]) => (
          <Panel key={kind} title={title}>
            <div className="wrap-row">{bigs(book.categories, kind).map((s) => <button key={s.id} type="button" className="pill" onClick={() => setDraft(s)}><Tinted cat={s} size={16} />{s.name}</button>)}
              <button type="button" className="pill clear" aria-label={`加${title}的分類`} onClick={() => setDraft(make({ kind }))}><Icon name="plus" size={16} width={1.6} />加</button></div>
          </Panel>
        ))}
        <button type="button" className="add-row" onClick={() => setDraft(make({ bucket: 'daily' }))}><Icon name="plus" size={18} width={1.6} />加一個大分類</button>
      </div>
      <Sheet open={!!draft} onClose={() => setDraft(null)} title={draft?.createdAt ? '改分類' : draft?.parentId ? '加小分類' : '加分類'}>{draft && <Editor key={draft.id} book={book} first={draft} onDone={() => setDraft(null)} />}</Sheet>
    </>
  );
}

function Editor({ book, first, onDone }: { book: Book; first: Category; onDone: () => void }) {
  const isNew = !first.createdAt;
  const [d, setD] = useState(first);
  const set = (more: Partial<Category>) => setD((x) => ({ ...x, ...more }));
  const used = book.entries.filter((e) => !e.deleted && e.categoryId === first.id).length;
  const hasSmall = smalls(book.categories, first.id).length > 0;
  const submit = () => {
    if (!d.name.trim()) return;
    const at = stamp();
    const { undo } = save([{ kind: 'category', rec: { ...d, name: d.name.trim(), createdAt: first.createdAt || at, updatedAt: at } }]);
    onDone();
    say(isNew ? `加好了，${d.name.trim()}` : '改好了', undo);
  };
  // What was recorded under a small category goes up to its big one, so no record is left without a place.
  const remove = () => {
    const changes: Change[] = [{ kind: 'category', rec: { ...first, deleted: true } }];
    if (first.parentId) {
      const categoryId = first.parentId, here = (x: { deleted?: boolean; categoryId: string }) => !x.deleted && x.categoryId === first.id;
      changes.push(
        ...book.entries.filter(here).map((e) => ({ kind: 'entry', rec: { ...e, categoryId } }) as const),
        ...book.recurring.filter(here).map((r) => ({ kind: 'recurring', rec: { ...r, categoryId } }) as const),
        ...book.instalments.filter(here).map((i) => ({ kind: 'instalment', rec: { ...i, categoryId } }) as const),
      );
    }
    const { undo } = save(changes);
    onDone();
    say(`拿掉了 ${first.name}`, undo);
  };
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <input className="field" aria-label="名字" placeholder="分類的名字" value={d.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" />
      {!d.parentId && d.kind === 'expense' && <Seg label="從哪裡扣" options={[{ id: 'daily', name: '日常' }, { id: 'fixed', name: '固定花費' }, { id: 'travel', name: '旅遊基金' }]} value={d.bucket ?? 'daily'} onChange={(bucket: Bucket) => set({ bucket })} />}
      {d.parentId && <label className="line"><span>放在</span><select value={d.parentId} onChange={(e) => set({ parentId: e.target.value })}>{bigs(book.categories).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      {isNew && <IconChoice d={d} set={set} />}
      {!isNew && used > 0 && <p className="note">{first.parentId ? `有 ${yuan(used)} 筆在這裡。拿掉的話，它們會改放到${categoryName(book.categories, first.parentId)}。` : `有 ${yuan(used)} 筆在這裡。`}</p>}
      <div className="entry-end sticky">
        {!isNew && !(first.parentId ? false : hasSmall || used) && <SureButton className="save-side" sure="真的拿掉" onSure={remove}>拿掉</SureButton>}
        <button type="submit" className="save" disabled={!d.name.trim()}>{!d.name.trim() ? '寫個名字' : isNew ? '加進來' : '改好了'}</button>
      </div>
    </form>
  );
}

const ICONS = ['food/meal', 'food/tea', 'food/dine', 'food/cafe', 'food/sweet', 'food/bar', 'move', 'move/taxi', 'move/rail', 'goods/clean', 'goods/house', 'wear', 'wear/shoes', 'wear/hair', 'gear/device', 'fun/live', 'fun/game', 'fun/film', 'learn', 'learn/score', 'health', 'health/drug', 'gift', 'gift/donate', 'trip', 'trip/stay', 'home', 'home/utility', 'bill', 'bill/insure', 'subs', 'invest', 'stash', 'other'];
const IconChoice = ({ d, set }: { d: Category; set: (more: Partial<Category>) => void }) => (
  <div role="group" aria-label="圖示" className="icon-grid">
    {ICONS.map((id) => <button key={id} type="button" className="round" aria-label={id} aria-pressed={d.icon === id} style={{ color: hue({ id }) }} onClick={() => set({ icon: id })}><CategoryIcon cat={{ id, icon: id }} size={20} /></button>)}
  </div>
);

interface Loose { key: string; note: string; big: string; list: Entry[]; total: number }

/** Names whose records sit in a big category that has small ones, the most used first. */
function unsorted(book: Book): Loose[] {
  const big = bigOf(book.categories), split = new Set(book.categories.filter((c) => !c.deleted && c.parentId).map((c) => c.parentId!));
  const list = book.entries.filter((e) => !e.deleted && e.kind === 'expense' && split.has(e.categoryId) && big.get(e.categoryId) === e.categoryId);
  return [...Map.groupBy(list, (e) => `${e.categoryId} ${fold(e.note)}`)]
    .map(([key, xs]) => ({ key, note: xs[0].note.trim(), big: xs[0].categoryId, list: xs, total: sum(xs.map(cost)) }))
    .sort((a, b) => b.list.length - a.list.length || b.total - a.total);
}

export function SortNames() {
  const book = useBook(), loose = useMemo(() => unsorted(book), [book]);
  const [open, setOpen] = useState<Loose | null>(null);
  const put = (categoryId: string) => {
    // A big category only opens its small ones; one with none is a choice by itself.
    if (smalls(book.categories, categoryId).length) { setOpen({ ...open!, big: categoryId }); return; }
    const { undo } = save(open!.list.map((e) => ({ kind: 'entry', rec: { ...e, categoryId } })));
    setOpen(null);
    say(`${open!.note || '沒有名字的'} ${open!.list.length} 筆放到${categoryName(book.categories, categoryId)}`, undo);
  };
  return (
    <>
      <TopBar title="整理名字" />
      <div className="page-cols">
        <Panel title={loose.length ? `還有 ${loose.length} 個名字` : '都整理好了'}>
          {loose.slice(0, 60).map((x) => <LinkRow key={x.key} icon={<Chip cat={book.categories.find((c) => c.id === x.big)} />} name={x.note || '沒有名字'} note={`${x.list.length} 筆，${categoryName(book.categories, x.big)}`} value={yuan(x.total)} onClick={() => setOpen(x)} />)}
        </Panel>
      </div>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open ? `${open.note || '沒有名字的'}是哪一種？` : ''}>
        {open && <div className="form"><CategoryPicker cats={book.categories} kind="expense" value={open.big} onChange={put} /></div>}
      </Sheet>
    </>
  );
}
