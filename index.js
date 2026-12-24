require('dotenv').config({ quiet: true });

const path = require('path');
const express = require('express');

// Fail fast with a clear message in the Render logs if required vars are missing.
const missing = ['TOKEN', 'MONGODB_URI'].filter(name => !process.env[name]);
if (missing.length) {
    console.error(`❌ Missing required environment variable(s): ${missing.join(', ')}`);
    console.error('   Set them in Render → your service → Environment (or in .env locally).');
    process.exit(1);
}

const client = require('./main');
require('./shiva');
const alerts = require('./utils/alerts');
alerts.init(client);
if (['true', '1', 'yes', 'on'].includes(String(process.env.ALERT_ON_STARTUP || '').toLowerCase())) {
    client.once('clientReady', () => {
        alerts.notify('🚀 機器人已啟動', '服務剛啟動或重新部署完成。', false);
    });
}

const app = express();
// Render injects PORT; 8888 is kept as the local default.
const port = process.env.PORT || 8888;

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Health check endpoint used by Render (healthCheckPath in render.yaml).
app.get('/health', (req, res) => {
    const discordReady = typeof client.isReady === 'function' && client.isReady();
    const mongoReady = require('mongoose').connection.readyState === 1;
    const nodeMap = client.riffy && client.riffy.nodeMap;
    const lavalink = nodeMap ? [...nodeMap.values()].map(node => ({
        name: node.name,
        host: node.host,
        port: node.port,
        connected: Boolean(node.connected),
        players: node.stats && typeof node.stats.players === 'number' ? node.stats.players : 0
    })) : [];
    res.status(200).json({
        status: 'ok',
        discord: discordReady ? 'connected' : 'connecting',
        mongodb: mongoReady ? 'connected' : 'disconnected',
        lavalink,
        uptimeSeconds: Math.round(process.uptime())
    });
});

const server = app.listen(port, () => {
    console.log(`🔗 Web server listening on port ${port} (credits: GlaceYT)`);
});

// Prevent Render Free Tier from spinning down after 15 minutes of no HTTP traffic.
// Render auto-injects RENDER_EXTERNAL_URL on Web Services; set KEEP_ALIVE=false to allow sleeping.
const keepAliveEnabled = !['false', '0', 'no', 'off'].includes(String(process.env.KEEP_ALIVE || 'true').toLowerCase());
const keepAliveBaseUrl = (process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
let keepAliveTimer = null;
if (keepAliveEnabled && keepAliveBaseUrl) {
    const minutes = parseFloat(process.env.KEEP_ALIVE_INTERVAL_MINUTES) > 0
        ? parseFloat(process.env.KEEP_ALIVE_INTERVAL_MINUTES)
        : 10;
    const targetUrl = `${keepAliveBaseUrl}/health`;
    console.log(`💓 Keep-alive enabled: pinging ${targetUrl} every ${minutes} min to prevent Render 15-min sleep`);
    keepAliveTimer = setInterval(() => {
        fetch(targetUrl).catch(err => console.warn('⚠️ Keep-alive ping failed:', err.message));
    }, Math.round(minutes * 60 * 1000));
    if (typeof keepAliveTimer.unref === 'function') keepAliveTimer.unref();
}

// Render sends SIGTERM when putting a Free service to sleep after 15 min idle, or during a redeploy/stop.
const alertOnShutdown = !['false', '0', 'no', 'off'].includes(String(process.env.ALERT_ON_SHUTDOWN || 'true').toLowerCase());
let shuttingDown = false;
async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    if (keepAliveTimer) {
        clearInterval(keepAliveTimer);
        keepAliveTimer = null;
    }
    console.log(`🛑 Received ${signal}, shutting down gracefully...`);
    if (alertOnShutdown) {
        const uptimeText = alerts.formatDuration(process.uptime() * 1000);
        await Promise.race([
            alerts.notify(
                `🛑 機器人正在關閉 (${signal})`,
                `收到 Render 的關閉訊號（本次已運行：**${uptimeText}**）。\n可能原因：**Render 免費方案閒置 15 分鐘自動休眠**，或正在**重新部署／手動重啟**。`,
                true
            ),
            new Promise(resolve => setTimeout(resolve, 4000))
        ]);
    }
    alerts.stop();
    try {
        server.close();
        await client.destroy();
        await Promise.race([
            require('mongoose').connection.close(true),
            new Promise(resolve => setTimeout(resolve, 3000))
        ]);
    } catch (err) {
        console.error('Error during shutdown:', err);
    } finally {
        process.exit(0);
    }
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
    console.error('⚠️ Unhandled promise rejection:', reason);
});

// On a crash, alert first, then exit so Render restarts the service.
process.on('uncaughtException', async (err) => {
    console.error('💥 Uncaught exception:', err);
    await Promise.race([
        alerts.notify('💥 機器人當機', `\`\`\`${String(err && err.stack || err).slice(0, 1500)}\`\`\`\nRender 會自動重新啟動。`),
        new Promise(resolve => setTimeout(resolve, 3000))
    ]);
    process.exit(1);
});
