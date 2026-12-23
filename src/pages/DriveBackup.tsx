import { useCallback, useEffect, useRef, useState } from 'react';
import { today } from '../core/dates.ts';
import { backUpNow, backupText, connect, disconnect, driveStatus, type DriveStatus } from '../data/drive.ts';
import { restore } from '../data/files.ts';
import { syncNow, useSync } from '../data/sync.ts';
import { Icon } from '../ui/Icons.tsx';
import { dayNear, yuan } from '../ui/format.ts';
import { LinkRow, Panel, SureButton, TopBar } from '../ui/parts.tsx';
import { say } from '../ui/toast.ts';

const chip = <span className="chip"><Icon name="cloud" size={19} /></span>;
const when = (ms: number) => { const s = new Date(ms + 8 * 3_600_000).toISOString(); return `${dayNear(s.slice(0, 10), today())} ${s.slice(11, 16)}`; };

/** Google 雲端備份: a copy in the person's own Drive, once a day. */
export function DriveBackup() {
  const { email } = useSync();
  const [s, setS] = useState<DriveStatus | null>(null);
  const [busy, setBusy] = useState(''), [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const first = useRef(false);

  const act = useCallback(async (what: string, f: () => Promise<DriveStatus | void>) => {
    setBusy(what);
    setError('');
    try { const got = await f(); if (got) setS(got); return got ?? null; } catch (e) { setError((e as Error).message); return null; } finally { setBusy(''); }
  }, []);
  const run = useCallback(async () => {
    await syncNow();
    const got = await act('run', backUpNow);
    if (got && !got.error) say('備份好了');
  }, [act]);

  useEffect(() => {
    // Google's answer comes back in the address. It is said once.
    const answer = /\?google=(ok|no)/.exec(location.hash)?.[1];
    if (answer) history.replaceState(history.state, '', location.hash.replace(/\?.*/, ''));
    if (answer === 'no') say('沒有連接 Google');
  }, []);
  useEffect(() => {
    if (!email) return;
    const look = async () => {
      if (document.visibilityState !== 'visible') return;
      const got = await driveStatus().catch((e: Error) => { setError(e.message); return null; });
      if (!got) return;
      setS(got);
      // Just connected: the first backup starts by itself.
      if (got.connected && !got.lastRunAt && !got.running && !first.current) { first.current = true; void run(); }
    };
    void look();
    // On a phone Google's sign-in may open over the app, which is still here afterwards.
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [email, run]);

  const putBack = (id: string) => act(id, async () => {
    const n = await restore(await backupText(id));
    say(n ? `放回了 ${yuan(n)} 筆` : '這份備份裡的都已經在這裡了');
  });

  const top = <TopBar title="Google 雲端備份" />;
  if (!email) return <>{top}<div className="page-cols one"><Panel><p className="explain">備份的是同步到雲端的帳，先登入同步。</p><LinkRow href="/settings/sync" icon={chip} name="去登入" /></Panel></div></>;
  return (
    <>
      {top}
      <div className="page-cols">
        <Panel>
          {!s && !error && <p className="explain">看看現在的狀態…</p>}
          {s && !s.connected && (
            <>
              <p className="explain">每天自動存一份到你自己的 Google 雲端硬碟，不用打開 App。ゆくえ只看得到它自己放進去的檔案。</p>
              {s.ready ? <button type="button" className="save" disabled={!!busy} onClick={() => void act('connect', connect)}>{busy ? '等一下' : '連接 Google 雲端硬碟'}</button> : <p className="note">Google 用戶端還沒設定好，設定好之後就能在這裡連接。</p>}
            </>
          )}
          {s?.connected && (
            <>
              <div className="row"><span className="row-main"><span>{s.email ?? 'Google 雲端硬碟'}</span><span className="sub">{busy === 'run' || s.running ? '備份中' : s.lastOkAt ? `${when(s.lastOkAt)} 備份過，有變動的話每天一份` : '還沒備份過'}</span></span></div>
              {s.reconnect
                ? <button type="button" className="save" disabled={!!busy} onClick={() => void act('connect', connect)}>重新連接 Google</button>
                : <button type="button" className="add-row" disabled={!!busy || s.running} onClick={() => void run()}>{busy === 'run' ? '備份中' : '現在備份'}</button>}
              {s.folder && <a className="row link" href={s.folder} target="_blank" rel="noreferrer">{chip}<span className="row-main"><span>打開備份資料夾</span><span className="sub">「全部紀錄」能用試算表打開</span></span><Icon name="next" size={16} width={1.6} /></a>}
            </>
          )}
          {s?.error && <p className="note" role="alert">{s.connected ? '上次沒有備份成功' : '沒有連接成功'}：{s.error}</p>}
          {error && <p className="note" role="alert">{error}</p>}
        </Panel>
        {s?.connected && s.kept.length > 0 && (
          <Panel title="放回以前的備份" note={`${s.kept.length} 份`}>
            <p className="explain">之後刪掉的會回來，之後改過或新增的會留著。</p>
            {s.kept.slice(0, all ? undefined : 5).map((k) => (
              <div key={k.id} className="row">
                <span className="row-main"><span>{when(k.at)}</span><span className="sub">{yuan(k.entries)} 筆紀錄</span></span>
                <SureButton className="pill" sure="確定放回" onSure={() => void putBack(k.id)}>{busy === k.id ? '等一下' : '放回'}</SureButton>
              </div>
            ))}
            {!all && s.kept.length > 5 && <button type="button" className="add-row" onClick={() => setAll(true)}>看全部 {s.kept.length} 份</button>}
          </Panel>
        )}
        {s?.connected && <Panel><SureButton className="add-row" sure="真的中斷，備份檔會留在雲端硬碟" onSure={() => void act('off', disconnect)}>中斷和 Google 的連接</SureButton></Panel>}
      </div>
    </>
  );
}
