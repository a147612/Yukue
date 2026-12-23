import { useRef, useState } from 'react';
import { toBackup, toCsv } from '../core/backup.ts';
import { importOld, type OldImport } from '../core/importOld.ts';
import { sum } from '../core/money.ts';
import type { Entry } from '../core/types.ts';
import { fileName, give, restore } from '../data/files.ts';
import { getBook, save, stamp, useBook, type Change } from '../data/store.ts';
import { Icon } from '../ui/Icons.tsx';
import { dayName, whole, yuan } from '../ui/format.ts';
import { LinkRow, Panel, TopBar } from '../ui/parts.tsx';
import { say } from '../ui/toast.ts';
import { notYet } from './Recurring.tsx';

interface Ready { files: string[]; entries: Entry[]; categories: OldImport['categories']; problems: { file: string; line: number; reason: string }[]; already: number }

/** Reads the chosen files and shows what is in them. Nothing is written before the person says so. */
async function look(files: File[]): Promise<Ready> {
  const book = getBook(), at = stamp(), have = new Set(book.entries.map((e) => e.id));
  const live = new Set(book.entries.filter((e) => !e.deleted).map((e) => e.id));
  // A .json next to the exports may say where one's own shops go: { "name": "category id" }.
  let names: Record<string, string> = {};
  for (const f of files.filter((x) => /\.json$/i.test(x.name))) names = { ...names, ...(JSON.parse(await f.text()) as Record<string, string>) };
  const out: Ready = { files: [], entries: [], categories: [], problems: [], already: 0 };
  for (const f of files.filter((x) => !/\.json$/i.test(x.name))) {
    const r = importOld(await f.text(), [...book.categories, ...out.categories], at, names);
    out.files.push(f.name);
    out.categories.push(...r.categories);
    out.problems.push(...r.problems.map((p) => ({ file: f.name, ...p })));
    // One record deleted by hand stays deleted; a whole import that was undone can come back.
    const undone = r.entries.every((e) => !live.has(e.id));
    for (const e of r.entries) { if (have.has(e.id) && !undone) out.already++; else { have.add(e.id); live.add(e.id); out.entries.push(e); } }
  }
  return out;
}

export function Data() {
  const book = useBook(), live = book.entries.filter((e) => !e.deleted).length;
  const csv = useRef<HTMLInputElement>(null), backup = useRef<HTMLInputElement>(null);
  const [ready, setReady] = useState<Ready | null>(null);
  const [done, setDone] = useState(false);
  const pick = async (list: FileList | null) => {
    if (!list?.length) return;
    try { setReady(await look([...list])); setDone(false); } catch { say('檔案讀不出來，請確認是罐頭記帳匯出的 CSV'); }
  };
  const bring = async () => {
    const { undo, done: saved } = save([...ready!.categories.map((rec) => ({ kind: 'category', rec }) as Change), ...ready!.entries.map((rec) => ({ kind: 'entry', rec }) as Change)]);
    setDone(true);
    try { await saved; } catch { return; }
    say(`匯入了 ${yuan(ready!.entries.length)} 筆`, undo);
  };
  const putBack = async (list: FileList | null) => {
    if (!list?.length) return;
    try { const n = await restore(await list[0].text()); say(n ? `放回了 ${yuan(n)} 筆` : '備份裡的都已經在這裡了'); } catch (e) { say((e as Error).message); }
  };
  const days = ready?.entries.map((e) => e.date).sort() ?? [];
  const total = (k: Entry['kind']) => whole(sum(ready!.entries.filter((e) => e.kind === k).map((e) => e.amount)));
  const found = done ? notYet(book).length : 0;
  const span = (d: string) => `${d.slice(0, 4)} 年 ${dayName(d)}`;
  return (
    <>
      <TopBar title="匯入和匯出" />
      <div className="page-cols">
        <Panel title="從罐頭記帳搬過來">
          {!ready && <p className="explain">選罐頭記帳匯出的 CSV，可以一次選好幾個。先看內容，按下匯入才會放進來；同一個檔案匯入兩次也不會重複。</p>}
          {ready && !done && (
            <div className="found">
              {ready.entries.length > 0
                ? <><p className="big-line">{yuan(ready.entries.length)} 筆</p><p className="explain">{span(days[0])}到 {span(days.at(-1)!)}，支出 {total('expense')}，收入 {total('income')}</p></>
                : <p className="explain">{ready.already ? '這些紀錄都已經在這裡了。' : '沒有找到紀錄。'}</p>}
              {ready.already > 0 && ready.entries.length > 0 && <p className="explain">另外 {yuan(ready.already)} 筆已經在這裡，不會重複放。</p>}
              {ready.problems.slice(0, 5).map((p) => <p key={p.file + p.line} className="note">{p.file} 第 {p.line} 行：{p.reason}</p>)}
              {ready.problems.length > 5 && <p className="note">還有 {ready.problems.length - 5} 行讀不出來。</p>}
              {ready.entries.length > 0 && <button type="button" className="save" onClick={bring}>匯入 {yuan(ready.entries.length)} 筆</button>}
            </div>
          )}
          {done && (
            <>
              <p className="explain">匯入好了。接下來兩件事做完，預算就會準：</p>
              {found > 0 && <LinkRow href="/settings/recurring" name={`看看找到的 ${found} 項固定收支`} />}
              <LinkRow href="/settings/categories/sort" name="整理沒有細分的名字" />
            </>
          )}
          <button type="button" className="add-row" onClick={() => csv.current!.click()}><Icon name="down" size={18} width={1.5} />{ready ? '選別的檔案' : '選檔案'}</button>
          <input ref={csv} type="file" multiple accept=".csv,text/csv,.json,application/json" hidden onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} />
        </Panel>
        <Panel title="帶走一份" note={`${yuan(live)} 筆`}>
          <LinkRow icon={<span className="chip"><Icon name="up" size={19} /></span>} name="匯出成表格" note="CSV，Excel 和 Google 試算表都能開" onClick={() => void give(fileName('csv'), toCsv(book), 'text/csv')} />
          <LinkRow icon={<span className="chip"><Icon name="up" size={19} /></span>} name="存一份完整備份" note="包含預算、固定收支和分期，可以放回來" onClick={() => void give(fileName('json'), toBackup(book), 'application/json')} />
          <LinkRow icon={<span className="chip"><Icon name="down" size={19} /></span>} name="放回備份" note="之後改過的紀錄會留著現在的樣子" onClick={() => backup.current!.click()} />
          <input ref={backup} type="file" accept=".json,application/json" hidden onChange={(e) => { void putBack(e.target.files); e.target.value = ''; }} />
        </Panel>
      </div>
    </>
  );
}
