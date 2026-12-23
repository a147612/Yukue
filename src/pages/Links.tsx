import { useEffect, useState } from 'react';
import { deleteLink, listLinks, makeLink, serverUrl, type Link, type Scope } from '../data/links.ts';
import { useSync } from '../data/sync.ts';
import { Icon } from '../ui/Icons.tsx';
import { LinkRow, Panel, SureButton, TopBar } from '../ui/parts.tsx';
import { say } from '../ui/toast.ts';
import script from '../widget/scriptable.js?raw';

const copy = async (text: string, what: string) => {
  try { await navigator.clipboard.writeText(text); say(`複製好了，${what}`); } catch { say('複製不了，長按那串文字自己選'); }
};
const Copy = ({ text, what, children }: { text: string; what: string; children: string }) => (
  <>
    <p className="link-box">{text}</p>
    <button type="button" className="add-row" onClick={() => void copy(text, what)}>{children}</button>
  </>
);
const when = (s: string) => new Date(s).toLocaleDateString('zh-TW', { month: 'long', day: 'numeric' });

/** Claude 和捷徑: links that let Claude and the phone's Shortcuts reach the book. */
export function Links() {
  const { email } = useSync();
  const [links, setLinks] = useState<Link[] | null>(null);
  const [made, setMade] = useState<Partial<Record<Scope, string>>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const load = () => listLinks().then((l) => { setLinks(l); setError(''); }, () => setError('連結的功能還沒接好，或現在連不上網路。'));
  useEffect(() => { if (email) void load(); }, [email]);

  const make = async (scope: Scope) => {
    setBusy(true);
    try {
      const token = await makeLink(scope, scope === 'claude' ? 'Claude' : '捷徑和小工具');
      setMade((m) => ({ ...m, [scope]: token }));
      await load();
    } catch { setError('建立不了，等一下再試。'); } finally { setBusy(false); }
  };
  const remove = async (l: Link) => {
    try { await deleteLink(l.id); setMade((m) => ({ ...m, [l.scope]: undefined })); say(`刪掉了，${l.name} 不能再用這條連結`); } catch { setError('刪不掉，等一下再試。'); }
    await load();
  };
  if (!email) {
    return <><TopBar title="Claude 和捷徑" /><div className="page-cols one"><Panel><p className="explain">這些功能要透過同步才碰得到你的帳，先登入同步。</p><LinkRow href="/settings/sync" icon={<span className="chip"><Icon name="cloud" size={19} /></span>} name="去登入" /></Panel></div></>;
  }
  return (
    <>
      <TopBar title="Claude 和捷徑" />
      <div className="page-cols">
        <Panel title="請 Claude 看帳、改帳">
          <p className="explain">連上之後，在 Claude 的對話裡就能問「這個月飲料花多少」，或請它補記、改分類、調預算。它的每次改動都能復原。</p>
          {made.claude ? (
            <>
              <Copy text={serverUrl('mcp', made.claude)} what="貼到 Claude 的連接器">複製連結</Copy>
              <ol className="steps">
                <li>在電腦上打開 claude.ai，到「設定 › 連接器」，選「新增自訂連接器」。</li>
                <li>名稱填 ゆくえ，網址貼上這條連結。</li>
                <li>加好之後，手機上的 Claude 也能用。</li>
              </ol>
              <p className="note">連結只顯示這一次，而且拿到的人就能改你的帳，不要給別人。</p>
            </>
          ) : <button type="button" className="add-row" disabled={busy} onClick={() => void make('claude')}><Icon name="plus" size={18} width={1.6} />建立 Claude 用的連結</button>}
        </Panel>

        <Panel title="iPhone 捷徑和小工具">
          <p className="explain">這條連結只能記一筆、看這個月的數字和常記的幾筆，不能翻以前的帳。</p>
          {made.phone ? <PhoneSteps token={made.phone} /> : <button type="button" className="add-row" disabled={busy} onClick={() => void make('phone')}><Icon name="plus" size={18} width={1.6} />建立手機用的連結</button>}
        </Panel>

        {(links?.length || error) ? (
          <Panel title="現在有的連結">
            {error && <p className="note" role="alert">{error}</p>}
            {links?.map((l) => (
              <div key={l.id} className="row">
                <span className="row-main"><span>{l.name}</span><span className="sub">{when(l.created_at)}建立，{l.last_used_at ? `${when(l.last_used_at)}用過` : '還沒用過'}</span></span>
                <SureButton className="pill" sure="真的刪掉" onSure={() => void remove(l)}>刪掉</SureButton>
              </div>
            ))}
          </Panel>
        ) : null}
      </div>
    </>
  );
}

function PhoneSteps({ token }: { token: string }) {
  const [at, setAt] = useState<'notice' | 'quick' | 'widget' | null>(null);
  const item = (id: NonNullable<typeof at>, name: string, note: string) => <LinkRow name={name} note={note} open={at === id} onClick={() => setAt(at === id ? null : id)} />;
  return (
    <>
      <p className="note">這條連結只顯示這一次。三個都要用的話，在這頁一次做完；離開之後要用，就再建立一條。</p>
      {item('quick', '記一筆的捷徑', '說或打「雞肉飯 110」就記，小工具和動作按鈕都用它')}
      {at === 'quick' && (
        <>
          <ol className="steps">
            <li>打開「捷徑」，新增一個捷徑，取名「記一筆」。</li>
            <li>加入「要求輸入」，預設答案選「捷徑輸入」，這樣從小工具點常記的會先幫你填好。</li>
            <li>加入「取得 URL 內容」，網址貼上下面這條。展開之後，方法選 POST，要求內文選 JSON，加一個文字欄位，名稱 text，內容選上一步的文字。</li>
            <li>加入「取得字典值」，取 text 的值，再加入「顯示通知」顯示它。</li>
            <li>想按一下就記：「設定 › 動作按鈕」選「捷徑」，指定「記一筆」。</li>
          </ol>
          <Copy text={serverUrl('quick', token)} what="貼到「取得 URL 內容」">複製網址</Copy>
        </>
      )}
      {item('notice', '消費通知自動記帳', '銀行 App 或 LINE Pay 一通知就記，之後在首頁確認')}
      {at === 'notice' && (
        <>
          <ol className="steps">
            <li>打開「捷徑 › 自動化」，新增一個，選「通知」。</li>
            <li>App 選你的銀行 App，選「立即執行」。LINE Pay 的通知再做一個，App 選 LINE，並且只在標題或內容有「LINE Pay」時執行。</li>
            <li>動作加入「取得 URL 內容」，網址貼上下面這條，方法選 POST，要求內文選 JSON。</li>
            <li>加四個文字欄位：app 直接打 App 的名字；title、subtitle、body 分別選通知的標題、副標題、內容。</li>
          </ol>
          <Copy text={serverUrl('notice', token)} what="貼到「取得 URL 內容」">複製網址</Copy>
          <p className="note">優惠、帳單和退款的通知不會記。銀行和 LINE Pay 都通知同一筆時，只會記一次，都算信用卡。</p>
        </>
      )}
      {item('widget', '桌面小工具', '還能花多少，點常記的就能記一筆')}
      {at === 'widget' && (
        <>
          <ol className="steps">
            <li>在 App Store 裝免費的 Scriptable。</li>
            <li>按下面的按鈕複製程式，在 Scriptable 按右上角的 ＋ 貼上，取名 ゆくえ。</li>
            <li>長按桌面，加入 Scriptable 的小工具，小的、中的或鎖定畫面的都可以。長按小工具選「編輯」，Script 選 ゆくえ。</li>
          </ol>
          <button type="button" className="save" onClick={() => void copy(script.replace('__LINK__', serverUrl('today', token)), '貼到 Scriptable')}>複製小工具的程式</button>
          <p className="note">點小工具會打開「記一筆」捷徑，所以先把上面的「記一筆的捷徑」做好。中的和大的有常記的按鈕，點了會先填好讓你看過再送出。中的想看每天的圓點，在小工具的 Parameter 填「月曆」。</p>
        </>
      )}
    </>
  );
}
