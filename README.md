# 楊梅高中行事曆（GitHub Pages + PWA 版）

桃園市立楊梅高中的行事曆網頁 App，同步學校與各處室共 8 本公開 Google 日曆（學校行事曆、教務處、學務處、輔導室、實習處、圖書館、總務處、秘書）。

- **定期同步**：GitHub Actions 每小時自動抓取各日曆的公開 iCalendar 資料，解析後重新發布網站
- **RWD 響應式設計**：手機、平板、桌機自動調整版面（桌機頂部導覽＋雙欄、手機底部導覽）
- **PWA**：可「加入主畫面」安裝成 App，離線時顯示上次同步的資料
- **功能**：今日與未來 30 天議程、月曆、關鍵字搜尋、處室顏色篩選、活動詳情（可跳回 Google 日曆）、深色模式

## 完整檔案架構

```
ymhs-calendar/
├── index.html                              首頁（前端全部程式：畫面＋RWD＋PWA 安裝邏輯）
├── manifest.webmanifest                    PWA 設定（App 名稱、圖示、主題色、顯示模式）
├── sw.js                                   Service Worker（離線快取策略）
├── offline.html                            離線且無快取時顯示的頁面
├── icons/
│   ├── icon-192.png                        PWA 圖示 192×192
│   ├── icon-512.png                        PWA 圖示 512×512
│   ├── icon-maskable-512.png               Android 自適應圖示（maskable）
│   ├── apple-touch-icon.png                iOS 主畫面圖示 180×180
│   └── favicon-32.png                      瀏覽器分頁圖示
├── data/
│   └── events.json                         同步後的活動資料（Actions 自動更新，勿手改）
├── scripts/
│   └── sync.mjs                            同步腳本（Node.js 18+，無外部相依套件）
├── .github/
│   └── workflows/
│       └── sync-and-deploy.yml             每小時同步＋發布 GitHub Pages 的排程
├── .nojekyll                               讓 GitHub Pages 直接提供原始檔案
└── README.md                               本說明文件
```

運作方式：瀏覽器跨網域限制（CORS）擋住網頁直接抓 Google 日曆，所以由 GitHub Actions 當「中間人」——每小時抓 8 本日曆的公開 ICS、解析成 `data/events.json`、commit 回 repo 並重新發布 Pages。訪客讀的是已同步好的資料，不需登入。

## 上傳到 GitHub（完整步驟）

### 1. 建立 repo 並上傳

在 GitHub 建立新的 **公開（Public）** repo（免費 GitHub Pages 需要公開 repo；日曆資料本身就是公開的）。不要勾選「Add a README」，保持空 repo。

**建議用 git 指令上傳**（把 `你的帳號`、`repo名稱` 換成自己的）：

```bash
cd ymhs-calendar
git init
git add .
git commit -m "楊梅高中行事曆（RWD + PWA）"
git branch -M main
git remote add origin https://github.com/你的帳號/repo名稱.git
git push -u origin main
```

> ⚠️ **最常見的坑**：`.github` 是隱藏資料夾，用 GitHub 網頁拖放上傳時很容易被漏掉，結果 Actions 頁面只會出現「Get started with GitHub Actions」範本選擇畫面、排程完全不會跑。用上面的 git 指令上傳最保險。
>
> 如果已經用網頁上傳、發現漏了 `.github`，補救方法：repo 首頁 → **Add file → Create new file** → 檔名輸入 `.github/workflows/sync-and-deploy.yml`（打 `/` 會自動建資料夾）→ 貼上本專案該檔案的完整內容 → **Commit changes**。Commit 後會自動觸發第一次同步。
>
> 另外確認 repo 首頁直接看得到 `index.html`、`manifest.webmanifest`、`sw.js`、`icons`、`data`、`scripts`；如果只看到一個 `ymhs-calendar` 資料夾，代表多包了一層，網站會開不起來，要把內容移到根目錄。

### 2. 開啟 GitHub Pages

Repo → **Settings** → 左側 **Pages** → 「Build and deployment」的 Source 選 **GitHub Actions**。

### 3. 確認 Actions 寫入權限

Repo → **Settings** → 左側 **Actions → General** → 拉到最下面「Workflow permissions」→ 選 **Read and write permissions** → **Save**。
（同步腳本需要把最新 `data/events.json` commit 回 repo。）

### 4. 第一次同步

把程式推上 `main` 後 workflow 會自動執行第一次；也可以手動觸發：repo → **Actions** 分頁 → 左側「同步日曆並發布」→ 右側 **Run workflow** → Branch 保持 `main` → 按綠色 **Run workflow** 確認。
等它變成綠色勾勾（約 1 分鐘），網站就上線了：`https://你的帳號.github.io/repo名稱/`

之後每小時第 7 分鐘自動同步，不需再做任何事。想立刻更新就手動 Run workflow 一次。

## 安裝成 App（PWA）

網站上線後（GitHub Pages 是 HTTPS，符合 PWA 條件）：

- **Android（Chrome）**：開啟網站，點頁面上的「安裝到主畫面」按鈕，或瀏覽器選單 →「安裝應用程式」
- **iPhone／iPad（Safari）**：點下方「分享」按鈕 →「加入主畫面」
- **桌機（Chrome／Edge）**：網址列右側的安裝圖示，或頁面上的安裝按鈕

安裝後從主畫面開啟會是全螢幕 App 模式；離線時會顯示上次同步的資料，畫面上方會註明「離線中」。

## RWD 版面規則

| 螢幕寬度 | 版面 |
|---|---|
| ≤ 380px（小手機） | 字體與月曆格子縮小，篩選標籤更緊湊 |
| 手機（預設） | 底部導覽列（議程／月曆／搜尋），單欄列表 |
| ≥ 768px（平板／桌機） | 頂部導覽列，內容最大寬 960px，月曆格子加大 |
| ≥ 1200px（寬螢幕） | 內容最大寬 1120px，議程與搜尋結果雙欄排列 |

另外支援系統深色模式自動切換、瀏海機安全區域（safe-area）。

## 自訂設定

- **增減日曆／改顏色**：編輯 `scripts/sync.mjs` 開頭的 `CALENDARS` 陣列（日曆 ID、備用名稱、顏色）。日曆 ID 在 Google 日曆「設定」→ 該日曆「整合日曆」裡找；該日曆必須設為公開，ICS 才抓得到。
- **同步頻率**：編輯 `.github/workflows/sync-and-deploy.yml` 的 cron。例如每 30 分鐘：`'7,37 * * * *'`；每天台灣時間早上 6 點：`'0 22 * * *'`（GitHub 排程用 UTC，台灣時間減 8 小時）。
- **同步範圍**：`scripts/sync.mjs` 的 `PAST_DAYS`（預設過去 60 天）與 `FUTURE_DAYS`（預設未來 550 天）。
- **App 名稱與圖示**：改 `manifest.webmanifest` 的 `name`／`short_name`，替換 `icons/` 裡的 PNG（尺寸需相同）。
- **改前端後使用者看不到更新？** 把 `sw.js` 的 `CACHE_VERSION` 加 1（例如 `'v1'` → `'v2'`）再 commit，舊快取會自動清除。

## 本機開發與測試

需要 Node.js 18 以上：

```bash
node scripts/sync.mjs        # 抓取最新資料，寫入 data/events.json
python3 -m http.server 8000  # 開 http://localhost:8000 預覽
```

注意：直接用瀏覽器開 `index.html` 檔案（file://）會讀不到 `data/events.json`，Service Worker 也不會註冊；一定要用本機伺服器預覽（localhost 視為安全來源，PWA 功能可正常測試）。

## 常見問題

**Actions 頁面只有範本卡片、沒有「同步日曆並發布」？**
`.github/workflows/sync-and-deploy.yml` 沒進到 repo，照上面第 1 步的補救方法手動建立該檔案。

**Workflow 變紅叉？**
點進那筆執行紀錄，展開打叉的步驟看錯誤訊息。常見原因：Pages 來源沒選 GitHub Actions、Workflow permissions 沒開 Read and write。

**排程時間準嗎？會自己停掉嗎？**
GitHub Actions 排程是「盡力而為」，尖峰時可能延遲幾分鐘、偶爾跳過一次，下一小時自動補上。公開 repo 若連續 60 天完全沒活動會自動停用排程；本專案同步有資料變化時會產生 commit，通常能維持活動，長假後瞄一眼 Actions 分頁確認即可。

**某個處室的日曆是空的？**
網頁上方會註明哪本日曆同步失敗；若沒註明卻是空的，代表該日曆在同步範圍內本來就沒有活動（例如秘書日曆目前即是如此），或該日曆未設公開。

**安裝按鈕沒出現？**
Android／桌機要等瀏覽器判定可安裝後才會出現（通常開啟網站幾秒內）；iOS Safari 會直接顯示按鈕，點了會提示用「分享 → 加入主畫面」。已安裝過的裝置不會再出現。
