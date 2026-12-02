import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS, DEFAULT_RUNTIME } from '../src/shared/defaults.js';
import {
  evaluateSchedule,
  evaluateUrlPolicy,
  getFocusState,
  validateStrictSettingsChange,
  pickCalmPicture,
  hashPin,
  verifyPin,
  getDateKey
} from '../src/shared/engine.js';

function makeLocalDate(year, month1, day, hour, minute = 0) {
  return new Date(year, month1 - 1, day, hour, minute, 0, 0);
}

test('Default Workday Focus (Mon-Fri 09:00-17:00) activates on Wednesday at 10:30 and ends at 17:00', () => {
  // 2026-12-02 is Wednesday (day 3)
  const wed1030 = makeLocalDate(2026, 12, 2, 10, 30);
  const res = evaluateSchedule(DEFAULT_SETTINGS.schedules[0], wed1030);
  assert.ok(res);
  assert.equal(res.name, 'Workday Focus');
  assert.equal(res.endsAt, makeLocalDate(2026, 12, 2, 17, 0).getTime());

  const wed1800 = makeLocalDate(2026, 12, 2, 18, 0);
  assert.equal(evaluateSchedule(DEFAULT_SETTINGS.schedules[0], wed1800), null);

  // 2026-12-05 is Saturday (day 6)
  const sat1100 = makeLocalDate(2026, 12, 5, 11, 0);
  assert.equal(evaluateSchedule(DEFAULT_SETTINGS.schedules[0], sat1100), null);
});

test('Overnight schedule (22:00-07:00) activates late evening and early next morning', () => {
  const sched = {
    id: 'night',
    name: 'Sleep Guard',
    enabled: true,
    days: [3], // Wednesday night -> Thursday morning
    startTime: '22:00',
    endTime: '07:00'
  };
  const wed2300 = makeLocalDate(2026, 12, 2, 23, 0);
  const resNight = evaluateSchedule(sched, wed2300);
  assert.ok(resNight);
  assert.equal(resNight.endsAt, makeLocalDate(2026, 12, 3, 7, 0).getTime());

  const thu0300 = makeLocalDate(2026, 12, 3, 3, 0);
  const resMorning = evaluateSchedule(sched, thu0300);
  assert.ok(resMorning);
  assert.equal(resMorning.endsAt, makeLocalDate(2026, 12, 3, 7, 0).getTime());

  const thu0800 = makeLocalDate(2026, 12, 3, 8, 0);
  assert.equal(evaluateSchedule(sched, thu0800), null);
});

test('Surgical YouTube & Instagram feed hiding during 9-5', () => {
  const wed1100 = makeLocalDate(2026, 12, 2, 11, 0);

  const ytHome = evaluateUrlPolicy('https://www.youtube.com/', DEFAULT_SETTINGS, DEFAULT_RUNTIME, wed1100);
  assert.equal(ytHome.action, 'hide-feed');
  assert.equal(ytHome.target, 'youtube-home');

  const ytShorts = evaluateUrlPolicy('https://www.youtube.com/shorts/abc123', DEFAULT_SETTINGS, DEFAULT_RUNTIME, wed1100);
  assert.equal(ytShorts.action, 'block-full');
  assert.equal(ytShorts.target, 'youtube-shorts');

  const ytWatch = evaluateUrlPolicy('https://www.youtube.com/watch?v=dQw4w9WgXcQ', DEFAULT_SETTINGS, DEFAULT_RUNTIME, wed1100);
  assert.equal(ytWatch.action, 'hide-shorts-shelf');

  const igFeed = evaluateUrlPolicy('https://www.instagram.com/', DEFAULT_SETTINGS, DEFAULT_RUNTIME, wed1100);
  assert.equal(igFeed.action, 'hide-feed');
  assert.equal(igFeed.target, 'instagram-feed');

  const igDirect = evaluateUrlPolicy('https://www.instagram.com/direct/inbox/', DEFAULT_SETTINGS, DEFAULT_RUNTIME, wed1100);
  assert.equal(igDirect.action, 'none');

  const reddit = evaluateUrlPolicy('https://www.reddit.com/r/programming', DEFAULT_SETTINGS, DEFAULT_RUNTIME, wed1100);
  assert.equal(reddit.action, 'block-full');
});

test('Allowlist mode blocks non-allowed sites and allows whitelisted domains', () => {
  const wed1100 = makeLocalDate(2026, 12, 2, 11, 0);
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.blockingMode = 'allowlist';

  const gh = evaluateUrlPolicy('https://github.com/arshadthottappali', settings, DEFAULT_RUNTIME, wed1100);
  assert.equal(gh.action, 'none');

  const news = evaluateUrlPolicy('https://news.ycombinator.com/', settings, DEFAULT_RUNTIME, wed1100);
  assert.equal(news.action, 'block-full');
});

test('On-demand Detox blocks outside scheduled hours and emergency break pauses blocking', () => {
  const sat1400 = makeLocalDate(2026, 12, 5, 14, 0);
  const runtime = structuredClone(DEFAULT_RUNTIME);
  runtime.activeDetox = {
    startedAt: sat1400.getTime() - 60000,
    endsAt: sat1400.getTime() + 3600000,
    label: 'Deep Work'
  };

  const blocked = evaluateUrlPolicy('https://www.youtube.com/', DEFAULT_SETTINGS, runtime, sat1400);
  assert.equal(blocked.action, 'hide-feed');

  runtime.activeBreak = {
    startedAt: sat1400.getTime(),
    endsAt: sat1400.getTime() + 300000,
    type: 'emergency'
  };
  const duringBreak = evaluateUrlPolicy('https://www.youtube.com/', DEFAULT_SETTINGS, runtime, sat1400);
  assert.equal(duringBreak.action, 'none');
});

test('Usage-based lockout triggers when daily minutes are exceeded', () => {
  const sat1400 = makeLocalDate(2026, 12, 5, 14, 0);
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.usageRules[0].enabled = true;
  settings.usageRules[0].maxMinutesPerDay = 20;

  const runtime = structuredClone(DEFAULT_RUNTIME);
  runtime.usageByDate[getDateKey(sat1400)] = {
    'youtube.com': { seconds: 21 * 60, opens: 3, warned: true }
  };

  const res = evaluateUrlPolicy('https://www.youtube.com/watch?v=123', settings, runtime, sat1400);
  assert.equal(res.action, 'block-full');
  assert.match(res.reason, /Daily limit reached/);
});

test('Strict Mode allows stricter changes but rejects lenient changes during active lockout', () => {
  const wed1100 = makeLocalDate(2026, 12, 2, 11, 0);
  const prev = structuredClone(DEFAULT_SETTINGS);
  prev.strictMode.enabled = true;

  // Lenient: turning master switch off -> rejected
  const turnOff = structuredClone(prev);
  turnOff.masterEnabled = false;
  assert.equal(validateStrictSettingsChange(prev, turnOff, DEFAULT_RUNTIME, wed1100).allowed, false);

  // Lenient: removing a blocked site -> rejected
  const removeSite = structuredClone(prev);
  removeSite.blockedSites = removeSite.blockedSites.filter((s) => s !== 'reddit.com');
  assert.equal(validateStrictSettingsChange(prev, removeSite, DEFAULT_RUNTIME, wed1100).allowed, false);

  // Stricter: adding a new blocked site -> allowed
  const addSite = structuredClone(prev);
  addSite.blockedSites.push('twitch.tv');
  assert.equal(validateStrictSettingsChange(prev, addSite, DEFAULT_RUNTIME, wed1100).allowed, true);

  // Stricter: extending active schedule end time -> allowed
  const extendSched = structuredClone(prev);
  extendSched.schedules[0].endTime = '18:00';
  assert.equal(validateStrictSettingsChange(prev, extendSched, DEFAULT_RUNTIME, wed1100).allowed, true);

  // Lenient: shortening active schedule end time -> rejected
  const shortenSched = structuredClone(prev);
  shortenSched.schedules[0].endTime = '15:00';
  assert.equal(validateStrictSettingsChange(prev, shortenSched, DEFAULT_RUNTIME, wed1100).allowed, false);
});

test('Calm picture selector and salted PIN hashing work', async () => {
  const pic = pickCalmPicture('zen-garden');
  assert.equal(pic.id, 'zen-garden');

  const h1 = await hashPin('1234');
  const h2 = await hashPin('1234');
  const h3 = await hashPin('4321');
  assert.notEqual(h1, h2); // random salt
  assert.ok(h1.startsWith('pbkdf2$'));
  assert.equal(await verifyPin('1234', h1), true);
  assert.equal(await verifyPin('1234', h2), true);
  assert.equal(await verifyPin('1234', h3), false);
  assert.equal(await verifyPin('1234', ''), false);
  // legacy unsalted SHA-256 hashes still verify (hash of "1234")
  assert.equal(
    await verifyPin('1234', '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4'),
    true
  );

  const state = getFocusState(DEFAULT_SETTINGS, DEFAULT_RUNTIME, makeLocalDate(2026, 12, 2, 11, 0));
  assert.equal(state.isBlocking, true);
});
