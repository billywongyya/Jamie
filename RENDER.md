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
| `IDLE_DISCONNECT_MINUTES` | | `10` | 播完歌後幾分鐘沒人點歌自動退出語音（填 `0` 則播完立刻退出） |
| `LAVALINK_HOST` / `PORT` / `PASSWORD` / `SECURE` | | 公共節點 | Lavalink 主節點 |
| `LAVALINK_NAME` | | `main` | 主節點名稱（顯示在 log / `/health`） |
| `LAVALINK_NODES` | | – | 備用節點，見下方 |
| `LAVALINK_SEARCH_PLATFORM` | | `ytmsearch` | 搜尋來源 |
| `LAVALINK_REST_VERSION` | | `v4` | Lavalink 版本（`v4` / `v3`） |
| `LAVALINK_RECONNECT_TRIES` | | `5` | 斷線重連次數 |
| `LAVALINK_RECONNECT_TIMEOUT` | | `5000` | 重連間隔（毫秒） |
| `ALERT_WEBHOOK_URL` / `ALERT_MENTION` | | – | 斷線通知，見下方 |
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

## 🔔 斷線通知

Lavalink 節點、Discord 連線或 MongoDB 斷線時，會發訊息到 Discord，恢復時也會再通知一次（附斷線多久）。機器人當機時也會通知。

### 設定（Webhook + 私訊同時通知）
1. Discord 開一個頻道（例如 `#bot-狀態`）→ **編輯頻道 → 整合 → Webhook → 新 Webhook → 複製 Webhook 網址**
2. Render → **Environment** 新增（並確認 `OWNER_IDS` 有填你的 Discord ID）：

| Key | Value |
| --- | --- |
| `ALERT_WEBHOOK_URL` | 剛複製的網址 |
| `ALERT_MENTION` | 你的 Discord ID（想在頻道被 @ 的話，選填） |

> 預設會**同時發送 Webhook 與私訊 `OWNER_IDS` 裡的人**。若剛好是機器人自己與 Discord 斷線，私訊會暫時送不出去，但 Webhook 依然能照常送達。

### 其他選項
| Key | 預設 | 說明 |
| --- | --- | --- |
| `ALERT_DM_OWNERS` | `true` | 是否私訊 `OWNER_IDS`（設 `false` 則只發 Webhook） |
| `ALERT_DELAY_SECONDS` | `30` | 斷線超過幾秒才通知，短暫斷線自動重連就不會吵你 |
| `ALERT_ON_SHUTDOWN` | `true` | 收到 Render 關機／休眠訊號（`SIGTERM`）時立刻通知 |
| `ALERT_ON_STARTUP` | `false` | 每次啟動/部署也通知（免費方案每次休眠喚醒都會觸發） |
| `ALERTS_ENABLED` | `true` | 填 `false` 可關閉所有通知 |
| `KEEP_ALIVE` | `true` | 每 10 分鐘自動 ping 自己的 `/health`，防止 Render 免費方案滿 15 分鐘休眠 |

> 💡 如果整個 Render 服務已經在休眠或當掉（程式根本沒在跑），它自己無法喚醒或通知你。建議搭配免費的 [UptimeRobot](https://uptimerobot.com) 每 5 分鐘監控 `/health`，既能自動喚醒服務，也能設定 Discord Webhook 通知。

> ⚠️ **免費方案注意**：Render 免費帳號每個月共 750 小時免費額度（單一服務 24 小時運行一個月最多 744 小時，剛好夠跑一隻機器人；若同帳號還有其他免費 Web Service，月底額度用完會暫停，想讓它閒置自動休眠省時數可設 `KEEP_ALIVE=false`）。
