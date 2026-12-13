import { DEFAULT_SKY_RUNTIME } from './defaults.js';
import { getFocusState, mergeSettings, normalizeDomain, parseTimeToMinutes } from './engine.js';

export const HALF = 30;
const MIN = 60_000;
const DAY_MIN = 24 * 60;

export const CW = 1000;
export const CH = 440;
export const RW = 1600;
export const RH = 320;

export const SUGGESTED_SITES = ['youtube.com', 'instagram.com', 'x.com', 'reddit.com', 'tiktok.com'];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* ---------- dates & words ---------- */

export function dateKeyFromMs(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function atMinute(key, minutes) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 0, minutes).getTime();
}

export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dateKeyFromMs(new Date(y, m - 1, d + n, 12).getTime());
}

export function weekdayOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getDay();
}

export function minuteOfDay(ms) {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
}

export function clock(minutesOrMs, isMs = false) {
  const total = isMs ? minuteOfDay(minutesOrMs) : ((minutesOrMs % DAY_MIN) + DAY_MIN) % DAY_MIN;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function minutesToTimeStr(minutes) {
  return clock(minutes, false);
}

export function duration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h && m) return `${h} h ${m} m`;
  if (h) return `${h} h`;
  return `${m} m`;
}

export const starsWord = (n) => (n === 1 ? 'star' : 'stars');

export function starsLine(n) {
  if (n === 0) return 'No stars out yet.';
  return `${n} ${starsWord(n)}. ${duration(n * HALF)} kept.`;
}

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

export function words(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${words(n % 100)}` : ''}`;
  return String(n);
}

export function durationWords(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${words(h)} ${h === 1 ? 'hour' : 'hours'}` : '', m ? `${words(m)} minutes` : ''].filter(Boolean).join(' ');
}

export function eveningAria(weekday, stars, extra) {
  const s = stars === 0 ? 'no stars yet' : `${words(stars)} ${starsWord(stars)}, ${durationWords(stars * HALF)} kept`;
  return `${WEEKDAYS[weekday]}, ${s}${extra ? `, ${extra}` : ''}`;
}

export function daysLabel(days) {
  const set = [...new Set(days)].sort((a, b) => a - b);
  if (set.length === 7) return 'Every day';
  if (set.length === 0) return 'No days';
  if (set.join() === '1,2,3,4,5') return 'Mon–Fri';
  if (set.join() === '0,6') return 'Sat, Sun';
  return [1, 2, 3, 4, 5, 6, 0]
    .filter((d) => set.includes(d))
    .map((d) => WEEKDAYS_SHORT[d])
    .join(', ');
}

/* ---------- host names & warm window glow ---------- */

const HOST_NAMES = {
  'youtube.com': 'YouTube',
  'instagram.com': 'Instagram',
  'x.com': 'X',
  'twitter.com': 'X',
  'reddit.com': 'Reddit',
  'facebook.com': 'Facebook',
  'tiktok.com': 'TikTok',
  'netflix.com': 'Netflix',
  'news.ycombinator.com': 'Hacker News',
  'linkedin.com': 'LinkedIn',
  'twitch.tv': 'Twitch'
};

export function normaliseHost(input) {
  if (!input || typeof input !== 'string') return null;
  let s = input.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#\s]/)[0].replace(/:\d+$/, '');
  if (s === 'localhost') return 'localhost';
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) return null;
  if (s.split('.').some((p) => !p || p.startsWith('-') || p.endsWith('-'))) return null;
  return s;
}

export function siteName(host) {
  const clean = normalizeDomain(host).split('/')[0];
  if (HOST_NAMES[clean]) return HOST_NAMES[clean];
  const parts = clean.split('.');
  const base = parts.length >= 2 ? parts[parts.length - 2] : clean;
  if (!base) return clean || 'Site';
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** Each site glows its own warm colour behind the glass. Amber to apricot: never red. */
export function glowFor(host) {
  let h = 0;
  const s = String(host || '');
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${26 + (h % 22)}, 92%, ${76 + (h % 9)}%)`;
}

/* ---------- sky runtime sanitiser & migration ---------- */

export function ensureSkyRuntime(runtime, realNow = Date.now(), markOnboardedIfExisting = false) {
  const raw = runtime?.sky && typeof runtime.sky === 'object' ? runtime.sky : {};
  const sky = {
    ...structuredClone(DEFAULT_SKY_RUNTIME),
    ...raw,
    evenings: raw.evenings && typeof raw.evenings === 'object' ? { ...raw.evenings } : {},
    sessions: Array.isArray(raw.sessions) ? [...raw.sessions] : [],
    putBackUntil: raw.putBackUntil && typeof raw.putBackUntil === 'object' ? { ...raw.putBackUntil } : {}
  };
  const now = realNow + (Number(sky.clockOffset) || 0);
  if (markOnboardedIfExisting && !sky.onboarded) {
    sky.onboarded = true;
  }
  if (sky.onboarded && !sky.since) {
    const earliest = Object.keys(sky.evenings).sort()[0];
    sky.since = earliest || dateKeyFromMs(now);
  }
  if (!sky.lastTick || !Number.isFinite(sky.lastTick)) {
    sky.lastTick = now;
  }
  return sky;
}

/* ---------- schedule & session intervals ---------- */

export function scheduleSpanMinutes(sched) {
  const start = typeof sched.start === 'number' ? sched.start : parseTimeToMinutes(sched.startTime);
  const end = typeof sched.end === 'number' ? sched.end : parseTimeToMinutes(sched.endTime);
  return [start, end <= start ? end + DAY_MIN : end];
}

export function spanLengthMinutes(start, end) {
  const [a, b] = [start, end <= start ? end + DAY_MIN : end];
  return b - a;
}

function mergeIntervals(list) {
  const out = [];
  for (const iv of [...list].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

export function windowsFor(settings, runtime, key) {
  const s = mergeSettings(settings);
  const sky = runtime?.sky || DEFAULT_SKY_RUNTIME;
  const wd = weekdayOf(key);
  const list = [];

  for (const sc of s.schedules || []) {
    if (sc && sc.enabled && Array.isArray(sc.days) && sc.days.includes(wd)) {
      list.push(scheduleSpanMinutes(sc));
    }
  }
  for (const sess of sky.sessions || []) {
    if (sess && sess.date === key && Number.isFinite(sess.start) && Number.isFinite(sess.end)) {
      list.push([sess.start, sess.end]);
    }
  }
  // Also include activeDetox if started on `key` and not already in sky.sessions
  if (runtime?.activeDetox && runtime.activeDetox.startedAt && runtime.activeDetox.endsAt > runtime.activeDetox.startedAt) {
    const dKey = dateKeyFromMs(runtime.activeDetox.startedAt);
    if (dKey === key) {
      const startM = Math.max(0, Math.round((runtime.activeDetox.startedAt - atMinute(key, 0)) / MIN));
      const endM = Math.max(startM + 5, Math.round((runtime.activeDetox.endsAt - atMinute(key, 0)) / MIN));
      list.push([startM, endM]);
    }
  }
  return mergeIntervals(list);
}

export function slotsFor(ivs) {
  return Math.ceil(ivs.reduce((sum, [a, b]) => sum + (b - a), 0) / HALF);
}

export function starsFrom(kept, slots) {
  return Math.min(slots, Math.floor(kept / HALF + 1e-9));
}

export function slotsOn(settings, runtime, key, today) {
  const sky = runtime?.sky || DEFAULT_SKY_RUNTIME;
  const rec = sky.evenings?.[key];
  const out = rec ? Math.floor(rec.kept / HALF + 1e-9) : 0;
  if (rec && key < today) return Math.max(rec.slots || 0, out);
  return Math.max(slotsFor(windowsFor(settings, runtime, key)), out);
}

export function starsOn(settings, runtime, key, today) {
  const rec = runtime?.sky?.evenings?.[key];
  return rec ? starsFrom(rec.kept || 0, slotsOn(settings, runtime, key, today)) : 0;
}

export function activeDate(settings, runtime, now) {
  const today = dateKeyFromMs(now);
  for (const key of [addDays(today, -1), today]) {
    for (const [a, b] of windowsFor(settings, runtime, key)) {
      if (now >= atMinute(key, a) && now < atMinute(key, b)) {
        return { key, active: true };
      }
    }
  }
  return { key: today, active: false };
}

function openHostsAt(runtime, t) {
  const map = runtime?.sky?.putBackUntil;
  if (!map || typeof map !== 'object') return [];
  return Object.entries(map)
    .filter(([, until]) => Number(until) > t)
    .map(([host]) => host);
}

function isOnBreakAt(runtime, t) {
  const br = runtime?.activeBreak;
  return Boolean(br && t >= (br.startedAt || 0) && t < br.endsAt);
}

export function ensureEvening(settings, runtime, key) {
  if (!runtime.sky) runtime.sky = structuredClone(DEFAULT_SKY_RUNTIME);
  if (!runtime.sky.evenings) runtime.sky.evenings = {};
  if (!runtime.sky.evenings[key]) {
    runtime.sky.evenings[key] = {
      date: key,
      kept: 0,
      slots: slotsFor(windowsFor(settings, runtime, key)),
      rest: false
    };
  }
  return runtime.sky.evenings[key];
}

/**
 * Walk the clock from `lastTick` to `toMs`, accruing kept minutes & 30-min stars inside active focus hours.
 * Mutates `runtime.sky`. Returns stars gained.
 */
export function accrueSky(settings, runtime, realNow = Date.now(), reportAway = false) {
  const s = mergeSettings(settings);
  runtime.sky = ensureSkyRuntime(runtime, realNow, false);
  const sky = runtime.sky;
  const now = realNow + (Number(sky.clockOffset) || 0);
  const from = sky.lastTick;

  if (now <= from) {
    sky.lastTick = Math.min(sky.lastTick, now);
    return 0;
  }

  // Cap catch-up walk at 14 days so corrupt/ancient timestamps never stall the worker
  const safeFrom = Math.max(from, now - 14 * 86400_000);
  let gained = 0;

  if (s.masterEnabled && sky.onboarded) {
    const cache = new Map();
    const wins = (key) => {
      if (!cache.has(key)) cache.set(key, windowsFor(s, runtime, key));
      return cache.get(key);
    };

    for (let t = safeFrom; t < now; ) {
      const next = Math.min(now, Math.floor(t / MIN) * MIN + MIN);
      const today = dateKeyFromMs(t);
      let hit = null;
      for (const key of [addDays(today, -1), today]) {
        for (const [a, b] of wins(key)) {
          if (t >= atMinute(key, a) && t < atMinute(key, b)) hit = key;
        }
      }
      if (hit) {
        const rec = ensureEvening(s, runtime, hit);
        rec.slots = Math.max(slotsFor(wins(hit)), Math.floor((rec.kept || 0) / HALF + 1e-9));
        if (!rec.rest && openHostsAt(runtime, t).length === 0 && !isOnBreakAt(runtime, t)) {
          const before = starsFrom(rec.kept, rec.slots);
          rec.kept = Math.min(rec.slots * HALF, rec.kept + (next - t) / MIN);
          gained += starsFrom(rec.kept, rec.slots) - before;
        }
      }
      t = next;
    }
  }

  // Clean expired putBackUntil entries and old sessions (>62 days)
  for (const [h, until] of Object.entries(sky.putBackUntil || {})) {
    if (Number(until) <= now) delete sky.putBackUntil[h];
  }
  const cutoff = dateKeyFromMs(now - 62 * 86400_000);
  sky.sessions = (sky.sessions || []).filter((sess) => sess && sess.date >= cutoff);

  if (reportAway && gained > 0 && now - safeFrom > 5 * MIN) {
    sky.away = { stars: gained, at: now };
  }
  sky.lastTick = now;
  return gained;
}

function projectAhead(settings, runtime, key, now, need) {
  let remaining = need;
  for (const [a, b] of windowsFor(settings, runtime, key)) {
    const start = Math.max(now, atMinute(key, a));
    const end = atMinute(key, b);
    if (end <= start) continue;
    const avail = (end - start) / MIN;
    if (avail >= remaining - 1e-9) return start + remaining * MIN;
    remaining -= avail;
  }
  return null;
}

export function computeTonight(settings, runtime, realNow = Date.now()) {
  const s = mergeSettings(settings);
  const sky = runtime?.sky || DEFAULT_SKY_RUNTIME;
  const now = realNow + (Number(sky.clockOffset) || 0);
  const { key, active } = activeDate(s, runtime, now);
  const ivs = windowsFor(s, runtime, key);
  const rec = sky.evenings?.[key];
  const today = dateKeyFromMs(now);
  const slots = slotsOn(s, runtime, key, today);
  const kept = rec?.kept ?? 0;
  const stars = starsFrom(kept, slots);
  const startsAt = ivs.length ? atMinute(key, ivs[0][0]) : null;
  const endsAt = ivs.length ? atMinute(key, ivs[ivs.length - 1][1]) : null;
  const focusState = getFocusState(s, runtime, new Date(now));
  const br = focusState.activeBreak;
  const openSites = openHostsAt(runtime, now);

  let phase;
  if (!s.masterEnabled) phase = 'off';
  else if (!ivs.length) phase = 'none';
  else if (rec?.rest) phase = 'rest';
  else if (active && br) phase = 'break';
  else if (active && openSites.length) phase = 'paused';
  else if (active) phase = 'active';
  else if (endsAt !== null && now >= endsAt) phase = 'after';
  else phase = 'before';

  const progress = stars >= slots ? HALF : Math.max(0, kept - stars * HALF);
  const nextStarAt =
    stars < slots && (phase === 'active' || phase === 'before')
      ? projectAhead(s, runtime, key, now, HALF - progress)
      : null;

  const t = {
    now,
    date: key,
    phase,
    slots,
    stars,
    keptShown: stars * HALF,
    progress,
    startsAt,
    endsAt,
    nextStarAt,
    breakUntil: br?.endsAt ?? null,
    breakType: br?.type ?? null,
    breaksLeft: focusState.emergencyRemaining,
    hardPauseAllowed: focusState.emergencyRemaining <= 0 && s.breaks?.hardPauseEnabled !== false,
    openSites,
    isStrictLocked: focusState.isStrictLocked
  };
  t.depth = skyDepth(t, now);
  return t;
}

export function skyDepth(t, now) {
  const m = minuteOfDay(now);
  const nightByClock = m >= 21 * 60 + 30 || m < 5 * 60 + 30;
  if ((t.phase === 'active' || t.phase === 'paused' || t.phase === 'break' || t.phase === 'rest') && t.startsAt && t.endsAt && t.endsAt > t.startsAt) {
    const f = Math.min(1, Math.max(0, (now - t.startsAt) / (t.endsAt - t.startsAt)));
    return 0.12 + 0.88 * f;
  }
  if (t.phase === 'after') return m >= 6 * 60 && m < 17 * 60 ? 0.08 : 1;
  return nightByClock ? 0.95 : 0.04;
}

export function weekOf(key) {
  const monday = addDays(key, -((weekdayOf(key) + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function computeWeekColumns(settings, runtime, realNow = Date.now()) {
  const s = mergeSettings(settings);
  const sky = runtime?.sky || DEFAULT_SKY_RUNTIME;
  const t = computeTonight(s, runtime, realNow);
  const today = dateKeyFromMs(t.now);

  return weekOf(t.date).map((key) => {
    const slots = slotsOn(s, runtime, key, today);
    const isToday = key === t.date;
    const stars = isToday ? t.stars : starsOn(s, runtime, key, today);
    const isFuture = key > t.date;
    const rec = sky.evenings?.[key];
    const before = !rec && !isToday && !isFuture && Boolean(sky.since) && key < sky.since;
    if (before) {
      return { date: key, weekday: weekdayOf(key), slots: 0, stars: 0, cloudy: false, before: true, isToday, isFuture };
    }
    const over = isToday ? t.phase === 'after' || t.phase === 'rest' : !isFuture;
    const cloudy = !isFuture && slots > 0 && stars === 0 && (Boolean(rec?.rest) || (over && key !== sky.since));
    return { date: key, weekday: weekdayOf(key), slots, stars, cloudy, before: false, isToday, isFuture };
  });
}

export function computeMonthStars(settings, runtime, realNow = Date.now()) {
  const s = mergeSettings(settings);
  const sky = runtime?.sky || DEFAULT_SKY_RUNTIME;
  const t = computeTonight(s, runtime, realNow);
  const today = dateKeyFromMs(t.now);
  return Object.keys(sky.evenings || {})
    .filter((k) => k.slice(0, 7) === t.date.slice(0, 7))
    .reduce((sum, k) => sum + (k === t.date ? t.stars : starsOn(s, runtime, k, today)), 0);
}

export function computeMonthNights(settings, runtime, realNow = Date.now()) {
  const s = mergeSettings(settings);
  const sky = runtime?.sky || DEFAULT_SKY_RUNTIME;
  const t = computeTonight(s, runtime, realNow);
  const today = dateKeyFromMs(t.now);
  const monthStart = `${t.date.slice(0, 7)}-01`;
  const first = sky.since && sky.since > monthStart ? sky.since : monthStart;
  const out = [];
  for (let k = first; k <= t.date; k = addDays(k, 1)) {
    const slots = slotsOn(s, runtime, k, today);
    const stars = k === t.date ? t.stars : starsOn(s, runtime, k, today);
    if (!slots && !stars) continue;
    const cloudy = stars === 0 && (Boolean(sky.evenings?.[k]?.rest) || (k < t.date && k !== sky.since));
    out.push({ date: k, slots, stars, cloudy });
  }
  return out;
}

/* ---------- facade windows (bridges custom blockedSites + surgical social feeds) ---------- */

export function getFacadeWindows(settings, runtime, realNow = Date.now()) {
  const s = mergeSettings(settings);
  const sky = runtime?.sky || DEFAULT_SKY_RUNTIME;
  const now = realNow + (Number(sky.clockOffset) || 0);
  const putBack = sky.putBackUntil || {};
  const seen = new Set();
  const list = [];

  const pushWin = (host, kindLabel, removable) => {
    const clean = normalizeDomain(host);
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    const until = Number(putBack[clean]) || 0;
    const isBack = until > now;
    list.push({
      host: clean,
      dark: !isBack,
      kindLabel,
      removable,
      note: isBack ? `Back until ${clock(until, true)}` : kindLabel
    });
  };

  const f = s.feeds || {};
  if (f.youtubeFullSite) pushWin('youtube.com', 'Whole site', false);
  else if (f.youtubeHome || f.youtubeShorts || f.youtubeRecommendations || f.youtubeComments) {
    pushWin('youtube.com', 'Feeds & Shorts', false);
  }

  if (f.instagramFullSite) pushWin('instagram.com', 'Whole site', false);
  else if (f.instagramFeed || f.instagramReels || f.instagramExplore) {
    pushWin('instagram.com', 'Feed & Reels', false);
  }

  if (f.linkedinFeed) pushWin('linkedin.com', 'Home feed', false);

  if (f.xFeed && !(s.blockedSites || []).map(normalizeDomain).includes('x.com')) {
    pushWin('x.com', 'Home timeline', false);
  }

  for (const site of s.blockedSites || []) {
    pushWin(site, '', true);
  }

  return list;
}

/* ---------- sky palette & contrast (WCAG >= 4.5:1 across all depths) ---------- */

const STOPS = [
  { p: 0, top: '#FBEBD0', mid: '#F9DFB4', low: '#F6C98A' },
  { p: 0.3, top: '#F7D9AE', mid: '#F4BE86', low: '#F0A462' },
  { p: 0.44, top: '#E3B48E', mid: '#E7A273', low: '#EE9558' },
  { p: 0.5, top: '#6A463D', mid: '#93604C', low: '#DC8A58' },
  { p: 0.74, top: '#3D2B25', mid: '#5A3D32', low: '#9C5F3E' },
  { p: 1, top: '#241A14', mid: '#33241C', low: '#5E3E2E' }
];

const DUSK_FROM = 0.44;
const DUSK_TO = 0.5;

export function settle(p) {
  const x = Math.min(1, Math.max(0, p));
  if (x > DUSK_FROM && x < DUSK_TO) return x < 0.47 ? DUSK_FROM : DUSK_TO;
  return x;
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => {
  const A = hex(a);
  const B = hex(b);
  return toHex(A.map((v, i) => v + (B[i] - v) * t));
};

export function skyColors(p) {
  const x = Math.min(1, Math.max(0, p));
  let i = 0;
  while (i < STOPS.length - 2 && x > STOPS[i + 1].p) i++;
  const a = STOPS[i];
  const b = STOPS[i + 1];
  const t = (x - a.p) / (b.p - a.p);
  return { top: mix(a.top, b.top, t), mid: mix(a.mid, b.mid, t), low: mix(a.low, b.low, t) };
}

function luminance(h) {
  const [r, g, b] = hex(h).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function inkFor(p) {
  return luminance(skyColors(p).top) > 0.2 ? 'ink' : 'cream';
}

export function skyVars(raw, exact = false) {
  const p = exact ? Math.min(1, Math.max(0, raw)) : settle(raw);
  const c = skyColors(p);
  const dark = inkFor(p) === 'cream';
  return {
    '--sky-top': c.top,
    '--sky-mid': c.mid,
    '--sky-low': c.low,
    '--depth': p.toFixed(3),
    '--text': dark ? '#FBEBD0' : '#241A14',
    '--text-soft': dark ? '#ECD6B4' : '#4A372B',
    '--text-faint': dark ? '#D9BF98' : '#6E513C',
    '--star-core': dark ? '#FFF8EA' : '#FFF3DA',
    '--star-glow': dark ? '#FFC86E' : '#E39436',
    '--line': dark ? 'rgba(251,235,208,.5)' : 'rgba(107,70,50,.42)',
    '--slot': dark ? 'rgba(251,235,208,.34)' : 'rgba(107,70,50,.32)'
  };
}

/* ---------- status copy & screen reader lines ---------- */

export function isFirstNight(runtime, t) {
  return runtime?.sky?.since === t.date && t.stars === 0 && t.phase === 'after';
}

function firstStarLine(settings, runtime, date) {
  for (let i = 1; i <= 7; i++) {
    const key = addDays(date, i);
    const w = windowsFor(settings, runtime, key)[0];
    if (w) {
      return `Today's hours are over. ${i === 1 ? 'Tomorrow' : 'Your next hours'} at ${clock(atMinute(key, w[0]), true)}, your first star starts to form.`;
    }
  }
  return "Today's hours are over. Your first star forms in your next hours.";
}

export function statusLines(settings, runtime, t) {
  const at = (ms) => (ms === null || ms === undefined ? '' : clock(ms, true));
  switch (t.phase) {
    case 'off':
      return { head: 'Focus Mode is off.', sub: 'Every window is lit. Switch it on and your stars can come out again.' };
    case 'none':
      return t.stars
        ? { head: starsLine(t.stars), sub: 'No more hours today. Start a focus whenever you like.' }
        : { head: 'No hours today.', sub: 'A clear sky. Start a focus whenever you like.' };
    case 'before':
      return t.stars
        ? { head: starsLine(t.stars), sub: `Your hours start again at ${at(t.startsAt)}.` }
        : { head: `Your sky opens at ${at(t.startsAt)}.`, sub: `${t.slots} ${starsWord(t.slots)} can come out today, one for every half hour.` };
    case 'active':
      return {
        head: starsLine(t.stars),
        sub:
          t.stars < t.slots && t.nextStarAt
            ? `Next star at ${at(t.nextStarAt)}. Your hours run to ${at(t.endsAt)}.`
            : `Every star is out. Your hours run to ${at(t.endsAt)}.`
      };
    case 'paused': {
      const names = t.openSites.map(siteName);
      const who = names.length === 1 ? `${names[0]} is` : `${names.length} sites are`;
      return {
        head: starsLine(t.stars),
        sub: `${who} back, so the next star waits. Set ${names.length === 1 ? 'it' : 'them'} aside to carry on.`
      };
    }
    case 'break':
      return { head: starsLine(t.stars), sub: `Stepped out until ${at(t.breakUntil)}. Your stars stay where they are.` };
    case 'rest':
      return {
        head: 'Resting tonight.',
        sub: t.stars ? `${starsLine(t.stars)} They stay out. Clouds spoil nothing.` : 'A cloudy evening spoils nothing. Tomorrow is a clear sky.'
      };
    case 'after':
      return t.stars
        ? {
            head: `Today: ${t.stars} ${starsWord(t.stars)}.`,
            sub: `${starsLine(t.stars).split('. ')[1]} Your hours ended at ${at(t.endsAt)}; the sky keeps them.`
          }
        : isFirstNight(runtime, t)
          ? { head: 'Your sky begins tomorrow.', sub: firstStarLine(settings, runtime, t.date) }
          : { head: 'A cloudy evening.', sub: 'Nothing is lost. Tomorrow is a clear sky.' };
    default:
      return { head: 'Focus Mode', sub: 'Your own sky.' };
  }
}

export function opensAt(settings, t, now) {
  if ((t.phase === 'active' || t.phase === 'paused' || t.phase === 'break') && t.endsAt) return clock(t.endsAt, true);
  if (settings?.windowAnswer === 'full') return clock(atMinute(addDays(dateKeyFromMs(now), 1), 6 * 60), true);
  return t.endsAt ? clock(t.endsAt, true) : '17:00';
}

export function screensFor(t) {
  if (t.phase === 'active') return [false];
  if (t.phase === 'paused') return [true, false, false, false, false];
  if (t.phase === 'break') return [true, false, true, false];
  return [true, true, true, false, true];
}

const FORMED = ['just beginning to form', 'a quarter formed', 'half formed', 'nearly out'];

export function describeSky(t) {
  const out = `${t.stars} of ${t.slots} ${starsWord(t.slots)} out`;
  if (t.stars >= t.slots || !(t.phase === 'active' || t.phase === 'paused' || t.phase === 'break')) return `${out}.`;
  const p = t.progress / HALF;
  const stage = FORMED[Math.min(3, Math.floor(p * 4))];
  const how = t.phase === 'active' ? stage : `${stage}, and waiting for you`;
  return `${out}. The next is ${how}.`;
}

/* ---------- deterministic constellation & rooftops geometry ---------- */

function hashSeed(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

function seededRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function constellationPoints(seed, n) {
  const count = Math.max(0, Number(n) || 0);
  if (count === 0) return [];
  const r = seededRng(hashSeed(seed));
  const phase = r() * Math.PI * 2;
  const freq = 0.9 + r() * 0.9;
  const amp = 0.22 + r() * 0.12;
  const pts = [];
  for (let i = 0; i < count; i++) {
    const f = count === 1 ? 0.5 : i / (count - 1);
    const x = 0.08 + 0.84 * f + (r() - 0.5) * (0.5 / Math.max(count, 2));
    const y = 0.5 + amp * Math.sin(phase + f * Math.PI * freq * 2) + (r() - 0.5) * 0.16;
    pts.push({
      x: x * CW,
      y: Math.min(0.9, Math.max(0.1, y)) * CH,
      r: 2.4 + r() * 2.2,
      sparkle: r() > 0.45
    });
  }
  return pts;
}

export function sparklePath(r) {
  const a = r * 4.2;
  const w = r * 0.55;
  return `M 0 ${-a} Q ${w} ${-w} ${a} 0 Q ${w} ${w} 0 ${a} Q ${-w} ${w} ${-a} 0 Q ${-w} ${-w} 0 ${-a} Z`;
}

function buildRooftopPlan(seed) {
  const r = seededRng(seed);
  const walls = ['roofB', 'roofC', 'roofA', 'roofB', 'roofC'];
  const out = [];
  let screen = 0;
  let x = -30;
  while (x < RW + 30) {
    const w = 130 + Math.round(r() * 110);
    const h = 120 + Math.round(r() * 120);
    const cols = w > 190 ? 3 : 2;
    const rows = h > 190 ? 2 : 1;
    const gap = (w - cols * 26) / (cols + 1);
    const windows = [];
    for (let row = 0; row < rows; row++) {
      for (let c = 0; c < cols; c++) {
        const isScreen = r() < 0.34;
        windows.push({
          x: x + gap + c * (26 + gap),
          y: RH - h + 24 + row * 66,
          w: 26,
          h: 36,
          screen: isScreen ? screen++ : null
        });
      }
    }
    const rRoof = r();
    out.push({
      x,
      w,
      h,
      wall: walls[Math.floor(r() * walls.length)],
      roof: rRoof < 0.5 ? 'gable' : rRoof < 0.6 ? 'hip' : 'flat',
      chimney: r() < 0.45,
      windows
    });
    x += w + 6 + Math.round(r() * 20);
  }
  return out;
}

export const ROOFTOP_PLAN = buildRooftopPlan(17);
export const SCREEN_COUNT = ROOFTOP_PLAN.reduce(
  (n, h) => n + h.windows.filter((w) => w.screen !== null).length,
  0
);
const SCREEN_POS = ROOFTOP_PLAN.flatMap((h) =>
  h.windows.filter((w) => w.screen !== null).map((w) => ({ i: w.screen, x: (w.x + w.w / 2) / RW }))
);

export function waveLit(i, wave) {
  const s = SCREEN_POS.find((p) => p.i === i);
  if (!s) return false;
  const jitter = ((i * 7919) % 100) / 100;
  const threshold = 0.04 + Math.min(1, Math.abs(s.x - wave.origin) / 0.85) * 0.86 + jitter * 0.06;
  return wave.v < threshold;
}
