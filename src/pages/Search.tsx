import { useMemo, useState } from 'react';
import { fold } from '../core/text.ts';
import { aside, cost, paidOut, sum } from '../core/money.ts';
import { useBook } from '../data/store.ts';
import { dayInList, newestFirst, whole, yuan } from '../ui/format.ts';
import { useToday } from '../ui/hooks.ts';
import { Panel, TopBar } from '../ui/parts.tsx';
import { EntryRow } from '../entry/EntryRow.tsx';

export function Search() {
  const book = useBook(), now = useToday();
  const [text, setText] = useState('');
  const cats = useMemo(() => new Map(book.categories.map((c) => [c.id, c])), [book.categories]);
  const list = useMemo(() => {
    const want = text.trim().split(/\s+/).map(fold).filter(Boolean);
    if (!want.length) return [];
    return book.entries.filter((e) => {
      if (e.deleted) return false;
      const c = cats.get(e.categoryId), all = fold([e.note, c?.name, cats.get(c?.parentId ?? '')?.name, e.amount, paidOut(e), e.date, ...(e.fronted ?? []).map((f) => f.person)].join('|'));
      return want.every((w) => all.includes(w));
    }).sort(newestFirst);
  }, [book.entries, cats, text]);
  const spent = list.filter((e) => e.kind === 'expense'), saved = list.filter((e) => e.kind === 'saving');
  const totals = [(spent.length > 0 || !saved.length) && `花了 ${whole(sum(spent.map(cost)))} 元`, saved.length > 0 && `存下來 ${whole(sum(saved.map(aside)))} 元`].filter(Boolean).join('，');
  return (
    <>
      <TopBar title="找紀錄" />
      <div className="page-cols one">
        <input className="field" type="search" aria-label="找紀錄" placeholder="名字、分類、金額或日期" value={text} onChange={(e) => setText(e.target.value)} autoFocus autoComplete="off" enterKeyHint="search" />
        {text.trim() && (
          <Panel title={list.length ? `${yuan(list.length)} 筆` : '沒有找到'} note={list.length ? totals : ''}>
            <div className="dated">{list.slice(0, 200).map((e) => <EntryRow key={e.id} e={e} cat={cats.get(e.categoryId)} date={dayInList(e.date, now)} />)}</div>
            {list.length > 200 && <p className="none">只列出最近 200 筆，多打幾個字可以找得更準</p>}
          </Panel>
        )}
      </div>
    </>
  );
}
