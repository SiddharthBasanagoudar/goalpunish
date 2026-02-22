/**
 * GoalPunish — Background Push Notification Server
 *
 * Serves the PWA statically and fires Web Push notifications
 * at goal deadlines — even when the browser is closed.
 *
 * Local:   node server.js
 * Hosted:  Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY env vars on Railway.
 */

const express = require('express');
const cors = require('cors');
const webpush = require('web-push');
const path = require('path');
const fs = require('fs');

// ── Config ─────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, '.push-data.json');

// ── Express ────────────────────────────────────────────────────
const app = express();
app.use(cors());
app.use(express.json());

// Serve all static PWA files
app.use(express.static(__dirname, {
    setHeaders(res, filePath) {
        if (filePath.endsWith('service-worker.js')) {
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('Service-Worker-Allowed', '/');
        }
    }
}));

// ── VAPID Keys ─────────────────────────────────────────────────
// On Railway: set VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY as environment variables.
// Locally:    keys are auto-generated on first run and saved to .push-data.json.
let vapidPublicKey, vapidPrivateKey;

if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
    vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;
    console.log('✅ VAPID keys loaded from environment variables');
} else {
    let stored = {};
    if (fs.existsSync(DATA_FILE)) {
        try { stored = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { }
    }
    if (!stored.vapidKeys) {
        stored.vapidKeys = webpush.generateVAPIDKeys();
        fs.writeFileSync(DATA_FILE, JSON.stringify(stored, null, 2));
        console.log('✅ Generated new VAPID keys (saved to .push-data.json)');
    } else {
        console.log('✅ Loaded VAPID keys from .push-data.json');
    }
    vapidPublicKey = stored.vapidKeys.publicKey;
    vapidPrivateKey = stored.vapidKeys.privateKey;
}

webpush.setVapidDetails('mailto:goalpunish@localhost', vapidPublicKey, vapidPrivateKey);

// ── In-memory state ────────────────────────────────────────────
// Subscriptions re-register automatically each time the user opens the app.
const subscriptions = [];
let syncedGoals = [];

// ── Routes ─────────────────────────────────────────────────────

/** Public VAPID key for the client PushManager */
app.get('/api/vapid-key', (_req, res) => {
    res.json({ publicKey: vapidPublicKey });
});

/** Save / refresh a push subscription */
app.post('/api/subscribe', (req, res) => {
    const sub = req.body;
    if (!sub || !sub.endpoint) return res.status(400).json({ error: 'Invalid subscription' });

    const exists = subscriptions.some(s => s.endpoint === sub.endpoint);
    if (!exists) {
        subscriptions.push(sub);
        console.log(`📲 New subscription registered (total: ${subscriptions.length})`);
    }
    res.json({ ok: true });
});

/** Receive the latest goals list from the client */
app.post('/api/goals/sync', (req, res) => {
    const { goals } = req.body;
    if (!Array.isArray(goals)) return res.status(400).json({ error: 'goals must be an array' });
    syncedGoals = goals;
    res.json({ ok: true, count: goals.length });
});

// ── Push Helper ────────────────────────────────────────────────
async function sendPush(payload) {
    const dead = [];
    for (const sub of subscriptions) {
        try {
            await webpush.sendNotification(sub, JSON.stringify(payload));
        } catch (err) {
            if (err.statusCode === 410 || err.statusCode === 404) {
                dead.push(sub.endpoint);
                console.log('🗑  Removed stale subscription');
            } else {
                console.warn('Push error:', err.statusCode, err.body);
            }
        }
    }
    if (dead.length) {
        const before = subscriptions.length;
        dead.forEach(ep => {
            const idx = subscriptions.findIndex(s => s.endpoint === ep);
            if (idx !== -1) subscriptions.splice(idx, 1);
        });
        console.log(`Cleaned ${before - subscriptions.length} stale subscriptions`);
    }
}

// ── Deadline Checker ───────────────────────────────────────────
const sentDeadlines = new Set();
const sentReminders = {};                  // goalId → last reminder timestamp

function checkDeadlines() {
    if (!subscriptions.length || !syncedGoals.length) return;

    const now = Date.now();

    for (const goal of syncedGoals) {
        if (goal.completed || goal.punished) continue;

        const id = goal.id;

        // 1. Deadline notification (once)
        if (now >= goal.deadline && !sentDeadlines.has(id)) {
            sentDeadlines.add(id);
            console.log(`🚨 Deadline: "${goal.title}"`);
            sendPush({
                type: 'deadline',
                title: '🚨 DEADLINE REACHED!',
                body: `You failed to complete "${goal.title}". A punishment has been assigned!`,
                url: '/'
            });
        }

        // 2. Hourly reminder (every 2h, within first 24h)
        const hoursSinceCreated = (now - goal.createdAt) / 3_600_000;
        const hoursSinceReminder = (now - (sentReminders[id] || goal.createdAt)) / 3_600_000;

        if (hoursSinceCreated <= 24 && hoursSinceReminder >= 2) {
            sentReminders[id] = now;
            console.log(`⏰ Reminder: "${goal.title}"`);
            sendPush({
                type: 'reminder',
                title: '🎯 Goal Check-in!',
                body: `"${goal.title}" is still pending. Stay on track!`,
                url: '/'
            });
        }
    }
}

setInterval(checkDeadlines, 30_000);
checkDeadlines();

// ── Start ──────────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('╔══════════════════════════════════════════╗');
    console.log(`║  GoalPunish server running on :${PORT}      ║`);
    console.log('╠══════════════════════════════════════════╣');
    console.log(`║  Local:   http://localhost:${PORT}           ║`);

    try {
        const nets = require('os').networkInterfaces();
        for (const iface of Object.values(nets)) {
            for (const net of iface) {
                if (net.family === 'IPv4' && !net.internal) {
                    console.log(`║  Mobile:  http://${net.address.padEnd(15)}:${PORT}  ║`);
                }
            }
        }
    } catch { }

    console.log('╚══════════════════════════════════════════╝');
    console.log('');
});
