# ゆくえ (Yukue)

給自己用的記帳本，PWA，iPhone 和電腦共用。名字是「去向」的意思：看見每一筆錢去了哪裡。

這個 repo 是公開的。**真實的記帳資料、匯出檔和私密金鑰都不放在這裡**，測試用的數字都是編的。

## 能做什麼

- **月曆**：打開就看到這個月還能花多少、今天還能花多少，花超過了整塊會變色，寫出超支多少。下面直接列出今天花了多少和每一筆。每一天用一個記號表示花了多少，點一天看那天記了什麼。
- **記一筆**：輸入過的名稱會自動帶出金額、分類和支付方式。沒打字之前列出最常記的；先輸入金額的話，換成記過這個金額的項目，點了只帶名稱、分類和支付方式。有幫別人墊錢時輸入整筆，再填墊了多少（可以寫是誰），只有自己的部分算支出；國外手續費照整筆算，算自己的。還沒還的列在「幫別人墊」那一頁，還了就勾掉，不會變成收入。
- **分類**：14 個大分類，下面再分小分類（餐飲 › 健康餐、手搖飲、火鍋…），都有圖示，可以自己加、改名、換圖示。
- **固定收支**：每週、每月、每幾個月或每年。可以設成「到了就自動記」或「到了先問我」，問的時候能改金額或略過。每一項都有開始和結束的日期，已經停掉的分開列。也會從以前的紀錄找出看起來固定的項目；紀錄裡已經有的不會重記，也不會重複算。日期設得不準也沒關係，刷卡通知確認過一次就改成真的扣款日。水電瓦斯每次金額不同，算日常。
- **存下來**：定期定額、存款這類錢還是自己的，另外算一類，不算支出也不算收入，不影響還能花多少。可以設成每月固定問，在卡片上直接填實際扣了多少；賣掉或領出來就記「拿回來」。分析會列出放進多少、佔收入幾成，預算頁會算收入扣掉預算和存下來還剩多少。不看股價和損益。
- **預算**：先輸入一個月總共想花多少（沒填就用收入），扣掉固定花費和年繳預留，剩下的就是日常能花的。想管得更細，再分給各個分類。旅遊基金和日常分開算，用一條航線畫出用到哪裡；沒用完的會存到下個月，超過的從後面的月份補回來。設一次，之後每個月自動延續，也能只改一個月。
- **分析**：先看這個月，可以換月份，也可以改看一整年：花了多少、固定要花多少、花在哪裡的比例圖（點一個分類看它的小分類）、和平常比多花或少花、最常花的、用什麼付。
- **支付方式和信用卡對帳**：只分現金和信用卡，LINE Pay 和 Apple Pay 都算信用卡。照結帳日列出一期的每一筆，邊對邊勾。卡片再多，按鈕上只寫銀行名，同一家有兩張就寫卡名。刷國外的時候選「國外刷卡」，會照卡片的費率（預設 1.5%，可以改）把手續費加進去，對帳時分開列。
- **分期**：每期算在當月，看得到還剩幾期、佔多少信用卡額度。
- **匯入和匯出**：讀罐頭記帳匯出的 CSV（同一個檔案匯入兩次也不會重複），匯出 CSV 或完整備份。
- **主題**：霧、藍、竹、梅、活字、檸檬，各有淺色和深色。
- **離線**：資料存在裝置裡，沒網路也能用。接上 Supabase 之後，手機和電腦會自動同步。
- **不用打開 App 也能記**：說一句就記、消費通知自動記、桌面小工具，也能請 Claude 查帳和改帳。
- **Google 雲端備份**：每天自動存一份到自己的雲端硬碟。

## 放到 iPhone 上

1. 用 Safari 打開網址。
2. 分享 › 加入主畫面。
3. 從主畫面的圖示打開。加到主畫面之後，iOS 不會自動清掉它的資料。

圖示有淺色和深色。iOS 在加入主畫面的當下就把圖示固定，所以要換的話，照「設定 › 外觀 › 主畫面圖示」的步驟用 `home-dark.html` 或 `home-light.html` 再加一次，登入同步、確認帳都在，再刪掉舊的。電腦上用 Chrome 安裝的，在同一頁選好之後，照 App 視窗右上角的「應用程式有可用更新」更新就好，不用重裝。

有新版本時 App 會自己換上：剛打開、切到別的 App，或放著沒動的時候。正在輸入時不會打斷。

## 上線（只做一次）

repo 的 **Settings › Pages › Source** 選 **GitHub Actions**。之後推到 `main`，[`deploy.yml`](.github/workflows/deploy.yml) 會測試、建置、發布。

## 接上 Supabase（只做一次）

同步、Claude 連線、捷徑、桌面小工具和 Google 雲端備份都靠它。

1. 在 [Supabase](https://supabase.com/dashboard) 開一個免費專案，地區選 Tokyo。
2. **Project Settings › API Keys**：把專案網址和 publishable key（`sb_publishable_` 開頭）填進 [`.env`](.env)。這兩個值本來就會出現在網頁裡。**secret key 和 `service_role` 不要放進 repo。**
3. **Authentication › URL Configuration**：Site URL 填 App 的網址。
4. 右上頭像 › **Account preferences › Access Tokens › Generate new token**，只選這個專案，權限給 **Edge Functions：Read and write**、**Database：Read and write**、**Project settings：Read only**。
5. 這個 repo 的 **Settings › Environments › supabase**（沒有的話新增一個同名的），**Deployment branches and tags** 改成 **Selected branches and tags**，只加 `main`，再 **Add environment secret**：名稱 `SUPABASE_ACCESS_TOKEN`，值貼上剛剛的權杖。
6. **Actions › Deploy the server › Run workflow**。它會建立資料表、放上伺服器，再確認沒有連結的人進不去。之後改到伺服器的程式會自動部署。
7. 在 App 的「設定 › 同步」選「第一次用」建立帳號，點確認信裡的連結，再回來登入。
8. 帳號建好之後，到 **Authentication › Sign In / Providers** 關掉 **Allow new users to sign up**，別人就不能在這裡註冊。

每一筆資料都有 Row Level Security，只有登入的本人讀得到。免費專案 7 天沒有流量會暫停，[`supabase-keepalive.yml`](.github/workflows/supabase-keepalive.yml) 每 3 天會叫它一次。

## Claude、捷徑和桌面小工具

都在 App 的「設定 › Claude 和捷徑」：按一下建立連結，照畫面上的步驟貼到對應的地方。

- **Claude**：在對話裡查帳、補記、改分類、調預算、加固定收支。每次改動都記著改之前的樣子，說一句「復原」就退回去。
- **說一句就記**：iPhone 捷徑，說「雞肉飯 110」或「昨天火鍋 540 刷卡」。分類和支付方式照以前記過的帶入。
- **消費通知**：iPhone 捷徑的「通知」自動化，把銀行 App、LINE Pay 和 Apple Pay（錢包）的消費通知送過來記一筆，在首頁確認。同一筆的幾則通知合成一筆，哪一則有店名就用它補上，自己填過的不動；名稱和分類照以前記過的，分店名也對得上，「WL *」「PAYPAL *」這類代收的字和「股份有限公司」會拿掉，改過一次的店名下次照用。有好幾張卡時，照卡片名稱裡的銀行名記到發通知的那張。Uber 叫車和外送寫的是同一個名字，先當外送，叫車的話在首頁點一下。只有金額、沒有店名的，會看有沒有金額差不多、扣款日在附近的固定花費，有就先當那一項，等你確認；App 那個月已經先記的那筆會讓位，不會記兩次。優惠、帳單、退款不記；看不懂的通知留著，請 Claude 整理。
- **桌面小工具**：用免費的 [Scriptable](https://scriptable.app)，程式在 [`src/widget/scriptable.js`](src/widget/scriptable.js)。桌面小的、中的、大的和鎖定畫面都能用。中的和大的有常記的按鈕，點了會打開「記一筆」捷徑並先填好。iOS 不讓小工具打開加到主畫面的網頁 App（只會開到 Safari），所以記帳走捷徑。

連結是「伺服器網址＋一長串隨機權杖」，資料庫存它的 SHA-256。給 Claude 的能讀能改，只在建立的時候顯示一次。給手機的只能記一筆和看今天的數字，登入之後隨時能再看：它的權杖另外加密存著，鑰匙只在伺服器，不在資料庫裡。在 App 裡刪掉連結，馬上就不能用。

## Google 雲端備份

每天一次，帳有變動就在自己的 Google 雲端硬碟「ゆくえ 備份」資料夾存一份完整備份，另外更新一張「全部紀錄」，可以用 Google 試算表打開。3 天內的每一份都留著，一個月內每天留一份，更早的每月留一份；換掉的放到垃圾桶。在 App 的「設定 › Google 雲端備份」可以隨時備份，或把以前的放回來。

只要求 `drive.file` 權限，看不到硬碟裡的其他檔案。Google 給的權杖用 `GOOGLE_CLIENT_SECRET` 加密後才存進資料庫。[隱私權政策](public/privacy.html)

### 設定（只做一次）

已經有自己的 Google 用戶端（別的自用 App 用的）就沿用：在品牌的「已授權網域」加上 `<專案>.supabase.co`，在那個用戶端多加一條第 4 步的重新導向 URI，按「新增密鑰」拿一組新的（Google 只在建立時顯示完整密鑰，舊的留著給原本的 App 用），再做第 5 步。

1. [建立 Google Cloud 專案](https://console.cloud.google.com/projectcreate)，啟用 [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com)。
2. [Google 驗證平台](https://console.cloud.google.com/auth/overview)：填應用程式名稱和信箱，目標對象選「外部」。品牌的首頁填 App 網址，隱私權政策填 App 網址加 `privacy.html`，已授權網域加上 App 的網域和 `<專案>.supabase.co`。
3. **資料存取** 加上範圍 `https://www.googleapis.com/auth/drive.file`，再到 **目標對象** 按「發布應用程式」。沒有發布的話 Google 每 7 天會讓連線失效，要重新連接。
4. **用戶端 › 建立用戶端**：「網頁應用程式」，已授權的重新導向 URI 填 `https://<專案>.supabase.co/functions/v1/yukue/backup/oauth`。
5. 用戶端 ID 和密鑰存到 Supabase › **Edge Functions › Secrets**：`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`。
6. App 的「設定 › Google 雲端備份」按連接。

## 開發

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 單元測試，也檢查 repo 裡沒有匯出檔和私密金鑰
npm run build      # 型別檢查，建置到 dist/
npm run server:build  # 把 src/server 打包成 Supabase 的 Edge Function
npm run icons      # 從 public/favicon.svg 重新產生圖示（需要 Playwright）
```

```
src/core/     計算：預算、固定收支、分期、分析、匯入、分類，和畫面無關，都有測試
src/data/     裝置裡的資料（IndexedDB）、同步、匯出、自動記
src/entry/    記一筆
src/pages/    各個畫面
src/ui/       共用元件、圖示、主題
src/server/   伺服器：Claude 的工具、讀通知和一句話、小工具的數字、Google 雲端備份
src/widget/   Scriptable 桌面小工具
shortcuts/    iPhone 捷徑檔，make.py 產生，要在 Mac 上簽署才能加入
supabase/     資料表和 Edge Function
```

同步的做法：每台裝置都有完整的一份。資料放在 `records` 一張表（`kind` + `id` + `data`），所以新增資料種類不用改資料表。每筆有修改時間，最新的修改會留下來；App 自己記的固定收支用最舊的時間標記，所以人改過的一定會贏。
