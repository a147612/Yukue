import { useEffect, useState } from 'react';
import { unsent, useSync } from '../data/sync.ts';
import { copy } from '../ui/copy.ts';
import { LinkRow, Panel, TopBar } from '../ui/parts.tsx';

export const HOME_ICONS = [{ id: 'light', name: '淺色', src: './icons/home-calendar.png' }, { id: 'dark', name: '深色', src: './icons/home-calendar-dark.png' }] as const;
type IconId = (typeof HOME_ICONS)[number]['id'];
const address = (id: string) => new URL(`./home-${id}.html`, location.href).href;
/** Opened from the home screen. Its records are its own: Safari on the same phone holds another copy. */
const installed = () => (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
/** In Safari on the phone the page with the icon is one tap away. From the app itself, or a computer, its address has to be taken there. */
const inSafari = () => /iPhone|iPad/.test(navigator.userAgent) && !installed();

/** Chrome or Edge on a computer. They take the icon from the manifest and offer to change it as soon as the page names another one. */
const onChrome = () => (navigator as { userAgentData?: { mobile: boolean } }).userAgentData?.mobile === false;
const KEY = 'yukue.icon';
/** index.html reads this choice as well, before Chrome looks at the manifest: otherwise it would offer the light icon again at the next start. */
function choose(id: IconId) {
  localStorage.setItem(KEY, id);
  document.querySelector<HTMLLinkElement>('link[rel=manifest]')?.setAttribute('href', id === 'dark' ? './manifest-dark.webmanifest' : './manifest.webmanifest');
}

/** 主畫面圖示. On a computer Chrome changes the icon of the installed app itself. iOS copies the icon when the app is put on the home screen and never changes it, so there another one means adding the app again. */
export function HomeIcon() {
  const sync = useSync();
  // Only the app on the phone can say whether the phone's records are on the server.
  const chrome = onChrome(), phone = !chrome && installed();
  const [id, setId] = useState<IconId>(() => (chrome && localStorage.getItem(KEY) !== 'dark' ? 'light' : 'dark')), [left, setLeft] = useState<number | null>(null), [shown, setShown] = useState(false);
  useEffect(() => { void unsent().then(setLeft); }, [sync.state, sync.lastAt]);
  const safe = sync.email !== null && left === 0;
  return (
    <>
      <TopBar title="主畫面圖示" />
      <div className="page-cols">
        <Panel>
          <div className="home-icons" role="group" aria-label="圖示">
            {HOME_ICONS.map((x) => <button key={x.id} type="button" aria-pressed={x.id === id} onClick={() => { setId(x.id); if (chrome) choose(x.id); }}><img src={x.src} alt="" width="96" height="96" />{x.name}</button>)}
          </div>
        </Panel>
        {chrome && (
          <Panel title="這台電腦的 Chrome">
            <p className="explain">選好圖示就能換，帳和登入都不會動。</p>
            <div className="unfold">
              <ol className="steps">
                <li>ゆくえ 視窗的右上角會出現「應用程式有可用更新」，按下去。</li>
                <li>選「查看應用程式更新」，再按「更新」。</li>
              </ol>
              <p className="hint">沒出現的話，把 ゆくえ 的視窗關掉再打開。還沒安裝的話，選好再安裝就是這個圖示。</p>
            </div>
          </Panel>
        )}
        <Panel title={chrome ? 'iPhone' : '換上去'} className="airy">
          <p className="explain">iPhone 的圖示在加入主畫面時就固定了，所以要再加一次。新的確認好之前，先留著舊的。{!phone && '換之前，先在手機的 App 裡看一下「同步」是不是好了。'}</p>
          {phone && <LinkRow href="/settings/sync" name={safe ? '帳都同步好了' : sync.email === null ? '先登入同步' : left ? `還有 ${left} 筆沒同步` : '看看同步好了沒'} note={safe ? '換過去之後會全部回來' : '帳要先同步，新的圖示才看得到'} />}
          <div className="unfold">
            <ol className="steps">
              <li>
                {inSafari()
                  ? <>打開加圖示的頁面。<a className="save" href={address(id)}>打開</a></>
                  : <>複製網址，在 iPhone 的 Safari 貼上打開。<button type="button" className="save" onClick={() => void copy(address(id), '貼到 Safari').then((ok) => setShown(!ok))}>複製網址</button>{shown && <span className="link-box">{address(id)}</span>}</>}
              </li>
              <li>按「⋯」，再按「分享」，選「加入主畫面」。</li>
              <li>從新的圖示打開，登入同步，看帳都在。</li>
              <li>都在了，再刪掉舊的圖示。</li>
            </ol>
            <p className="hint">主題要重選一次，捷徑和小工具不用動。</p>
          </div>
        </Panel>
      </div>
    </>
  );
}
