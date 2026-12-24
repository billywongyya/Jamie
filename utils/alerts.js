/**
 * Disconnect alerts → Discord.
 *
 * Sends a message when Lavalink nodes, the Discord gateway or MongoDB disconnect,
 * and another when they recover.
 *
 * Delivery (both run independently by default):
 *   1. ALERT_WEBHOOK_URL – sends to Discord webhook (works even when bot itself is offline).
 *   2. DM every user in OWNER_IDS (enabled by default; set ALERT_DM_OWNERS=false to disable).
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
// key -> { since, timer, alerted }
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
}

async function sendViaDM(embed) {
    if (!client || typeof client.isReady !== 'function' || !client.isReady()) {
        throw new Error('bot not connected to Discord');
    }
    for (const id of config.bot.ownerIds) {
        const user = await client.users.fetch(id).catch(() => null);
        if (user) await user.send({ embeds: [embed] }).catch(err => console.error(`⚠️ Could not DM ${id}:`, err.message));
    }
}

async function send(title, description, color) {
    if (!ENABLED) return;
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
    if (outages.has(key)) return;
    const outage = { since: Date.now(), alerted: false, timer: null };
    outage.timer = setTimeout(() => {
        outage.alerted = true;
        send(`🔴 ${label} 斷線`, `${detail || ''}\n已經斷線超過 ${formatDuration(DELAY_MS)}，正在嘗試重新連線…`.trim(), COLOR_DOWN);
    }, DELAY_MS);
    outages.set(key, outage);
}

/** Mark something as recovered; only notify if we previously alerted. */
function up(key, label) {
    const outage = outages.get(key);
    if (!outage) return;
    clearTimeout(outage.timer);
    outages.delete(key);
    if (outage.alerted) {
        send(`🟢 ${label} 已恢復`, `斷線時間：${formatDuration(Date.now() - outage.since)}`, COLOR_UP);
    }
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

    // --- Lavalink ---
    const riffy = client.riffy;
    if (riffy) {
        riffy.on('nodeDisconnect', (node) => down(`lavalink:${node.name}`, `Lavalink 節點「${node.name}」`, `主機：\`${node.host}:${node.port}\``));
        riffy.on('nodeError', (node, err) => {
            if (!node.connected) down(`lavalink:${node.name}`, `Lavalink 節點「${node.name}」`, `主機：\`${node.host}:${node.port}\`\n錯誤：${err && err.message ? err.message : err}`);
        });
        riffy.on('nodeConnect', (node) => up(`lavalink:${node.name}`, `Lavalink 節點「${node.name}」`));
    }

    // --- Discord gateway ---
    client.on('shardDisconnect', (event, id) => down(`discord:${id}`, 'Discord 連線', `Shard ${id}，代碼 ${event && event.code}`));
    client.on('shardReconnecting', (id) => down(`discord:${id}`, 'Discord 連線', `Shard ${id} 重新連線中`));
    client.on('shardResume', (id) => up(`discord:${id}`, 'Discord 連線'));
    client.on('shardReady', (id) => up(`discord:${id}`, 'Discord 連線'));

    // --- MongoDB ---
    mongoose.connection.on('disconnected', () => down('mongodb', 'MongoDB 資料庫'));
    mongoose.connection.on('reconnected', () => up('mongodb', 'MongoDB 資料庫'));
    mongoose.connection.on('connected', () => up('mongodb', 'MongoDB 資料庫'));
}

/** Immediate alert (no delay) – used for crashes / startup. */
function notify(title, description, isError = true) {
    return send(title, description, isError ? COLOR_DOWN : COLOR_UP);
}

module.exports = { init, notify };
