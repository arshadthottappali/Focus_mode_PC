import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_RUNTIME, DEFAULT_SETTINGS } from '../src/shared/defaults.js';
import {
  evaluateUrlPolicy,
  getFocusState,
  mergeSettings,
  resolveOverlayTheme,
  validateStrictSettingsChange
} from '../src/shared/engine.js';
import {
  HALF,
  ROOFTOP_PLAN,
  SCREEN_COUNT,
  accrueSky,
  computeMonthNights,
  computeMonthStars,
  computeTonight,
  computeWeekColumns,
  constellationPoints,
  describeSky,
  ensureEvening,
  ensureSkyRuntime,
  getFacadeWindows,
  inkFor,
  settle,
  skyColors,
  skyVars
} from '../src/shared/sky-core.js';

function makeLocalMs(year, month1, day, hour, minute = 0) {
  return new Date(year, month1 - 1, day, hour, minute, 0, 0).getTime();
}

test('Sky star accrual earns 1 star every 30 minutes kept and pauses during step-outs or open windows', () => {
  const settings = structuredClone(DEFAULT_SETTINGS);
  const runtime = structuredClone(DEFAULT_RUNTIME);
  // Wednesday 2026-12-09 (Workday Focus 09:00-17:00 = 8 hours = 16 star slots)
  const t0900 = makeLocalMs(2026, 12, 9, 9, 0);
  const t1035 = makeLocalMs(2026, 12, 9, 10, 35); // 95 mins -> 3 stars + 5m progress

  runtime.sky = ensureSkyRuntime(runtime, t0900, true);
  runtime.sky.lastTick = t0900;

  const gained = accrueSky(settings, runtime, t1035, true);
  assert.equal(gained, 3);
  assert.deepEqual(runtime.sky.away, { stars: 3, at: t1035 });

  const t = computeTonight(settings, runtime, t1035);
  assert.equal(t.phase, 'active');
  assert.equal(t.slots, 16);
  assert.equal(t.stars, 3);
  assert.equal(t.keptShown, 3 * HALF);
  assert.equal(Math.round(t.progress), 5);
  assert.match(describeSky(t), /3 of 16 stars out/);

  // Step out for 15 minutes (10:35 -> 10:50): stars must wait without losing earned stars
  const t1050 = makeLocalMs(2026, 12, 9, 10, 50);
  runtime.activeBreak = { startedAt: t1035, endsAt: t1050, type: 'hard-pause' };
  const gainedDuringBreak = accrueSky(settings, runtime, t1050, false);
  assert.equal(gainedDuringBreak, 0);
  assert.equal(computeTonight(settings, runtime, t1050 - 1000).phase, 'break');
  assert.equal(computeTonight(settings, runtime, t1050).stars, 3);

  // Put a window back ("Open it for tonight") from 10:50 -> 11:30: forming star holds
  runtime.activeBreak = null;
  const t1130 = makeLocalMs(2026, 12, 9, 11, 30);
  runtime.sky.putBackUntil['reddit.com'] = t1130 + 60_000;
  accrueSky(settings, runtime, t1130, false);
  const pausedT = computeTonight(settings, runtime, t1130);
  assert.equal(pausedT.phase, 'paused');
  assert.equal(pausedT.stars, 3);
  assert.deepEqual(pausedT.openSites, ['reddit.com']);
});

test('Overnight schedule across midnight accrues stars onto the evening it started', () => {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.schedules = [
    {
      id: 'night-sky',
      name: 'Night Sky',
      enabled: true,
      days: [0, 1, 2, 3, 4, 5, 6],
      startTime: '22:00',
      endTime: '01:00'
    }
  ];
  const runtime = structuredClone(DEFAULT_RUNTIME);
  const start2200 = makeLocalMs(2026, 12, 9, 22, 0);
  const next0030 = makeLocalMs(2026, 12, 10, 0, 30); // 150 mins = 5 stars on 2026-12-09

  runtime.sky = ensureSkyRuntime(runtime, start2200, true);
  runtime.sky.lastTick = start2200;

  const gained = accrueSky(settings, runtime, next0030, false);
  assert.equal(gained, 5);

  const t = computeTonight(settings, runtime, next0030);
  assert.equal(t.date, '2026-12-09');
  assert.equal(t.stars, 5);
  assert.equal(t.slots, 6);
});

test('putBackUntil and rest (cloudy evening) integrate cleanly with evaluateUrlPolicy & Strict Mode', () => {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.windowAnswer = 'soft';
  settings.strictMode.enabled = false;
  const runtime = structuredClone(DEFAULT_RUNTIME);
  const wed1100 = new Date(2026, 11, 9, 11, 0, 0, 0);

  // Normally reddit.com and YouTube Home are dark at Wed 11:00
  assert.equal(evaluateUrlPolicy('https://www.reddit.com/', settings, runtime, wed1100).action, 'block-full');
  assert.equal(evaluateUrlPolicy('https://www.youtube.com/', settings, runtime, wed1100).action, 'hide-feed');

  // Put reddit.com back until 17:00 -> reddit.com opens, YouTube Home stays dark
  runtime.sky.putBackUntil['reddit.com'] = wed1100.getTime() + 3600_000;
  assert.equal(evaluateUrlPolicy('https://www.reddit.com/r/javascript', settings, runtime, wed1100).action, 'none');
  assert.equal(evaluateUrlPolicy('https://www.youtube.com/', settings, runtime, wed1100).action, 'hide-feed');

  // Rest tonight (cloudy evening) -> everything opens without losing stars
  const rec = ensureEvening(settings, runtime, '2026-12-09');
  rec.rest = true;
  const st = getFocusState(settings, runtime, wed1100);
  assert.equal(st.isRestingTonight, true);
  assert.equal(st.isBlocking, false);
  assert.equal(evaluateUrlPolicy('https://www.youtube.com/', settings, runtime, wed1100).action, 'none');

  // Under Strict Mode (Shutters = 'full'), weakening windowAnswer to 'breath' or 'soft' is rejected
  const strictSettings = structuredClone(DEFAULT_SETTINGS);
  strictSettings.windowAnswer = 'full';
  strictSettings.strictMode.enabled = true;
  const strictRuntime = structuredClone(DEFAULT_RUNTIME);
  const weakened = structuredClone(strictSettings);
  weakened.windowAnswer = 'soft';
  assert.equal(validateStrictSettingsChange(strictSettings, weakened, strictRuntime, wed1100).allowed, false);
});

test('Migration, Week/Month before-vs-cloudy rules, Facade synthesis, and WCAG sky palette settling work accurately', () => {
  const settings = structuredClone(DEFAULT_SETTINGS);
  const runtime = structuredClone(DEFAULT_RUNTIME);
  const thu1400 = makeLocalMs(2026, 12, 10, 14, 0);

  // Existing v1.1.2 profile migration marks onboarded=true and sets since=today
  runtime.sky = ensureSkyRuntime(runtime, thu1400, true);
  assert.equal(runtime.sky.onboarded, true);
  assert.equal(runtime.sky.since, '2026-12-10');

  // Days before `since` (Mon-Wed Dec 7-9) must be marked `before: true` and `cloudy: false` (never missed/guilt!)
  const cols = computeWeekColumns(settings, runtime, thu1400);
  assert.equal(cols.length, 7);
  const mon = cols[0];
  assert.equal(mon.before, true);
  assert.equal(mon.cloudy, false);

  // Facade combines surgical social feed windows and custom blockedSites
  const wins = getFacadeWindows(settings, runtime, thu1400);
  assert.equal(wins.some((w) => w.host === 'youtube.com' && w.dark), true);
  assert.equal(wins.some((w) => w.host === 'instagram.com' && w.dark), true);
  assert.equal(wins.some((w) => w.host === 'reddit.com' && w.dark), true);

  // Constellation & rooftop generators are deterministic
  const c1 = constellationPoints('2026-12-10', 8);
  const c2 = constellationPoints('2026-12-10', 8);
  assert.deepEqual(c1, c2);
  assert.equal(c1.length, 8);
  assert.ok(ROOFTOP_PLAN.length >= 6);
  assert.ok(SCREEN_COUNT >= 4);

  // Dusk contrast guard never settles between 0.44 and 0.50
  assert.equal(settle(0.45), 0.44);
  assert.equal(settle(0.49), 0.5);
  assert.equal(inkFor(0.1), 'ink');
  assert.equal(inkFor(0.9), 'cream');
  assert.ok(skyColors(0.5).top.startsWith('#'));
  assert.ok(skyVars(0.8)['--text']);

  assert.equal(computeMonthStars(settings, runtime, thu1400), 0);
  assert.ok(computeMonthNights(settings, runtime, thu1400).length >= 1);
});

test('Optional Classic <-> Sky theme switch preserves v1 Classic default, supports mix-and-match overlay, and works during Strict Mode', () => {
  // 1. Existing v1.1.2 saved settings without uiTheme keep Classic Mode by default
  const v1Migrated = mergeSettings({ masterEnabled: true, blockedSites: ['reddit.com'] });
  assert.equal(v1Migrated.uiTheme, 'classic');
  assert.equal(v1Migrated.overlayTheme, 'match');
  assert.equal(resolveOverlayTheme(v1Migrated), 'classic');

  // 2. Switching uiTheme to 'sky' with overlayTheme: 'match' switches blocked-site screen to 'sky' too
  const skyMatched = mergeSettings({ uiTheme: 'sky', overlayTheme: 'match' });
  assert.equal(skyMatched.uiTheme, 'sky');
  assert.equal(resolveOverlayTheme(skyMatched), 'sky');

  // 3. Mix-and-match: Classic UI + Sky blocked-site screen, or Sky UI + Classic calm photo screen
  const classicWithSkyOverlay = mergeSettings({ uiTheme: 'classic', overlayTheme: 'sky' });
  assert.equal(resolveOverlayTheme(classicWithSkyOverlay), 'sky');

  const skyWithClassicOverlay = mergeSettings({ uiTheme: 'sky', overlayTheme: 'classic' });
  assert.equal(resolveOverlayTheme(skyWithClassicOverlay), 'classic');

  // 4. Switching themes is allowed even during an active Unbreakable Strict Mode lockout
  const wed1030 = new Date(makeLocalMs(2026, 12, 9, 10, 30));
  const lockedPrev = mergeSettings({
    uiTheme: 'classic',
    overlayTheme: 'match',
    strictMode: { enabled: true, unlockMethod: 'none', pinHash: '', challengeLength: 36, challengeCooldownSec: 20 }
  });
  const lockedNext = mergeSettings({
    ...lockedPrev,
    uiTheme: 'sky',
    overlayTheme: 'classic'
  });
  const runtime = structuredClone(DEFAULT_RUNTIME);
  assert.equal(getFocusState(lockedPrev, runtime, wed1030).isStrictLocked, true);
  assert.equal(validateStrictSettingsChange(lockedPrev, lockedNext, runtime, wed1030).allowed, true);
});

