import { CALM_PICTURES, DEFAULT_SETTINGS, DEFAULT_RUNTIME } from './defaults.js';

const UNLOCK_STRICTNESS = {
  challenge: 1,
  pin: 2,
  none: 3
};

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
  let s = input.trim().toLowerCase().slice(0, 253);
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
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const full = (host + u.pathname + u.search).toLowerCase();
    if (clean.includes('/')) {
      return full.includes(clean);
    }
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

  // Overnight window (e.g. 22:00 -> 07:00)
  if (startMin > endMin) {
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

  const detoxActive =
    r.activeDetox && r.activeDetox.endsAt > nowMs
      ? {
          id: 'detox',
          name: r.activeDetox.label || 'Detox Session',
          endsAt: r.activeDetox.endsAt,
          source: 'detox'
        }
      : null;

  const activeSchedules = [];
  if (s.masterEnabled) {
    for (const sched of s.schedules || []) {
      const match = evaluateSchedule(sched, now);
      if (match) activeSchedules.push(match);
    }
  }

  let activeBreak = null;
  if (r.activeBreak && r.activeBreak.endsAt > nowMs) {
    activeBreak = r.activeBreak;
  }

  const reasons = [];
  if (detoxActive) reasons.push(detoxActive);
  for (const sc of activeSchedules) reasons.push(sc);

  const isScheduledOrDetox = reasons.length > 0;

  if (!activeBreak && isScheduledOrDetox) {
    activeBreak = evaluatePeriodicBreak(s, now);
  }

  let endsAt = null;
  let primaryReason = null;
  for (const item of reasons) {
    if (!endsAt || item.endsAt > endsAt) {
      endsAt = item.endsAt;
      primaryReason = item;
    }
  }

  const dateKey = getDateKey(now);
  const isRestingTonight = Boolean(r.sky?.evenings?.[dateKey]?.rest);
  const isBlocking = isScheduledOrDetox && !activeBreak && !isRestingTonight;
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

  const isStrictLocked = Boolean(
    s.strictMode?.enabled && ((isScheduledOrDetox && !isRestingTonight) || exceededUsageDomains.length > 0)
  );

  const emergencyUsedToday = (r.emergencyBreaksUsed && r.emergencyBreaksUsed[dateKey]) || 0;
  const emergencyRemaining = Math.max(
    0,
    (s.breaks?.emergencyMaxPerDay ?? 2) - emergencyUsedToday
  );

  return {
    masterEnabled: s.masterEnabled,
    isBlocking,
    isRestingTonight,
    isScheduledOrDetox,
    isStrictLocked,
    activeBreak,
    primaryReason,
    reasons,
    endsAt,
    exceededUsageDomains,
    emergencyRemaining,
    dateKey
  };
}

function isDomainPutBack(domain, runtime, nowMs) {
  const map = runtime?.sky?.putBackUntil;
  if (!map || typeof map !== 'object' || !domain) return false;
  for (const [host, until] of Object.entries(map)) {
    const clean = normalizeDomain(host);
    if (!clean || Number(until) <= nowMs) continue;
    if (domain === clean || domain.endsWith('.' + clean)) return true;
    // Match m.youtube.com <-> youtube.com, m.instagram.com <-> instagram.com, twitter.com <-> x.com
    if (clean === 'x.com' && (domain === 'twitter.com' || domain.endsWith('.twitter.com'))) return true;
  }
  return false;
}

/**
 * Determine what action should be applied to a specific URL right now.
 */
export function evaluateUrlPolicy(urlStr, settings, runtime, now = new Date()) {
  const s = mergeSettings(settings);
  const state = getFocusState(s, runtime, now);
  const domain = extractDomainFromUrl(urlStr);
  if (!domain) return { action: 'none', state };

  let pathname = '/';
  try {
    pathname = (new URL(urlStr).pathname || '/').toLowerCase();
  } catch {
    return { action: 'none', state };
  }

  // 1. Check usage-based lockout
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

  // 1b. Check if this window was explicitly put back ("Open it for tonight") under Curtain or Breath mode
  if (isDomainPutBack(domain, runtime, now.getTime())) {
    return { action: 'none', putBack: true, state };
  }

  // 2. If not currently blocking (or on break), check Mindful Intention Pause sites (when masterEnabled)
  if (!state.isBlocking) {
    if (s.masterEnabled && !state.activeBreak && !state.isRestingTonight) {
      const matchedPause = (s.mindfulPauseSites || []).some((p) => urlMatchesPattern(urlStr, p));
      if (matchedPause) {
        return {
          action: 'mindful-pause',
          pauseSec: Math.max(3, Math.min(30, Number(s.mindfulPauseSec) || 8)),
          reason: 'Mindful Intention Pause',
          state
        };
      }
    }
    return { action: 'none', state };
  }

  const reasonName = state.primaryReason?.name || 'Focus Mode';
  const endsAt = state.endsAt;

  // 3. Allowlist Mode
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

  // 4. Blocklist Mode: surgical YouTube / Instagram / LinkedIn / X feed hiding + custom blocked sites
  if (domain === 'youtube.com' || domain === 'm.youtube.com') {
    if (s.feeds.youtubeFullSite) {
      return { action: 'block-full', reason: reasonName, endsAt, state };
    }
    if (s.feeds.youtubeShorts && (pathname === '/shorts' || pathname.startsWith('/shorts/'))) {
      return {
        action: 'block-full',
        target: 'youtube-shorts',
        reason: `${reasonName} · YouTube Shorts`,
        endsAt,
        state
      };
    }
    if (s.feeds.youtubeHome && (pathname === '/' || pathname === '' || pathname === '/feed/recommended')) {
      return {
        action: 'hide-feed',
        target: 'youtube-home',
        reason: `${reasonName} · YouTube Home`,
        endsAt,
        state
      };
    }
    if (s.feeds.youtubeShorts || s.feeds.youtubeRecommendations || s.feeds.youtubeComments) {
      return { action: 'hide-shorts-shelf', target: 'youtube-clean', reason: reasonName, endsAt, state };
    }
    return { action: 'none', state };
  }

  if (domain === 'instagram.com' || domain === 'm.instagram.com') {
    if (s.feeds.instagramFullSite) {
      return { action: 'block-full', reason: reasonName, endsAt, state };
    }
    if (
      s.feeds.instagramReels &&
      (pathname === '/reels' || pathname.startsWith('/reels/') || pathname.startsWith('/reel/'))
    ) {
      return {
        action: 'block-full',
        target: 'instagram-reels',
        reason: `${reasonName} · Instagram Reels`,
        endsAt,
        state
      };
    }
    if (s.feeds.instagramExplore && (pathname === '/explore' || pathname.startsWith('/explore/'))) {
      return {
        action: 'block-full',
        target: 'instagram-explore',
        reason: `${reasonName} · Instagram Explore`,
        endsAt,
        state
      };
    }
    if (s.feeds.instagramFeed && (pathname === '/' || pathname === '')) {
      return {
        action: 'hide-feed',
        target: 'instagram-feed',
        reason: `${reasonName} · Instagram Feed`,
        endsAt,
        state
      };
    }
    return { action: 'none', state };
  }

  // LinkedIn surgical feed hiding (leaves Jobs, Messaging, Profile working)
  if (domain === 'linkedin.com' && s.feeds.linkedinFeed) {
    if (pathname === '/' || pathname === '' || pathname === '/feed' || pathname === '/feed/') {
      return {
        action: 'hide-feed',
        target: 'linkedin-feed',
        reason: `${reasonName} · LinkedIn Feed`,
        endsAt,
        state
      };
    }
  }

  // X / Twitter surgical Home feed hiding (only applies if user removed x.com from full blockedSites or enabled xFeed)
  if ((domain === 'x.com' || domain === 'twitter.com') && s.feeds.xFeed) {
    if (pathname === '/' || pathname === '' || pathname === '/home' || pathname === '/home/') {
      return {
        action: 'hide-feed',
        target: 'x-feed',
        reason: `${reasonName} · X Home Feed`,
        endsAt,
        state
      };
    }
  }

  // Custom blocked sites
  const matchedBlock = (s.blockedSites || []).some((p) => urlMatchesPattern(urlStr, p));
  if (matchedBlock) {
    return { action: 'block-full', reason: reasonName, endsAt, state };
  }

  // Mindful Intention Pause sites (also works during active focus for sites not in blockedSites)
  const matchedPause = (s.mindfulPauseSites || []).some((p) => urlMatchesPattern(urlStr, p));
  if (matchedPause) {
    return {
      action: 'mindful-pause',
      pauseSec: Math.max(3, Math.min(30, Number(s.mindfulPauseSec) || 8)),
      reason: 'Mindful Intention Pause',
      state
    };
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

  if (prev.masterEnabled && !next.masterEnabled) {
    return { allowed: false, reason: 'Cannot turn off Focus Mode while Strict Mode is active.' };
  }

  if (prev.strictMode.enabled && !next.strictMode.enabled) {
    return { allowed: false, reason: 'Cannot disable Strict Mode during an active lockout.' };
  }

  const ANSWER_RANK = { soft: 1, breath: 2, full: 3 };
  if ((ANSWER_RANK[next.windowAnswer] || 3) < (ANSWER_RANK[prev.windowAnswer] || 3)) {
    return { allowed: false, reason: 'Cannot open shutters to a softer mode while Strict Mode is active.' };
  }

  // Cannot weaken unlockMethod (none > pin > challenge)
  const prevRank = UNLOCK_STRICTNESS[prev.strictMode.unlockMethod] || 1;
  const nextRank = UNLOCK_STRICTNESS[next.strictMode.unlockMethod] || 1;
  if (nextRank < prevRank) {
    return { allowed: false, reason: 'Cannot weaken Strict Mode unlock method during an active lockout.' };
  }

  // Cannot weaken challenge length/cooldown or replace PIN during active lockout
  if (next.strictMode.challengeLength < prev.strictMode.challengeLength) {
    return { allowed: false, reason: 'Cannot shorten the challenge length during a strict lockout.' };
  }
  if (next.strictMode.challengeCooldownSec < prev.strictMode.challengeCooldownSec) {
    return { allowed: false, reason: 'Cannot shorten the challenge cooldown during a strict lockout.' };
  }
  if (prev.strictMode.pinHash && next.strictMode.pinHash !== prev.strictMode.pinHash) {
    return { allowed: false, reason: 'Cannot change or clear the Strict Mode PIN during an active lockout.' };
  }

  if (prev.blockingMode === 'allowlist' && next.blockingMode !== 'allowlist') {
    return { allowed: false, reason: 'Cannot leave Allowlist Mode during an active lockout.' };
  }

  for (const key of Object.keys(prev.feeds)) {
    if (prev.feeds[key] && !next.feeds[key]) {
      return { allowed: false, reason: 'Cannot unhide feeds during a strict lockout.' };
    }
  }

  const nextBlockedSet = new Set((next.blockedSites || []).map(normalizeDomain));
  for (const site of prev.blockedSites || []) {
    const norm = normalizeDomain(site);
    if (norm && !nextBlockedSet.has(norm)) {
      return { allowed: false, reason: `Cannot remove "${norm}" from blocked sites during a strict lockout.` };
    }
  }

  const nextPauseSet = new Set((next.mindfulPauseSites || []).map(normalizeDomain));
  for (const site of prev.mindfulPauseSites || []) {
    const norm = normalizeDomain(site);
    if (norm && !nextPauseSet.has(norm) && !nextBlockedSet.has(norm)) {
      return { allowed: false, reason: `Cannot remove "${norm}" from Mindful Pause sites during a strict lockout.` };
    }
  }

  if (prev.blockingMode === 'allowlist') {
    const prevAllowedSet = new Set((prev.allowedDomains || []).map(normalizeDomain));
    for (const dom of next.allowedDomains || []) {
      const norm = normalizeDomain(dom);
      if (norm && !prevAllowedSet.has(norm)) {
        return { allowed: false, reason: `Cannot add "${norm}" to the allowlist during a strict lockout.` };
      }
    }
  }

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

  for (const prevRule of prev.usageRules || []) {
    if (!prevRule.enabled) continue;
    const match = (next.usageRules || []).find((x) => x.id === prevRule.id);
    if (!match || !match.enabled) {
      return { allowed: false, reason: `Cannot disable usage limit for "${prevRule.domain}" during a strict lockout.` };
    }
    if (
      prevRule.maxMinutesPerDay > 0 &&
      (match.maxMinutesPerDay === 0 || match.maxMinutesPerDay > prevRule.maxMinutesPerDay)
    ) {
      return { allowed: false, reason: `Cannot increase time limit for "${prevRule.domain}" during a strict lockout.` };
    }
    if (
      prevRule.maxOpensPerDay > 0 &&
      (match.maxOpensPerDay === 0 || match.maxOpensPerDay > prevRule.maxOpensPerDay)
    ) {
      return { allowed: false, reason: `Cannot increase opens limit for "${prevRule.domain}" during a strict lockout.` };
    }
  }

  if (
    (!prev.breaks.emergencyEnabled && next.breaks.emergencyEnabled) ||
    next.breaks.emergencyMaxPerDay > prev.breaks.emergencyMaxPerDay ||
    next.breaks.emergencyDurationMin > prev.breaks.emergencyDurationMin
  ) {
    return { allowed: false, reason: 'Cannot expand emergency breaks during a strict lockout.' };
  }

  if (
    (!prev.breaks.periodicEnabled && next.breaks.periodicEnabled) ||
    (prev.breaks.periodicEnabled &&
      (next.breaks.periodicBreakMin > prev.breaks.periodicBreakMin ||
        next.breaks.periodicWorkMin < prev.breaks.periodicWorkMin))
  ) {
    return { allowed: false, reason: 'Cannot widen periodic breaks during a strict lockout.' };
  }

  if (
    (!prev.breaks.hardPauseEnabled && next.breaks.hardPauseEnabled) ||
    next.breaks.hardPauseDurationMin > prev.breaks.hardPauseDurationMin ||
    next.breaks.hardPauseCodeLength < prev.breaks.hardPauseCodeLength ||
    next.breaks.hardPauseCooldownSec < prev.breaks.hardPauseCooldownSec
  ) {
    return { allowed: false, reason: 'Cannot make the 15-minute Hard-Task Pause easier during a strict lockout.' };
  }

  return { allowed: true };
}

/**
 * Compute a plain-English hint showing when the user's next scheduled focus window starts.
 */
export function getNextScheduleText(settings, now = new Date()) {
  const s = mergeSettings(settings);
  if (!s.masterEnabled) return 'Schedules paused';
  const enabledSchedules = (s.schedules || []).filter((sc) => sc && sc.enabled && Array.isArray(sc.days) && sc.days.length > 0);
  if (enabledSchedules.length === 0) return 'No recurring schedule set';

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const todayDay = now.getDay();

  let bestDeltaMin = Infinity;
  let bestLabel = '';

  for (const sc of enabledSchedules) {
    const startMin = parseTimeToMinutes(sc.startTime);
    for (let offset = 0; offset <= 7; offset++) {
      const checkDay = (todayDay + offset) % 7;
      if (!sc.days.includes(checkDay)) continue;
      if (offset === 0 && startMin <= nowMin) continue;
      const delta = offset * 1440 + (startMin - nowMin);
      if (delta > 0 && delta < bestDeltaMin) {
        bestDeltaMin = delta;
        const d = new Date(now);
        d.setDate(d.getDate() + offset);
        d.setHours(Math.floor(startMin / 60), startMin % 60, 0, 0);
        const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        const dayPrefix = offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : dayNames[checkDay];
        bestLabel = `Next focus: ${dayPrefix} at ${timeStr}`;
      }
    }
  }

  return bestLabel || 'Free time';
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function isValidCustomImageDataUrl(url) {
  return typeof url === 'string' && url.length <= 600000 && SAFE_DATA_IMAGE_RE.test(url);
}

/**
 * Pick a calm picture based on user preference (supports both bundled & custom uploaded images).
 */
export function pickCalmPicture(mode = 'rotate-daily', now = new Date(), customPictures = []) {
  const validCustom = Array.isArray(customPictures)
    ? customPictures.filter((p) => p && p.id && isValidCustomImageDataUrl(p.dataUrl))
    : [];
  const allPictures = [...CALM_PICTURES, ...validCustom];

  const byId = allPictures.find((p) => p.id === mode);
  if (byId) return byId;
  if (mode === 'rotate-visit') {
    const rand = new Uint32Array(1);
    crypto.getRandomValues(rand);
    return allPictures[rand[0] % allPictures.length];
  }
  const dayNumber = Math.floor(now.getTime() / 86400000);
  return allPictures[dayNumber % allPictures.length];
}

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

export function formatDuration(seconds) {
  const mins = Math.floor((seconds || 0) / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${Math.max(0, Math.floor(seconds || 0))}s`;
}

/**
 * Generate a cryptographically random challenge string for Strict Mode friction unlock.
 */
export function generateChallengeString(length = 36) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const clamped = Math.max(12, Math.min(80, Number(length) || 36));
  const bytes = new Uint8Array(clamped);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < clamped; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex) {
  const clean = String(hex || '');
  if (clean.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Hash a PIN/passphrase with PBKDF2-SHA256 (100,000 iterations + random 16-byte salt).
 * Format: "pbkdf2$<saltHex>$<derivedHex>"
 */
export async function hashPin(pin) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMat = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(pin)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    keyMat,
    256
  );
  return `pbkdf2$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

/**
 * Verify a candidate PIN against a stored PBKDF2 hash (constant-time).
 */
export async function verifyPin(pin, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false;
  const salt = hexToBytes(parts[1]);
  const expectedHex = parts[2];
  if (salt.length !== 16 || expectedHex.length !== 64) return false;

  const keyMat = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(pin)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    keyMat,
    256
  );
  const actualHex = bytesToHex(new Uint8Array(bits));
  return constantTimeEqual(actualHex, expectedHex);
}

/**
 * Resolve which blocked-site screen theme should render ('classic' or 'sky').
 */
export function resolveOverlayTheme(settings) {
  const ot = settings?.overlayTheme;
  if (ot === 'classic' || ot === 'art') return 'classic';
  if (ot === 'sky') return 'sky';
  return settings?.uiTheme === 'sky' ? 'sky' : 'classic';
}

/**
 * Deep-merge saved settings with defaults and sanitize bounds.
 */
export function mergeSettings(saved) {
  if (!saved || typeof saved !== 'object') {
    return structuredClone(DEFAULT_SETTINGS);
  }
  const blockedSites = Array.isArray(saved.blockedSites)
    ? saved.blockedSites.map(normalizeDomain).filter(Boolean).slice(0, 500)
    : [...DEFAULT_SETTINGS.blockedSites];
  const allowedDomains = Array.isArray(saved.allowedDomains)
    ? saved.allowedDomains.map(normalizeDomain).filter(Boolean).slice(0, 500)
    : [...DEFAULT_SETTINGS.allowedDomains];
  const mindfulPauseSites = Array.isArray(saved.mindfulPauseSites)
    ? saved.mindfulPauseSites.map(normalizeDomain).filter(Boolean).slice(0, 200)
    : [...DEFAULT_SETTINGS.mindfulPauseSites];
  const schedules = Array.isArray(saved.schedules)
    ? saved.schedules.slice(0, 50)
    : structuredClone(DEFAULT_SETTINGS.schedules);
  const usageRules = Array.isArray(saved.usageRules)
    ? saved.usageRules.slice(0, 100)
    : structuredClone(DEFAULT_SETTINGS.usageRules);
  const customPictures = Array.isArray(saved.customPictures)
    ? saved.customPictures
        .filter((p) => p && typeof p.id === 'string' && isValidCustomImageDataUrl(p.dataUrl))
        .slice(0, 6)
        .map((p) => ({
          id: p.id.slice(0, 64),
          name: String(p.name || 'Custom Picture').trim().slice(0, 60),
          quote: String(p.quote || 'Stay present.').trim().slice(0, 140),
          dataUrl: p.dataUrl
        }))
    : [];

  const mergedStrict = { ...DEFAULT_SETTINGS.strictMode, ...(saved.strictMode || {}) };
  let windowAnswer = saved.windowAnswer;
  if (windowAnswer !== 'soft' && windowAnswer !== 'breath' && windowAnswer !== 'full') {
    windowAnswer = mergedStrict.enabled ? 'full' : 'breath';
  }
  const uiTheme = saved.uiTheme === 'sky' ? 'sky' : 'classic';
  let overlayTheme = 'match';
  if (!saved.uiTheme) {
    overlayTheme = saved.overlayTheme === 'art' || saved.overlayTheme === 'classic' ? 'classic' : 'match';
  } else if (saved.overlayTheme === 'classic' || saved.overlayTheme === 'art') {
    overlayTheme = 'classic';
  } else if (saved.overlayTheme === 'sky') {
    overlayTheme = 'sky';
  }

  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    uiTheme,
    blockingMode: saved.blockingMode === 'allowlist' ? 'allowlist' : 'blocklist',
    windowAnswer,
    overlayTheme,
    mindfulPauseSec: Math.max(3, Math.min(30, Number(saved.mindfulPauseSec) || DEFAULT_SETTINGS.mindfulPauseSec)),
    feeds: { ...DEFAULT_SETTINGS.feeds, ...(saved.feeds || {}) },
    breaks: { ...DEFAULT_SETTINGS.breaks, ...(saved.breaks || {}) },
    strictMode: mergedStrict,
    blockedSites,
    allowedDomains,
    mindfulPauseSites,
    schedules,
    usageRules,
    customPictures
  };
}
