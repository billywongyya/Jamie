/**
 * Disconnect alerts → Discord.
 *
 * Sends a message when Lavalink nodes, the Discord gateway or MongoDB disconnect,
 * and another when they recover.
 *
 * Delivery (both run independently by default):
 *   1. ALERT_WEBHOOK_URL – sends to Discord webhook (works even when bot itself is offline).
 *   2. DM every user in OWNER_IDS (uses Discord Gateway when ready, or falls back to
 *      Discord HTTPS REST API so DMs still go through during startup or gateway disconnects).
 *
 * Env vars:
 *   ALERT_WEBHOOK_URL   Discord webhook URL (Channel settings → Integrations → Webhooks)
 *   ALERT_MENTION       Discord user ID to @mention in webhook alerts (optional)
 *   ALERT_DM_OWNERS     true/false – also DM users in OWNER_IDS (default true)
 *   ALERTS_ENABLED      true/false (default true)
 *   ALERT_DELAY_SECONDS Only alert if still disconnected after N seconds (default 30),
 *                       so quick auto-reconnects don't spam you.
 */
const mongoose = require('mongoose');
const config = require('../config');

const env = process.env;
const ENABLED = !['false', '0', 'no', 'off'].includes(String(env.ALERTS_ENABLED || 'true').toLowerCase());
const DM_OWNERS = !['false', '0', 'no', 'off'].includes(String(env.ALERT_DM_OWNERS || 'true').toLowerCase());
const WEBHOOK_URL = (env.ALERT_WEBHOOK_URL || '').trim();
const MENTION = (env.ALERT_MENTION || '').trim();
const DELAY_MS = (parseInt(env.ALERT_DELAY_SECONDS, 10) >= 0 ? parseInt(env.ALERT_DELAY_SECONDS, 10) : 30) * 1000;

const COLOR_DOWN = 0xE74C3C;
const COLOR_UP = 0x2ECC71;

let client = null;
let stopped = false;
let mongoWatchTimer = null;
let mongoEverAttempted = false;
const attachedMongoClients = new WeakSet();

// key -> { since, timer, alerted, detail }
const outages = new Map();

function serviceName() {
    return env.RENDER_SERVICE_NAME || (client && client.user && client.user.username) || 'Jamie';
}

async function sendViaWebhook(embed) {
    const body = {
        username: `${serviceName()} 監控`,
        content: MENTION && embed.color === COLOR_DOWN ? `<@${MENTION}>` : undefined,
        allowed_mentions: { users: MENTION ? [MENTION] : [] },
        embeds: [embed]
    };
    const res = await fetch(WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`Webhook HTTP ${res.status}`);
    console.log(`📨 Webhook alert sent: ${embed.title}`);
}

/** Fallback DM sender via Discord HTTPS REST API when WebSocket client is not ready. */
async function sendViaRestDM(userId, embed) {
    const token = config.discord.token || process.env.TOKEN;
    if (!token) throw new Error('missing Discord TOKEN');
    const headers = {
        Authorization: `Bot ${token}`,
        'Content-Type': 'application/json'
    };
    const chRes = await fetch('https://discord.com/api/v10/users/@me/channels', {
        method: 'POST',
        headers,
        body: JSON.stringify({ recipient_id: userId })
    });
    if (!chRes.ok) throw new Error(`REST open DM HTTP ${chRes.status}`);
    const channel = await chRes.json();
    const msgRes = await fetch(`https://discord.com/api/v10/channels/${channel.id}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ embeds: [embed] })
    });
    if (!msgRes.ok) throw new Error(`REST send DM HTTP ${msgRes.status}`);
}

async function sendViaDM(embed) {
    const ready = client && typeof client.isReady === 'function' && client.isReady();
    for (const id of config.bot.ownerIds) {
        try {
            if (ready) {
                const user = await client.users.fetch(id);
                await user.send({ embeds: [embed] });
            } else {
                await sendViaRestDM(id, embed);
            }
            console.log(`📨 DM alert sent to ${id}: ${embed.title}`);
        } catch (err) {
            console.error(`⚠️ Could not DM ${id}:`, err.message);
        }
    }
}

async function send(title, description, color) {
    if (!ENABLED || stopped) return;
    const embed = {
        title,
        description,
        color,
        timestamp: new Date().toISOString(),
        footer: { text: serviceName() }
    };

    const tasks = [];
    if (WEBHOOK_URL) {
        tasks.push(
            sendViaWebhook(embed).catch(err => console.error('⚠️ Failed to send webhook alert:', err.message))
        );
    }
    if (DM_OWNERS && config.bot.ownerIds.length > 0) {
        tasks.push(
            sendViaDM(embed).catch(err => console.error('⚠️ Failed to send DM alert:', err.message))
        );
    }
    await Promise.all(tasks);
}

function formatDuration(ms) {
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s} 秒`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} 分 ${s % 60} 秒`;
    return `${Math.floor(m / 60)} 小時 ${m % 60} 分`;
}

/** Mark something as down; alert after DELAY_MS if it hasn't recovered. */
function down(key, label, detail) {
    if (!ENABLED || stopped) return;
    mongoEverAttempted = mongoEverAttempted || key === 'mongodb';
    const existing = outages.get(key);
    if (existing) {
        if (detail && !existing.detail) existing.detail = detail;
        return;
    }
    console.warn(`⚠️ [Alert] ${label} disconnected${detail ? ` (${detail})` : ''}; alerting in ${DELAY_MS / 1000}s if not recovered`);
    const outage = { since: Date.now(), alerted: false, timer: null, detail: detail || '' };
    outage.timer = setTimeout(() => {
        if (stopped) return;
        outage.alerted = true;
        const msg = `${outage.detail || ''}\n已經斷線超過 ${formatDuration(DELAY_MS)}，正在嘗試重新連線…`.trim();
        send(`🔴 ${label} 斷線`, msg, COLOR_DOWN);
    }, DELAY_MS);
    outages.set(key, outage);
}

/** Mark something as recovered; only notify if we previously alerted. */
function up(key, label) {
    const outage = outages.get(key);
    if (!outage) return;
    clearTimeout(outage.timer);
    outages.delete(key);
    console.log(`✅ [Alert] ${label} recovered`);
    if (outage.alerted && !stopped) {
        send(`🟢 ${label} 已恢復`, `斷線時間：${formatDuration(Date.now() - outage.since)}`, COLOR_UP);
    }
}

/**
 * Inspect native MongoClient topology changes directly.
 * Mongoose 8 has a bug where its readyState getter turns 0 on stale heartbeats
 * before topologyDescriptionChanged runs, preventing Mongoose from emitting 'disconnected'.
 */
function summarizeServerErrors(description) {
    if (!description || !description.servers) return '';
    for (const srv of description.servers.values()) {
        if (srv && srv.error) {
            const msg = srv.error.message || String(srv.error);
            if (msg) return `錯誤：${msg.slice(0, 200)}`;
        }
    }
    return '';
}

function isTopologyHealthy(description) {
    if (!description) return false;
    if (description.type === 'ReplicaSetWithPrimary' || description.type === 'LoadBalanced') {
        return true;
    }
    if (description.type === 'ReplicaSetNoPrimary' || description.type === 'Unknown') {
        return false;
    }
    // Single / Sharded: healthy if at least one server is known and error-free
    if (description.servers && description.servers.size > 0) {
        for (const srv of description.servers.values()) {
            if (srv.type && srv.type !== 'Unknown' && !srv.error) return true;
        }
        return false;
    }
    return false;
}

function attachNativeMongoClient() {
    let mongoClient = null;
    try {
        mongoClient = typeof mongoose.connection.getClient === 'function' ? mongoose.connection.getClient() : null;
    } catch (_) {
        mongoClient = null;
    }
    if (!mongoClient || attachedMongoClients.has(mongoClient)) return;
    attachedMongoClients.add(mongoClient);

    mongoClient.on('topologyDescriptionChanged', (ev) => {
        const desc = ev && ev.newDescription;
        if (!desc) return;
        if (isTopologyHealthy(desc)) {
            up('mongodb', 'MongoDB 資料庫');
        } else if (mongoEverAttempted) {
            down('mongodb', 'MongoDB 資料庫', summarizeServerErrors(desc) || `狀態：${desc.type}`);
        }
    });

    mongoClient.on('close', () => {
        if (!stopped && mongoEverAttempted) {
            down('mongodb', 'MongoDB 資料庫');
        }
    });
}

function startMongoWatchdog() {
    if (mongoWatchTimer) return;
    const intervalMs = parseInt(env.MONGO_PING_INTERVAL_MS, 10) > 0 ? parseInt(env.MONGO_PING_INTERVAL_MS, 10) : 10000;
    let pingInFlight = false;
    mongoWatchTimer = setInterval(async () => {
        if (stopped || !mongoEverAttempted || pingInFlight) return;
        attachNativeMongoClient();

        // readyState: 0 = disconnected, 1 = connected, 2 = connecting, 3 = disconnecting
        if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
            down('mongodb', 'MongoDB 資料庫');
            return;
        }

        pingInFlight = true;
        try {
            await Promise.race([
                mongoose.connection.db.admin().command({ ping: 1 }, { maxTimeMS: 5000 }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('MongoDB ping timed out (5s)')), 5500))
            ]);
            up('mongodb', 'MongoDB 資料庫');
        } catch (err) {
            down('mongodb', 'MongoDB 資料庫', `錯誤：${(err && err.message ? err.message : String(err)).slice(0, 200)}`);
        } finally {
            pingInFlight = false;
        }
    }, intervalMs);
    if (typeof mongoWatchTimer.unref === 'function') mongoWatchTimer.unref();
}

function init(discordClient) {
    client = discordClient;
    if (!ENABLED) {
        console.log('🔕 Disconnect alerts disabled (ALERTS_ENABLED=false)');
        return;
    }
    const targets = [];
    if (WEBHOOK_URL) targets.push('Discord webhook');
    if (DM_OWNERS && config.bot.ownerIds.length > 0) targets.push(`DM to owners (${config.bot.ownerIds.join(', ')})`);
    console.log(`🔔 Disconnect alerts → ${targets.join(' + ') || 'none'}, delay ${DELAY_MS / 1000}s`);
    if (!WEBHOOK_URL) {
        console.log('ℹ️ ALERT_WEBHOOK_URL is not set — webhook channel alerts are skipped');
    }
    if (DM_OWNERS && (!env.OWNER_IDS || !env.OWNER_IDS.trim())) {
        console.warn('⚠️ OWNER_IDS is not set in Environment (still using template default 618814882602811397 — set OWNER_IDS to your Discord ID to receive DMs!)');
    }

    // --- Lavalink ---
    const riffy = client.riffy;
    if (riffy) {
        riffy.on('nodeDisconnect', (node) => {
            if (!node || !node.name) return;
            down(`lavalink:${node.name}`, `Lavalink 節點「${node.name}」`, `主機：\`${node.host}:${node.port}\``);
        });
        riffy.on('nodeError', (node, err) => {
            // Riffy emits nodeError with a Player (missing name/host) on unknown NodeLink events (e.g. VolumeChangedEvent).
            if (!node || !node.name || !node.host) return;
            const msg = err && err.message ? err.message : String(err || '');
            if (msg.includes('unknown event')) return;
            if (!node.connected) down(`lavalink:${node.name}`, `Lavalink 節點「${node.name}」`, `主機：\`${node.host}:${node.port}\`\n錯誤：${msg}`);
        });
        riffy.on('nodeConnect', (node) => {
            if (!node || !node.name) return;
            up(`lavalink:${node.name}`, `Lavalink 節點「${node.name}」`);
        });
    }

    // --- Discord gateway ---
    client.on('shardDisconnect', (event, id) => down(`discord:${id}`, 'Discord 連線', `Shard ${id}，代碼 ${event && event.code}`));
    client.on('shardReconnecting', (id) => down(`discord:${id}`, 'Discord 連線', `Shard ${id} 重新連線中`));
    client.on('shardResume', (id) => up(`discord:${id}`, 'Discord 連線'));
    client.on('shardReady', (id) => up(`discord:${id}`, 'Discord 連線'));

    // --- MongoDB ---
    mongoose.connection.on('connected', () => {
        mongoEverAttempted = true;
        attachNativeMongoClient();
        up('mongodb', 'MongoDB 資料庫');
    });
    mongoose.connection.on('reconnected', () => {
        attachNativeMongoClient();
        up('mongodb', 'MongoDB 資料庫');
    });
    mongoose.connection.on('disconnected', () => {
        if (mongoEverAttempted) down('mongodb', 'MongoDB 資料庫');
    });
    mongoose.connection.on('error', (err) => {
        if (mongoose.connection.readyState !== 1) {
            down('mongodb', 'MongoDB 資料庫', err && err.message ? `錯誤：${err.message.slice(0, 200)}` : '');
        }
    });

    attachNativeMongoClient();
    startMongoWatchdog();
}

/** Immediate alert (no delay) – used for crashes / startup / shutdown. */
function notify(title, description, isError = true) {
    return send(title, description, isError ? COLOR_DOWN : COLOR_UP);
}

/** Stop alerts during graceful shutdown so normal cleanup doesn't queue stray timers. */
function stop() {
    stopped = true;
    if (mongoWatchTimer) {
        clearInterval(mongoWatchTimer);
        mongoWatchTimer = null;
    }
    for (const outage of outages.values()) {
        clearTimeout(outage.timer);
    }
    outages.clear();
}

module.exports = { init, notify, down, up, stop, attachNativeMongoClient, formatDuration };
