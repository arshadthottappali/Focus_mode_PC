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

test('Calm picture selector and salted PBKDF2 PIN hashing work accurately', async () => {
  const pic = pickCalmPicture('zen-garden');
  assert.equal(pic.id, 'zen-garden');

  const h1 = await hashPin('1234');
  const h2 = await hashPin('1234');
  assert.notEqual(h1, h2);
  assert.equal(await verifyPin('1234', h1), true);
  assert.equal(await verifyPin('1234', h2), true);
  assert.equal(await verifyPin('4321', h1), false);

  const state = getFocusState(DEFAULT_SETTINGS, DEFAULT_RUNTIME, makeLocalDate(2026, 12, 2, 11, 0));
  assert.equal(state.isBlocking, true);
});

test('LinkedIn/X surgical feeds, YouTube clean watch mode, and Mindful Intention Pause work accurately', () => {
  const wed1100 = makeLocalDate(2026, 12, 2, 11, 0);
  const sat1400 = makeLocalDate(2026, 12, 5, 14, 0);

  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.feeds.linkedinFeed = true;
  settings.feeds.xFeed = true;
  settings.feeds.youtubeShorts = false;
  settings.feeds.youtubeRecommendations = true;
  settings.blockedSites = settings.blockedSites.filter((s) => s !== 'x.com');
  settings.mindfulPauseSites = ['news.ycombinator.com'];
  settings.mindfulPauseSec = 10;

  // LinkedIn feed hidden, LinkedIn jobs still allowed
  assert.equal(evaluateUrlPolicy('https://www.linkedin.com/feed/', settings, DEFAULT_RUNTIME, wed1100).target, 'linkedin-feed');
  assert.equal(evaluateUrlPolicy('https://www.linkedin.com/jobs/', settings, DEFAULT_RUNTIME, wed1100).action, 'none');

  // X home hidden, X messages still allowed
  assert.equal(evaluateUrlPolicy('https://x.com/home', settings, DEFAULT_RUNTIME, wed1100).target, 'x-feed');
  assert.equal(evaluateUrlPolicy('https://x.com/messages', settings, DEFAULT_RUNTIME, wed1100).action, 'none');

  // YouTube watch page applies youtube-clean when youtubeRecommendations is enabled
  assert.equal(evaluateUrlPolicy('https://www.youtube.com/watch?v=abc', settings, DEFAULT_RUNTIME, wed1100).target, 'youtube-clean');

  // Mindful Pause triggers both during 9-5 and on Saturday when masterEnabled is true
  const pauseSat = evaluateUrlPolicy('https://news.ycombinator.com/', settings, DEFAULT_RUNTIME, sat1400);
  assert.equal(pauseSat.action, 'mindful-pause');
  assert.equal(pauseSat.pauseSec, 10);

  // Strict Mode blocks removing a mindfulPauseSite during active lockout (unless promoted to blockedSites)
  const removedPause = structuredClone(settings);
  removedPause.mindfulPauseSites = [];
  assert.equal(validateStrictSettingsChange(settings, removedPause, DEFAULT_RUNTIME, wed1100).allowed, false);

  const promotedToBlock = structuredClone(removedPause);
  promotedToBlock.blockedSites.push('news.ycombinator.com');
  assert.equal(validateStrictSettingsChange(settings, promotedToBlock, DEFAULT_RUNTIME, wed1100).allowed, true);
});

test('getNextScheduleText returns plain-English next schedule hint and hard-pause pauses blocking temporarily', async () => {
  const { getNextScheduleText } = await import('../src/shared/engine.js');

  // Wednesday morning at 08:15 -> Today at 9:00 AM
  const wed0815 = makeLocalDate(2026, 12, 2, 8, 15);
  assert.match(getNextScheduleText(DEFAULT_SETTINGS, wed0815), /^Next focus: Today at /);

  // Wednesday evening at 18:15 -> Tomorrow at 9:00 AM
  const wed1815 = makeLocalDate(2026, 12, 2, 18, 15);
  assert.match(getNextScheduleText(DEFAULT_SETTINGS, wed1815), /^Next focus: Tomorrow at /);

  // Saturday morning at 10:00 -> Mon at 9:00 AM
  const sat1000 = makeLocalDate(2026, 12, 5, 10, 0);
  assert.match(getNextScheduleText(DEFAULT_SETTINGS, sat1000), /^Next focus: Mon at /);

  // Hard-pause activeBreak pauses blocking during active schedule
  const wed1100 = makeLocalDate(2026, 12, 2, 11, 0);
  const rt = structuredClone(DEFAULT_RUNTIME);
  rt.activeBreak = {
    startedAt: wed1100.getTime(),
    endsAt: wed1100.getTime() + 15 * 60 * 1000,
    type: 'hard-pause'
  };
  const st = getFocusState(DEFAULT_SETTINGS, rt, wed1100);
  assert.equal(st.isBlocking, false);
  assert.equal(st.activeBreak?.type, 'hard-pause');
});
