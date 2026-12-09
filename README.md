# Nuance PWA

Every feeling has its own shade and scent.

## 檔案
index.html、manifest.webmanifest、sw.js、icons/（全部放在同一層網站資料夾）

## 部署（需要 HTTPS）
任選一個免費靜態空間，把整個資料夾上傳：
- GitHub Pages（網址：https://帳號.github.io/專案名/）
- Netlify Drop（app.netlify.com/drop，拖曳資料夾即可）
- Cloudflare Pages

用手機瀏覽器開啟網址 →「加到主畫面」（iOS：Safari 分享 →「加入主畫面」）。

## 設定 Google 雲端備份
1. console.cloud.google.com 建立專案。
2. 「API 和服務」→「程式庫」→ 啟用 Google Drive API。
3. 「OAuth 同意畫面」→ 外部 → 填 App 名稱、信箱 → 「範圍」加入 .../auth/drive.appdata
   → 「測試使用者」加入你自己的 Gmail。
4. 「憑證」→ 建立憑證 → OAuth 用戶端 ID → 網頁應用程式。
   「已授權的 JavaScript 來源」填你的網站網址（只填網域，如 https://帳號.github.io，不含路徑與結尾斜線）。
5. 複製用戶端 ID。打開 Nuance，點右上角雲端圖示，貼上 Client ID，按「連結 Google 雲端硬碟」授權。

## 備份內容與位置
- 位置：Google 雲端硬碟「隱藏應用程式資料」(appDataFolder)，只有 Nuance 讀得到，不會出現在檔案列表。
- 內容：色彩庫、香材庫、每日香水記錄、每日一句。
- 自動備份：nuance-auto.json（只保留最新一份）。
- 手動備份：nuance-manual-日期時間.json（保留最近 10 份）。
- 還原：雲端頁 →「查看雲端備份」→ 選擇一份「還原」；還原前的資料會留一份，可按「復原」回到還原前。
- 另有本機「匯出／匯入 JSON」可離線備份。

## 注意
- Google 授權權杖約 1 小時失效。自動備份在 App 開著時運作；若權杖過期，下一次點畫面時會自動重新授權並補備份。
- 資料原本就存在手機瀏覽器的 localStorage；清除網站資料前請先備份。
- 更新版本時，把 sw.js 的 V='nuance-v1' 改成新版本號，使用者才會取得新檔案。
