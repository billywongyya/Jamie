const mongooseConnectionManager = require('mongoose');
const systemConfiguration = require('../config');
const alerts = require('../utils/alerts');
require('dotenv').config({ quiet: true });

const RETRY_INTERVAL_MS = 15000;
let listenersBound = false;
let retryTimer = null;

function bindConnectionListenersOnce() {
    if (listenersBound) return;
    listenersBound = true;

    mongooseConnectionManager.connection.on('error', (errorInstance) => {
        console.error('❌ MongoDB connection error:', errorInstance && errorInstance.message ? errorInstance.message : errorInstance);
    });

    mongooseConnectionManager.connection.on('disconnected', () => {
        console.log('📦 MongoDB disconnected');
    });
}

async function attemptConnect() {
    const uri = systemConfiguration.mongodb.uri || process.env.MONGODB_URI;
    const opts = { serverMonitoringMode: 'poll' };
    if (!/serverSelectionTimeoutMS=/i.test(uri)) opts.serverSelectionTimeoutMS = 10000;
    if (!/connectTimeoutMS=/i.test(uri)) opts.connectTimeoutMS = 8000;
    if (!/socketTimeoutMS=/i.test(uri)) opts.socketTimeoutMS = 15000;
    if (!/heartbeatFrequencyMS=/i.test(uri)) opts.heartbeatFrequencyMS = 5000;

    const instance = await mongooseConnectionManager.connect(uri, opts);
    const host = instance.connection.host;
    console.log(`📦 MongoDB Connected: ${host}`);
    alerts.attachNativeMongoClient();
    alerts.up('mongodb', 'MongoDB 資料庫');
    return instance;
}

function scheduleReconnect() {
    if (retryTimer) return;
    retryTimer = setTimeout(async () => {
        retryTimer = null;
        if (mongooseConnectionManager.connection.readyState === 1) return;
        try {
            await attemptConnect();
            console.log('✅ MongoDB connected successfully after retry');
        } catch (err) {
            const msg = err && err.message ? err.message : String(err);
            console.error(`❌ MongoDB retry failed (${msg}), retrying in ${RETRY_INTERVAL_MS / 1000}s...`);
            alerts.down('mongodb', 'MongoDB 資料庫', `錯誤：${msg.slice(0, 200)}`);
            scheduleReconnect();
        }
    }, RETRY_INTERVAL_MS);
    if (typeof retryTimer.unref === 'function') retryTimer.unref();
}

const establishDatabaseConnection = async () => {
    bindConnectionListenersOnce();
    try {
        return await attemptConnect();
    } catch (connectionError) {
        const msg = connectionError && connectionError.message ? connectionError.message : String(connectionError);
        console.error(`❌ MongoDB connection failed: ${msg} — bot will keep running and retry every ${RETRY_INTERVAL_MS / 1000}s`);
        alerts.down('mongodb', 'MongoDB 資料庫', `錯誤：${msg.slice(0, 200)}`);
        scheduleReconnect();
        return null;
    }
};

module.exports = establishDatabaseConnection;
