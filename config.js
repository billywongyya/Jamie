/**
 * Ultimate Music Bot - Configuration
 *
 * @fileoverview All settings are read from environment variables so the bot
 *               can be maintained entirely from the Render dashboard
 *               (Environment tab) without touching code.
 * @module ConfigurationManager
 * @version 1.0.0
 * @author GlaceYT
 */

// Load .env for local development (on Render, variables come from the dashboard).
require('dotenv').config({ quiet: true });

const env = process.env;

/** Parse "true"/"false"/"1"/"0"/"yes"/"no"; fall back to default when unset. */
function bool(name, defaultValue) {
    const raw = env[name];
    if (raw === undefined || raw.trim() === '') return defaultValue;
    return ['true', '1', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

/** Parse an integer; fall back to default when unset or invalid. */
function int(name, defaultValue) {
    const parsed = parseInt(env[name], 10);
    return Number.isNaN(parsed) ? defaultValue : parsed;
}

/** Parse a non-negative number (decimals allowed); fall back to default when unset or invalid. */
function num(name, defaultValue) {
    const raw = env[name];
    if (raw === undefined || raw.trim() === '') return defaultValue;
    const parsed = parseFloat(raw);
    return Number.isNaN(parsed) || parsed < 0 ? defaultValue : parsed;
}

/** Parse a comma separated list, e.g. "123,456". */
function list(name, defaultValue) {
    const raw = env[name];
    if (!raw || raw.trim() === '') return defaultValue;
    return raw.split(',').map(s => s.trim()).filter(Boolean);
}

/** Parse a hex colour such as "#00AE86", "0x00AE86" or "00AE86". */
function color(name, defaultValue) {
    const raw = env[name];
    if (!raw || raw.trim() === '') return defaultValue;
    const parsed = parseInt(raw.trim().replace(/^#|^0x/i, ''), 16);
    return Number.isNaN(parsed) ? defaultValue : parsed;
}

/**
 * Parse backup Lavalink nodes from LAVALINK_NODES.
 *
 * Simple format (one node per entry, separated by ";" or new lines):
 *   host:port:password:secure
 *   e.g. lava.example.com:443:mypass:true; lava2.example.com:2333:youshallnotpass:false
 *
 * JSON format is also accepted:
 *   [{"name":"backup","host":"lava.example.com","port":443,"password":"pass","secure":true}]
 */
const DEFAULT_LAVALINK_PRIMARY = {
    host: 'lava-v4.millohost.my.id',
    port: 443,
    password: 'https://discord.gg/mjS5J2K3ep',
    secure: true
};

const DEFAULT_LAVALINK_BACKUPS = [
    { name: 'backup-1', host: 'lavalinkv4.serenetia.com', port: 80, password: 'https://seretia.link/discord', secure: false },
    { name: 'backup-2', host: 'nodelink.gdjkhp.com', port: 443, password: 'youshallnotpass', secure: true }
];

function parseLavalinkNodes(raw, primaryHost) {
    if (raw === undefined || raw.trim() === '') {
        return DEFAULT_LAVALINK_BACKUPS.filter(n => n.host !== primaryHost);
    }
    const text = raw.trim();
    if (['none', 'off', 'false'].includes(text.toLowerCase())) return [];

    if (text.startsWith('[')) {
        try {
            return JSON.parse(text).map((n, i) => ({
                name: n.name || `backup-${i + 1}`,
                host: n.host,
                port: Number(n.port) || 2333,
                password: n.password || 'youshallnotpass',
                secure: n.secure === true || n.secure === 'true'
            })).filter(n => n.host && n.host !== primaryHost);
        } catch (err) {
            console.error('❌ LAVALINK_NODES is not valid JSON, ignoring it:', err.message);
            return [];
        }
    }

    return text.split(/[;\n]+/).map(s => s.trim()).filter(Boolean).map((entry, i) => {
        const parts = entry.split(':');
        const last = parts[parts.length - 1].toLowerCase();
        const hasSecure = parts.length >= 4 && ['true', 'false'].includes(last);
        const secure = hasSecure ? last === 'true' : false;
        const core = hasSecure ? parts.slice(0, -1) : parts;
        return {
            name: `backup-${i + 1}`,
            host: core[0],
            port: Number(core[1]) || 2333,
            // Password may itself contain ":" so join the rest back together.
            password: core.slice(2).join(':') || 'youshallnotpass',
            secure
        };
    }).filter(n => n.host && n.host !== primaryHost);
}

const primaryLavalinkHost = env.LAVALINK_HOST || DEFAULT_LAVALINK_PRIMARY.host;

const config = {
    discord: {
        token: env.TOKEN || ''
    },
    mongodb: {
        uri: env.MONGODB_URI || ''
    },

    /**
     * 🎵 LAVALINK AUDIO SERVER CONFIGURATION
     * Primary node: LAVALINK_HOST / PORT / PASSWORD / SECURE
     * Backup nodes: LAVALINK_NODES (set to "none" to disable defaults)
     */
    lavalink: {
        name: env.LAVALINK_NAME || 'main',
        host: primaryLavalinkHost,
        port: int('LAVALINK_PORT', DEFAULT_LAVALINK_PRIMARY.port),
        password: env.LAVALINK_PASSWORD || DEFAULT_LAVALINK_PRIMARY.password,
        secure: bool('LAVALINK_SECURE', DEFAULT_LAVALINK_PRIMARY.secure),
        backupNodes: parseLavalinkNodes(env.LAVALINK_NODES, primaryLavalinkHost),
        searchPlatform: env.LAVALINK_SEARCH_PLATFORM || 'ytmsearch',
        restVersion: env.LAVALINK_REST_VERSION || 'v4',
        reconnectTries: int('LAVALINK_RECONNECT_TRIES', 5),
        reconnectTimeout: int('LAVALINK_RECONNECT_TIMEOUT', 5000)
    },

    /**
     * 🤖 BOT BEHAVIOR CONFIGURATION
     */
    bot: {
        prefix: env.BOT_PREFIX || '!',
        ownerIds: list('OWNER_IDS', ['618814882602811397']),
        embedColor: color('EMBED_COLOR', 0x00AE86),
        supportServer: env.SUPPORT_SERVER || 'https://discord.gg/xQF9f9yUEM',
        defaultStatus: env.BOT_STATUS || '🎵 Ready for music!',
        idleDisconnectMinutes: num('IDLE_DISCONNECT_MINUTES', 10)
    },

    /**
     * ⚙️ FEATURE TOGGLES
     */
    features: {
        autoplay: bool('FEATURE_AUTOPLAY', true),
        centralSystem: bool('FEATURE_CENTRAL_SYSTEM', true),
        autoVcCreation: bool('FEATURE_AUTO_VC_CREATION', true),
        updateStatus: bool('FEATURE_UPDATE_STATUS', true),
        autoDeaf: bool('FEATURE_AUTO_DEAF', true),
        autoMute: bool('FEATURE_AUTO_MUTE', false),
        resetOnEnd: bool('FEATURE_RESET_ON_END', true)
    }
};

module.exports = config;

/**
 * =========================================
 * 📚 CONFIGURATION GUIDE
 * =========================================
 * Do NOT edit values here. Set environment variables instead:
 *   - On Render: Dashboard → your service → Environment
 *   - Locally:   copy .env.example to .env
 *
 * See .env.example for the full list of variables.
 *
 * ⚠️ SECURITY WARNING:
 * Never commit your bot token or database URI to GitHub!
 */
