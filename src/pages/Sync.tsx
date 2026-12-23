import { useState } from 'react';
import { signIn, signOut, signUp, syncNow, useSync } from '../data/sync.ts';
import { Panel, Seg, TopBar } from '../ui/parts.tsx';
import { say } from '../ui/toast.ts';

export const syncLine = (s: ReturnType<typeof useSync>): string =>
  ({ off: '還沒接上', signedOut: '還沒登入', idle: s.lastAt ? `${new Date(s.lastAt).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false })} 同步過` : '已登入', syncing: '同步中', offline: '現在沒有網路，連上就會同步', error: '這次沒同步成功' })[s.state];

export function Sync() {
  const s = useSync();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      if (mode === 'in') await signIn(email, password);
      else if ((await signUp(email, password)) === 'confirm') { say('寄了一封確認信，點了連結就能登入'); setMode('in'); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <TopBar title="同步" />
      <div className="page-cols one">
        <Panel>
          {s.state === 'off' && <p className="explain">同步還沒接上。現在記的都存在這台裝置裡，接上之後會自動帶過去。想先留一份的話，可以到「匯入和匯出」存備份。</p>}
          {s.state === 'signedOut' && (
            <form className="form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
              <p className="explain">手機和電腦用同一個帳號登入，記的東西就會兩邊都有。</p>
              <Seg label="登入或註冊" options={[{ id: 'in', name: '登入' }, { id: 'up', name: '第一次用' }]} value={mode} onChange={setMode} />
              <input className="field" type="email" aria-label="信箱" placeholder="信箱" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              <input className="field" type="password" aria-label="密碼" placeholder="密碼" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} />
              {error && <p className="note" role="alert">{error}</p>}
              <button type="submit" className="save" disabled={busy}>{busy ? '等一下' : mode === 'in' ? '登入' : '建立帳號'}</button>
            </form>
          )}
          {s.email && (
            <>
              <div className="row"><span className="row-main"><span>{s.email}</span><span className="sub">{syncLine(s)}</span></span></div>
              {s.error && <p className="note">紀錄都還在這台，等一下會自己再試。伺服器的回覆：{s.error}</p>}
              <button type="button" className="add-row" disabled={s.state === 'syncing'} onClick={() => void syncNow()}>現在同步</button>
              <button type="button" className="add-row" onClick={() => void signOut()}>登出，紀錄會留在這台</button>
            </>
          )}
        </Panel>
      </div>
    </>
  );
}
