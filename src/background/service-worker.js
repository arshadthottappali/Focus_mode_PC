import { DEFAULT_SETTINGS, DEFAULT_RUNTIME } from '../shared/defaults.js';
import {
  extractDomainFromUrl,
  normalizeDomain,
  getDateKey,
  getFocusState,
  evaluateUrlPolicy,
  validateStrictSettingsChange,
  pickCalmPicture,
  generateChallengeString,
  verifyPin,
  mergeSettings,
  resolveOverlayTheme
} from '../shared/engine.js';
import {
  HALF,
  accrueSky,
  addDays,
  computeTonight,
  dateKeyFromMs,
  duration,
  ensureEvening,
  ensureSkyRuntime,
  minutesToTimeStr,
  slotsFor,
  starsFrom,
  starsWord,
  windowsFor
} from '../shared/sky-core.js';

const ALARM_TICK = 'focus-mode-tick';
const ALARM_BREAK_END = 'focus-mode-break-end';
const ALARM_DETOX_END = 'focus-mode-detox-end';
const SESSION_TRACKING_KEY = 'activeTracking';

let trackingCache = {
  domain: '',
  tabId: null,
  startedAt: 0
};

async function getTracking() {
  try {
    if (chrome.storage?.session) {
      const data = await chrome.storage.session.get(SESSION_TRACKING_KEY);
      if (data && data[SESSION_TRACKING_KEY]) {
        trackingCache = data[SESSION_TRACKING_KEY];
      }
    }
  } catch {
    // fallback to in-memory cache
  }
  return trackingCache;
}

async function setTracking(next) {
  trackingCache = next;
  try {
    if (chrome.storage?.session) {
      await chrome.storage.session.set({ [SESSION_TRACKING_KEY]: next });
    }
  } catch {
    // ignore
  }
}

let sessionMem = {};

async function getSessionItem(key) {
  try {
    if (chrome.storage?.session) {
      const data = await chrome.storage.session.get(key);
      if (data && key in data) return data[key];
    }
  } catch {
    // fallback
  }
  return sessionMem[key] || null;
}

async function setSessionItem(key, val) {
  sessionMem[key] = val;
  try {
    if (chrome.storage?.session) {
      if (val === null) await chrome.storage.session.remove(key);
      else await chrome.storage.session.set({ [key]: val });
    }
  } catch {
    // fallback
  }
}

/**
 * Only allow privileged extension messages from our own popup/options/welcome pages (never from web content scripts).
 */
function isExtensionPageSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  const extOrigin = chrome.runtime.getURL('');
  return typeof sender.url === 'string' && sender.url.startsWith(extOrigin);
}

/**
 * Server-side verification of Strict Mode early-exit proof.
 */
async function verifyUnlockProof(proof, settings) {
  const sm = settings.strictMode || {};
  if (sm.unlockMethod === 'none') {
    return { ok: false, error: 'Shutters are set to Unbreakable until your hours end.' };
  }
  if (!proof || typeof proof !== 'object') {
    return { ok: false, error: 'Unlock verification required.' };
  }
  if (sm.unlockMethod === 'pin') {
    if (proof.type !== 'pin' || !sm.pinHash) {
      return { ok: false, error: 'Strict Mode PIN is required.' };
    }
    const { pinGuard } = await chrome.storage.local.get('pinGuard');
    const guard = pinGuard || { fails: 0, lockedUntil: 0 };
    if (guard.lockedUntil > Date.now()) {
      const mins = Math.ceil((guard.lockedUntil - Date.now()) / 60000);
      return { ok: false, error: `Too many PIN attempts. Try again in ${mins} min.` };
    }
    const valid = await verifyPin(proof.pin || '', sm.pinHash);
    if (valid) {
      await chrome.storage.local.set({ pinGuard: { fails: 0, lockedUntil: 0 } });
      return { ok: true };
    }
    const fails = (guard.fails || 0) + 1;
    await chrome.storage.local.set({
      pinGuard:
        fails >= 5
          ? { fails: 0, lockedUntil: Date.now() + 5 * 60000 }
          : { fails, lockedUntil: 0 }
    });
    return { ok: false, error: 'Incorrect Strict Mode PIN.' };
  }
  if (sm.unlockMethod === 'challenge') {
    const pendingChallenge = await getSessionItem('pendingChallenge');
    if (!pendingChallenge || proof.type !== 'challenge') {
      return { ok: false, error: 'No active unlock challenge. Please request a new one.' };
    }
    const cooldownMs = Math.max(5, Number(sm.challengeCooldownSec) || 20) * 1000;
    const elapsed = Date.now() - pendingChallenge.issuedAt;
    if (elapsed < cooldownMs) {
      return { ok: false, error: 'Cooldown has not finished yet.' };
    }
    if (proof.code !== pendingChallenge.code) {
      return { ok: false, error: 'Challenge code does not match.' };
    }
    await setSessionItem('pendingChallenge', null);
    return { ok: true };
  }
  return { ok: false, error: 'Unsupported unlock method.' };
}

async function loadState() {
  const data = await chrome.storage.local.get(['settings', 'runtime']);
  const settings = mergeSettings(data.settings);
  const runtime = { ...structuredClone(DEFAULT_RUNTIME), ...(data.runtime || {}) };
  runtime.sky = ensureSkyRuntime(runtime, Date.now(), false);
  return { settings, runtime };
}

async function saveRuntime(runtime) {
  const keys = Object.keys(runtime.usageByDate || {}).sort();
  if (keys.length > 365) {
    for (const k of keys.slice(0, keys.length - 365)) {
      delete runtime.usageByDate[k];
    }
  }
  const evKeys = Object.keys(runtime.sky?.evenings || {}).sort();
  if (evKeys.length > 400) {
    for (const k of evKeys.slice(0, evKeys.length - 400)) {
      delete runtime.sky.evenings[k];
    }
  }
  await chrome.storage.local.set({ runtime });
}

/**
 * Draw the live 4-point star toolbar icon via OffscreenCanvas so the toolbar star
 * fills upward as each 30-minute star forms.
 */
function drawLiveStarIconData(size, progress, held, off) {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const s = size / 64;
  const p = Math.min(1, Math.max(0, Number(progress) || 0));

  ctx.save();
  ctx.scale(s, s);
  if (off) ctx.globalAlpha = 0.55;
  else if (held) ctx.globalAlpha = 0.65;

  // Rounded deep ink tile (#241A14)
  const r = 15;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(64, 0, 64, 64, r);
  ctx.arcTo(64, 64, 0, 64, r);
  ctx.arcTo(0, 64, 0, 0, r);
  ctx.arcTo(0, 0, 64, 0, r);
  ctx.closePath();
  ctx.fillStyle = '#241A14';
  ctx.fill();

  // Warm radial glow
  if (!off) {
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 27);
    const glowAlpha = (0.25 + p * 0.6) * (held ? 0.65 : 1);
    grad.addColorStop(0, `rgba(255, 200, 110, ${glowAlpha.toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255, 200, 110, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(32, 32, 27, 0, Math.PI * 2);
    ctx.fill();
  }

  const traceStar = () => {
    ctx.beginPath();
    ctx.moveTo(32, 7);
    ctx.quadraticCurveTo(36, 28, 57, 32);
    ctx.quadraticCurveTo(36, 36, 32, 57);
    ctx.quadraticCurveTo(28, 36, 7, 32);
    ctx.quadraticCurveTo(28, 28, 32, 7);
    ctx.closePath();
  };

  traceStar();
  ctx.strokeStyle = off ? 'rgba(220, 212, 202, 0.45)' : 'rgba(255, 243, 218, 0.48)';
  ctx.lineWidth = Math.max(2.2, 1.4 / s);
  ctx.stroke();

  if (p > 0.01) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 64 - 64 * p, 64, 64 * p);
    ctx.clip();
    traceStar();
    ctx.fillStyle = off ? '#D8CFC3' : '#FFF3DA';
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
  return ctx.getImageData(0, 0, size, size);
}

async function updateBadge(settings, runtime) {
  const nowMs = Date.now() + (Number(runtime?.sky?.clockOffset) || 0);
  const state = getFocusState(settings, runtime, new Date(nowMs));
  const isSky = settings.uiTheme === 'sky';

  try {
    await chrome.action.setPopup({
      popup: isSky ? 'src/popup/popup-sky.html' : 'src/popup/popup.html'
    });
  } catch {
    // ignore
  }

  if (!isSky) {
    let text = '';
    let color = '#4a6b5d';
    if (state.activeBreak) {
      text = 'BRK';
      color = '#b58938';
    } else if (state.isBlocking) {
      text = state.primaryReason?.source === 'detox' ? 'DTX' : 'ON';
      color = '#2f6853';
    } else if (!settings.masterEnabled) {
      text = 'OFF';
      color = '#8a9490';
    } else if (state.exceededUsageDomains.length > 0) {
      text = 'LIM';
      color = '#a3483e';
    }

    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({ color });

    const title = !settings.masterEnabled
      ? 'Focus Mode · Off'
      : state.isBlocking
        ? 'Focus Mode · Active'
        : 'Focus Mode';
    await chrome.action.setTitle({ title });

    try {
      await chrome.action.setIcon({
        path: {
          16: chrome.runtime.getURL('assets/icons/classic-16.png'),
          48: chrome.runtime.getURL('assets/icons/classic-48.png'),
          128: chrome.runtime.getURL('assets/icons/classic-128.png')
        }
      });
    } catch {
      // ignore
    }
    return;
  }

  const t = computeTonight(settings, runtime, Date.now());
  const onboarded = Boolean(runtime?.sky?.onboarded);

  let text = '';
  let color = '#F2A93B';

  if (!settings.masterEnabled) {
    text = 'OFF';
    color = '#8a7b6e';
  } else if (state.activeBreak) {
    text = 'OUT';
    color = '#E3B48E';
  } else if (onboarded && t.stars > 0) {
    text = String(t.stars);
    color = '#F2A93B';
  } else if (state.exceededUsageDomains.length > 0) {
    text = 'LIM';
    color = '#C77656';
  }

  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });

  const title = !settings.masterEnabled
    ? 'Focus Mode · Off'
    : onboarded && t.stars > 0
      ? `Focus Mode · ${t.stars} ${starsWord(t.stars)} (${duration(t.keptShown)} kept)`
      : state.isBlocking
        ? 'Focus Mode · Your hours are on'
        : 'Focus Mode';
  await chrome.action.setTitle({ title });

  try {
    const held = t.phase === 'paused' || t.phase === 'break';
    const fillProg = !settings.masterEnabled
      ? 0
      : t.stars >= t.slots && t.slots > 0
        ? 1
        : t.phase === 'active' || held
          ? Math.max(0.08, t.progress / HALF)
          : t.stars > 0
            ? 1
            : 0.25;
    const img16 = drawLiveStarIconData(16, fillProg, held, !settings.masterEnabled);
    const img32 = drawLiveStarIconData(32, fillProg, held, !settings.masterEnabled);
    if (img16 && img32) {
      await chrome.action.setIcon({ imageData: { 16: img16, 32: img32 } });
    }
  } catch {
    // Fallback to static manifest icons if OffscreenCanvas is unavailable
  }
}

async function flushUsage(nowMs = Date.now()) {
  const tracking = await getTracking();
  if (!tracking.domain || !tracking.startedAt) return;
  const elapsedSec = Math.floor((nowMs - tracking.startedAt) / 1000);
  await setTracking({ ...tracking, startedAt: nowMs });

  if (elapsedSec <= 0 || elapsedSec > 3600) return;

  const { settings, runtime } = await loadState();
  const adjNow = nowMs + (Number(runtime.sky?.clockOffset) || 0);
  const state = getFocusState(settings, runtime, new Date(adjNow));

  const policy = evaluateUrlPolicy(`https://${tracking.domain}/`, settings, runtime, new Date(adjNow));
  if (policy.action === 'block-full') return;

  const dateKey = getDateKey(new Date(adjNow));
  if (!runtime.usageByDate) runtime.usageByDate = {};
  if (!runtime.usageByDate[dateKey]) runtime.usageByDate[dateKey] = {};
  const entry = runtime.usageByDate[dateKey][tracking.domain] || { seconds: 0, opens: 0, warned: false };
  entry.seconds += elapsedSec;
  runtime.usageByDate[dateKey][tracking.domain] = entry;

  if (settings.masterEnabled && !state.activeBreak) {
    for (const rule of settings.usageRules || []) {
      if (!rule.enabled || !rule.domain) continue;
      const ruleDom = normalizeDomain(rule.domain);
      if (tracking.domain === ruleDom || tracking.domain.endsWith('.' + ruleDom)) {
        if (rule.maxMinutesPerDay > 0) {
          const limitSec = rule.maxMinutesPerDay * 60;
          const pct = (entry.seconds / limitSec) * 100;
          if (!entry.warned && rule.warnAtPercent > 0 && pct >= rule.warnAtPercent && pct < 100) {
            entry.warned = true;
            const remainMin = Math.max(1, Math.ceil((limitSec - entry.seconds) / 60));
            chrome.notifications.create({
              type: 'basic',
              iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
              title: 'Focus Mode — Daily Budget Notice',
              message: `About ${remainMin} min remaining on ${ruleDom} today.`
            });
          } else if (entry.seconds >= limitSec && entry.seconds - elapsedSec < limitSec) {
            chrome.notifications.create({
              type: 'basic',
              iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
              title: 'Focus Mode — Window Closed for Today',
              message: `${ruleDom} reached its daily budget and opens again tomorrow.`
            });
          }
        }
      }
    }
  }

  accrueSky(settings, runtime, Date.now(), false);
  await saveRuntime(runtime);
  await updateBadge(settings, runtime);
}

async function recordDomainOpen(domain, nowMs = Date.now()) {
  if (!domain) return;
  const { settings, runtime } = await loadState();
  const adjNow = nowMs + (Number(runtime.sky?.clockOffset) || 0);
  const dateKey = getDateKey(new Date(adjNow));
  if (!runtime.usageByDate) runtime.usageByDate = {};
  if (!runtime.usageByDate[dateKey]) runtime.usageByDate[dateKey] = {};
  const entry = runtime.usageByDate[dateKey][domain] || { seconds: 0, opens: 0, warned: false };
  entry.opens += 1;
  runtime.usageByDate[dateKey][domain] = entry;
  await saveRuntime(runtime);
  await updateBadge(settings, runtime);
}

async function isBrowserActivelyFocused() {
  try {
    const idleState = await chrome.idle.queryState(60);
    if (idleState !== 'active') return false;
    const win = await chrome.windows.getLastFocused();
    return Boolean(win && win.focused && win.state !== 'minimized');
  } catch {
    return false;
  }
}

async function switchTrackedTab(tab) {
  await flushUsage();
  const prev = await getTracking();
  const active = tab ? await isBrowserActivelyFocused() : false;
  const newDomain = active && tab && tab.url ? extractDomainFromUrl(tab.url) : '';
  await setTracking({
    domain: newDomain,
    tabId: active && tab ? tab.id : null,
    startedAt: newDomain ? Date.now() : 0
  });
  if (newDomain && newDomain !== prev.domain) {
    await recordDomainOpen(newDomain);
  }
}

async function syncActiveTab() {
  try {
    const active = await isBrowserActivelyFocused();
    if (!active) {
      await flushUsage();
      await setTracking({ domain: '', tabId: null, startedAt: 0 });
      return;
    }
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await switchTrackedTab(tab || null);
  } catch {
    // Ignore when no focused window exists
  }
}

async function cleanupExpiredTimers(reportAway = false) {
  const { settings, runtime } = await loadState();
  const nowMs = Date.now();
  let changed = false;

  const prevLastTick = runtime.sky?.lastTick || 0;
  const prevKeptSum = Object.values(runtime.sky?.evenings || {}).reduce((s, e) => s + (Number(e?.kept) || 0), 0);
  const gained = accrueSky(settings, runtime, nowMs, reportAway);
  const nextKeptSum = Object.values(runtime.sky?.evenings || {}).reduce((s, e) => s + (Number(e?.kept) || 0), 0);

  if (
    gained > 0 ||
    (reportAway && Boolean(runtime.sky?.away)) ||
    (nextKeptSum > prevKeptSum + 0.01 && nowMs - prevLastTick >= 60_000)
  ) {
    changed = true;
  }

  if (runtime.activeDetox && runtime.activeDetox.endsAt <= nowMs) {
    runtime.activeDetox = null;
    runtime.completedDetoxCount = (runtime.completedDetoxCount || 0) + 1;
    changed = true;
    chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
      title: 'Focus Mode — Hours Complete',
      message: 'Your focus session finished and its stars are in your sky.'
    });
  }

  if (runtime.activeBreak && runtime.activeBreak.endsAt <= nowMs) {
    runtime.activeBreak = null;
    changed = true;
    chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
      title: 'Focus Mode — Welcome Back',
      message: 'Step-out finished. Your next star is warming again.'
    });
  }

  if (changed) {
    await saveRuntime(runtime);
  }
  await updateBadge(settings, runtime);
}

const IS_FIREFOX =
  typeof chrome.runtime?.getURL === 'function' &&
  chrome.runtime.getURL('').startsWith('moz-extension:');
const TICK_PERIOD_MINUTES = IS_FIREFOX ? 1 : 0.5;

chrome.runtime.onInstalled.addListener(async (details) => {
  const data = await chrome.storage.local.get(['settings', 'runtime']);
  const hadExistingSettings = Boolean(data.settings);

  const settings = mergeSettings(data.settings);
  const runtime = { ...structuredClone(DEFAULT_RUNTIME), ...(data.runtime || {}) };
  // Data migration: existing v1.1.2 users keep all settings and skip welcome onboarding
  runtime.sky = ensureSkyRuntime(runtime, Date.now(), hadExistingSettings || details?.reason === 'update');

  await chrome.storage.local.set({ settings, runtime });
  await chrome.alarms.create(ALARM_TICK, { periodInMinutes: TICK_PERIOD_MINUTES });
  await cleanupExpiredTimers(false);
  await syncActiveTab();

  if (details?.reason === 'install' && !hadExistingSettings) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('src/welcome/welcome.html') });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await chrome.alarms.create(ALARM_TICK, { periodInMinutes: TICK_PERIOD_MINUTES });
  await cleanupExpiredTimers(true);
  await syncActiveTab();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_TICK) {
    const active = await isBrowserActivelyFocused();
    if (!active) {
      await flushUsage();
      await setTracking({ domain: '', tabId: null, startedAt: 0 });
    } else {
      const current = await getTracking();
      if (!current.domain) {
        await syncActiveTab();
      } else {
        await flushUsage();
      }
    }
    await cleanupExpiredTimers(false);
  } else if (alarm.name === ALARM_BREAK_END || alarm.name === ALARM_DETOX_END) {
    await cleanupExpiredTimers(false);
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await switchTrackedTab(tab);
  } catch {
    await switchTrackedTab(null);
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (tab.active && changeInfo.url) {
    await switchTrackedTab(tab);
  }
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    await flushUsage();
    await setTracking({ domain: '', tabId: null, startedAt: 0 });
  } else {
    await syncActiveTab();
  }
});

chrome.idle.onStateChanged.addListener(async (newState) => {
  if (newState === 'active') {
    await syncActiveTab();
  } else {
    await flushUsage();
    await setTracking({ domain: '', tabId: null, startedAt: 0 });
  }
});

chrome.storage.onChanged.addListener(async () => {
  const { settings, runtime } = await loadState();
  await updateBadge(settings, runtime);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!sender || sender.id !== chrome.runtime.id) {
      sendResponse({ ok: false, error: 'Unauthorized sender' });
      return;
    }

    await cleanupExpiredTimers(false);
    const { settings, runtime } = await loadState();
    const realNow = Date.now();
    const adjNowMs = realNow + (Number(runtime.sky?.clockOffset) || 0);
    const now = new Date(adjNowMs);
    const type = msg?.type;

    // Messages allowed from content scripts (least privilege)
    if (type === 'EVALUATE_URL') {
      const targetUrl = sender?.tab?.url || msg.url || '';
      const policy = evaluateUrlPolicy(targetUrl, settings, runtime, now);
      const calmPicture = pickCalmPicture(settings.calmPictureMode, now, settings.customPictures);
      const tonight = computeTonight(settings, runtime, realNow);
      const safeSettings = {
        feeds: settings.feeds,
        breaks: settings.breaks,
        windowAnswer: settings.windowAnswer,
        uiTheme: settings.uiTheme,
        overlayTheme: settings.overlayTheme,
        effectiveOverlay: resolveOverlayTheme(settings)
      };
      sendResponse({ ok: true, policy, calmPicture, tonight, settings: safeSettings });
      return;
    }

    if (type === 'PUT_BACK_HOST') {
      const state = getFocusState(settings, runtime, now);
      if (state.isStrictLocked || settings.windowAnswer === 'full') {
        sendResponse({ ok: false, error: 'Shutters stay closed while Strict Mode is active.' });
        return;
      }
      const host = normalizeDomain(msg.host || extractDomainFromUrl(sender?.tab?.url || ''));
      if (!host) {
        sendResponse({ ok: false, error: 'Invalid host.' });
        return;
      }
      const t = computeTonight(settings, runtime, realNow);
      const until = t.endsAt && t.endsAt > adjNowMs ? t.endsAt : adjNowMs + 4 * 3600_000;
      runtime.sky.putBackUntil[host] = until;
      await saveRuntime(runtime);
      await updateBadge(settings, runtime);
      sendResponse({ ok: true, until });
      return;
    }

    if (type === 'START_EMERGENCY_BREAK') {
      const state = getFocusState(settings, runtime, now);
      if (!settings.breaks.emergencyEnabled) {
        sendResponse({ ok: false, error: 'Step-outs are disabled in settings.' });
        return;
      }
      if (state.emergencyRemaining <= 0) {
        sendResponse({ ok: false, error: 'All quick step-outs used today. Use the 15m Hard-Task Pause instead.' });
        return;
      }
      const durationMin = Math.max(1, Math.min(30, Number(settings.breaks.emergencyDurationMin) || 5));
      const startedAt = adjNowMs;
      runtime.activeBreak = {
        startedAt,
        endsAt: startedAt + durationMin * 60 * 1000,
        type: 'emergency'
      };
      if (!runtime.emergencyBreaksUsed) runtime.emergencyBreaksUsed = {};
      runtime.emergencyBreaksUsed[state.dateKey] = (runtime.emergencyBreaksUsed[state.dateKey] || 0) + 1;
      await saveRuntime(runtime);
      await chrome.alarms.create(ALARM_BREAK_END, { when: Date.now() + durationMin * 60 * 1000 });
      await updateBadge(settings, runtime);
      sendResponse({
        ok: true,
        runtime,
        focusState: getFocusState(settings, runtime, new Date(adjNowMs)),
        tonight: computeTonight(settings, runtime, realNow)
      });
      return;
    }

    if (type === 'REQUEST_HARD_PAUSE_CHALLENGE') {
      if (settings.breaks.hardPauseEnabled === false) {
        sendResponse({ ok: false, error: '15-minute pauses are disabled in settings.' });
        return;
      }
      const length = Math.max(24, Math.min(80, Number(settings.breaks.hardPauseCodeLength) || 44));
      const cooldownSec = Math.max(10, Math.min(120, Number(settings.breaks.hardPauseCooldownSec) || 25));
      const durationMin = Math.max(5, Math.min(60, Number(settings.breaks.hardPauseDurationMin) || 15));
      const code = generateChallengeString(length);
      await setSessionItem('pendingHardPause', { code, issuedAt: Date.now() });
      sendResponse({ ok: true, code, cooldownSec, durationMin });
      return;
    }

    if (type === 'START_HARD_PAUSE') {
      if (settings.breaks.hardPauseEnabled === false) {
        sendResponse({ ok: false, error: '15-minute pauses are disabled in settings.' });
        return;
      }
      const pending = await getSessionItem('pendingHardPause');
      if (!pending) {
        sendResponse({ ok: false, error: 'Challenge expired. Please open the task again.' });
        return;
      }
      const cooldownMs = Math.max(10, Number(settings.breaks.hardPauseCooldownSec) || 25) * 1000;
      if (Date.now() - pending.issuedAt < cooldownMs) {
        sendResponse({ ok: false, error: 'Please wait for the countdown timer to finish.' });
        return;
      }
      if (msg.code !== pending.code) {
        sendResponse({ ok: false, error: 'Typed code does not match.' });
        return;
      }
      await setSessionItem('pendingHardPause', null);
      const durationMin = Math.max(5, Math.min(60, Number(settings.breaks.hardPauseDurationMin) || 15));
      const startedAt = adjNowMs;
      runtime.activeBreak = {
        startedAt,
        endsAt: startedAt + durationMin * 60 * 1000,
        type: 'hard-pause'
      };
      await saveRuntime(runtime);
      await chrome.alarms.create(ALARM_BREAK_END, { when: Date.now() + durationMin * 60 * 1000 });
      await updateBadge(settings, runtime);
      sendResponse({
        ok: true,
        runtime,
        focusState: getFocusState(settings, runtime, new Date(adjNowMs)),
        tonight: computeTonight(settings, runtime, realNow)
      });
      return;
    }

    // All remaining messages are privileged and MUST come from popup/options/welcome pages
    if (!isExtensionPageSender(sender)) {
      sendResponse({ ok: false, error: 'Privileged action denied from content script.' });
      return;
    }

    switch (type) {
      case 'GET_STATE': {
        if (msg.flush) {
          await flushUsage();
        }
        const fresh = await loadState();
        const gained = accrueSky(fresh.settings, fresh.runtime, Date.now(), false);
        if (gained > 0) {
          await saveRuntime(fresh.runtime);
        }
        const curAdj = Date.now() + (Number(fresh.runtime.sky?.clockOffset) || 0);
        const focusState = getFocusState(fresh.settings, fresh.runtime, new Date(curAdj));
        const calmPicture = pickCalmPicture(fresh.settings.calmPictureMode, new Date(curAdj), fresh.settings.customPictures);
        const tonight = computeTonight(fresh.settings, fresh.runtime, Date.now());
        sendResponse({ ok: true, settings: fresh.settings, runtime: fresh.runtime, focusState, calmPicture, tonight });
        return;
      }

      case 'GET_UNLOCK_CHALLENGE': {
        const length = settings.strictMode?.challengeLength || 36;
        const cooldownSec = settings.strictMode?.challengeCooldownSec || 20;
        const code = generateChallengeString(length);
        await setSessionItem('pendingChallenge', { code, issuedAt: Date.now() });
        sendResponse({ ok: true, code, cooldownSec });
        return;
      }

      case 'TOGGLE_MASTER': {
        const desired = Boolean(msg.enabled);
        const nextSettings = { ...settings, masterEnabled: desired };
        const check = validateStrictSettingsChange(settings, nextSettings, runtime, now);
        if (!check.allowed) {
          if (msg.unlockProof) {
            const verified = await verifyUnlockProof(msg.unlockProof, settings);
            if (!verified.ok) {
              sendResponse({ ok: false, error: verified.error, strictLocked: true });
              return;
            }
          } else {
            sendResponse({ ok: false, error: check.reason, strictLocked: true });
            return;
          }
        }
        await chrome.storage.local.set({ settings: nextSettings });
        await updateBadge(nextSettings, runtime);
        sendResponse({
          ok: true,
          settings: nextSettings,
          focusState: getFocusState(nextSettings, runtime, now),
          tonight: computeTonight(nextSettings, runtime, realNow)
        });
        return;
      }

      case 'START_DETOX': {
        const minutes = Math.max(1, Math.min(1440, Number(msg.minutes) || 60));
        const label = String(msg.label || `Focus (${minutes}m)`).trim().slice(0, 60);
        const startedAt = adjNowMs;
        const endsAt = startedAt + minutes * 60 * 1000;
        if (runtime.activeDetox && runtime.activeDetox.endsAt > startedAt && settings.strictMode.enabled) {
          if (endsAt <= runtime.activeDetox.endsAt) {
            sendResponse({ ok: false, error: 'Shutters are locked — you can only extend an active focus session.' });
            return;
          }
        }
        runtime.activeDetox = { startedAt, endsAt, label };
        runtime.activeBreak = null;
        const todayKey = dateKeyFromMs(startedAt);
        if (runtime.sky?.evenings?.[todayKey]) {
          runtime.sky.evenings[todayKey].rest = false;
        }
        await saveRuntime(runtime);
        await chrome.alarms.create(ALARM_DETOX_END, { when: Date.now() + minutes * 60 * 1000 });
        await updateBadge(settings, runtime);
        sendResponse({
          ok: true,
          runtime,
          focusState: getFocusState(settings, runtime, now),
          tonight: computeTonight(settings, runtime, realNow)
        });
        return;
      }

      case 'END_DETOX': {
        const state = getFocusState(settings, runtime, now);
        if (state.isStrictLocked) {
          if (msg.unlockProof) {
            const verified = await verifyUnlockProof(msg.unlockProof, settings);
            if (!verified.ok) {
              sendResponse({ ok: false, error: verified.error, strictLocked: true });
              return;
            }
          } else {
            sendResponse({ ok: false, error: 'Cannot end focus early while Shutters are locked.', strictLocked: true });
            return;
          }
        }
        runtime.activeDetox = null;
        await saveRuntime(runtime);
        await updateBadge(settings, runtime);
        sendResponse({
          ok: true,
          runtime,
          focusState: getFocusState(settings, runtime, now),
          tonight: computeTonight(settings, runtime, realNow)
        });
        return;
      }

      case 'END_BREAK_NOW': {
        runtime.activeBreak = null;
        await saveRuntime(runtime);
        await updateBadge(settings, runtime);
        sendResponse({
          ok: true,
          runtime,
          focusState: getFocusState(settings, runtime, now),
          tonight: computeTonight(settings, runtime, realNow)
        });
        return;
      }

      case 'SAVE_SETTINGS': {
        const nextSettings = mergeSettings(msg.settings);
        const check = validateStrictSettingsChange(settings, nextSettings, runtime, now);
        if (!check.allowed) {
          if (msg.unlockProof) {
            const verified = await verifyUnlockProof(msg.unlockProof, settings);
            if (!verified.ok) {
              sendResponse({ ok: false, error: verified.error, strictLocked: true });
              return;
            }
          } else {
            sendResponse({ ok: false, error: check.reason, strictLocked: true });
            return;
          }
        }
        await chrome.storage.local.set({ settings: nextSettings });
        await updateBadge(nextSettings, runtime);
        sendResponse({
          ok: true,
          settings: nextSettings,
          focusState: getFocusState(nextSettings, runtime, now),
          tonight: computeTonight(nextSettings, runtime, realNow)
        });
        return;
      }

      case 'SET_THEME': {
        const nextUiTheme = msg.uiTheme === 'sky' ? 'sky' : 'classic';
        let nextOverlayTheme = settings.overlayTheme || 'match';
        if (msg.overlayTheme === 'match' || msg.overlayTheme === 'classic' || msg.overlayTheme === 'sky') {
          nextOverlayTheme = msg.overlayTheme;
        }
        const nextSettings = mergeSettings({
          ...settings,
          uiTheme: nextUiTheme,
          overlayTheme: nextOverlayTheme
        });
        await chrome.storage.local.set({ settings: nextSettings });
        if (msg.markOnboarded && !runtime.sky.onboarded) {
          runtime.sky.onboarded = true;
          runtime.sky.since = runtime.sky.since || dateKeyFromMs(adjNowMs);
          runtime.sky.lastTick = runtime.sky.lastTick || adjNowMs;
          await saveRuntime(runtime);
        }
        await updateBadge(nextSettings, runtime);
        sendResponse({
          ok: true,
          settings: nextSettings,
          runtime,
          focusState: getFocusState(nextSettings, runtime, now),
          tonight: computeTonight(nextSettings, runtime, realNow)
        });
        return;
      }

      case 'SKY_ACTION': {
        const op = msg.op;
        const state = getFocusState(settings, runtime, now);
        const t = computeTonight(settings, runtime, realNow);

        if (op === 'completeOnboarding') {
          const startMin = Number.isFinite(msg.start) ? msg.start : 540;
          const endMin = Number.isFinite(msg.end) ? msg.end : 1020;
          const answer = msg.windowAnswer === 'soft' || msg.windowAnswer === 'breath' ? msg.windowAnswer : 'full';
          const darkHosts = Array.isArray(msg.sites) ? msg.sites.map(normalizeDomain).filter(Boolean) : [];
          const cleanFeeds = msg.cleanFeeds !== false;
          const chosenTheme = msg.uiTheme === 'classic' ? 'classic' : 'sky';

          const nextFeeds = { ...settings.feeds };
          if (cleanFeeds) {
            nextFeeds.youtubeHome = darkHosts.includes('youtube.com');
            nextFeeds.youtubeShorts = darkHosts.includes('youtube.com');
            nextFeeds.youtubeFullSite = false;
            nextFeeds.instagramFeed = darkHosts.includes('instagram.com');
            nextFeeds.instagramReels = darkHosts.includes('instagram.com');
            nextFeeds.instagramExplore = darkHosts.includes('instagram.com');
            nextFeeds.instagramFullSite = false;
          } else {
            nextFeeds.youtubeFullSite = darkHosts.includes('youtube.com');
            nextFeeds.instagramFullSite = darkHosts.includes('instagram.com');
          }

          const customSites = darkHosts.filter((h) => h !== 'youtube.com' && h !== 'instagram.com');
          const nextSettings = mergeSettings({
            ...settings,
            uiTheme: chosenTheme,
            overlayTheme: 'match',
            masterEnabled: true,
            windowAnswer: answer,
            strictMode: {
              ...settings.strictMode,
              enabled: answer === 'full'
            },
            feeds: nextFeeds,
            blockedSites: customSites,
            schedules: [
              {
                id: 'sky-primary',
                name: startMin >= 16 * 60 || startMin < 4 * 60 ? 'Evening sky' : 'Focus hours',
                enabled: true,
                days: Array.isArray(msg.days) && msg.days.length ? msg.days : [1, 2, 3, 4, 5],
                startTime: minutesToTimeStr(startMin),
                endTime: minutesToTimeStr(endMin)
              }
            ]
          });

          runtime.sky.onboarded = true;
          runtime.sky.since = dateKeyFromMs(adjNowMs);
          runtime.sky.lastTick = adjNowMs;
          runtime.sky.putBackUntil = {};

          await chrome.storage.local.set({ settings: nextSettings });
          await saveRuntime(runtime);
          await updateBadge(nextSettings, runtime);
          sendResponse({
            ok: true,
            settings: nextSettings,
            runtime,
            focusState: getFocusState(nextSettings, runtime, now),
            tonight: computeTonight(nextSettings, runtime, realNow)
          });
          return;
        }

        if (op === 'dismissAway') {
          runtime.sky.away = null;
          await saveRuntime(runtime);
          sendResponse({ ok: true, runtime, tonight: computeTonight(settings, runtime, realNow) });
          return;
        }

        if (op === 'putBack') {
          const host = normalizeDomain(msg.host);
          if (!host) {
            sendResponse({ ok: false, error: 'Invalid window host.' });
            return;
          }
          if (state.isStrictLocked) {
            if (msg.unlockProof) {
              const verified = await verifyUnlockProof(msg.unlockProof, settings);
              if (!verified.ok) {
                sendResponse({ ok: false, error: verified.error, strictLocked: true });
                return;
              }
            } else {
              sendResponse({
                ok: false,
                error: 'Shutters are locked during your hours. Verify unlock or use a timed Step-out.',
                strictLocked: true
              });
              return;
            }
          }
          const until = t.endsAt && t.endsAt > adjNowMs ? t.endsAt : adjNowMs + 4 * 3600_000;
          runtime.sky.putBackUntil[host] = until;
          await saveRuntime(runtime);
          await updateBadge(settings, runtime);
          sendResponse({
            ok: true,
            runtime,
            focusState: getFocusState(settings, runtime, now),
            tonight: computeTonight(settings, runtime, realNow)
          });
          return;
        }

        if (op === 'setAside') {
          const host = normalizeDomain(msg.host);
          if (host && runtime.sky.putBackUntil) {
            delete runtime.sky.putBackUntil[host];
          }
          await saveRuntime(runtime);
          await updateBadge(settings, runtime);
          sendResponse({
            ok: true,
            runtime,
            focusState: getFocusState(settings, runtime, now),
            tonight: computeTonight(settings, runtime, realNow)
          });
          return;
        }

        if (op === 'rest') {
          const wantRest = Boolean(msg.on);
          if (wantRest && state.isStrictLocked) {
            if (msg.unlockProof) {
              const verified = await verifyUnlockProof(msg.unlockProof, settings);
              if (!verified.ok) {
                sendResponse({ ok: false, error: verified.error, strictLocked: true });
                return;
              }
            } else {
              sendResponse({
                ok: false,
                error: 'Shutters are locked. Verify unlock to rest tonight, or take a timed Step-out.',
                strictLocked: true
              });
              return;
            }
          }
          const rec = ensureEvening(settings, runtime, t.date);
          rec.rest = wantRest;
          if (wantRest && runtime.activeDetox) {
            runtime.activeDetox = null;
          }
          await saveRuntime(runtime);
          await updateBadge(settings, runtime);
          sendResponse({
            ok: true,
            runtime,
            focusState: getFocusState(settings, runtime, new Date(adjNowMs)),
            tonight: computeTonight(settings, runtime, realNow)
          });
          return;
        }

        // Dev Clock simulation operations (extension pages only)
        if (op === 'advance') {
          const delta = Number(msg.ms) || 0;
          runtime.sky.clockOffset = (Number(runtime.sky.clockOffset) || 0) + delta;
          accrueSky(settings, runtime, realNow, false);
        } else if (op === 'resetClock') {
          runtime.sky.clockOffset = 0;
          runtime.sky.lastTick = realNow;
        } else if (op === 'lightNow') {
          const rec = ensureEvening(settings, runtime, t.date);
          rec.slots = Math.max(rec.slots || 0, slotsFor(windowsFor(settings, runtime, t.date)), 1);
          const curStars = starsFrom(rec.kept || 0, rec.slots);
          if (curStars < rec.slots) rec.kept = (curStars + 1) * HALF;
        } else if (op === 'jumpEnd') {
          if (t.endsAt && t.endsAt > adjNowMs) {
            runtime.sky.clockOffset = (Number(runtime.sky.clockOffset) || 0) + (t.endsAt - adjNowMs + 60_000);
            accrueSky(settings, runtime, realNow, false);
          }
        } else if (op === 'simulateWeek' || op === 'simulateMonth') {
          const daysCount = op === 'simulateMonth' ? 24 : 6;
          const ratios = [1, 0.75, 0, 1, 0.5, 0.875, 0.625];
          const earliest = addDays(t.date, -daysCount);
          if (!runtime.sky.since || runtime.sky.since > earliest) runtime.sky.since = earliest;
          for (let i = 1; i <= daysCount; i++) {
            const k = addDays(t.date, -i);
            const sl = Math.max(4, slotsFor(windowsFor(settings, runtime, k)) || 8);
            const ratio = ratios[i % ratios.length];
            runtime.sky.evenings[k] = {
              date: k,
              slots: sl,
              kept: Math.round(sl * ratio) * HALF,
              rest: ratio === 0
            };
          }
        }

        await saveRuntime(runtime);
        await updateBadge(settings, runtime);
        const nextAdj = realNow + (Number(runtime.sky.clockOffset) || 0);
        sendResponse({
          ok: true,
          runtime,
          focusState: getFocusState(settings, runtime, new Date(nextAdj)),
          tonight: computeTonight(settings, runtime, realNow)
        });
        return;
      }

      case 'IMPORT_BACKUP': {
        const payload = msg.backup;
        if (!payload || typeof payload !== 'object' || !payload.settings) {
          sendResponse({ ok: false, error: 'Invalid Focus Mode backup file.' });
          return;
        }
        const nextSettings = mergeSettings(payload.settings);
        const check = validateStrictSettingsChange(settings, nextSettings, runtime, now);
        if (!check.allowed) {
          sendResponse({ ok: false, error: check.reason, strictLocked: true });
          return;
        }
        await chrome.storage.local.set({ settings: nextSettings });

        if (payload.runtime && typeof payload.runtime.usageByDate === 'object') {
          if (!runtime.usageByDate) runtime.usageByDate = {};
          const dateRe = /^\d{4}-\d{2}-\d{2}$/;
          for (const [dateKey, dayObj] of Object.entries(payload.runtime.usageByDate)) {
            if (!dateRe.test(dateKey) || !dayObj || typeof dayObj !== 'object') continue;
            if (!runtime.usageByDate[dateKey]) runtime.usageByDate[dateKey] = {};
            for (const [dom, stat] of Object.entries(dayObj)) {
              const cleanDom = normalizeDomain(dom);
              if (!cleanDom || !stat || typeof stat !== 'object') continue;
              const prevStat = runtime.usageByDate[dateKey][cleanDom] || { seconds: 0, opens: 0, warned: false };
              runtime.usageByDate[dateKey][cleanDom] = {
                seconds: Math.max(prevStat.seconds || 0, Math.min(86400, Math.floor(Number(stat.seconds) || 0))),
                opens: Math.max(prevStat.opens || 0, Math.min(10000, Math.floor(Number(stat.opens) || 0))),
                warned: Boolean(prevStat.warned || stat.warned)
              };
            }
          }
          if (Number(payload.runtime.completedDetoxCount) > (runtime.completedDetoxCount || 0)) {
            runtime.completedDetoxCount = Math.floor(Number(payload.runtime.completedDetoxCount));
          }
        }
        if (payload.runtime?.sky?.evenings && typeof payload.runtime.sky.evenings === 'object') {
          runtime.sky.evenings = { ...runtime.sky.evenings, ...payload.runtime.sky.evenings };
        }
        await saveRuntime(runtime);

        await updateBadge(nextSettings, runtime);
        sendResponse({
          ok: true,
          settings: nextSettings,
          runtime,
          focusState: getFocusState(nextSettings, runtime, now),
          tonight: computeTonight(nextSettings, runtime, realNow)
        });
        return;
      }

      default:
        sendResponse({ ok: false, error: 'Unknown message type' });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || String(err) });
  });

  return true;
});
