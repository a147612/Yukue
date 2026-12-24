import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from 'react';
import { tidy } from './core/tidy.ts';
import { recordDue } from './data/daily.ts';
import { getBook, saveTidied, useBook, useReady } from './data/store.ts';
import { EntrySheet } from './entry/EntrySheet.tsx';
import { openEntry } from './entry/sheet.ts';
import { Analysis } from './pages/Analysis.tsx';
import { Budget } from './pages/Budget.tsx';
import { Cards } from './pages/Cards.tsx';
import { Categories, SortNames } from './pages/Categories.tsx';
import { Data } from './pages/Data.tsx';
import { Home } from './pages/Home.tsx';
import { Instalments } from './pages/Instalments.tsx';
import { DriveBackup } from './pages/DriveBackup.tsx';
import { HomeIcon } from './pages/HomeIcon.tsx';
import { Links } from './pages/Links.tsx';
import { Payments } from './pages/Payments.tsx';
import { Recurring } from './pages/Recurring.tsx';
import { Search } from './pages/Search.tsx';
import { Owed } from './pages/Owed.tsx';
import { Settings } from './pages/Settings.tsx';
import { Sync } from './pages/Sync.tsx';
import { Icon } from './ui/Icons.tsx';
import { dayLong } from './ui/format.ts';
import { calm, useDesk, useToday } from './ui/hooks.ts';
import { cx, ToastLine } from './ui/parts.tsx';
import { swap, usePath } from './ui/router.ts';

const TABS = [['/', '月曆', 'home'], ['/budget', '預算', 'budget'], ['/analysis', '分析', 'analysis']] as const;
const PAGES: Record<string, () => JSX.Element | null> = {
  '/': Home, '/budget': Budget, '/analysis': Analysis, '/search': Search, '/cards': Cards, '/owed': Owed,
  '/settings': Settings, '/settings/recurring': Recurring, '/settings/instalments': Instalments, '/settings/payments': Payments,
  '/settings/categories': Categories, '/settings/categories/sort': SortNames, '/settings/data': Data, '/settings/sync': Sync, '/settings/links': Links, '/settings/icon': HomeIcon, '/settings/drive': DriveBackup,
};
/** Left to right, and deeper is further right: tells which way a page moves. */
const place = (path: string) => { const i = TABS.findIndex((t) => t[0] === path); return i >= 0 ? i : 2 + path.split('/').length; };

export function App() {
  const ready = useReady(), desk = useDesk(), now = useToday();
  const raw = usePath(), path = PAGES[raw] ? raw : '/';
  useEffect(() => { if (ready) recordDue(); }, [ready, now]);
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') recordDue(); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);
  // Also after a backup was put back, or an older version of the app on another device sent something.
  const book = useBook();
  useEffect(() => { if (!ready) return; const changes = tidy(getBook()); if (changes.length) void saveTidied(changes); }, [ready, book]);
  // '#/add' from a shortcut on the home screen opens the form over the calendar.
  useEffect(() => { if (ready && raw === '/add') { swap('/'); openEntry({ is: 'new' }); } }, [ready, raw]);
  if (!ready) return null;
  const tab = TABS.findIndex((t) => t[0] === path);
  const plus = <button type="button" className="plus" aria-label="記一筆" onClick={() => openEntry({ is: 'new' })}><Icon name="plus" size={desk ? 20 : 26} width={1.5} />{desk && '記一筆'}</button>;
  const tools = <span className="tools"><a className="round" href="#/search" aria-label="找紀錄"><Icon name="search" size={20} /></a><a className="round" href="#/settings" aria-label="設定"><Icon name="settings" size={20} /></a></span>;
  const nav = (
    <nav aria-label="主要頁面" className="tabs" style={{ '--at': Math.max(0, tab) } as CSSProperties}>
      <span aria-hidden="true" className={cx('knob', tab < 0 && 'gone')} />
      {TABS.map(([to, name, icon]) => <a key={to} href={`#${to}`} aria-current={to === path ? 'page' : undefined}><Icon name={icon} size={desk ? 20 : 22} />{name}</a>)}
    </nav>
  );
  return (
    <div className="app">
      {desk && <header className="desk-head"><span className="brand">ゆくえ</span>{nav}<span className="desk-end"><span className="sub">{dayLong(now)}</span>{path !== '/' && plus}{tools}</span></header>}
      <Stage path={path} tools={!desk && tab >= 0 ? tools : null} />
      {!desk && tab >= 0 && <div className="dock">{nav}{plus}</div>}
      <EntrySheet />
      <ToastLine />
    </div>
  );
}

const scrolled = new Map<string, number>();

/** Swaps pages: the old one blurs away while the new one comes in from the side it lies on. */
function Stage({ path, tools }: { path: string; tools: JSX.Element | null }) {
  const [s, setS] = useState<{ at: string; from: string | null; back: boolean }>({ at: path, from: null, back: false });
  if (s.at !== path) setS({ at: path, from: s.at, back: place(path) < place(s.at) });
  useEffect(() => {
    if (!s.from) return;
    const t = setTimeout(() => setS((x) => ({ ...x, from: null })), calm() ? 0 : 320);
    return () => clearTimeout(t);
  }, [s.at, s.from]);
  return (
    <main className={cx('stage', s.back && 'back')}>
      {s.from && <Page key={s.from} path={s.from} leaving />}
      <Page key={s.at} path={s.at} moved={!!s.from} tools={tools} />
    </main>
  );
}

function Page({ path, leaving, moved, tools }: { path: string; leaving?: boolean; moved?: boolean; tools?: JSX.Element | null }) {
  const ref = useRef<HTMLDivElement>(null), Body = PAGES[path];
  // Fixed at first: the class must not go away half way through its animation.
  const [came] = useState(moved);
  useLayoutEffect(() => { ref.current!.scrollTop = TABS.some((t) => t[0] === path) ? scrolled.get(path) ?? 0 : 0; }, [path]);
  return <div ref={ref} className={cx('page', leaving ? 'leaving' : came && 'coming')} inert={leaving} onScroll={(e) => scrolled.set(path, e.currentTarget.scrollTop)}>{tools}<Body /></div>;
}
