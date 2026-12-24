# 在 Render 上維護 Jamie

## 第一次部署（二選一）

**A. 用 Blueprint（推薦）**
1. Render Dashboard → **New → Blueprint** → 選 `billywongyya/Jamie`
2. Render 會讀取 [`render.yaml`](./render.yaml)，並要求你填 `TOKEN`、`MONGODB_URI` 等變數
3. 按 **Apply**，等它部署完成

**B. 沿用現有的 Web Service**
到服務的 **Settings** 確認以下設定：

| 設定 | 值 |
| --- | --- |
| Build Command | `npm install --omit=dev` |
| Start Command | `npm start` |
| Health Check Path | `/health` |
| Auto-Deploy | Yes |

## 日常維護

| 想做的事 | 在 Render 怎麼做 |
| --- | --- |
| 改前綴、擁有者、顏色、狀態文字、功能開關 | **Environment** 改變數 → Save（會自動重新部署），**不用改程式碼** |
| 換 Lavalink 伺服器 | 改 `LAVALINK_HOST` / `LAVALINK_PORT` / `LAVALINK_PASSWORD` / `LAVALINK_SECURE` |
| 更新程式碼 | 推到 `main`，Render 會自動部署 |
| 看機器人有沒有活著 | 打開 `https://<你的服務>.onrender.com/health` |
| 看錯誤 | **Logs** 分頁；少了必填變數時，啟動就會直接顯示缺哪一個 |
| 手動重啟 | **Manual Deploy → Deploy latest commit**（或 Restart） |

所有變數請參考 [`.env.example`](./.env.example)。

## 變數一覽

| 變數 | 必填 | 預設值 | 說明 |
| --- | --- | --- | --- |
| `TOKEN` | ✅ | – | Discord Bot Token |
| `MONGODB_URI` | ✅ | – | MongoDB 連線字串 |
| `OWNER_IDS` | | `618814882602811397` | 擁有者 Discord ID，多個用逗號分隔 |
| `BOT_PREFIX` | | `!` | 文字指令前綴 |
| `EMBED_COLOR` | | `#00AE86` | Embed 顏色 |
| `SUPPORT_SERVER` | | GlaceYT Discord | 支援伺服器連結 |
| `BOT_STATUS` | | `🎵 Ready for music!` | 預設狀態文字 |
| `LAVALINK_HOST` / `PORT` / `PASSWORD` / `SECURE` | | 公共節點 | Lavalink 設定 |
| `FEATURE_*` | | 見 `.env.example` | 功能開關（`true` / `false`） |

> ⚠️ **免費方案注意**：Render 免費 Web Service 閒置 15 分鐘會休眠，機器人會離線。
> 想 24 小時在線，可以升級成付費方案，或用 UptimeRobot 之類的服務每 5 分鐘 ping 一次 `/health`。
