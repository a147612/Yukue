import { useEffect, useState } from 'react';
import { deleteLink, listLinks, makeLink, phoneTokens, serverUrl, type Link, type Scope } from '../data/links.ts';
import { useSync } from '../data/sync.ts';
import { Icon } from '../ui/Icons.tsx';
import { calm } from '../ui/hooks.ts';
import { LinkRow, Panel, SureButton, TopBar } from '../ui/parts.tsx';
import { say } from '../ui/toast.ts';
import script from '../widget/scriptable.js?raw';

const copy = async (text: string, what: string): Promise<boolean> => {
  try { await navigator.clipboard.writeText(text); say(`複製好了，${what}`); return true; } catch { say('複製不了，長按那串文字自己選'); return false; }
};
/** An address that works for whoever has it, so it is only spelled out when asked for. */
function Address({ text, what, children }: { text: string; what: string; children: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open ? <p className="link-box">{text}</p> : <button type="button" className="link-box" onClick={() => setOpen(true)}>{text.replace(/yk_.*$/, '')}…{text.slice(-4)}<span className="sub">點一下看完整的網址</span></button>}
      <button type="button" className="add-row" onClick={() => void copy(text, what).then((ok) => { if (!ok) setOpen(true); })}>{children}</button>
    </>
  );
}
const when = (s: string) => new Date(s).toLocaleDateString('zh-TW', { month: 'long', day: 'numeric' });

/** Claude 和捷徑: links that let Claude and the phone's Shortcuts reach the book. */
export function Links() {
  const { email } = useSync();
  const [links, setLinks] = useState<Link[] | null>(null);
  /** Of the phone links, by id. A link made before 0.5.3 is here once it has been used again. */
  const [tokens, setTokens] = useState<Record<string, string> | null>(null);
  const [claude, setClaude] = useState<string | null>(null), [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const load = async () => {
    try { setLinks(await listLinks()); setError(''); } catch { setError('連結的功能還沒接好，或現在連不上網路。'); return; }
    try { const more = await phoneTokens(); setTokens((t) => ({ ...t, ...more })); } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => {
    if (!email) return;
    void load();
    // Back from the shortcut that was just run.
    const look = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [email]);

  /** Puts the steps for one phone link at the top of the page. */
  const show = (id: string) => { setPicked(id); scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' }); };
  const make = async (scope: Scope) => {
    setBusy(true);
    try {
      const { id, token } = await makeLink(scope, scope === 'claude' ? 'Claude' : '捷徑和小工具');
      if (scope === 'claude') setClaude(token); else { setTokens((t) => ({ ...t, [id]: token })); show(id); }
      await load();
    } catch { setError('建立不了，等一下再試。'); } finally { setBusy(false); }
  };
  const remove = async (l: Link) => {
    try { await deleteLink(l.id); if (l.scope === 'claude') setClaude(null); say(`刪掉了，${l.name} 不能再用這條連結`); } catch { setError('刪不掉，等一下再試。'); }
    await load();
  };
  if (!email) {
    return <><TopBar title="Claude 和捷徑" /><div className="page-cols one"><Panel><p className="explain">這些功能要透過同步才碰得到你的帳，先登入同步。</p><LinkRow href="/settings/sync" icon={<span className="chip"><Icon name="cloud" size={19} /></span>} name="去登入" /></Panel></div></>;
  }
  // The one picked, or the one in use: last used first, never used last.
  const phones = (links ?? []).filter((l) => l.scope === 'phone').sort((a, b) => (b.last_used_at ?? '').localeCompare(a.last_used_at ?? '') || b.created_at.localeCompare(a.created_at));
  const phone = phones.find((l) => l.id === picked) ?? phones.find((l) => tokens?.[l.id]) ?? phones[0], token = phone && tokens?.[phone.id];
  const hasClaude = links?.some((l) => l.scope === 'claude') ?? false;
  const add = (scope: Scope, name: string) => <button type="button" className="add-row" disabled={busy} onClick={() => void make(scope)}><Icon name="plus" size={18} width={1.6} />{name}</button>;
  return (
    <>
      <TopBar title="Claude 和捷徑" />
      <div className="page-cols">
        <Panel title="iPhone 捷徑和小工具">
          <p className="explain">這條連結只能記一筆、看這個月的數字和常記的幾筆，不能翻以前的帳。</p>
          {phone && (tokens || error) && <PhoneSteps key={phone.id} token={token} known={!!tokens} />}
          {links && !phone && add('phone', '建立手機用的連結')}
        </Panel>

        <Panel title="請 Claude 看帳、改帳">
          <p className="explain">連上之後，在 Claude 的對話裡就能問「這個月飲料花多少」，或請它補記、改分類、調預算。它的每次改動都能復原。</p>
          {claude && (
            <>
              <Address text={serverUrl('mcp', claude)} what="貼到 Claude 的連接器">複製連結</Address>
              <ol className="steps">
                <li>在電腦上打開 claude.ai，到「設定 › 連接器」，選「新增自訂連接器」。</li>
                <li>名稱填 ゆくえ，網址貼上這條連結。</li>
                <li>加好之後，手機上的 Claude 也能用。</li>
              </ol>
              <p className="note">拿到這條連結的人就能改你的帳，所以只顯示這一次，不要給別人。</p>
            </>
          )}
          {!claude && hasClaude && <p className="note">已經有一條了，加過的 Claude 會一直能用，不用再做什麼。</p>}
          {links && !claude && add('claude', hasClaude ? '再建立一條 Claude 用的' : '建立 Claude 用的連結')}
        </Panel>

        {(links?.length || error) ? (
          <Panel title="現在有的連結">
            {error && <p className="note" role="alert">{error}</p>}
            {links?.map((l) => {
              const about = <><span>{l.name}</span><span className="sub">{when(l.created_at)}建立，{l.last_used_at ? `${when(l.last_used_at)}用過` : '還沒用過'}{phones.length > 1 && l.id === phone?.id && '，上面顯示的是這條'}</span></>;
              return (
                <div key={l.id} className="row">
                  {l.scope === 'phone' && phones.length > 1 ? <button type="button" className="row-main" aria-pressed={l.id === phone?.id} onClick={() => show(l.id)}>{about}</button> : <span className="row-main">{about}</span>}
                  <SureButton className="pill" sure="真的刪掉" onSure={() => void remove(l)}>刪掉</SureButton>
                </div>
              );
            })}
            {phone && add('phone', '再建立一條手機用的')}
          </Panel>
        ) : null}
      </div>
    </>
  );
}

/** What to do with a phone link. The steps can be read without its address: `known` says the server was asked and does not have it yet. */
function PhoneSteps({ token, known }: { token?: string; known: boolean }) {
  const [at, setAt] = useState<'notice' | 'quick' | 'widget' | null>(null);
  const item = (id: NonNullable<typeof at>, name: string, note: string) => <LinkRow name={name} note={note} open={at === id} onClick={() => setAt(at === id ? null : id)} />;
  return (
    <>
      {token
        ? <><Address text={serverUrl('phone', token)} what="貼到捷徑">複製網址</Address><p className="note">捷徑和小工具都用這一個網址。拿到的人就能幫你記一筆，不要給別人。</p></>
        : <p className="note">{known ? '這條連結照常能用，只是網址還沒出現在這裡。用「記一筆」捷徑再記一次，或等小工具自己更新之後，回到這頁就看得到。' : '現在拿不到這條連結的網址，步驟可以先看。'}</p>}
      {item('quick', '記一筆的捷徑', '打「雞肉飯 110」就記，小工具也用它')}
      {at === 'quick' && (
        <>
          <ol className="steps">
            <li>打開「捷徑」，新增一個捷徑，取名「記一筆」。</li>
            <li>加入「要求輸入」，預設答案選「捷徑輸入」，這樣從小工具點常記的會先幫你填好。</li>
            <li>加入「取得 URL 內容」，網址貼上面那一個。展開之後，方法選 POST，要求內文選 JSON，加一個文字欄位，名稱 text，內容選上一步的文字。</li>
            <li>加入「取得字典值」，取 text 的值，再加入「顯示通知」顯示它。</li>
            <li>想按一下就記：「設定 › 動作按鈕」選「捷徑」，指定「記一筆」。</li>
          </ol>
        </>
      )}
      {item('notice', '消費通知自動記帳', '銀行 App 或 LINE Pay 一通知就記，之後在首頁確認')}
      {at === 'notice' && (
        <>
          <ol className="steps">
            <li>打開「捷徑」，新增一個捷徑，按「編輯」，從「自動化」裡加入「通知」。</li>
            <li>App 選你的銀行 App。LINE Pay 的通知再做一個，App 選 LINE，並且只在標題或內容有「LINE Pay」時執行。</li>
            <li>動作加入「取得 URL 內容」，網址貼上面那一個，方法選 POST，要求內文選 JSON。</li>
            <li>加四個文字欄位：app 直接打 App 的名字；title、subtitle、body 分別選通知的標題、副標題、內容。</li>
          </ol>
          <p className="note">優惠、帳單和退款的通知不會記。銀行和 LINE Pay 都通知同一筆時，只會記一次，都算信用卡。</p>
        </>
      )}
      {item('widget', '桌面小工具', '還能花多少，點常記的就能記一筆')}
      {at === 'widget' && (
        <>
          <ol className="steps">
            <li>在 App Store 裝免費的 Scriptable。</li>
            <li>按下面的按鈕複製程式，在 Scriptable 按右上角的 ＋ 貼上，取名 ゆくえ。</li>
            <li>長按桌面，加入 Scriptable 的小工具，小的、中的、大的或鎖定畫面的都可以。長按小工具選「編輯」，Script 選 ゆくえ。</li>
          </ol>
          <button type="button" className="save" disabled={!token} onClick={() => void copy(script.replace('__LINK__', serverUrl('phone', token!)), '貼到 Scriptable')}>{token ? '複製小工具的程式' : '網址出現之後才能複製'}</button>
          <p className="note">點小工具會打開「記一筆」捷徑，所以先把上面的「記一筆的捷徑」做好。中的和大的有常記的按鈕，點了會先填好讓你看過再送出。中的想看每天的圓點，在小工具的 Parameter 填「月曆」。</p>
        </>
      )}
    </>
  );
}
