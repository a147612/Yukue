import { useState } from 'react';
import { owedBy, sum } from '../core/money.ts';
import { useBook } from '../data/store.ts';
import { useSync } from '../data/sync.ts';
import { applyUpdate, checkUpdate, useUpdateReady } from '../data/update.ts';
import { Icon } from '../ui/Icons.tsx';
import type { UI_PATHS } from '../ui/iconPaths.ts';
import { LinkRow, Panel, Seg, TopBar } from '../ui/parts.tsx';
import { HOME_ICONS } from './HomeIcon.tsx';
import { MARKS } from '../ui/marks.ts';
import { yuan } from '../ui/format.ts';
import { LOOKS, setLook, setTheme, useLook, useTheme, type Look } from '../ui/theme.ts';
import { say } from '../ui/toast.ts';
import { syncLine } from './Sync.tsx';

const chip = (name: keyof typeof UI_PATHS) => <span className="chip"><Icon name={name} size={19} /></span>;

/** A look in small: its numbers and its marks, on its own colours. */
const Sample = ({ look }: { look: Look }) => (
  <span className="look" data-look={look} aria-hidden="true">
    <span className="look-num">{new Date().getDate()}</span>
    <span className="look-marks">{[2, 1, 3, 0, 1, 4, 2, 3].map((k, i) => <svg key={i} viewBox="-1 -1 26 26"><path d={MARKS[look][k]} className={k ? 'mark' : 'mark none'} /></svg>)}</span>
  </span>
);

export function Settings() {
  const book = useBook(), theme = useTheme(), look = useLook(), sync = useSync(), ready = useUpdateReady();
  const [looking, setLooking] = useState(false);
  const count = (xs: { deleted?: boolean }[]) => { const n = xs.filter((x) => !x.deleted).length; return n || ''; };
  const owed = sum(owedBy(book.entries).map((x) => x.total));
  const seek = async () => {
    setLooking(true);
    const found = await checkUpdate().catch(() => null);
    setLooking(false);
    say(found === null ? '現在連不上網路' : found ? '有新版本，下載好會自己換上' : '已經是最新的了');
  };
  return (
    <>
      <TopBar title="設定" />
      <div className="page-cols">
        <Panel title="記帳">
          <LinkRow href="/settings/recurring" icon={chip('repeat')} name="固定收支" note="房租、訂閱、薪資、每天的通勤" value={count(book.recurring)} />
          <LinkRow href="/settings/instalments" icon={chip('card')} name="分期付款" value={count(book.instalments)} />
          <LinkRow href="/cards" icon={chip('check')} name="對信用卡帳單" />
          <LinkRow href="/owed" icon={chip('people')} name="幫別人墊" note={owed ? '還沒還你的' : undefined} value={owed ? yuan(owed) : ''} />
        </Panel>
        <Panel title="整理">
          <LinkRow href="/settings/categories" icon={chip('tag')} name="分類" />
          <LinkRow href="/settings/payments" icon={chip('card')} name="支付方式" value={count(book.payments)} />
          <LinkRow href="/settings/data" icon={chip('down')} name="匯入和匯出" />
          <LinkRow href="/settings/sync" icon={chip('cloud')} name="同步" note={syncLine(sync)} />
          <LinkRow href="/settings/drive" icon={chip('up')} name="Google 雲端備份" note="每天自動存一份到你的雲端硬碟" />
          <LinkRow href="/settings/links" icon={chip('repeat')} name="Claude 和捷徑" note="請 Claude 改帳、通知自動記帳、桌面小工具" />
        </Panel>
        <Panel title="外觀">
          <Seg label="外觀" options={[{ id: 'auto', name: '跟著系統' }, { id: 'light', name: '淺色' }, { id: 'dark', name: '深色' }]} value={theme} onChange={setTheme} />
          <div className="looks" role="group" aria-label="主題">
            {LOOKS.map((l) => <button key={l.id} type="button" aria-pressed={l.id === look} onClick={() => l.id !== look && setLook(l.id)}><Sample look={l.id} />{l.name}</button>)}
          </div>
          <LinkRow href="/settings/icon" icon={<span className="icon-pair">{HOME_ICONS.map((x) => <img key={x.id} src={x.src} alt="" width="36" height="36" />)}</span>} name="主畫面圖示" note="淺色或深色" />
        </Panel>
        <Panel title="版本" note={__APP_VERSION__}>
          <button type="button" className="add-row" disabled={looking} onClick={() => (ready ? applyUpdate() : void seek())}>{ready ? '換上新版本' : looking ? '看看有沒有新的' : '檢查更新'}</button>
          <p className="sub explain">有新版本會自己換上，不用重裝。</p>
        </Panel>
      </div>
    </>
  );
}
