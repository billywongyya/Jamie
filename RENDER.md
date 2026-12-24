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
| 換 Lavalink 伺服器 | 改 `LAVALINK_HOST` / `LAVALINK_PORT` / `LAVALINK_PASSWORD` / `LAVALINK_SECURE`（詳見下方 Lavalink 章節） |
| 看 Lavalink 有沒有連上 | 打開 `/health`，看 `lavalink` 裡每個節點的 `connected` |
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
| `LAVALINK_HOST` / `PORT` / `PASSWORD` / `SECURE` | | 公共節點 | Lavalink 主節點 |
| `LAVALINK_NAME` | | `main` | 主節點名稱（顯示在 log / `/health`） |
| `LAVALINK_NODES` | | – | 備用節點，見下方 |
| `LAVALINK_SEARCH_PLATFORM` | | `ytmsearch` | 搜尋來源 |
| `LAVALINK_REST_VERSION` | | `v4` | Lavalink 版本（`v4` / `v3`） |
| `LAVALINK_RECONNECT_TRIES` | | `5` | 斷線重連次數 |
| `LAVALINK_RECONNECT_TIMEOUT` | | `5000` | 重連間隔（毫秒） |
| `FEATURE_*` | | 見 `.env.example` | 功能開關（`true` / `false`） |

## 🎵 Lavalink 維護

Lavalink 是負責播放音樂的伺服器。公共節點常常會掛掉或換密碼，所以全部都可以在 Render 的 **Environment** 直接改。

### 換主節點
找到新節點的資料（例如 host `lava.example.com`、port `443`、password `abc`、SSL 有開），在 Render 改：

| Key | Value |
| --- | --- |
| `LAVALINK_HOST` | `lava.example.com` |
| `LAVALINK_PORT` | `443` |
| `LAVALINK_PASSWORD` | `abc` |
| `LAVALINK_SECURE` | `true`（節點標示 SSL / https / 443 port 時填 true，否則填 false） |

按 Save，Render 會重新部署。

### 加備用節點（推薦）
設定 `LAVALINK_NODES` 之後，主節點掛掉時，正在播放的伺服器會**自動轉移**到備用節點，不用你手動處理。

```
LAVALINK_NODES=lava2.example.com:443:pass123:true;lava3.example.com:2333:youshallnotpass:false
```
每個節點的格式是 `host:port:password:secure`，多個節點用 `;` 分隔。

### 確認有沒有連上
- **Logs**：啟動時會印出 `🎛️ Lavalink nodes: ...`，連上會出現 `🎵 Lavalink node "main" connected`
- **瀏覽器**：打開 `https://<你的服務>.onrender.com/health`，看每個節點的 `"connected": true`

### 常見問題
| 狀況 | 可能原因 / 解法 |
| --- | --- |
| 一直顯示 node error / 連不上 | host、port 打錯，或 `LAVALINK_SECURE` 填錯（443 通常是 `true`） |
| 401 / Unauthorized | `LAVALINK_PASSWORD` 錯了 |
| 連得上但搜不到歌 | 節點不支援 YouTube，把 `LAVALINK_SEARCH_PLATFORM` 改成 `scsearch` 試試 |
| 舊節點完全不能用 | 可能是 Lavalink v3，把 `LAVALINK_REST_VERSION` 改成 `v3` |

> ⚠️ **免費方案注意**：Render 免費 Web Service 閒置 15 分鐘會休眠，機器人會離線。
> 想 24 小時在線，可以升級成付費方案，或用 UptimeRobot 之類的服務每 5 分鐘 ping 一次 `/health`。
