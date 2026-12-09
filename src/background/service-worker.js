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
  mergeSettings
} from '../shared/engine.js';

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
 * Note: options_page and welcome.html run in a browser tab so sender.tab IS defined;
 * sender.url starting with our chrome-extension://<id>/ origin guarantees it is an extension page.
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
    return { ok: false, error: 'Strict Mode is set to Unbreakable until the timer finishes.' };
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
  return { settings, runtime };
}

async function saveRuntime(runtime) {
  // Retain up to 365 days (1 full year) of local daily usage stats
  const keys = Object.keys(runtime.usageByDate || {}).sort();
  if (keys.length > 365) {
    for (const k of keys.slice(0, keys.length - 365)) {
      delete runtime.usageByDate[k];
    }
  }
  await chrome.storage.local.set({ runtime });
}

async function updateBadge(settings, runtime) {
  const state = getFocusState(settings, runtime);
  let text = '';
  let color = '#64748b';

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
  } else {
    text = '';
    color = '#4a6b5d';
  }

  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
}

async function flushUsage(nowMs = Date.now()) {
  const tracking = await getTracking();
  if (!tracking.domain || !tracking.startedAt) return;
  const elapsedSec = Math.floor((nowMs - tracking.startedAt) / 1000);
  await setTracking({ ...tracking, startedAt: nowMs });

  if (elapsedSec <= 0 || elapsedSec > 3600) return;

  const { settings, runtime } = await loadState();
  const state = getFocusState(settings, runtime, new Date(nowMs));

  const policy = evaluateUrlPolicy(`https://${tracking.domain}/`, settings, runtime, new Date(nowMs));
  if (policy.action === 'block-full') return;

  const dateKey = getDateKey(new Date(nowMs));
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
              title: 'Focus Mode — Usage Warning',
              message: `You have ~${remainMin} min left on ${ruleDom} today.`
            });
          } else if (entry.seconds >= limitSec && entry.seconds - elapsedSec < limitSec) {
            chrome.notifications.create({
              type: 'basic',
              iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
              title: 'Focus Mode — Daily Limit Reached',
              message: `${ruleDom} is now locked for the rest of the day.`
            });
          }
        }
      }
    }
  }

  await saveRuntime(runtime);
  await updateBadge(settings, runtime);
}

async function recordDomainOpen(domain, nowMs = Date.now()) {
  if (!domain) return;
  const { settings, runtime } = await loadState();
  const dateKey = getDateKey(new Date(nowMs));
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

async function cleanupExpiredTimers() {
  const { settings, runtime } = await loadState();
  const nowMs = Date.now();
  let changed = false;

  if (runtime.activeDetox && runtime.activeDetox.endsAt <= nowMs) {
    runtime.activeDetox = null;
    runtime.completedDetoxCount = (runtime.completedDetoxCount || 0) + 1;
    changed = true;
    chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
      title: 'Focus Mode — Detox Complete',
      message: 'Well done! Your Detox session has finished.'
    });
  }

  if (runtime.activeBreak && runtime.activeBreak.endsAt <= nowMs) {
    runtime.activeBreak = null;
    changed = true;
    chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
      title: 'Focus Mode — Break Ended',
      message: 'Your break is over. Back to calm focus.'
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
  if (!data.settings) {
    await chrome.storage.local.set({ settings: structuredClone(DEFAULT_SETTINGS) });
  }
  if (!data.runtime) {
    await chrome.storage.local.set({ runtime: structuredClone(DEFAULT_RUNTIME) });
  }
  await chrome.alarms.create(ALARM_TICK, { periodInMinutes: TICK_PERIOD_MINUTES });
  await cleanupExpiredTimers();
  await syncActiveTab();

  if (details?.reason === 'install') {
    await chrome.tabs.create({ url: chrome.runtime.getURL('src/welcome/welcome.html') });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await chrome.alarms.create(ALARM_TICK, { periodInMinutes: TICK_PERIOD_MINUTES });
  await cleanupExpiredTimers();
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
    await cleanupExpiredTimers();
  } else if (alarm.name === ALARM_BREAK_END || alarm.name === ALARM_DETOX_END) {
    await cleanupExpiredTimers();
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

    await cleanupExpiredTimers();
    const { settings, runtime } = await loadState();
    const now = new Date();
    const type = msg?.type;

    // Messages allowed from content scripts (least privilege)
    if (type === 'EVALUATE_URL') {
      const targetUrl = sender?.tab?.url || msg.url || '';
      const policy = evaluateUrlPolicy(targetUrl, settings, runtime, now);
      const calmPicture = pickCalmPicture(settings.calmPictureMode, now, settings.customPictures);
      // Only send minimal settings needed by content script (never expose pinHash)
      const safeSettings = {
        feeds: settings.feeds,
        breaks: settings.breaks
      };
      sendResponse({ ok: true, policy, calmPicture, settings: safeSettings });
      return;
    }

    if (type === 'START_EMERGENCY_BREAK') {
      const state = getFocusState(settings, runtime, now);
      if (!settings.breaks.emergencyEnabled) {
        sendResponse({ ok: false, error: 'Quick breaks are disabled in settings.' });
        return;
      }
      if (state.emergencyRemaining <= 0) {
        sendResponse({ ok: false, error: 'All quick 5m breaks used today. Use the 15m Hard-Task Pause instead.' });
        return;
      }
      const durationMin = Math.max(1, Math.min(30, Number(settings.breaks.emergencyDurationMin) || 5));
      const startedAt = Date.now();
      runtime.activeBreak = {
        startedAt,
        endsAt: startedAt + durationMin * 60 * 1000,
        type: 'emergency'
      };
      if (!runtime.emergencyBreaksUsed) runtime.emergencyBreaksUsed = {};
      runtime.emergencyBreaksUsed[state.dateKey] = (runtime.emergencyBreaksUsed[state.dateKey] || 0) + 1;
      await saveRuntime(runtime);
      await chrome.alarms.create(ALARM_BREAK_END, { when: runtime.activeBreak.endsAt });
      await updateBadge(settings, runtime);
      sendResponse({ ok: true, runtime, focusState: getFocusState(settings, runtime) });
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
      const startedAt = Date.now();
      runtime.activeBreak = {
        startedAt,
        endsAt: startedAt + durationMin * 60 * 1000,
        type: 'hard-pause'
      };
      await saveRuntime(runtime);
      await chrome.alarms.create(ALARM_BREAK_END, { when: runtime.activeBreak.endsAt });
      await updateBadge(settings, runtime);
      sendResponse({ ok: true, runtime, focusState: getFocusState(settings, runtime) });
      return;
    }

    // All remaining messages are privileged and MUST come from popup/options/welcome pages
    if (!isExtensionPageSender(sender)) {
      sendResponse({ ok: false, error: 'Privileged action denied from content script.' });
      return;
    }

    switch (type) {
      case 'GET_STATE': {
        await flushUsage();
        const fresh = await loadState();
        const focusState = getFocusState(fresh.settings, fresh.runtime, now);
        const calmPicture = pickCalmPicture(fresh.settings.calmPictureMode, now, fresh.settings.customPictures);
        sendResponse({ ok: true, settings: fresh.settings, runtime: fresh.runtime, focusState, calmPicture });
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
        sendResponse({ ok: true, settings: nextSettings, focusState: getFocusState(nextSettings, runtime, now) });
        return;
      }

      case 'START_DETOX': {
        const minutes = Math.max(1, Math.min(1440, Number(msg.minutes) || 60));
        const label = String(msg.label || `Detox (${minutes}m)`).trim().slice(0, 60);
        const startedAt = Date.now();
        const endsAt = startedAt + minutes * 60 * 1000;
        if (runtime.activeDetox && runtime.activeDetox.endsAt > startedAt && settings.strictMode.enabled) {
          if (endsAt <= runtime.activeDetox.endsAt) {
            sendResponse({ ok: false, error: 'Strict Mode is active — you can only extend your Detox timer.' });
            return;
          }
        }
        runtime.activeDetox = { startedAt, endsAt, label };
        runtime.activeBreak = null;
        await saveRuntime(runtime);
        await chrome.alarms.create(ALARM_DETOX_END, { when: endsAt });
        await updateBadge(settings, runtime);
        sendResponse({ ok: true, runtime, focusState: getFocusState(settings, runtime) });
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
            sendResponse({ ok: false, error: 'Cannot end Detox early while Strict Mode is active.', strictLocked: true });
            return;
          }
        }
        runtime.activeDetox = null;
        await saveRuntime(runtime);
        await updateBadge(settings, runtime);
        sendResponse({ ok: true, runtime, focusState: getFocusState(settings, runtime) });
        return;
      }

      case 'END_BREAK_NOW': {
        runtime.activeBreak = null;
        await saveRuntime(runtime);
        await updateBadge(settings, runtime);
        sendResponse({ ok: true, runtime, focusState: getFocusState(settings, runtime) });
        return;
      }

      case 'SAVE_SETTINGS': {
        const nextSettings = mergeSettings(msg.settings);
        const check = validateStrictSettingsChange(settings, nextSettings, runtime, now);
        if (!check.allowed) {
          sendResponse({ ok: false, error: check.reason, strictLocked: true });
          return;
        }
        await chrome.storage.local.set({ settings: nextSettings });
        await updateBadge(nextSettings, runtime);
        sendResponse({ ok: true, settings: nextSettings, focusState: getFocusState(nextSettings, runtime, now) });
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

        // Safely merge historical usageByDate if present (keep max seconds/opens per day/domain)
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
          await saveRuntime(runtime);
        }

        await updateBadge(nextSettings, runtime);
        sendResponse({ ok: true, settings: nextSettings, runtime, focusState: getFocusState(nextSettings, runtime, now) });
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
