// ── Server URL (same origin when served via node server.js) ──────
const SERVER = window.location.origin;

// ── Constants ──────────────────────────────────────────────────
const PUNISHMENTS = [
    "Solve 10 aptitude problems",
    "Run 2 km",
    "Talk to a stranger",
    "Learn 1 new technical concept",
    "Do 30 pushups"
];

// ── App State ──────────────────────────────────────────────────
let goals = JSON.parse(localStorage.getItem('gp_goals')) || [];
let punishments = JSON.parse(localStorage.getItem('gp_punishments')) || [];
let theme = localStorage.getItem('gp_theme') || 'dark';

// ── DOM Elements ───────────────────────────────────────────────
const themeToggleBtn = document.getElementById('themeToggleBtn');
const goalForm = document.getElementById('goalForm');
const goalsList = document.getElementById('goalsList');
const punishmentsList = document.getElementById('punishmentsList');
const installPrompt = document.getElementById('installPrompt');
const installAppBtn = document.getElementById('installAppBtn');
const alarmAudio = document.getElementById('alarmAudio');
const goalsCount = document.getElementById('goalsCount');
const punishmentsCount = document.getElementById('punishmentsCount');

// ── Modal Elements ─────────────────────────────────────────────
const modalOverlay = document.getElementById('modalOverlay');
const modalTitle = document.getElementById('modalTitle');
const modalBody = document.getElementById('modalBody');
const modalFooter = document.getElementById('modalFooter');
const closeModalBtn = document.getElementById('closeModalBtn');

// ── Init ───────────────────────────────────────────────────────
function init() {
    applyTheme(theme);
    requestNotificationPermission();

    // Default deadline to 1 hour from now
    const now = new Date();
    now.setHours(now.getHours() + 1);
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    document.getElementById('goalDeadline').value = now.toISOString().slice(0, 16);

    renderGoals();
    renderPunishments();
    startTimers();
    addRippleToAllBtns();

    // Setup background push (non-blocking)
    setupPush();
}

// ── Theme ──────────────────────────────────────────────────────
function applyTheme(selectedTheme) {
    document.body.setAttribute('data-theme', selectedTheme);
    document.getElementById('metaThemeColor').setAttribute(
        'content',
        selectedTheme === 'dark' ? '#0d0e1a' : '#f0f2fa'
    );
    themeToggleBtn.innerHTML = selectedTheme === 'dark' ? '☀️' : '🌙';
}

themeToggleBtn.addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('gp_theme', theme);
    document.body.style.opacity = 0.85;
    setTimeout(() => {
        applyTheme(theme);
        requestAnimationFrame(() => { document.body.style.opacity = 1; });
    }, 180);
});

// ── Persist ────────────────────────────────────────────────────
function saveGoals() {
    localStorage.setItem('gp_goals', JSON.stringify(goals));
    syncGoalsToServer();
}
function savePunishments() {
    localStorage.setItem('gp_punishments', JSON.stringify(punishments));
}

// ── Push Setup ─────────────────────────────────────────────────
async function setupPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        console.log('[Push] Not supported in this browser');
        return;
    }

    try {
        // 1. Fetch the VAPID public key from server
        const res = await fetch(`${SERVER}/api/vapid-key`);
        if (!res.ok) throw new Error('Server not reachable');
        const { publicKey } = await res.json();

        // 2. Request notification permission
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
            console.log('[Push] Notification permission denied');
            return;
        }

        // 3. Subscribe to the browser push service
        const swReg = await navigator.serviceWorker.ready;
        let subscription = await swReg.pushManager.getSubscription();

        if (!subscription) {
            subscription = await swReg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(publicKey)
            });
        }

        // 4. Send subscription to our server
        await fetch(`${SERVER}/api/subscribe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(subscription)
        });

        console.log('[Push] ✅ Push subscription registered');
        syncGoalsToServer();
    } catch (err) {
        console.warn('[Push] Setup failed (is the server running?):', err.message);
    }
}

/** Convert a base64 string to Uint8Array (required by PushManager.subscribe) */
function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)));
}

/** Push the current goals list to the server so it can check deadlines */
async function syncGoalsToServer() {
    try {
        await fetch(`${SERVER}/api/goals/sync`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ goals })
        });
    } catch {
        // Server not running — silently ignore, local timers still work
    }
}

// ── Count Badges ───────────────────────────────────────────────
function updateGoalsBadge(n) {
    if (n > 0) {
        goalsCount.textContent = n;
        goalsCount.style.display = 'inline-flex';
    } else {
        goalsCount.style.display = 'none';
    }
}

function updatePunishmentsBadge(n) {
    if (n > 0) {
        punishmentsCount.textContent = n;
        punishmentsCount.style.display = 'inline-flex';
    } else {
        punishmentsCount.style.display = 'none';
    }
}

// ── Ripple ─────────────────────────────────────────────────────
function addRipple(btn) {
    btn.addEventListener('click', (e) => {
        const r = btn.getBoundingClientRect();
        const ripple = document.createElement('span');
        ripple.className = 'btn-ripple';
        ripple.style.left = (e.clientX - r.left) + 'px';
        ripple.style.top = (e.clientY - r.top) + 'px';
        btn.appendChild(ripple);
        ripple.addEventListener('animationend', () => ripple.remove());
    });
}

function addRippleToAllBtns() {
    document.querySelectorAll('.btn').forEach(addRipple);
}

// ── Add Goal ───────────────────────────────────────────────────
goalForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = document.getElementById('goalTitle').value.trim();
    const desc = document.getElementById('goalDesc').value.trim();
    const deadlineInput = document.getElementById('goalDeadline').value;
    const submitBtn = goalForm.querySelector('button[type="submit"]');

    if (title && desc && deadlineInput) {
        submitBtn.style.transform = 'scale(0.96)';
        setTimeout(() => { submitBtn.style.transform = ''; }, 160);

        goals.push({
            id: Date.now().toString(),
            title,
            desc,
            completed: false,
            createdAt: Date.now(),
            deadline: new Date(deadlineInput).getTime(),
            lastReminderAt: Date.now(),
            alarmPlayed: false,
            reflection: ''
        });

        saveGoals();
        renderGoals();

        goalForm.reset();
        const nextH = new Date();
        nextH.setHours(nextH.getHours() + 1);
        nextH.setMinutes(nextH.getMinutes() - nextH.getTimezoneOffset());
        document.getElementById('goalDeadline').value = nextH.toISOString().slice(0, 16);
    }
});

// ── Delete Goal ────────────────────────────────────────────────
function deleteGoal(id) {
    const card = document.getElementById(`goal-${id}`);
    const remove = () => {
        goals = goals.filter(g => g.id !== id);
        saveGoals();
        renderGoals();
    };
    if (card) {
        card.style.transition = 'all 0.28s ease';
        card.style.transform = 'scale(0.9) translateX(30px)';
        card.style.opacity = '0';
        setTimeout(remove, 270);
    } else {
        remove();
    }
}

// ── Render Goals ───────────────────────────────────────────────
function renderGoals() {
    const activeGoals = goals.filter(g => !g.completed && !g.punished);
    const completedGoals = goals.filter(g => g.completed);
    const renderList = [...activeGoals, ...completedGoals];
    renderList.sort((a, b) => a.deadline - b.deadline);

    updateGoalsBadge(activeGoals.length);

    if (renderList.length === 0) {
        goalsList.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">🎯</div>
                <p>No active goals yet.</p>
                <small>Set your first target above to get started!</small>
            </div>
        `;
        return;
    }

    const now = Date.now();

    goalsList.innerHTML = renderList.map((goal, index) => {
        const created = new Date(goal.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
        const deadline = new Date(goal.deadline).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
        const isOverdue = !goal.completed && now > goal.deadline;

        // Time-remaining label
        let timeLabel = '';
        if (!goal.completed && !isOverdue) {
            const diff = goal.deadline - now;
            const h = Math.floor(diff / 3600000);
            const m = Math.floor((diff % 3600000) / 60000);
            if (h > 24) {
                const d = Math.floor(h / 24);
                timeLabel = `${d}d ${h % 24}h left`;
            } else if (h > 0) {
                timeLabel = `${h}h ${m}m left`;
            } else {
                timeLabel = `${m}m left`;
            }
        }

        const badgeClass = isOverdue ? 'deadline-badge overdue' : 'deadline-badge';
        const badgeText = isOverdue ? '⚠ Overdue' : timeLabel ? `⏱ ${timeLabel}` : '';

        return `
        <div class="goal-card ${goal.completed ? 'completed' : isOverdue ? 'overdue' : ''}"
             id="goal-${goal.id}"
             style="animation-delay:${index * 0.07}s">
            <input type="checkbox" class="goal-checkbox"
                ${goal.completed ? 'checked disabled' : ''}
                onchange="handleGoalCompletion('${goal.id}')"
                aria-label="Complete goal">
            <div class="goal-content">
                <h3 style="${isOverdue && !goal.completed ? 'color:var(--red-500)' : ''}">${escHtml(goal.title)}</h3>
                <p>${escHtml(goal.desc)}</p>
                ${badgeText ? `<span class="${badgeClass}">${badgeText}</span>` : ''}
                <div class="goal-meta">
                    <span>📅 Started: ${created}</span>
                    <span style="${isOverdue ? 'color:var(--red-500);font-weight:600;' : ''}">🔔 Deadline: ${deadline}</span>
                </div>
                ${goal.reflection ? `<div class="reflection-block">💭 ${escHtml(goal.reflection)}</div>` : ''}
            </div>
            <button class="delete-btn" onclick="deleteGoal('${goal.id}')" title="Delete goal" aria-label="Delete goal">
                <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="3 6 5 6 21 6"/>
                    <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>
                    <path d="M10 11v6M14 11v6"/>
                    <path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/>
                </svg>
            </button>
        </div>`;
    }).join('');
}

// ── HTML escape ────────────────────────────────────────────────
function escHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ── Complete Goal ──────────────────────────────────────────────
window.handleGoalCompletion = function (id) {
    const goal = goals.find(g => g.id === id);
    if (!goal || goal.completed) return;

    alarmAudio.pause();
    alarmAudio.currentTime = 0;

    const card = document.getElementById(`goal-${id}`);
    if (card) card.classList.add('completed');

    setTimeout(() => {
        openModal('Goal Complete! 🎉', `
            <p style="font-size:1.05rem;margin-bottom:1.25rem;line-height:1.6;">
                Amazing work! Take a moment to reflect on what you just accomplished.
            </p>
            <div class="input-group">
                <label for="reflectionInput">Your Reflection</label>
                <textarea id="reflectionInput" rows="4"
                    placeholder="What did you learn? How does it feel to win?"></textarea>
            </div>
        `, `
            <button class="btn primary-btn" id="saveReflectionBtn">
                Save &amp; Celebrate 🎊
            </button>
        `);

        addRipple(document.getElementById('saveReflectionBtn'));

        document.getElementById('saveReflectionBtn').onclick = () => {
            goal.completed = true;
            goal.reflection = document.getElementById('reflectionInput').value.trim() || 'No reflection written.';
            saveGoals();
            renderGoals();
            closeModal();
        };
    }, 350);
};

// ── Render Punishments ─────────────────────────────────────────
function renderPunishments() {
    const section = document.querySelector('.punishments-section');
    updatePunishmentsBadge(punishments.length);

    if (punishments.length === 0) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'block';

    punishmentsList.innerHTML = punishments.map((p, index) => `
        <div class="goal-card punishment-card" id="punishment-${p.id}" style="animation-delay:${index * 0.1}s">
            <div style="display:flex;align-items:center;justify-content:center;width:40px;height:40px;
                        border-radius:10px;background:linear-gradient(135deg,#ef4444,#dc2626);
                        flex-shrink:0;box-shadow:0 4px 12px rgba(239,68,68,0.35)">
                <svg width="20" height="20" fill="white" viewBox="0 0 20 20">
                    <path fill-rule="evenodd" d="M12.395 2.553a1 1 0 00-1.45-.385c-.345.23-.614.558-.822.88-.214.33-.403.713-.57 1.116-.334.804-.614 1.768-.84 2.734a31.365 31.365 0 00-.613 3.58 2.64 2.64 0 01-.945-1.067c-.328-.68-.398-1.534-.398-2.654A1 1 0 005.05 6.05 6.981 6.981 0 003 11a7 7 0 1011.95-4.95c-.592-.591-.98-.985-1.348-1.467-.363-.476-.724-1.063-1.207-2.03zM12.12 15.12A3 3 0 017 13s.879.5 2.5.5c0-1 .5-4 1.25-4.5.5 1 .786 1.293 1.371 1.879A2.99 2.99 0 0113 13a2.99 2.99 0 01-.879 2.121z" clip-rule="evenodd"/>
                </svg>
            </div>
            <div class="goal-content">
                <h3 style="color:var(--red-500)">Failed: ${escHtml(p.goalTitle)}</h3>
                <p style="font-size:0.85rem;color:var(--text-muted)">Assigned on ${p.date}</p>
                <div style="margin-top:10px;padding:12px 14px;background:rgba(239,68,68,0.08);
                            border-radius:10px;border:1px solid rgba(239,68,68,0.18)">
                    <div style="font-size:0.72rem;text-transform:uppercase;font-weight:700;
                                letter-spacing:1px;color:var(--red-500);margin-bottom:5px">
                        Your Punishment
                    </div>
                    <p style="font-weight:700;font-size:1rem;color:var(--text)">${escHtml(p.task)}</p>
                </div>
            </div>
            <button class="btn resolve-btn" onclick="resolvePunishment('${p.id}')">Done ✓</button>
        </div>
    `).join('');

    document.querySelectorAll('.resolve-btn').forEach(addRipple);
}

window.resolvePunishment = function (id) {
    const card = document.getElementById(`punishment-${id}`);
    const remove = () => {
        punishments = punishments.filter(p => p.id !== id);
        savePunishments();
        renderPunishments();
    };
    if (card) {
        card.style.transition = 'all 0.28s ease';
        card.style.transform = 'scale(0.92) translateX(30px)';
        card.style.opacity = '0';
        setTimeout(remove, 270);
    } else {
        remove();
    }
};

// ── Modal ──────────────────────────────────────────────────────
function openModal(title, bodyHtml, footerHtml) {
    modalTitle.innerText = title;
    modalBody.innerHTML = bodyHtml;
    modalFooter.innerHTML = footerHtml;
    modalOverlay.classList.remove('hidden');

    const box = modalOverlay.querySelector('.modal');
    box.style.animation = 'none';
    box.offsetHeight; // reflow
    box.style.animation = 'popIn 0.4s cubic-bezier(0.34,1.56,0.64,1) forwards';
}

function closeModal() {
    modalOverlay.classList.add('hidden');
    alarmAudio.pause();
    alarmAudio.currentTime = 0;
}

closeModalBtn.addEventListener('click', closeModal);
modalOverlay.addEventListener('click', (e) => { if (e.target === modalOverlay) closeModal(); });

// ── Notifications ──────────────────────────────────────────────
function requestNotificationPermission() {
    if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission();
    }
}

function notify(title, options) {
    if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { icon: 'icon.svg', ...options });
    }
}

// ── Timers ─────────────────────────────────────────────────────
function startTimers() {
    setInterval(() => {
        const now = Date.now();
        let updated = false;

        goals.forEach(goal => {
            if (!goal.completed && !goal.punished) {
                const hoursSinceCreated = (now - goal.createdAt) / 3600000;
                const hoursSinceReminder = (now - goal.lastReminderAt) / 3600000;

                if (hoursSinceCreated <= 24 && hoursSinceReminder >= 2) {
                    notify('Goal Check-in! 🎯', {
                        body: `Reminder: "${goal.title}" is still pending. Keep going!`,
                        requireInteraction: true
                    });
                    goal.lastReminderAt = now;
                    updated = true;
                }

                if (now >= goal.deadline && !goal.alarmPlayed) {
                    try { alarmAudio.play().catch(() => { }); } catch { }

                    notify('🚨 DEADLINE REACHED', {
                        body: `You failed to complete "${goal.title}". Punishment incoming!`,
                        requireInteraction: true
                    });

                    goal.alarmPlayed = true;
                    punishments.push({
                        id: Date.now().toString() + Math.random().toString(36).slice(2),
                        goalTitle: goal.title,
                        date: new Date().toLocaleDateString(),
                        task: PUNISHMENTS[Math.floor(Math.random() * PUNISHMENTS.length)]
                    });
                    goal.punished = true;
                    updated = true;
                }
            }
        });

        if (updated) {
            saveGoals();
            savePunishments();
            renderGoals();
            renderPunishments();
        }
    }, 60_000);
}

// ── Service Worker ─────────────────────────────────────────────
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/service-worker.js')
            .then(reg => console.log('[SW] Registered', reg.scope))
            .catch(err => console.warn('[SW] Registration failed', err));
    });
}

// ── PWA Install ────────────────────────────────────────────────
let deferredPrompt;

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installPrompt.classList.remove('hidden');
});

installAppBtn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') installPrompt.classList.add('hidden');
    deferredPrompt = null;
});

window.addEventListener('appinstalled', () => {
    installPrompt.classList.add('hidden');
    deferredPrompt = null;
});

// ── Request notification on first interaction ──────────────────
document.addEventListener('click', () => {
    if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission();
    }
}, { once: true });

// ── Boot ───────────────────────────────────────────────────────
init();
