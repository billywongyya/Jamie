const CentralEmbedHandler = require('./centralEmbed');
const config = require('../config');

// Shared across all PlayerHandler instances (commands instantiate new PlayerHandler(client)).
// guildId -> NodeJS.Timeout
const idleTimers = new Map();

class PlayerHandler {
    constructor(client) {
        this.client = client;
        this.centralEmbed = new CentralEmbedHandler(client);
    }

    clearIdleTimer(guildId) {
        const existing = idleTimers.get(guildId);
        if (existing) {
            clearTimeout(existing);
            idleTimers.delete(guildId);
        }
    }

    scheduleIdleDisconnect(guildId) {
        this.clearIdleTimer(guildId);
        const minutes = Number(config.bot.idleDisconnectMinutes ?? 10);
        const delayMs = Math.max(0, Math.round(minutes * 60 * 1000));

        if (delayMs === 0) {
            const player = this.client.riffy.players.get(guildId);
            if (player && !player.playing && !player.paused && player.queue.size === 0) {
                player.destroy();
            }
            return;
        }

        console.log(`⏳ [Idle] Guild ${guildId}: queue finished, leaving voice channel in ${minutes} min if no new song is queued`);
        const timer = setTimeout(() => {
            idleTimers.delete(guildId);
            try {
                const player = this.client.riffy.players.get(guildId);
                if (!player) return;
                if (player.playing || player.paused || player.queue.size > 0) return;
                console.log(`👋 [Idle] Auto-leaving voice channel in guild ${guildId} after ${minutes} min of inactivity`);
                player.destroy();
            } catch (err) {
                console.error('Idle disconnect error:', err.message);
            }
        }, delayMs);
        if (typeof timer.unref === 'function') timer.unref();
        idleTimers.set(guildId, timer);
    }

    async createPlayer(guildId, voiceChannelId, textChannelId, options = {}) {
        try {
            let player = this.client.riffy.players.get(guildId);

            if (player) {
                if (textChannelId) {
                    player.setTextChannel(textChannelId);
                }
                if (player.voiceChannel !== voiceChannelId) {
                    await player.setVoiceChannel(voiceChannelId);
                }
                if (!player.playing && !player.paused && player.queue.size === 0 && !idleTimers.has(guildId)) {
                    this.scheduleIdleDisconnect(guildId);
                }
                return player;
            }

            player = this.client.riffy.createConnection({
                guildId: guildId,
                voiceChannel: voiceChannelId,
                textChannel: textChannelId,
                deaf: true,
                ...options
            });

            // Start idle timer on join in case no song gets queued (playSong / trackStart cancels it).
            this.scheduleIdleDisconnect(guildId);

            return player;
        } catch (error) {
            console.error('Player creation error:', error.message);
            return null;
        }
    }

    async playSong(player, query, requester) {
        try {
            if (!player) return { type: 'error', message: 'Player not available' };

            const resolve = await this.client.riffy.resolve({
                query: query,
                requester: requester
            });

            const { loadType, tracks, playlistInfo } = resolve;

            if (loadType === 'playlist') {
                this.clearIdleTimer(player.guildId);
                for (const track of tracks) {
                    if (track && track.info) {
                        track.info.requester = requester;
                        player.queue.add(track);
                    }
                }

                if (!player.playing && !player.paused) {
                    await player.play();
                }

                return {
                    type: 'playlist',
                    tracks: tracks.length,
                    name: playlistInfo?.name || 'Unknown Playlist'
                };

            } else if (loadType === 'search' || loadType === 'track') {
                const track = tracks[0];
                if (!track || !track.info) {
                    return { type: 'error', message: 'No results found' };
                }

                this.clearIdleTimer(player.guildId);
                track.info.requester = requester;
                player.queue.add(track);

                if (!player.playing && !player.paused) {
                    await player.play();
                }

                return {
                    type: 'track',
                    track: track
                };

            } else {
                return { type: 'error', message: 'No results found' };
            }

        } catch (error) {
            console.error('Play song error:', error.message);
            return { type: 'error', message: 'Failed to play song' };
        }
    }

    getPlayerInfo(guildId) {
        try {
            const player = this.client.riffy.players.get(guildId);

            if (!player || !player.current || !player.current.info) {
                return null;
            }

            return {
                title: player.current.info.title || 'Unknown Title',
                author: player.current.info.author || 'Unknown Artist',
                duration: player.current.info.length || 0,
                thumbnail: player.current.info.thumbnail || null,
                requester: player.current.info.requester || null,
                playing: player.playing || false,
                paused: player.paused || false,
                position: player.position || 0,
                volume: player.volume || 50,
                loop: player.loop || 'none',
                queueLength: player.queue.size || 0
            };
        } catch (error) {
            console.error('Get player info error:', error.message);
            return null;
        }
    }

    initializeEvents() {
        this.client.riffy.on('trackStart', async (player, track) => {
            try {
                this.clearIdleTimer(player.guildId);
                const trackTitle = track?.info?.title || 'Unknown Track';
                console.log(`🎵 Started playing: ${trackTitle} in ${player.guildId}`);

                if (this.client.statusManager) {
                    await this.client.statusManager.onTrackStart(player.guildId);
                }

                if (track && track.info) {
                    await this.centralEmbed.updateCentralEmbed(player.guildId, {
                        title: track.info.title || 'Unknown Title',
                        author: track.info.author || 'Unknown Artist',
                        duration: track.info.length || 0,
                        thumbnail: track.info.thumbnail || null,
                        requester: track.info.requester || null,
                        paused: player.paused || false,
                        volume: player.volume || 50,
                        loop: player.loop || 'none',
                        queueLength: player.queue.size || 0
                    });
                }
            } catch (error) {
                console.error('Track start error:', error.message);
            }
        });

        this.client.riffy.on('trackEnd', async (player, track) => {
            try {
                const trackTitle = track?.info?.title || 'Unknown Track';
                console.log(`🎵 Finished playing: ${trackTitle} in ${player.guildId}`);

                if (this.client.statusManager) {
                    await this.client.statusManager.onTrackEnd(player.guildId);
                }
            } catch (error) {
                console.error('Track end error (handled):', error.message);
            }
        });

        this.client.riffy.on('queueEnd', async (player) => {
            try {
                console.log(`🎵 Queue ended in ${player.guildId}`);

                // Clear finished track synchronously before awaits so /queue and /nowplaying reflect idle state,
                // and a new song queued while awaits are in flight won't get overwritten later.
                if (!player.playing && player.queue.size === 0) {
                    player.current = null;
                    player.position = 0;
                }

                const mongoReady = require('mongoose').connection.readyState === 1;
                if (mongoReady) {
                    await this.centralEmbed.updateCentralEmbed(player.guildId, null);
                    const serverConfig = await require('../models/Server').findById(player.guildId).catch(() => null);
                    if (serverConfig?.settings?.autoplay) {
                        player.isAutoplay = true;
                    }
                }

                if (player.isAutoplay) {
                    await player.autoplay(player);
                    if (player.playing || player.queue.size > 0) {
                        return;
                    }
                }

                // If someone queued a new song while async work above was running, don't reset status or start idle timer.
                if (player.playing || player.paused || player.queue.size > 0) {
                    return;
                }

                if (this.client.statusManager) {
                    await this.client.statusManager.onPlayerDisconnect(player.guildId);
                }

                if (!player.playing && !player.paused && player.queue.size === 0) {
                    this.scheduleIdleDisconnect(player.guildId);
                }
            } catch (error) {
                console.error('Queue end error:', error.message);
                if (!player.playing && !player.paused && player.queue.size === 0) {
                    this.scheduleIdleDisconnect(player.guildId);
                }
            }
        });

        this.client.riffy.on('playerCreate', async (player) => {
            try {
                console.log(`🎵 Player created for guild ${player.guildId}`);
            } catch (error) {
                console.error('Player create error:', error.message);
            }
        });

        this.client.riffy.on('playerDisconnect', async (player) => {
            try {
                this.clearIdleTimer(player.guildId);
                console.log(`🎵 Player destroyed for guild ${player.guildId}`);

                if (this.client.statusManager) {
                    await this.client.statusManager.onPlayerDisconnect(player.guildId);
                }

                await this.centralEmbed.updateCentralEmbed(player.guildId, null);
            } catch (error) {
                console.error('Player disconnect error:', error.message);
            }
        });

        this.client.riffy.on('nodeError', (node, error) => {
            if (error?.message?.includes('unknown event') || !node?.name) return;
            console.error('🔴 Riffy Node Error:', error.message);
        });

        this.client.riffy.on('nodeDisconnect', (node) => {
            console.log('🟡 Riffy Node Disconnected:', node.name);
        });
    }
}

module.exports = PlayerHandler;
