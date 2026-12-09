# Nuance PWA

Every feeling has its own shade and scent.

## 檔案
index.html、qr.js、manifest.webmanifest、sw.js、icons/（全部放在同一層網站資料夾）

## 部署（需要 HTTPS）
任選一個免費靜態空間，把整個資料夾上傳：
- GitHub Pages（網址：https://帳號.github.io/專案名/）
- Netlify Drop（app.netlify.com/drop，拖曳資料夾即可）
- Cloudflare Pages

用手機瀏覽器開啟網址 →「加到主畫面」（iOS：Safari 分享 →「加入主畫面」）。

## 設定 Google 雲端備份（開發者做一次，使用者不用設定）
1. 照 `../worker/README.md` 部署 Cloudflare Worker（保管 Client Secret、換發權杖）。
2. 把 `index.html` 裡的 `AUTH=` 改成你的 Worker 網址。
3. Google Cloud：Client ID 的「已授權的 JavaScript 來源」填你的網站網域；OAuth 同意畫面發布為「正式版」。
4. 使用者只要打開雲端頁，按「連結 Google 雲端硬碟」並允許一次，之後會長期保持連線。

## 好友功能
- 「好友」分頁：用 8 碼好友代碼、QR Code 或連結加好友（互相成為好友）。
- 分享今日香水與每日一句給好友；在好友卡片上「噴一下」、「收藏這瓶」（收藏在「收藏」頁）。
- 針對對方的每日一句留言，只有留言的兩個人看得到（對方可回覆）。
- 不想互動可「移除好友」或「檢舉並封鎖」；也能刪除自己的好友帳號與所有分享資料。
- 好友身分是匿名暱稱，不需要 Google 帳號；身分金鑰存在裝置，也會放進 Google 雲端備份，換手機還原後仍是同一個帳號。
- 需要部署 Worker 並綁定 D1 資料庫，見 `../worker/README.md`。

## 備份內容與位置
- 位置：Google 雲端硬碟「隱藏應用程式資料」(appDataFolder)，只有 Nuance 讀得到，不會出現在檔案列表。
- 內容：色彩庫、香材庫、每日香水記錄、每日一句。
- 自動備份：nuance-auto.json（只保留最新一份）。
- 手動備份：nuance-manual-日期時間.json（保留最近 10 份）。
- 還原：雲端頁 →「查看雲端備份」→ 選擇一份「還原」；還原前的資料會留一份，可按「復原」回到還原前。
- 另有本機「匯出／匯入 JSON」可離線備份。

## 注意
- 連線使用授權碼流程：Google 長期授權（refresh token）存在使用者裝置，App 開啟時自動靜默換發 1 小時權杖，不會跳出登入視窗。
- 調香與記錄時絕不會要求登入。備份暫時失敗時，右上角雲端圖示顯示橘點（待備份），連上網路或回到 App 後自動補備份；紅點代表授權已失效，需到雲端頁重新連線。
- 只有使用者主動中斷、在 Google 帳號撤銷權限、或長期（約 6 個月）未使用時，連線才會失效。
- 舊版（自備 Client ID）的連線在升級後需要重新連結一次，本機資料不受影響。
- 資料原本就存在手機瀏覽器的 localStorage；清除網站資料前請先備份。
- 更新版本時，把 sw.js 的 V='nuance-v4' 改成新版本號，使用者才會取得新檔案。
