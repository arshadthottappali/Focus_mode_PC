import { CALM_PICTURES, DEFAULT_SETTINGS, DEFAULT_RUNTIME } from './defaults.js';

/**
 * Format a Date as local YYYY-MM-DD.
 */
export function getDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parse "HH:MM" into minutes since midnight.
 */
export function parseTimeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return 0;
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return Math.max(0, Math.min(23, h)) * 60 + Math.max(0, Math.min(59, m));
}

/**
 * Normalize a user-entered domain or URL pattern.
 */
export function normalizeDomain(input) {
  if (!input || typeof input !== 'string') return '';
  let s = input.trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '');
  s = s.replace(/^www\./, '');
  s = s.replace(/\/+$/, '');
  return s;
}

/**
 * Extract canonical hostname (without leading www.) from a URL.
 */
export function extractDomainFromUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Check if a URL matches a domain or keyword entry.
 */
export function urlMatchesPattern(urlStr, pattern) {
  const clean = normalizeDomain(pattern);
  if (!clean) return false;
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const full = (host + u.pathname + u.search).toLowerCase();
    // If pattern contains a slash, match prefix/substring of host+path
    if (clean.includes('/')) {
      return full.includes(clean);
    }
    // Exact domain or subdomain match
    return host === clean || host.endsWith('.' + clean);
  } catch {
    return false;
  }
}

/**
 * Check whether a recurring schedule is active at `now` and return its end timestamp.
 * Supports both same-day (09:00-17:00) and overnight (22:00-07:00) spans.
 */
export function evaluateSchedule(schedule, now = new Date()) {
  if (!schedule || !schedule.enabled) return null;
  const days = Array.isArray(schedule.days) ? schedule.days : [];
  if (days.length === 0) return null;

  const startMin = parseTimeToMinutes(schedule.startTime);
  const endMin = parseTimeToMinutes(schedule.endTime);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const todayDay = now.getDay();

  // Same-day window (e.g. 09:00 -> 17:00)
  if (startMin < endMin) {
    if (!days.includes(todayDay)) return null;
    if (nowMin >= startMin && nowMin < endMin) {
      const end = new Date(now);
      end.setHours(Math.floor(endMin / 60), endMin % 60, 0, 0);
      return {
        id: schedule.id,
        name: schedule.name || 'Scheduled Focus',
        endsAt: end.getTime(),
        source: 'schedule'
      };
    }
    return null;
  }

  // Overnight window (e.g. 22:00 -> 07:00) or 24h (startMin === endMin)
  if (startMin > endMin) {
    // Late evening part (today's schedule)
    if (nowMin >= startMin && days.includes(todayDay)) {
      const end = new Date(now);
      end.setDate(end.getDate() + 1);
      end.setHours(Math.floor(endMin / 60), endMin % 60, 0, 0);
      return {
        id: schedule.id,
        name: schedule.name || 'Scheduled Focus',
        endsAt: end.getTime(),
        source: 'schedule'
      };
    }
    // Early morning tail (yesterday's schedule)
    const yesterdayDay = (todayDay + 6) % 7;
    if (nowMin < endMin && days.includes(yesterdayDay)) {
      const end = new Date(now);
      end.setHours(Math.floor(endMin / 60), endMin % 60, 0, 0);
      return {
        id: schedule.id,
        name: schedule.name || 'Scheduled Focus',
        endsAt: end.getTime(),
        source: 'schedule'
      };
    }
    return null;
  }

  // startMin === endMin -> all day on selected days
  if (days.includes(todayDay)) {
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    return {
      id: schedule.id,
      name: schedule.name || 'All-Day Focus',
      endsAt: end.getTime(),
      source: 'schedule'
    };
  }
  return null;
}

/**
 * Evaluate periodic break status (relative to wall clock cycle).
 */
export function evaluatePeriodicBreak(settings, now = new Date()) {
  const b = settings.breaks || DEFAULT_SETTINGS.breaks;
  if (!b.periodicEnabled) return null;
  const workMin = Math.max(5, Number(b.periodicWorkMin) || 55);
  const breakMin = Math.max(1, Number(b.periodicBreakMin) || 5);
  const cycleMs = (workMin + breakMin) * 60 * 1000;
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const elapsedInDay = now.getTime() - dayStart.getTime();
  const posInCycle = elapsedInDay % cycleMs;
  const workMs = workMin * 60 * 1000;

  if (posInCycle >= workMs) {
    const remainingMs = cycleMs - posInCycle;
    return {
      type: 'periodic',
      endsAt: now.getTime() + remainingMs
    };
  }
  return null;
}

/**
 * Compute the overall active focus state right now.
 */
export function getFocusState(settings, runtime, now = new Date()) {
  const s = mergeSettings(settings);
  const r = { ...DEFAULT_RUNTIME, ...(runtime || {}) };
  const nowMs = now.getTime();

  // Active on-demand Detox session
  const detoxActive =
    r.activeDetox && r.activeDetox.endsAt > nowMs
      ? {
          id: 'detox',
          name: r.activeDetox.label || 'Detox Session',
          endsAt: r.activeDetox.endsAt,
          source: 'detox'
        }
      : null;

  // Active scheduled lockouts
  const activeSchedules = [];
  if (s.masterEnabled) {
    for (const sched of s.schedules || []) {
      const match = evaluateSchedule(sched, now);
      if (match) activeSchedules.push(match);
    }
  }

  // Active manual/emergency break
  let activeBreak = null;
  if (r.activeBreak && r.activeBreak.endsAt > nowMs) {
    activeBreak = r.activeBreak;
  }

  // Combine Detox + Schedules
  const reasons = [];
  if (detoxActive) reasons.push(detoxActive);
  for (const sc of activeSchedules) reasons.push(sc);

  const isScheduledOrDetox = reasons.length > 0;

  // Periodic break only applies when focus is active and no manual break is running
  if (!activeBreak && isScheduledOrDetox) {
    activeBreak = evaluatePeriodicBreak(s, now);
  }

  // Latest end time among active reasons
  let endsAt = null;
  let primaryReason = null;
  for (const item of reasons) {
    if (!endsAt || item.endsAt > endsAt) {
      endsAt = item.endsAt;
      primaryReason = item;
    }
  }

  const isBlocking = isScheduledOrDetox && !activeBreak;
  const isStrictLocked = Boolean(s.strictMode?.enabled && isScheduledOrDetox);

  // Check exceeded usage rules for today
  const dateKey = getDateKey(now);
  const todayUsage = (r.usageByDate && r.usageByDate[dateKey]) || {};
  const exceededUsageDomains = [];
  if (s.masterEnabled) {
    for (const rule of s.usageRules || []) {
      if (!rule.enabled || !rule.domain) continue;
      const dom = normalizeDomain(rule.domain);
      const stat = todayUsage[dom] || { seconds: 0, opens: 0 };
      const overTime = rule.maxMinutesPerDay > 0 && stat.seconds >= rule.maxMinutesPerDay * 60;
      const overOpens = rule.maxOpensPerDay > 0 && stat.opens >= rule.maxOpensPerDay;
      if (overTime || overOpens) {
        const midnight = new Date(now);
        midnight.setHours(24, 0, 0, 0);
        exceededUsageDomains.push({
          domain: dom,
          reason: overTime
            ? `Daily limit reached (${rule.maxMinutesPerDay}m)`
            : `Daily opens reached (${rule.maxOpensPerDay})`,
          endsAt: midnight.getTime()
        });
      }
    }
  }

  const emergencyUsedToday = (r.emergencyBreaksUsed && r.emergencyBreaksUsed[dateKey]) || 0;
  const emergencyRemaining = Math.max(
    0,
    (s.breaks?.emergencyMaxPerDay ?? 2) - emergencyUsedToday
  );

  return {
    masterEnabled: s.masterEnabled,
    isBlocking,
    isScheduledOrDetox,
    isStrictLocked: isStrictLocked || Boolean(s.strictMode?.enabled && exceededUsageDomains.length > 0),
    activeBreak,
    primaryReason,
    reasons,
    endsAt,
    exceededUsageDomains,
    emergencyRemaining,
    dateKey
  };
}

/**
 * Determine what action should be applied to a specific URL right now.
 * Returns:
 *   { action: 'none' }
 *   { action: 'hide-feed', target: 'youtube-home' | 'youtube-shorts' | 'instagram-feed' | 'instagram-reels' | 'instagram-explore', reason, endsAt }
 *   { action: 'block-full', reason, endsAt }
 */
export function evaluateUrlPolicy(urlStr, settings, runtime, now = new Date()) {
  const s = mergeSettings(settings);
  const state = getFocusState(s, runtime, now);
  const domain = extractDomainFromUrl(urlStr);
  if (!domain) return { action: 'none', state };

  let pathname = '/';
  try {
    pathname = new URL(urlStr).pathname || '/';
  } catch {
    return { action: 'none', state };
  }

  // 1. Check usage-based lockout (applies whenever masterEnabled is true and not on break)
  if (!state.activeBreak && state.exceededUsageDomains.length > 0) {
    for (const ex of state.exceededUsageDomains) {
      if (domain === ex.domain || domain.endsWith('.' + ex.domain)) {
        return {
          action: 'block-full',
          reason: ex.reason,
          endsAt: ex.endsAt,
          state
        };
      }
    }
  }

  // 2. If not currently in an active blocking window (or on a break), allow
  if (!state.isBlocking) {
    return { action: 'none', state };
  }

  const reasonName = state.primaryReason?.name || 'Focus Mode';
  const endsAt = state.endsAt;

  // 3. Allowlist Mode: block everything NOT in allowedDomains
  if (s.blockingMode === 'allowlist') {
    const allowed = (s.allowedDomains || []).some((p) => urlMatchesPattern(urlStr, p));
    if (!allowed) {
      return {
        action: 'block-full',
        reason: `${reasonName} (Allowlist Mode)`,
        endsAt,
        state
      };
    }
    return { action: 'none', state };
  }

  // 4. Blocklist Mode: surgical YouTube / Instagram feed hiding + custom blocked sites
  if (domain === 'youtube.com' || domain === 'm.youtube.com') {
    if (s.feeds.youtubeFullSite) {
      return { action: 'block-full', reason: reasonName, endsAt, state };
    }
    if (s.feeds.youtubeShorts && pathname.startsWith('/shorts')) {
      return { action: 'block-full', target: 'youtube-shorts', reason: `${reasonName} · YouTube Shorts`, endsAt, state };
    }
    if (s.feeds.youtubeHome && (pathname === '/' || pathname === '' || pathname === '/feed/recommended')) {
      return { action: 'hide-feed', target: 'youtube-home', reason: `${reasonName} · YouTube Home`, endsAt, state };
    }
    // Even on other YouTube pages (watch/search), still hide Shorts shelves if youtubeShorts is enabled
    if (s.feeds.youtubeShorts) {
      return { action: 'hide-shorts-shelf', target: 'youtube-shorts-shelf', reason: reasonName, endsAt, state };
    }
    return { action: 'none', state };
  }

  if (domain === 'instagram.com') {
    if (s.feeds.instagramFullSite) {
      return { action: 'block-full', reason: reasonName, endsAt, state };
    }
    if (s.feeds.instagramReels && (pathname.startsWith('/reels') || pathname.startsWith('/reel/'))) {
      return { action: 'block-full', target: 'instagram-reels', reason: `${reasonName} · Instagram Reels`, endsAt, state };
    }
    if (s.feeds.instagramExplore && pathname.startsWith('/explore')) {
      return { action: 'block-full', target: 'instagram-explore', reason: `${reasonName} · Instagram Explore`, endsAt, state };
    }
    if (s.feeds.instagramFeed && (pathname === '/' || pathname === '')) {
      return { action: 'hide-feed', target: 'instagram-feed', reason: `${reasonName} · Instagram Feed`, endsAt, state };
    }
    return { action: 'none', state };
  }

  // Custom blocked sites
  const matchedBlock = (s.blockedSites || []).some((p) => urlMatchesPattern(urlStr, p));
  if (matchedBlock) {
    return { action: 'block-full', reason: reasonName, endsAt, state };
  }

  return { action: 'none', state };
}

/**
 * Strict Mode Circumvention Check (Lock Me Out style):
 * While a strict lockout is active, stricter changes are allowed,
 * but lenient changes are rejected.
 */
export function validateStrictSettingsChange(oldSettings, newSettings, runtime, now = new Date()) {
  const prev = mergeSettings(oldSettings);
  const next = mergeSettings(newSettings);
  const state = getFocusState(prev, runtime, now);

  if (!state.isStrictLocked) {
    return { allowed: true };
  }

  // Cannot disable master switch
  if (prev.masterEnabled && !next.masterEnabled) {
    return { allowed: false, reason: 'Cannot turn off Focus Mode while Strict Mode is active.' };
  }

  // Cannot turn off Strict Mode itself
  if (prev.strictMode.enabled && !next.strictMode.enabled) {
    return { allowed: false, reason: 'Cannot disable Strict Mode during an active lockout.' };
  }

  // Cannot switch from stricter allowlist mode back to blocklist mode
  if (prev.blockingMode === 'allowlist' && next.blockingMode !== 'allowlist') {
    return { allowed: false, reason: 'Cannot leave Allowlist Mode during an active lockout.' };
  }

  // Cannot turn off any currently-enabled feed hide toggles
  for (const key of Object.keys(prev.feeds)) {
    if (prev.feeds[key] && !next.feeds[key]) {
      return { allowed: false, reason: 'Cannot unhide feeds during a strict lockout.' };
    }
  }

  // Cannot remove any blocked site
  const nextBlockedSet = new Set((next.blockedSites || []).map(normalizeDomain));
  for (const site of prev.blockedSites || []) {
    const norm = normalizeDomain(site);
    if (norm && !nextBlockedSet.has(norm)) {
      return { allowed: false, reason: `Cannot remove "${norm}" from blocked sites during a strict lockout.` };
    }
  }

  // In allowlist mode, cannot add new allowed domains
  if (prev.blockingMode === 'allowlist') {
    const prevAllowedSet = new Set((prev.allowedDomains || []).map(normalizeDomain));
    for (const dom of next.allowedDomains || []) {
      const norm = normalizeDomain(dom);
      if (norm && !prevAllowedSet.has(norm)) {
        return { allowed: false, reason: `Cannot add "${norm}" to the allowlist during a strict lockout.` };
      }
    }
  }

  // Cannot disable or shorten any currently active schedule
  for (const prevSched of prev.schedules || []) {
    const wasActive = evaluateSchedule(prevSched, now);
    if (!wasActive) continue;
    const match = (next.schedules || []).find((x) => x.id === prevSched.id);
    if (!match || !match.enabled) {
      return { allowed: false, reason: `Cannot disable active schedule "${prevSched.name}" during a strict lockout.` };
    }
    const stillActive = evaluateSchedule(match, now);
    if (!stillActive || stillActive.endsAt < wasActive.endsAt) {
      return { allowed: false, reason: `Cannot shorten active schedule "${prevSched.name}" during a strict lockout.` };
    }
  }

  // Cannot relax enabled usage rules
  for (const prevRule of prev.usageRules || []) {
    if (!prevRule.enabled) continue;
    const match = (next.usageRules || []).find((x) => x.id === prevRule.id);
    if (!match || !match.enabled) {
      return { allowed: false, reason: `Cannot disable usage limit for "${prevRule.domain}" during a strict lockout.` };
    }
    if (prevRule.maxMinutesPerDay > 0 && (match.maxMinutesPerDay === 0 || match.maxMinutesPerDay > prevRule.maxMinutesPerDay)) {
      return { allowed: false, reason: `Cannot increase time limit for "${prevRule.domain}" during a strict lockout.` };
    }
  }

  // Cannot increase emergency break allowances
  if (
    (!prev.breaks.emergencyEnabled && next.breaks.emergencyEnabled) ||
    next.breaks.emergencyMaxPerDay > prev.breaks.emergencyMaxPerDay ||
    next.breaks.emergencyDurationMin > prev.breaks.emergencyDurationMin
  ) {
    return { allowed: false, reason: 'Cannot expand emergency breaks during a strict lockout.' };
  }

  return { allowed: true };
}

/**
 * Pick a calm picture based on user preference.
 */
export function pickCalmPicture(mode = 'rotate-daily', now = new Date()) {
  const byId = CALM_PICTURES.find((p) => p.id === mode);
  if (byId) return byId;
  if (mode === 'rotate-visit') {
    return CALM_PICTURES[Math.floor(Math.random() * CALM_PICTURES.length)];
  }
  // Default: rotate daily deterministically
  const dayNumber = Math.floor(now.getTime() / 86400000);
  return CALM_PICTURES[dayNumber % CALM_PICTURES.length];
}

/**
 * Format milliseconds into human-readable countdown "2h 14m 05s".
 */
export function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  }
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

/**
 * Format seconds into compact duration like "1h 24m" or "12m".
 */
export function formatDuration(seconds) {
  const mins = Math.floor((seconds || 0) / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${Math.max(0, Math.floor(seconds || 0))}s`;
}

/**
 * Generate a random alphanumeric challenge string for Strict Mode friction unlock.
 */
export function generateChallengeString(length = 36) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Legacy unsalted SHA-256 hash (kept only to verify PINs saved by older versions).
 */
async function legacyHashPin(pin) {
  const data = new TextEncoder().encode(String(pin));
  const hashBuf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const toHex = (buf) =>
  Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const fromHex = (hex) => new Uint8Array((hex.match(/../g) || []).map((h) => parseInt(h, 16)));

const PBKDF2_ITERATIONS = 210000;

async function pbkdf2(pin, saltBytes, iterations) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(pin)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    key,
    256
  );
}

/**
 * Hash a PIN/passphrase with a random salt and PBKDF2-SHA256.
 * Format: pbkdf2$<iterations>$<saltHex>$<hashHex>
 */
export async function hashPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await pbkdf2(pin, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(bits)}`;
}

/**
 * Check a PIN against a stored hash (new PBKDF2 format or legacy SHA-256).
 */
export async function verifyPin(pin, stored) {
  if (!stored) return false;
  if (stored.startsWith('pbkdf2$')) {
    const [, iter, saltHex, hashHex] = stored.split('$');
    const bits = toHex(await pbkdf2(pin, fromHex(saltHex), Number(iter)));
    let diff = bits.length ^ hashHex.length;
    for (let k = 0; k < bits.length; k++) diff |= bits.charCodeAt(k) ^ (hashHex.charCodeAt(k) || 0);
    return diff === 0;
  }
  return (await legacyHashPin(pin)) === stored;
}

/**
 * Deep-merge saved settings with defaults so missing keys never crash.
 */
export function mergeSettings(saved) {
  if (!saved || typeof saved !== 'object') {
    return structuredClone(DEFAULT_SETTINGS);
  }
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    feeds: { ...DEFAULT_SETTINGS.feeds, ...(saved.feeds || {}) },
    breaks: { ...DEFAULT_SETTINGS.breaks, ...(saved.breaks || {}) },
    strictMode: { ...DEFAULT_SETTINGS.strictMode, ...(saved.strictMode || {}) },
    blockedSites: Array.isArray(saved.blockedSites) ? saved.blockedSites : [...DEFAULT_SETTINGS.blockedSites],
    allowedDomains: Array.isArray(saved.allowedDomains) ? saved.allowedDomains : [...DEFAULT_SETTINGS.allowedDomains],
    schedules: Array.isArray(saved.schedules) ? saved.schedules : structuredClone(DEFAULT_SETTINGS.schedules),
    usageRules: Array.isArray(saved.usageRules) ? saved.usageRules : structuredClone(DEFAULT_SETTINGS.usageRules)
  };
}
