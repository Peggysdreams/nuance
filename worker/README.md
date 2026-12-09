# Nuance 後端 Worker 部署（約 15 分鐘，免費額度即可）

這個 Worker 做兩件事：(1) Google 雲端備份的授權換發；(2) 好友功能（加好友、分享今日香水、噴一下、留言），好友資料存在 Cloudflare D1 資料庫。

## 方法 A：網頁操作（不用裝任何東西）
1. 登入 dash.cloudflare.com（免費帳號即可）→ Workers & Pages → Create → Create Worker → 取名 `nuance-auth` → Deploy。
2. 按 Edit code，把 `src/index.js` 的全部內容貼上，Deploy。
3. 該 Worker → Settings → Variables and Secrets：
   - 新增 Variable `GOOGLE_CLIENT_ID` = 你的 Client ID
   - 新增 Variable `ALLOWED_ORIGINS` = `https://你的網域`（例如 https://帳號.github.io，不含路徑、不含結尾斜線；多個用逗號分隔）
   - 新增 **Secret** `GOOGLE_CLIENT_SECRET` = Google Cloud 憑證頁該 Client ID 的「用戶端密鑰」
4. 建立好友資料庫：左側 Storage & Databases → D1 SQL Database → Create，名稱 `nuance`。回到 Worker → Settings → Bindings → Add → D1 database，Variable name 填 **DB**，選剛建立的 `nuance`，儲存並重新 Deploy。資料表會在第一次使用時自動建立，不需要手動建表。
5. 記下 Worker 網址（例如 https://nuance-auth.你的子網域.workers.dev）。

## 方法 B：指令
```
cd worker
npx wrangler login
npx wrangler d1 create nuance      # 把輸出的 database_id 貼進 wrangler.toml
# 編輯 wrangler.toml 的 ALLOWED_ORIGINS
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler deploy
```

## 接上 App
開啟 `pwa/index.html`，把 `AUTH='https://nuance-auth.YOUR-SUBDOMAIN.workers.dev'` 改成你的 Worker 網址，再把 `pwa/` 重新上傳到網站。

## Google Cloud 設定檢查
- OAuth 用戶端類型：網頁應用程式
- 已授權的 JavaScript 來源：你的網站網域（和 ALLOWED_ORIGINS 相同）。授權碼用 popup 模式，不需要設定「已授權的重新導向 URI」。
- OAuth 同意畫面：發布狀態改成「正式版」（保持「測試中」的話，refresh token 約 7 天就會失效）
- 範圍：只有 `.../auth/drive.appdata`

## 安全說明
- Client Secret 只存在 Worker 的 Secret，不在 App 內。
- Worker 只接受 ALLOWED_ORIGINS 內網站的請求，不儲存、不記錄資料。
- 每位使用者的 refresh token 只存在他自己裝置的瀏覽器儲存空間。

## 好友功能：維運與政策
- **檢舉**：使用者按「檢舉並封鎖」後，會寫入 `reports` 資料表。查看：`npx wrangler d1 execute nuance --remote --command "SELECT * FROM reports ORDER BY id DESC LIMIT 50"`（或在 Cloudflare 的 D1 主控台執行同一句 SQL）。
- **刪除**：使用者可在 App「好友 → 帳號與隱私」刪除自己的好友帳號，伺服器端的好友關係、分享、留言、噴一下都會一併移除。
- **儲存內容**：暱稱、好友關係、使用者主動分享的今日香水與每日一句、留言。分享永久保留（直到使用者停止分享或刪除帳號）。沒有電子郵件、沒有 Google 身分。
- **上架 Google Play**：App 含使用者留言，需在隱私權政策寫明上述內容，並提供刪除帳號的說明網址；App 內已具備檢舉、封鎖、移除好友與刪除帳號。
- **容量**：好友數與留言數不設上限，分享永久保留。注意 Cloudflare D1 免費方案有儲存（5 GB）與每日讀寫次數限制，使用者變多後請留意用量。
