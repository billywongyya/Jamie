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

const app = express();
// Render injects PORT; 8888 is kept as the local default.
const port = process.env.PORT || 8888;

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Health check endpoint used by Render (healthCheckPath in render.yaml).
app.get('/health', (req, res) => {
    const discordReady = typeof client.isReady === 'function' && client.isReady();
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
        lavalink,
        uptimeSeconds: Math.round(process.uptime())
    });
});

const server = app.listen(port, () => {
    console.log(`🔗 Web server listening on port ${port} (credits: GlaceYT)`);
});

// Render sends SIGTERM before stopping the old instance during a redeploy.
let shuttingDown = false;
async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`🛑 Received ${signal}, shutting down gracefully...`);
    try {
        server.close();
        await client.destroy();
        await require('mongoose').connection.close();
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
