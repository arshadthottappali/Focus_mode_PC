import {
  formatDuration,
  hashPin,
  isValidCustomImageDataUrl,
  normalizeDomain,
  parseTimeToMinutes
} from '../shared/engine.js';
import {
  HALF,
  WEEKDAYS,
  WEEKDAYS_SHORT,
  addDays,
  clock,
  computeMonthNights,
  computeMonthStars,
  computeWeekColumns,
  dateKeyFromMs,
  describeSky,
  duration,
  eveningAria,
  getFacadeWindows,
  isFirstNight,
  minuteOfDay,
  minutesToTimeStr,
  normaliseHost,
  screensFor,
  siteName,
  slotsOn,
  spanLengthMinutes,
  starsOn,
  starsWord,
  statusLines,
  windowsFor
} from '../shared/sky-core.js';
import {
  Rig,
  applySkyVars,
  bindRig,
  createConstellationSvg,
  createDayArcSvg,
  createFacadeEl,
  createMarkSvg,
  createMonthSkyEl,
  createRooftopsSvg,
  createSwitch,
  createTreatmentEl,
  el,
  mountDevClock,
  mountSkyBackdrop,
  updateRooftopsSvg,
  updateTreatmentEl
} from '../shared/sky-scene.js';

const PLACES = ['tonight', 'week', 'windows', 'feeds', 'hours', 'month'];
const NAMES = {
  tonight: 'Tonight',
  week: 'Week',
  windows: 'Windows',
  feeds: 'Feeds & Limits',
  hours: 'Hours',
  month: 'Month'
};
const GROUND_H = {
  tonight: 170,
  week: 168,
  windows: 214,
  feeds: 244,
  hours: 266,
  month: 152
};
const EYEBROW = {
  off: 'Paused',
  none: 'Today',
  before: 'Before your hours',
  active: 'Your hours are on',
  paused: 'Window open · Star holding',
  break: 'Stepped out',
  rest: 'A cloudy evening',
  after: 'After your hours'
};
const RITUAL_KEY = 'focus-mode.sky.settled';
const FOCUS_PRESETS = [30, 60, 120, 240];
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const HALF_HOUR_OPTIONS = Array.from({ length: 48 }, (_, i) => i * 30);

const STRICT_OPTIONS = [
  {
    kind: 'full',
    name: 'Shutters (Strict)',
    line: 'Locked during your hours. Stricter edits always work; relaxing rules requires your unlock method.'
  },
  {
    kind: 'breath',
    name: 'A breath',
    line: 'Eight slow seconds first. Then the choice is still yours.'
  },
  {
    kind: 'soft',
    name: 'A curtain',
    line: 'Asks once, holds your forming star, and opens the window for the rest of your hours.'
  }
];

const LAYERS = [
  /* 0 tonight constellation */ {
    depth: 0.9,
    poses: [
      {},
      { x: 0.1, y: 0.4, s: 0.3, o: 0 },
      { y: -0.24, s: 0.8, o: 0.35 },
      { y: -0.14, s: 0.85, o: 0.55 },
      { y: -0.12, s: 0.9, o: 0 },
      { y: -0.05, s: 0.6, o: 0 }
    ]
  },
  /* 1 week constellations */ {
    depth: 0.5,
    poses: [{ o: 0, s: 1.12 }, {}, { y: -0.4, o: 0 }, { y: -0.35, o: 0 }, { y: -0.3, o: 0 }, { s: 0.75, o: 0 }]
  },
  /* 2 day arc */ {
    depth: 0.6,
    poses: [{ o: 0, y: 0.04 }, { o: 0, y: 0.04 }, { o: 0, y: 0.04 }, { o: 0, y: 0.04 }, {}, { o: 0, y: -0.05 }]
  },
  /* 3 rooftops */ {
    depth: 0.25,
    poses: [{}, { y: 0.16, s: 0.97 }, { y: 0.08, s: 1.2, o: 0.45 }, { y: 0.06, s: 1.04, o: 0.85 }, { y: 0.22 }, { y: 0.42, s: 0.92, o: 0.9 }]
  },
  /* 4 facade */ {
    depth: 0.1,
    poses: [{ y: 1.05, o: 0 }, { y: 1.05, o: 0 }, {}, { y: 1.05, o: 0 }, { y: 1.05, o: 0 }, { y: 1.05, o: 0 }]
  },
  /* 5 month sky */ {
    depth: 0.35,
    poses: [{ o: 0, s: 1.4 }, { o: 0, s: 1.25 }, { o: 0, y: -0.3 }, { o: 0, s: 1.3 }, { o: 0, s: 1.3 }, {}]
  },
  /* 6 treatment preview (shown gently on Feeds & Limits) */ {
    depth: 0.2,
    poses: [{ o: 0, y: 0.08 }, { o: 0, y: 0.08 }, { o: 0, y: 0.08 }, { o: 0.92 }, { o: 0, y: 0.08 }, { o: 0, y: 0.08 }]
  }
];

function sendMsg(payload) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(payload, (res) => resolve(res || { ok: false }));
    } catch {
      resolve({ ok: false });
    }
  });
}

function placeFromHash() {
  const h = location.hash.replace('#', '');
  return PLACES.includes(h) ? h : 'tonight';
}

(async function initSkyOptions() {
  const app = document.getElementById('app');
  if (!app) return;

  let settings = null;
  let runtime = null;
  let tonight = null;
  let place = placeFromHash();
  let ritual = null; // null | 'settling' | 'settled'
  let monthWidget = null;

  // Local interactive form state
  let chosenFocusMins = 60;
  let customFocusMins = '';
  let addingSiteText = '';
  let addSiteErr = '';
  let newBudgetDomain = '';
  let newBudgetMins = '30';
  let newPauseSite = '';
  let pinDraft = '';
  let statusNotice = '';
  let inlineTask = null; // Strict Mode unlock or 15m Hard-Task challenge inside ground

  const backdrop = mountSkyBackdrop(app, { cloudy: false });

  // Topbar
  const topbar = el('header', 'topbar');
  const brand = el('div', 'brand-mark');
  brand.append(createMarkSvg(30), el('span', 'serif brand-title', 'Focus Mode'));
  const nav = el('nav', 'row-wrap');
  nav.setAttribute('aria-label', 'Places in your sky');
  topbar.append(brand, nav);

  // Stage & 7 layers
  const stage = el('div', 'stage');
  const lConst = el('div', 'layer p-const');
  const lWeek = el('div', 'layer p-week');
  const lArc = el('div', 'layer p-arc');
  const lRoofs = el('div', 'layer p-roofs');
  const lFacade = el('div', 'layer p-facade');
  const lMonth = el('div', 'layer p-month');
  const lTreat = el('div', 'layer p-treat');
  const layerEls = [lConst, lWeek, lArc, lRoofs, lFacade, lMonth, lTreat];
  stage.append(...layerEls);

  const roofsSvg = createRooftopsSvg({ screens: [false] });
  lRoofs.appendChild(roofsSvg);
  const treatEl = createTreatmentEl('full');
  lTreat.appendChild(treatEl);

  const copySec = el('section', 'copy sky-copy');
  copySec.setAttribute('aria-live', 'polite');

  const awayWrap = el('div');

  const ground = el('footer', 'ground');
  const groundInner = el('div', 'ground-inner');
  const groundBody = el('div', 'ground-body');
  groundInner.appendChild(groundBody);
  ground.appendChild(groundInner);

  const livePlaceSr = el('span', 'sr-only');
  livePlaceSr.setAttribute('aria-live', 'polite');

  app.append(topbar, stage, copySec, awayWrap, ground, livePlaceSr);

  const rig = new Rig(LAYERS, PLACES.length, PLACES.indexOf(place));

  function go(nextPlace) {
    const idx = PLACES.indexOf(nextPlace);
    if (idx < 0) return;
    rig.go(idx);
  }

  bindRig(rig, stage, layerEls, {
    onIndex(i) {
      place = PLACES[i];
      if (location.hash !== `#${place}`) {
        history.replaceState(null, '', `#${place}`);
      }
      livePlaceSr.textContent = NAMES[place];
      renderNav();
      renderCopy();
      renderGround();
    }
  });

  window.addEventListener('hashchange', () => {
    const target = placeFromHash();
    if (target !== place) go(target);
  });

  window.addEventListener('keydown', (e) => {
    if (e.target?.closest?.('input, select, textarea, [role="slider"], [role="radio"]') || e.metaKey || e.ctrlKey || e.altKey) {
      return;
    }
    const i = rig.settled;
    if (/^[1-6]$/.test(e.key)) rig.go(Number(e.key) - 1);
    if (e.key === 'ArrowRight' || e.key === 'PageDown') rig.go(Math.min(PLACES.length - 1, i + 1));
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') rig.go(Math.max(0, i - 1));
    if (PLACES[i] === 'month' && (e.key === '[' || e.key === ']')) {
      monthWidget?.pan(e.key === '[' ? -1 : 1);
    }
  });

  function clearInlineTask() {
    if (inlineTask?.timer) clearInterval(inlineTask.timer);
    inlineTask = null;
  }

  function flashNotice(msg) {
    statusNotice = msg;
    renderGround();
    window.setTimeout(() => {
      if (statusNotice === msg) {
        statusNotice = '';
        renderGround();
      }
    }, 3400);
  }

  async function openInlineUnlock(pendingFn, label) {
    clearInlineTask();
    const method = settings?.strictMode?.unlockMethod || 'challenge';
    if (method === 'none') {
      inlineTask = { kind: 'unbreakable', message: 'Shutters are set to Unbreakable until your hours end.' };
      renderGround();
      return;
    }
    if (method === 'pin') {
      inlineTask = { kind: 'pin', pendingFn, label, error: '' };
      renderGround();
      return;
    }
    const ch = await sendMsg({ type: 'GET_UNLOCK_CHALLENGE' });
    if (!ch?.ok) return;
    inlineTask = {
      kind: 'challenge',
      pendingFn,
      label,
      code: ch.code,
      secs: ch.cooldownSec || 20,
      typed: '',
      error: '',
      timer: null
    };
    inlineTask.timer = setInterval(() => {
      if (!inlineTask || inlineTask.kind !== 'challenge') return;
      inlineTask.secs = Math.max(0, inlineTask.secs - 1);
      const btn = groundBody.querySelector('[data-inline-submit]');
      if (btn) {
        const ok = inlineTask.typed === inlineTask.code && inlineTask.secs === 0;
        btn.disabled = !ok;
        btn.textContent = inlineTask.secs > 0 ? `Wait ${inlineTask.secs}s…` : 'Verify & Apply';
      }
      if (inlineTask.secs === 0 && inlineTask.timer) {
        clearInterval(inlineTask.timer);
        inlineTask.timer = null;
      }
    }, 1000);
    renderGround();
  }

  async function openHardPauseInline() {
    clearInlineTask();
    const res = await sendMsg({ type: 'REQUEST_HARD_PAUSE_CHALLENGE' });
    if (!res?.ok) return;
    inlineTask = {
      kind: 'hard-pause',
      code: res.code,
      secs: res.cooldownSec || 25,
      dur: res.durationMin || 15,
      typed: '',
      error: '',
      timer: null
    };
    inlineTask.timer = setInterval(() => {
      if (!inlineTask || inlineTask.kind !== 'hard-pause') return;
      inlineTask.secs = Math.max(0, inlineTask.secs - 1);
      const btn = groundBody.querySelector('[data-inline-submit]');
      if (btn) {
        const ok = inlineTask.typed === inlineTask.code && inlineTask.secs === 0;
        btn.disabled = !ok;
        btn.textContent = inlineTask.secs > 0 ? `Wait ${inlineTask.secs}s…` : `Step out ${inlineTask.dur}m`;
      }
      if (inlineTask.secs === 0 && inlineTask.timer) {
        clearInterval(inlineTask.timer);
        inlineTask.timer = null;
      }
    }, 1000);
    renderGround();
  }

  async function saveSettingsOrPrompt(nextSettings, label = 'Update locked shutters') {
    const res = await sendMsg({ type: 'SAVE_SETTINGS', settings: nextSettings });
    if (res?.ok) {
      await refreshAll();
      return true;
    }
    if (res?.strictLocked) {
      await openInlineUnlock(
        (proof) => sendMsg({ type: 'SAVE_SETTINGS', settings: nextSettings, unlockProof: proof }),
        label
      );
      return false;
    }
    if (res?.error) flashNotice(res.error);
    return false;
  }

  let lastNavSig = '';
  let lastAwaySig = '';
  let lastConstSig = '';
  let lastWeekSig = '';
  let lastArcSig = '';
  let lastFacadeSig = '';
  let lastMonthSig = '';
  let lastCopySig = '';
  let lastGroundSig = '';
  let refreshInFlight = false;

  async function refreshAll({ flush = false, backgroundTick = false } = {}) {
    if (backgroundTick && refreshInFlight) return;
    refreshInFlight = true;
    try {
      const res = await sendMsg({ type: 'GET_STATE', flush });
      if (!res?.ok) return;
      if (res.settings?.uiTheme !== 'sky') {
        window.location.replace('options.html');
        return;
      }
      settings = res.settings;
      runtime = res.runtime;
      tonight = res.tonight;

      // Evening closing ritual: once per day when hours finish with >=1 star
      if (tonight.phase === 'after' && tonight.stars > 0 && place === 'tonight' && !ritual) {
        try {
          if (localStorage.getItem(RITUAL_KEY) !== tonight.date) {
            localStorage.setItem(RITUAL_KEY, tonight.date);
            ritual = 'settling';
            window.setTimeout(() => {
              ritual = 'settled';
              go('week');
              renderLayers();
              renderCopy();
            }, 2200 + tonight.stars * 240);
            window.setTimeout(() => {
              ritual = null;
              renderLayers();
              renderCopy();
            }, 6500 + tonight.stars * 240);
          }
        } catch {
          // ignore
        }
      }

      applySkyVars(tonight.depth ?? 0.08, false);
      backdrop.setCloudy(tonight.phase === 'rest');
      updateTreatmentEl(treatEl, settings.windowAnswer || 'full');
      renderNav();
      renderAway();
      renderLayers();
      renderCopy();
      renderGround(backgroundTick);
    } finally {
      refreshInFlight = false;
    }
  }

  function renderNav() {
    if (!settings || !tonight) return;
    const navSig = `${place}|${settings.masterEnabled}|${tonight.isStrictLocked}`;
    if (navSig === lastNavSig) return;
    lastNavSig = navSig;

    nav.replaceChildren();
    PLACES.forEach((p, i) => {
      const a = el('a', 'sky-btn', NAMES[p]);
      a.href = `#${p}`;
      a.setAttribute('aria-keyshortcuts', String(i + 1));
      if (place === p) a.setAttribute('aria-current', 'page');
      a.addEventListener('click', (e) => {
        e.preventDefault();
        go(p);
      });
      nav.appendChild(a);
    });
    const div = el('span', 'nav-divider');
    div.setAttribute('aria-hidden', 'true');
    const classicBtn = el('button', 'btn btn-line btn-sm', '☀ Classic');
    classicBtn.type = 'button';
    classicBtn.title = 'Switch to Classic Dashboard theme';
    classicBtn.addEventListener('click', async () => {
      classicBtn.disabled = true;
      await sendMsg({ type: 'SET_THEME', uiTheme: 'classic' });
      window.location.replace('options.html');
    });
    const sw = createSwitch({
      checked: settings.masterEnabled,
      label: 'Focus Mode',
      onSky: true,
      locked: settings.masterEnabled && tonight.isStrictLocked,
      async onChange(nextOn) {
        const res = await sendMsg({ type: 'TOGGLE_MASTER', enabled: nextOn });
        if (res?.strictLocked) {
          await openInlineUnlock(
            (proof) => sendMsg({ type: 'TOGGLE_MASTER', enabled: false, unlockProof: proof }),
            'Switch off Focus Mode early'
          );
          return;
        }
        await refreshAll();
      }
    });
    nav.append(div, classicBtn, sw);
  }

  function renderAway() {
    const awayObj = runtime?.sky?.away;
    const awaySig = awayObj ? `${awayObj.stars}|${awayObj.at}` : 'none';
    if (awaySig === lastAwaySig) return;
    lastAwaySig = awaySig;

    awayWrap.replaceChildren();
    if (!awayObj) return;
    const n = awayObj.stars;
    const note = el('div', 'away sky-away');
    note.setAttribute('role', 'status');
    note.append(
      el('span', 'serif', `While you were away, ${n} ${n === 1 ? 'star' : 'stars'} came out.`),
      (() => {
        const b = el('button', 'btn btn-primary btn-sm', 'Lovely');
        b.type = 'button';
        b.addEventListener('click', async () => {
          await sendMsg({ type: 'SKY_ACTION', op: 'dismissAway' });
          await refreshAll();
        });
        return b;
      })()
    );
    awayWrap.appendChild(note);
  }

  function renderLayers() {
    if (!settings || !runtime || !tonight) return;
    const now = tonight.now;
    const today = dateKeyFromMs(now);
    const inHours = tonight.phase === 'active' || tonight.phase === 'paused' || tonight.phase === 'break';
    const forming = inHours && tonight.stars < tonight.slots;
    const held = tonight.phase === 'paused' || tonight.phase === 'break';

    updateRooftopsSvg(roofsSvg, { screens: screensFor(tonight) });

    // 0. Tonight (or Morning After yesterday's constellation)
    const yesterday = addDays(tonight.date, -1);
    const lastStars = starsOn(settings, runtime, yesterday, today);
    const showLast = (tonight.phase === 'before' || tonight.phase === 'none') && tonight.stars === 0 && lastStars > 0;
    const awayCount = runtime.sky?.away?.stars;
    const isCloudyTonight =
      tonight.phase === 'rest' || (tonight.phase === 'after' && tonight.stars === 0 && !isFirstNight(runtime, tonight));
    const progStep = Math.round((tonight.progress / HALF) * 20);
    const constSig = showLast
      ? `last|${yesterday}|${lastStars}`
      : `now|${tonight.date}|${tonight.slots}|${tonight.stars}|${forming}|${held}|${progStep}|${awayCount || 0}|${ritual || ''}|${isCloudyTonight}`;

    if (constSig !== lastConstSig) {
      lastConstSig = constSig;
      lConst.replaceChildren(
        showLast
          ? createConstellationSvg({
              seed: yesterday,
              slots: Math.max(slotsOn(settings, runtime, yesterday, today), 1),
              stars: lastStars,
              label: `Yesterday, ${lastStars} ${starsWord(lastStars)}`
            })
          : createConstellationSvg({
              seed: tonight.date,
              slots: Math.max(tonight.slots, 1),
              stars: tonight.stars,
              forming,
              held,
              progress: tonight.progress / HALF,
              replayFrom: awayCount ? Math.max(0, tonight.stars - awayCount) : undefined,
              igniteDelay: awayCount ? 0.8 : 0,
              settling: ritual === 'settling',
              cloudy: isCloudyTonight,
              label: describeSky(tonight)
            })
      );
    }

    // 1. Week constellations
    const cols = computeWeekColumns(settings, runtime, Date.now());
    const weekSig =
      cols.map((c) => `${c.date}:${c.slots}:${c.stars}:${c.cloudy}:${c.before}:${c.isToday}`).join('|') +
      `|${forming}|${held}|${progStep}|${ritual || ''}`;
    if (weekSig !== lastWeekSig) {
      lastWeekSig = weekSig;
      lWeek.replaceChildren();
      for (const col of cols) {
        const fig = el('figure', 'week-night');
        fig.dataset.today = String(col.isToday);
        fig.dataset.future = String(col.isFuture);
        fig.dataset.before = String(col.before);
        fig.dataset.just = String(Boolean(col.isToday && ritual === 'settled'));
        fig.appendChild(
          createConstellationSvg({
            seed: col.date,
            slots: Math.max(col.slots, col.stars, 1),
            stars: col.stars,
            cloudy: col.cloudy,
            forming: col.isToday && forming,
            held,
            progress: tonight.progress / HALF,
            quiet: !col.isFuture && !col.isToday,
            scale: 5.5,
            glow: false,
            label: eveningAria(
              col.weekday,
              col.stars,
              col.isToday ? 'today' : col.isFuture ? 'still to come' : col.before ? 'before your sky began' : col.cloudy ? 'cloudy' : undefined
            )
          })
        );
        const cap = el('figcaption');
        const subLbl = col.before
          ? 'before'
          : col.date === runtime.sky?.since && !col.stars && !col.cloudy && !col.isFuture && col.slots
            ? 'sky began'
            : col.isFuture
              ? col.slots
                ? 'to come'
                : 'free'
              : col.cloudy
                ? 'cloudy'
                : col.slots || col.stars
                  ? `${col.stars} ${starsWord(col.stars)}`
                  : 'free';
        cap.append(el('span', 'smallcaps', col.isToday ? 'Today' : WEEKDAYS_SHORT[col.weekday]), el('span', '', subLbl));
        fig.appendChild(cap);
        lWeek.appendChild(fig);
      }
    }

    // 2. Day Arc
    const todayWins = windowsFor(settings, runtime, today);
    const arcSig = `${today}|${Math.floor(minuteOfDay(now) / 2)}|${todayWins.map(([a, b]) => `${a}-${b}`).join(',')}`;
    if (arcSig !== lastArcSig) {
      lastArcSig = arcSig;
      lArc.replaceChildren(
        createDayArcSvg({
          windows: todayWins,
          nowMin: minuteOfDay(now),
          label: todayWins.length ? `Today's hours: ${todayWins.map(([a, b]) => `${clock(a)} to ${clock(b)}`).join(', ')}` : 'No hours today'
        })
      );
    }

    // 4. Facade Windows
    const wins = getFacadeWindows(settings, runtime, Date.now());
    const facadeSig = wins.map((w) => `${w.host}:${w.dark}:${w.note || ''}:${w.removable}`).join('|');
    if (facadeSig !== lastFacadeSig) {
      lastFacadeSig = facadeSig;
      lFacade.replaceChildren(
        createFacadeEl({
          sites: wins,
          maxWindows: 12,
          async onToggle(host) {
            const w = wins.find((x) => x.host === host);
            if (!w) return;
            if (!w.dark) {
              await sendMsg({ type: 'SKY_ACTION', op: 'setAside', host });
              await refreshAll();
            } else {
              const r = await sendMsg({ type: 'SKY_ACTION', op: 'putBack', host });
              if (r?.strictLocked) {
                await openInlineUnlock(
                  (proof) => sendMsg({ type: 'SKY_ACTION', op: 'putBack', host, unlockProof: proof }),
                  `Open ${siteName(host)} for the rest of today's hours`
                );
                return;
              }
              await refreshAll();
            }
          },
          async onRemove(host) {
            const nextBlocked = (settings.blockedSites || []).filter((s) => normalizeDomain(s) !== host);
            await saveSettingsOrPrompt({ ...settings, blockedSites: nextBlocked }, `Remove ${siteName(host)}`);
          },
          onAdd() {
            document.getElementById('sky-add-window-input')?.focus();
          }
        })
      );
    }

    // 5. Month Sky
    const nights = computeMonthNights(settings, runtime, Date.now());
    const monthSig = nights.map((n) => `${n.date}:${n.slots}:${n.stars}:${n.cloudy}`).join('|');
    if (monthSig !== lastMonthSig) {
      lastMonthSig = monthSig;
      monthWidget?.destroy?.();
      monthWidget = createMonthSkyEl({ nights });
      lMonth.replaceChildren(monthWidget.el);
    }
  }

  function renderCopy() {
    if (!settings || !runtime || !tonight) return;
    const now = tonight.now;
    const today = dateKeyFromMs(now);
    const yesterday = addDays(tonight.date, -1);
    const lastStars = starsOn(settings, runtime, yesterday, today);
    const showLast = (tonight.phase === 'before' || tonight.phase === 'none') && tonight.stars === 0 && lastStars > 0;

    const cols = computeWeekColumns(settings, runtime, Date.now());
    const weekStars = cols.reduce((n, c) => n + c.stars, 0);
    const monthTotal = computeMonthStars(settings, runtime, Date.now());
    const wins = getFacadeWindows(settings, runtime, Date.now());
    const darkCount = wins.filter((w) => w.dark).length;
    const todayWins = windowsFor(settings, runtime, today);
    const inHours = tonight.phase === 'active' || tonight.phase === 'paused' || tonight.phase === 'break';

    const tonightCopy = showLast
      ? {
          eyebrow: 'The morning after',
          head: `Yesterday: ${lastStars} ${starsWord(lastStars)}.`,
          sub: `${duration(lastStars * HALF)} kept.${tonight.startsAt ? ` Today's sky opens at ${clock(tonight.startsAt, true)}.` : ''}`
        }
      : ritual === 'settling'
        ? {
            eyebrow: EYEBROW.after,
            head: `Today: ${tonight.stars} ${starsWord(tonight.stars)}.`,
            sub: 'Your stars settle into the week.'
          }
        : {
            eyebrow: isFirstNight(runtime, tonight) ? 'Your sky is set' : EYEBROW[tonight.phase] || 'Today',
            ...statusLines(settings, runtime, tonight)
          };

    const feedCount = Object.entries(settings.feeds || {}).filter(([k, v]) => v && !k.endsWith('FullSite')).length;
    const activeBudgets = (settings.usageRules || []).filter((r) => r.enabled).length;

    const copies = {
      tonight: tonightCopy,
      week: {
        eyebrow: ritual === 'settled' ? 'Today joined your week' : 'This week',
        head: weekStars ? `${weekStars} ${starsWord(weekStars)} this week.` : 'A fresh week.',
        sub: !weekStars
          ? 'Every half hour you keep adds a star to your constellation.'
          : cols.some((c) => c.cloudy)
            ? `${duration(weekStars * HALF)} kept. Cloudy days are part of the sky too.`
            : `${duration(weekStars * HALF)} kept across your week.`
      },
      windows: {
        eyebrow: settings.blockingMode === 'allowlist' ? 'Allow work windows only' : 'Your windows',
        head:
          settings.blockingMode === 'allowlist'
            ? `Only ${(settings.allowedDomains || []).length} work windows open.`
            : wins.length
              ? `${darkCount} of ${wins.length} ${wins.length === 1 ? 'window' : 'windows'} ${inHours ? 'dark now.' : 'set to go dark.'}`
              : 'No windows yet.',
        sub:
          settings.blockingMode === 'allowlist'
            ? 'Every other website closes its shutters during your hours.'
            : wins.length
              ? inHours
                ? `Dark until ${tonight.endsAt ? clock(tonight.endsAt, true) : 'your hours end'}. Swipe or tap a window to open or shut it.`
                : 'They go dark during your hours. Swipe or tap one to test its shutters.'
              : 'Add the sites that pull you away. They go dark only during your hours.'
      },
      feeds: {
        eyebrow: 'Surgical feeds & daily budgets',
        head: `${feedCount} distraction ${feedCount === 1 ? 'feed' : 'feeds'} quieted.`,
        sub: `Keep YouTube Search, LinkedIn Jobs, and Instagram/X Direct Messages working while algorithmic feeds rest${activeBudgets ? ` · ${activeBudgets} daily time ${activeBudgets === 1 ? 'budget' : 'budgets'} active` : ''}.`
      },
      hours: {
        eyebrow: 'Your hours',
        head: todayWins.length ? `Today: ${todayWins.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(', ')}.` : 'No hours today.',
        sub: todayWins.length
          ? `${slotsOn(settings, runtime, today, today)} stars can come out today. One for every half hour you keep.`
          : 'A clear day. Turn on hours below, or start a focus session anytime.'
      },
      month: {
        eyebrow: new Date(`${tonight.date}T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
        head: monthTotal ? `${monthTotal} ${starsWord(monthTotal)} this month.` : 'A whole month of sky.',
        sub: monthTotal
          ? `${duration(monthTotal * HALF)} kept. Drag across the sky to drift through the month.`
          : 'Each day you keep adds a constellation. Nothing in it ever goes out.'
      }
    };

    const c = copies[place] || tonightCopy;
    const copySig = `${place}|${c.eyebrow}|${c.head}|${c.sub}`;
    if (copySig === lastCopySig) return;
    lastCopySig = copySig;

    const eye = el('p', 'smallcaps faint fade-swap', c.eyebrow);
    const h1 = el('h1', 'serif fade-swap', c.head);
    const sub = el('p', 'soft lede fade-swap', c.sub);
    sub.style.animationDelay = '110ms';
    copySec.replaceChildren(eye, h1, sub);
  }

  function renderInlineTaskBox() {
    const box = el('div', 'unlock-bar');
    if (inlineTask.kind === 'unbreakable') {
      const row = el('div', 'row-between');
      row.append(
        el('span', 'soft', inlineTask.message),
        (() => {
          const b = el('button', 'btn btn-line btn-sm', 'Back');
          b.type = 'button';
          b.addEventListener('click', () => {
            clearInlineTask();
            renderGround();
          });
          return b;
        })()
      );
      box.appendChild(row);
      return box;
    }

    if (inlineTask.kind === 'pin') {
      box.appendChild(el('span', 'smallcaps faint', `${inlineTask.label} · Enter your 6+ char PIN`));
      const row = el('div', 'row-wrap');
      const inp = el('input', 'field');
      inp.type = 'password';
      inp.placeholder = 'Strict Mode PIN';
      inp.style.width = '220px';
      const ok = el('button', 'btn btn-primary btn-sm', 'Verify & Apply');
      ok.type = 'button';
      const cancel = el('button', 'btn-text', 'Cancel');
      cancel.type = 'button';
      cancel.addEventListener('click', () => {
        clearInlineTask();
        renderGround();
      });
      ok.addEventListener('click', async () => {
        const res = await inlineTask.pendingFn({ type: 'pin', pin: inp.value });
        if (res?.ok) {
          clearInlineTask();
          await refreshAll();
        } else {
          inlineTask.error = res?.error || 'Incorrect PIN.';
          renderGround();
        }
      });
      row.append(inp, ok, cancel);
      box.appendChild(row);
      if (inlineTask.error) {
        const err = el('p', '', inlineTask.error);
        err.style.color = '#ffd9a0';
        err.style.fontSize = '0.8rem';
        box.appendChild(err);
      }
      return box;
    }

    const isHard = inlineTask.kind === 'hard-pause';
    box.appendChild(
      el(
        'span',
        'smallcaps faint',
        isHard
          ? `Step out ${inlineTask.dur} minutes · Type the 44-character code (paste disabled)`
          : `${inlineTask.label} · Type challenge code & wait for timer`
      )
    );
    const codeRow = el('div', 'row-wrap');
    const codeEl = el('div', 'challenge-code', inlineTask.code);
    codeEl.style.flex = '1 1 260px';
    const inp = el('input', 'field');
    inp.placeholder = 'Type exact code here…';
    inp.style.width = 'min(300px, 50vw)';
    inp.value = inlineTask.typed;
    inp.addEventListener('paste', (e) => e.preventDefault());

    const submit = el(
      'button',
      'btn btn-primary btn-sm',
      inlineTask.secs > 0 ? `Wait ${inlineTask.secs}s…` : isHard ? `Step out ${inlineTask.dur}m` : 'Verify & Apply'
    );
    submit.type = 'button';
    submit.dataset.inlineSubmit = '1';
    submit.disabled = inlineTask.secs > 0 || inlineTask.typed !== inlineTask.code;

    inp.addEventListener('input', () => {
      inlineTask.typed = inp.value;
      submit.disabled = inlineTask.secs > 0 || inlineTask.typed !== inlineTask.code;
    });

    const cancel = el('button', 'btn-text', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => {
      clearInlineTask();
      renderGround();
    });

    submit.addEventListener('click', async () => {
      const res = isHard
        ? await sendMsg({ type: 'START_HARD_PAUSE', code: inlineTask.typed })
        : await inlineTask.pendingFn({ type: 'challenge', code: inlineTask.typed });
      if (res?.ok) {
        clearInlineTask();
        await refreshAll();
      } else {
        inlineTask.error = res?.error || 'Verification failed.';
        renderGround();
      }
    });

    codeRow.append(codeEl, inp, submit, cancel);
    box.appendChild(codeRow);
    if (inlineTask.error) {
      const err = el('p', '', inlineTask.error);
      err.style.color = '#ffd9a0';
      err.style.fontSize = '0.8rem';
      box.appendChild(err);
    }
    return box;
  }

  function renderGround(backgroundTick = false) {
    if (!settings || !runtime || !tonight) return;
    app.dataset.place = place;
    app.style.setProperty('--ground-h', `${GROUND_H[place]}px`);

    const groundSig = `${place}|${tonight.phase}|${tonight.stars}|${tonight.slots}|${tonight.breaksLeft}|${tonight.hardPauseAllowed}|${tonight.openSites.join(',')}|${JSON.stringify(settings)}|${inlineTask ? inlineTask.kind : ''}|${statusNotice}|${addSiteErr}|${pinDraft}|${chosenFocusMins}|${customFocusMins}`;
    if (backgroundTick) {
      const activeEl = document.activeElement;
      if (activeEl && groundBody.contains(activeEl) && activeEl.matches?.('input, select, textarea')) {
        return;
      }
      if (groundSig === lastGroundSig) {
        return;
      }
    }
    lastGroundSig = groundSig;

    groundBody.replaceChildren();

    if (inlineTask) {
      groundBody.appendChild(renderInlineTaskBox());
      return;
    }

    if (place === 'tonight') {
      const grid = el('div', 'tonight-grid');
      const left = el('div', 'stack');

      if (tonight.phase === 'off') {
        const r = el('div', 'row-wrap');
        r.append(
          el('span', 'soft', 'Focus Mode is off. Nothing is blocked and no stars come out.'),
          (() => {
            const b = el('button', 'btn btn-primary', 'Switch it back on');
            b.type = 'button';
            b.addEventListener('click', async () => {
              await sendMsg({ type: 'TOGGLE_MASTER', enabled: true });
              await refreshAll();
            });
            return b;
          })()
        );
        left.appendChild(r);
      } else if (tonight.phase === 'rest') {
        const r = el('div', 'row-wrap');
        r.append(
          el('span', 'soft', 'Resting today. Windows are open and earned stars remain in your sky.'),
          (() => {
            const b = el('button', 'btn btn-cream', 'Clear the sky again');
            b.type = 'button';
            b.addEventListener('click', async () => {
              await sendMsg({ type: 'SKY_ACTION', op: 'rest', on: false });
              await refreshAll();
            });
            return b;
          })()
        );
        left.appendChild(r);
      } else if (tonight.phase === 'active' || tonight.phase === 'paused' || tonight.phase === 'break') {
        const row = el('div', 'row-wrap');
        if (tonight.phase === 'paused' && tonight.openSites.length) {
          const setBtn = el(
            'button',
            'btn btn-primary',
            tonight.openSites.length === 1 ? `Set ${siteName(tonight.openSites[0])} aside` : 'Set open windows aside'
          );
          setBtn.type = 'button';
          setBtn.addEventListener('click', async () => {
            for (const host of tonight.openSites) {
              await sendMsg({ type: 'SKY_ACTION', op: 'setAside', host });
            }
            await refreshAll();
          });
          row.appendChild(setBtn);
        }

        if (tonight.phase === 'break') {
          const backBtn = el('button', 'btn btn-cream', "I'm back");
          backBtn.type = 'button';
          backBtn.addEventListener('click', async () => {
            await sendMsg({ type: 'END_BREAK_NOW' });
            await refreshAll();
          });
          row.appendChild(backBtn);
        } else if (tonight.breaksLeft > 0 && settings.breaks?.emergencyEnabled) {
          const dur = settings.breaks?.emergencyDurationMin || 5;
          const stepBtn = el('button', 'btn btn-cream', `Step out ${dur} min`);
          stepBtn.type = 'button';
          stepBtn.addEventListener('click', async () => {
            await sendMsg({ type: 'START_EMERGENCY_BREAK' });
            await refreshAll();
          });
          row.appendChild(stepBtn);
        } else if (tonight.hardPauseAllowed) {
          const hDur = settings.breaks?.hardPauseDurationMin || 15;
          const hardBtn = el('button', 'btn btn-cream', `Step out ${hDur} min (Hard Task)`);
          hardBtn.type = 'button';
          hardBtn.addEventListener('click', openHardPauseInline);
          row.appendChild(hardBtn);
        }

        const restBtn = el('button', 'btn btn-line', 'Rest tonight');
        restBtn.type = 'button';
        restBtn.addEventListener('click', async () => {
          const res = await sendMsg({ type: 'SKY_ACTION', op: 'rest', on: true });
          if (res?.strictLocked) {
            await openInlineUnlock(
              (proof) => sendMsg({ type: 'SKY_ACTION', op: 'rest', on: true, unlockProof: proof }),
              'Rest tonight'
            );
            return;
          }
          await refreshAll();
        });
        row.appendChild(restBtn);

        if (tonight.breaksLeft > 0 && tonight.phase !== 'break') {
          const hint = el(
            'span',
            'faint',
            `${tonight.breaksLeft} ${tonight.breaksLeft === 1 ? 'step-out' : 'step-outs'} left. Stars wait while you're out; none are lost.`
          );
          hint.style.fontSize = '0.84rem';
          row.appendChild(hint);
        }
        left.appendChild(row);
      } else {
        const hdr = el('div', 'row-between');
        hdr.append(el('span', 'smallcaps faint', 'Focus right now'), el('span', 'faint', 'One star for every half hour you keep.'));
        const row = el('div', 'row-wrap');
        for (const m of FOCUS_PRESETS) {
          const chip = el('button', 'chip', duration(m));
          chip.type = 'button';
          chip.setAttribute('aria-pressed', String(!customFocusMins && chosenFocusMins === m));
          chip.addEventListener('click', () => {
            chosenFocusMins = m;
            customFocusMins = '';
            renderGround();
          });
          row.appendChild(chip);
        }
        const cInp = el('input', 'field');
        cInp.placeholder = 'min';
        cInp.inputMode = 'numeric';
        cInp.style.width = '78px';
        cInp.style.minHeight = '36px';
        cInp.style.borderRadius = '999px';
        cInp.style.textAlign = 'center';
        cInp.value = customFocusMins;

        const getMins = () => {
          if (!customFocusMins) return chosenFocusMins;
          const n = Number(customFocusMins);
          return Number.isFinite(n) && n >= 5 && n <= 720 ? Math.round(n) : null;
        };

        const startBtn = el('button', 'btn btn-primary', `Start · ${duration(getMins() || chosenFocusMins)}`);
        startBtn.type = 'button';
        startBtn.disabled = getMins() === null;

        cInp.addEventListener('input', () => {
          customFocusMins = cInp.value.replace(/[^0-9]/g, '').slice(0, 3);
          const valid = getMins();
          startBtn.disabled = valid === null;
          startBtn.textContent = valid ? `Start · ${duration(valid)}` : 'Start';
        });
        startBtn.addEventListener('click', async () => {
          const mins = getMins();
          if (!mins) return;
          await sendMsg({ type: 'START_DETOX', minutes: mins, label: `Focus (${duration(mins)})` });
          await refreshAll();
        });

        row.append(cInp, startBtn);
        left.append(hdr, row);
      }

      const dl = el('dl', 'tonight-facts');
      const mkFact = (dtTxt, ddTxt) => {
        const d = el('div');
        d.append(el('dt', 'smallcaps faint', dtTxt), el('dd', '', ddTxt));
        return d;
      };
      dl.append(
        mkFact('Hours', tonight.startsAt && tonight.endsAt ? `${clock(tonight.startsAt, true)}–${clock(tonight.endsAt, true)}` : 'none today'),
        mkFact('Stars', `${tonight.stars} of ${tonight.slots}`),
        mkFact('Kept', duration(tonight.keptShown))
      );

      grid.append(left, dl);
      groundBody.appendChild(grid);
      return;
    }

    if (place === 'week') {
      const monthTotal = computeMonthStars(settings, runtime, Date.now());
      const todayUsage = runtime.usageByDate?.[tonight.date] || {};
      const topDomains = Object.entries(todayUsage)
        .filter(([, st]) => (st?.seconds || 0) >= 30)
        .sort((a, b) => (b[1].seconds || 0) - (a[1].seconds || 0))
        .slice(0, 4);

      const row = el('div', 'row-between');
      const left = el('div', 'stack-sm');
      left.append(
        el('span', 'smallcaps faint', "This month's sky"),
        (() => {
          const p = el('p', 'serif', `${monthTotal} ${starsWord(monthTotal)} · ${duration(monthTotal * HALF)} kept`);
          p.style.fontSize = '1.45rem';
          return p;
        })(),
        el(
          'p',
          'faint',
          topDomains.length
            ? `Active tabs today: ${topDomains.map(([d, st]) => `${siteName(d)} (${formatDuration(st.seconds)})`).join(' · ')}`
            : 'A month of days makes a whole sky. Nothing in it ever goes out.'
        )
      );
      const driftBtn = el('button', 'btn btn-cream', 'Drift through the month');
      driftBtn.type = 'button';
      driftBtn.addEventListener('click', () => go('month'));
      row.append(left, driftBtn);
      groundBody.appendChild(row);
      return;
    }

    if (place === 'windows') {
      const grid = el('div', 'windows-ground');

      // Left column: Add window + Allowlist / Blocklist mode
      const leftCol = el('div', 'stack');
      const modeRow = el('div', 'row-wrap');
      const isAllow = settings.blockingMode === 'allowlist';
      modeRow.append(
        el('span', 'smallcaps faint', isAllow ? 'Add allowed work domain' : 'Add a dark window'),
        (() => {
          const modeBtn = el('button', 'chip', isAllow ? 'Mode: Allow Work Only' : 'Mode: Block Chosen');
          modeBtn.type = 'button';
          modeBtn.style.minHeight = '28px';
          modeBtn.style.fontSize = '0.75rem';
          modeBtn.setAttribute('aria-pressed', String(isAllow));
          modeBtn.addEventListener('click', async () => {
            await saveSettingsOrPrompt(
              { ...settings, blockingMode: isAllow ? 'blocklist' : 'allowlist' },
              'Switch blocking mode'
            );
          });
          return modeBtn;
        })()
      );

      const form = el('form', 'row');
      const inp = el('input', 'field');
      inp.id = 'sky-add-window-input';
      inp.style.width = 'min(250px, 55vw)';
      inp.placeholder = isAllow ? 'docs.google.com' : 'netflix.com';
      inp.value = addingSiteText;
      const addBtn = el('button', 'btn btn-cream btn-sm', 'Add');
      addBtn.type = 'submit';
      addBtn.disabled = !addingSiteText.trim();

      inp.addEventListener('input', () => {
        addingSiteText = inp.value;
        addBtn.disabled = !addingSiteText.trim();
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const host = normaliseHost(addingSiteText);
        if (!host) {
          addSiteErr = 'Try a domain like netflix.com';
          renderGround();
          return;
        }
        addSiteErr = '';
        addingSiteText = '';
        if (isAllow) {
          const nextAllowed = [...new Set([...(settings.allowedDomains || []), host])];
          await saveSettingsOrPrompt({ ...settings, allowedDomains: nextAllowed }, `Add ${host} to allowlist`);
        } else {
          const nextBlocked = [...new Set([...(settings.blockedSites || []), host])];
          await saveSettingsOrPrompt({ ...settings, blockedSites: nextBlocked }, `Add ${host}`);
        }
      });

      form.append(inp, addBtn);
      leftCol.append(modeRow, form);
      if (addSiteErr || statusNotice) {
        const msg = el('p', '', addSiteErr || statusNotice);
        msg.style.fontSize = '0.78rem';
        msg.style.color = '#ffd9a0';
        leftCol.appendChild(msg);
      } else if (isAllow) {
        const allowListLine = el(
          'p',
          'faint',
          `Open: ${(settings.allowedDomains || []).slice(0, 5).join(', ') || 'none'}`
        );
        allowListLine.style.fontSize = '0.76rem';
        leftCol.appendChild(allowListLine);
      }

      // Right column: How a dark window answers + Strict Mode lock method (Challenge / PIN / Unbreakable)
      const rightCol = el('div', 'stack');
      rightCol.appendChild(el('span', 'smallcaps faint', 'If you open a dark one'));
      const radioRow = el('div', 'row-wrap');
      radioRow.setAttribute('role', 'radiogroup');
      for (const opt of STRICT_OPTIONS) {
        const chip = el('button', 'chip', opt.name);
        chip.type = 'button';
        chip.setAttribute('role', 'radio');
        chip.setAttribute('aria-checked', String(settings.windowAnswer === opt.kind));
        chip.addEventListener('click', async () => {
          const next = {
            ...settings,
            windowAnswer: opt.kind,
            strictMode: {
              ...settings.strictMode,
              enabled: opt.kind === 'full'
            }
          };
          await saveSettingsOrPrompt(next, `Change shutters to ${opt.name}`);
        });
        radioRow.appendChild(chip);
      }

      if (settings.windowAnswer === 'full') {
        const curMethod = settings.strictMode?.unlockMethod || 'challenge';
        for (const [mKey, mName] of [
          ['challenge', 'Unlock: Typing Task'],
          ['pin', settings.strictMode?.pinHash ? 'Unlock: PIN ✓' : 'Unlock: Set PIN'],
          ['none', 'Unlock: Unbreakable']
        ]) {
          const mChip = el('button', 'chip', mName);
          mChip.type = 'button';
          mChip.style.minHeight = '32px';
          mChip.style.fontSize = '0.78rem';
          mChip.setAttribute('aria-pressed', String(curMethod === mKey));
          mChip.addEventListener('click', async () => {
            if (mKey === 'pin' && !settings.strictMode?.pinHash) {
              pinDraft = 'open';
              renderGround();
              return;
            }
            await saveSettingsOrPrompt(
              {
                ...settings,
                strictMode: { ...settings.strictMode, enabled: true, unlockMethod: mKey }
              },
              `Set lock to ${mName}`
            );
          });
          radioRow.appendChild(mChip);
        }
      }

      rightCol.appendChild(radioRow);

      if (pinDraft) {
        const pinRow = el('div', 'row-wrap');
        const pInp = el('input', 'field');
        pInp.type = 'password';
        pInp.placeholder = 'New 6+ char PIN';
        pInp.style.width = '180px';
        pInp.style.minHeight = '34px';
        const savePinBtn = el('button', 'btn btn-primary btn-sm', 'Save PIN');
        savePinBtn.type = 'button';
        const cancelPinBtn = el('button', 'btn-text', 'Cancel');
        cancelPinBtn.type = 'button';
        cancelPinBtn.addEventListener('click', () => {
          pinDraft = '';
          renderGround();
        });
        savePinBtn.addEventListener('click', async () => {
          if ((pInp.value || '').trim().length < 6) {
            flashNotice('PIN must be at least 6 characters.');
            return;
          }
          const hashed = await hashPin(pInp.value.trim());
          pinDraft = '';
          await saveSettingsOrPrompt(
            {
              ...settings,
              windowAnswer: 'full',
              strictMode: { ...settings.strictMode, enabled: true, unlockMethod: 'pin', pinHash: hashed }
            },
            'Save Strict Mode PIN'
          );
        });
        pinRow.append(pInp, savePinBtn, cancelPinBtn);
        rightCol.appendChild(pinRow);
      } else {
        const activeOpt = STRICT_OPTIONS.find((x) => x.kind === settings.windowAnswer) || STRICT_OPTIONS[0];
        const line = el('p', 'soft', activeOpt.line);
        line.style.fontSize = '0.84rem';
        rightCol.appendChild(line);
      }

      grid.append(leftCol, rightCol);
      groundBody.appendChild(grid);
      return;
    }

    if (place === 'feeds') {
      const grid = el('div', 'feeds-ground');

      // Left: Surgical social feed toggles (keep Search & DMs working)
      const left = el('div', 'stack');
      left.appendChild(el('span', 'smallcaps faint', 'Surgical feed shutters (Search & DMs stay open)'));
      const pills = el('div', 'feed-pills');
      const feedDefs = [
        ['youtubeHome', 'YT Home'],
        ['youtubeShorts', 'YT Shorts'],
        ['youtubeRecommendations', 'YT Watch Recs'],
        ['youtubeComments', 'YT Comments'],
        ['instagramFeed', 'IG Feed'],
        ['instagramReels', 'IG Reels'],
        ['instagramExplore', 'IG Explore'],
        ['linkedinFeed', 'LinkedIn Feed'],
        ['xFeed', 'X Timeline (keep DMs)']
      ];
      for (const [fKey, fLabel] of feedDefs) {
        const on = Boolean(settings.feeds?.[fKey]);
        const chip = el('button', 'chip', `${on ? '✓ ' : ''}${fLabel}`);
        chip.type = 'button';
        chip.style.minHeight = '32px';
        chip.style.fontSize = '0.8rem';
        chip.setAttribute('aria-pressed', String(on));
        chip.addEventListener('click', async () => {
          const nextFeeds = { ...settings.feeds, [fKey]: !on };
          let nextBlocked = [...(settings.blockedSites || [])];
          // Turning on X Timeline hiding automatically switches x.com from full block to DMs-friendly feed hiding (outside strict lock)
          if (fKey === 'xFeed' && !on && !tonight.isStrictLocked) {
            nextBlocked = nextBlocked.filter((d) => normalizeDomain(d) !== 'x.com');
          }
          await saveSettingsOrPrompt(
            { ...settings, feeds: nextFeeds, blockedSites: nextBlocked },
            `Toggle ${fLabel}`
          );
        });
        pills.appendChild(chip);
      }
      left.appendChild(pills);

      // Overlay backdrop & Backup / Welcome replay row
      const toolsRow = el('div', 'row-wrap');
      const curOverlay = settings.overlayTheme || 'match';
      const overlayChoices = [
        { val: 'match', label: 'Curtain: Match theme' },
        { val: 'sky', label: 'Curtain: Sky & Stars' },
        { val: 'classic', label: 'Curtain: Calm Photo' }
      ];
      for (const ch of overlayChoices) {
        const b = el('button', 'chip', ch.label);
        b.type = 'button';
        b.style.minHeight = '30px';
        b.style.fontSize = '0.75rem';
        b.setAttribute('aria-pressed', String(curOverlay === ch.val));
        b.addEventListener('click', async () => {
          await sendMsg({ type: 'SET_THEME', uiTheme: 'sky', overlayTheme: ch.val });
          await refreshAll();
        });
        toolsRow.appendChild(b);
      }

      const photoBtn = el('label', 'btn-text');
      photoBtn.style.fontSize = '0.78rem';
      photoBtn.textContent = 'Upload photo';
      const photoInput = el('input');
      photoInput.type = 'file';
      photoInput.accept = 'image/jpeg,image/png,image/webp';
      photoInput.style.display = 'none';
      photoInput.addEventListener('change', () => {
        const file = photoInput.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = String(reader.result || '');
          if (!isValidCustomImageDataUrl(dataUrl)) {
            flashNotice('Please choose a JPG/PNG/WebP under 450 KB.');
            return;
          }
          const id = `custom-${Date.now()}`;
          const nextPics = [...(settings.customPictures || []).slice(-5), { id, name: file.name.slice(0, 40), quote: 'Your quiet space.', dataUrl }];
          await saveSettingsOrPrompt({ ...settings, customPictures: nextPics, calmPictureMode: id, overlayTheme: 'classic' });
          flashNotice('Custom calm photo saved (Curtain set to Calm Photo).');
        };
        reader.readAsDataURL(file);
      });
      photoBtn.appendChild(photoInput);

      const exportBtn = el('button', 'btn-text', 'Export JSON');
      exportBtn.type = 'button';
      exportBtn.style.fontSize = '0.78rem';
      exportBtn.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), settings, runtime }, null, 2)], {
          type: 'application/json'
        });
        const a = el('a');
        a.href = URL.createObjectURL(blob);
        a.download = `focus-mode-sky-${tonight.date}.json`;
        a.click();
      });

      const importLbl = el('label', 'btn-text');
      importLbl.style.fontSize = '0.78rem';
      importLbl.textContent = 'Import JSON';
      const importInput = el('input');
      importInput.type = 'file';
      importInput.accept = 'application/json';
      importInput.style.display = 'none';
      importInput.addEventListener('change', () => {
        const f = importInput.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const parsed = JSON.parse(String(reader.result || '{}'));
            const r = await sendMsg({ type: 'IMPORT_BACKUP', backup: parsed });
            if (r?.ok) {
              await refreshAll();
              flashNotice('Backup imported.');
            } else {
              flashNotice(r?.error || 'Import rejected.');
            }
          } catch {
            flashNotice('Invalid JSON backup file.');
          }
        };
        reader.readAsText(f);
      });
      importLbl.appendChild(importInput);

      const welcomeLink = el('a', 'btn-text', 'Welcome tour');
      welcomeLink.href = '../welcome/welcome.html?mode=sky';
      welcomeLink.style.fontSize = '0.78rem';

      toolsRow.append(photoBtn, exportBtn, importLbl, welcomeLink);
      left.appendChild(toolsRow);

      // Right: Daily per-site time budgets & 8s Breath sites
      const right = el('div', 'stack');
      right.appendChild(el('span', 'smallcaps faint', 'Daily time budgets & 8s breath sites'));

      const ruleChips = el('div', 'feed-pills');
      for (const rule of settings.usageRules || []) {
        const chip = el('button', 'chip', `${rule.enabled ? '✓ ' : ''}${siteName(rule.domain)} · ${rule.maxMinutesPerDay}m/d`);
        chip.type = 'button';
        chip.style.minHeight = '30px';
        chip.style.fontSize = '0.78rem';
        chip.setAttribute('aria-pressed', String(Boolean(rule.enabled)));
        chip.addEventListener('click', async () => {
          const nextRules = (settings.usageRules || []).map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r));
          await saveSettingsOrPrompt({ ...settings, usageRules: nextRules }, `Toggle ${rule.domain} budget`);
        });
        ruleChips.appendChild(chip);
      }
      for (const ps of settings.mindfulPauseSites || []) {
        const chip = el('button', 'chip', `8s · ${siteName(ps)} ×`);
        chip.type = 'button';
        chip.style.minHeight = '30px';
        chip.style.fontSize = '0.78rem';
        chip.setAttribute('aria-pressed', 'true');
        chip.addEventListener('click', async () => {
          const nextP = (settings.mindfulPauseSites || []).filter((x) => normalizeDomain(x) !== normalizeDomain(ps));
          await saveSettingsOrPrompt({ ...settings, mindfulPauseSites: nextP }, `Remove ${ps} breath`);
        });
        ruleChips.appendChild(chip);
      }
      right.appendChild(ruleChips);

      const bForm = el('form', 'row-wrap');
      const dInp = el('input', 'field');
      dInp.placeholder = 'reddit.com';
      dInp.style.width = '136px';
      dInp.style.minHeight = '34px';
      dInp.value = newBudgetDomain;
      dInp.addEventListener('input', () => {
        newBudgetDomain = dInp.value;
      });
      const mInp = el('input', 'field');
      mInp.placeholder = 'min';
      mInp.inputMode = 'numeric';
      mInp.style.width = '64px';
      mInp.style.minHeight = '34px';
      mInp.value = newBudgetMins;
      mInp.addEventListener('input', () => {
        newBudgetMins = mInp.value.replace(/[^0-9]/g, '').slice(0, 3);
      });
      const addRuleBtn = el('button', 'btn btn-cream btn-sm', '+ Limit');
      addRuleBtn.type = 'submit';

      const addBreathBtn = el('button', 'btn btn-line btn-sm', '+ 8s Breath');
      addBreathBtn.type = 'button';
      addBreathBtn.addEventListener('click', async () => {
        const host = normaliseHost(newBudgetDomain || newPauseSite);
        if (!host) {
          flashNotice('Enter a domain like news.ycombinator.com first.');
          return;
        }
        newBudgetDomain = '';
        const nextPause = [...new Set([...(settings.mindfulPauseSites || []), host])];
        await saveSettingsOrPrompt({ ...settings, mindfulPauseSites: nextPause }, `Add 8s breath on ${host}`);
      });

      bForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const host = normaliseHost(newBudgetDomain);
        const mins = Math.max(5, Math.min(600, Number(newBudgetMins) || 30));
        if (!host) {
          flashNotice('Enter a valid domain like reddit.com.');
          return;
        }
        newBudgetDomain = '';
        const existing = (settings.usageRules || []).find((r) => normalizeDomain(r.domain) === host);
        const nextRules = existing
          ? settings.usageRules.map((r) => (normalizeDomain(r.domain) === host ? { ...r, enabled: true, maxMinutesPerDay: mins } : r))
          : [...(settings.usageRules || []), { id: `u-${Date.now()}`, domain: host, enabled: true, maxMinutesPerDay: mins, maxOpensPerDay: 0, warnAtPercent: 80 }];
        await saveSettingsOrPrompt({ ...settings, usageRules: nextRules }, `Set ${mins}m budget on ${host}`);
      });

      bForm.append(dInp, mInp, addRuleBtn, addBreathBtn);
      right.appendChild(bForm);
      if (statusNotice) {
        const st = el('p', '', statusNotice);
        st.style.color = '#ffd9a0';
        st.style.fontSize = '0.78rem';
        right.appendChild(st);
      }

      grid.append(left, right);
      groundBody.appendChild(grid);
      return;
    }

    if (place === 'hours') {
      const wrap = el('div', 'hours-editor');
      const list = el('ul', 'hours-list');

      const schedules = settings.schedules || [];
      schedules.forEach((sc) => {
        const startMin = parseTimeToMinutes(sc.startTime);
        const endMin = parseTimeToMinutes(sc.endTime);
        const stars = Math.ceil(spanLengthMinutes(startMin, endMin) / HALF);

        const li = el('li', 'hours-row');
        if (!sc.enabled) li.dataset.off = 'true';

        const savePatch = async (patch) => {
          const nextScheds = schedules.map((item) => (item.id === sc.id ? { ...item, ...patch } : item));
          await saveSettingsOrPrompt({ ...settings, schedules: nextScheds }, `Edit ${sc.name}`);
        };

        const sw = createSwitch({
          checked: sc.enabled,
          label: `${sc.name}, ${sc.enabled ? 'on' : 'off'}`,
          onChange: (enabled) => savePatch({ enabled })
        });

        const nameInp = el('input', 'field hours-name');
        nameInp.value = sc.name || 'Focus hours';
        nameInp.maxLength = 28;
        nameInp.setAttribute('aria-label', 'Schedule name');
        nameInp.addEventListener('change', () => {
          const clean = nameInp.value.trim() || 'Focus hours';
          savePatch({ name: clean });
        });

        const daysBox = el('div', 'row');
        daysBox.style.gap = '4px';
        daysBox.setAttribute('role', 'group');
        daysBox.setAttribute('aria-label', `Days for ${sc.name}`);
        for (const d of DAY_ORDER) {
          const activeDay = (sc.days || []).includes(d);
          const db = el('button', 'day', DAY_LETTERS[d]);
          db.type = 'button';
          db.setAttribute('aria-pressed', String(activeDay));
          db.setAttribute('aria-label', WEEKDAYS[d]);
          db.addEventListener('click', () => {
            const nextDays = activeDay ? sc.days.filter((x) => x !== d) : [...(sc.days || []), d];
            savePatch({ days: nextDays });
          });
          daysBox.appendChild(db);
        }

        const mkTimeSelect = (lbl, valMin, keyName) => {
          const sel = el('select', 'field hours-time');
          sel.setAttribute('aria-label', lbl);
          const opts = HALF_HOUR_OPTIONS.includes(valMin)
            ? HALF_HOUR_OPTIONS
            : [...HALF_HOUR_OPTIONS, valMin].sort((a, b) => a - b);
          for (const m of opts) {
            const o = el('option', '', clock(m));
            o.value = String(m);
            if (m === valMin) o.selected = true;
            sel.appendChild(o);
          }
          sel.addEventListener('change', () => {
            savePatch({ [keyName]: minutesToTimeStr(Number(sel.value)) });
          });
          return sel;
        };

        const starLbl = el('span', 'faint tabular-nums', `${stars} ${starsWord(stars)}`);
        starLbl.style.fontSize = '0.82rem';

        const rmCell =
          schedules.length > 1
            ? (() => {
                const rb = el('button', 'hours-remove', '×');
                rb.type = 'button';
                rb.setAttribute('aria-label', `Remove ${sc.name}`);
                rb.addEventListener('click', async () => {
                  const nextScheds = schedules.filter((x) => x.id !== sc.id);
                  await saveSettingsOrPrompt({ ...settings, schedules: nextScheds }, `Remove ${sc.name}`);
                });
                return rb;
              })()
            : el('span');

        li.append(
          sw,
          nameInp,
          daysBox,
          mkTimeSelect(`${sc.name} starts`, startMin, 'startTime'),
          el('span', 'faint', '–'),
          mkTimeSelect(`${sc.name} ends`, endMin, 'endTime'),
          starLbl,
          rmCell
        );
        list.appendChild(li);
      });

      const side = el('div', 'hours-side');
      const addRow = el('div', 'row-wrap');
      if (schedules.length < 5) {
        const addBtn = el('button', 'btn btn-line btn-sm', '+ Add hours');
        addBtn.type = 'button';
        addBtn.addEventListener('click', async () => {
          const nextScheds = [
            ...schedules,
            {
              id: `sched-${Date.now()}`,
              name: 'Evening sky',
              enabled: true,
              days: [1, 2, 3, 4, 5],
              startTime: '18:00',
              endTime: '22:00'
            }
          ];
          await saveSettingsOrPrompt({ ...settings, schedules: nextScheds });
        });
        addRow.appendChild(addBtn);

        const sleepBtn = el('button', 'chip', '+ Sleep 22–07');
        sleepBtn.type = 'button';
        sleepBtn.style.minHeight = '32px';
        sleepBtn.style.fontSize = '0.76rem';
        sleepBtn.addEventListener('click', async () => {
          const nextScheds = [
            ...schedules,
            {
              id: `sleep-${Date.now()}`,
              name: 'Sleep Guard',
              enabled: true,
              days: [0, 1, 2, 3, 4, 5, 6],
              startTime: '22:00',
              endTime: '07:00'
            }
          ];
          await saveSettingsOrPrompt({ ...settings, schedules: nextScheds });
        });
        addRow.appendChild(sleepBtn);
      }
      side.appendChild(addRow);

      // Step-outs per day & length
      const stepCountRow = el('div', 'row-wrap');
      stepCountRow.appendChild(el('span', 'smallcaps faint', 'Step-outs:'));
      for (const n of [0, 1, 2, 3]) {
        const curN = settings.breaks?.emergencyEnabled === false ? 0 : (settings.breaks?.emergencyMaxPerDay ?? 2);
        const c = el('button', 'chip', String(n));
        c.type = 'button';
        c.style.minHeight = '30px';
        c.style.padding = '0 10px';
        c.setAttribute('aria-pressed', String(curN === n));
        c.addEventListener('click', async () => {
          await saveSettingsOrPrompt(
            {
              ...settings,
              breaks: {
                ...settings.breaks,
                emergencyEnabled: n > 0,
                emergencyMaxPerDay: n > 0 ? n : 0
              }
            },
            'Change step-outs per day'
          );
        });
        stepCountRow.appendChild(c);
      }
      side.appendChild(stepCountRow);

      const stepLenRow = el('div', 'row-wrap');
      stepLenRow.appendChild(el('span', 'smallcaps faint', 'Length:'));
      for (const m of [5, 10, 15]) {
        const curM = settings.breaks?.emergencyDurationMin || 5;
        const c = el('button', 'chip', `${m}m`);
        c.type = 'button';
        c.style.minHeight = '30px';
        c.style.padding = '0 10px';
        c.setAttribute('aria-pressed', String(curM === m));
        c.addEventListener('click', async () => {
          await saveSettingsOrPrompt(
            { ...settings, breaks: { ...settings.breaks, emergencyDurationMin: m } },
            'Change step-out length'
          );
        });
        stepLenRow.appendChild(c);
      }
      const hardOn = settings.breaks?.hardPauseEnabled !== false;
      const hardChip = el('button', 'chip', hardOn ? '✓ 15m Task Valve' : '15m Task Off');
      hardChip.type = 'button';
      hardChip.style.minHeight = '30px';
      hardChip.style.fontSize = '0.75rem';
      hardChip.setAttribute('aria-pressed', String(hardOn));
      hardChip.addEventListener('click', async () => {
        await saveSettingsOrPrompt(
          { ...settings, breaks: { ...settings.breaks, hardPauseEnabled: !hardOn } },
          'Toggle 15m Hard-Task safety valve'
        );
      });
      stepLenRow.appendChild(hardChip);
      side.appendChild(stepLenRow);

      wrap.append(list, side);
      groundBody.appendChild(wrap);
      return;
    }

    if (place === 'month') {
      const allStars = Object.keys(runtime.sky?.evenings || {}).reduce(
        (sum, k) => sum + starsOn(settings, runtime, k, dateKeyFromMs(tonight.now)),
        0
      );
      const row = el('div', 'row-between');
      const left = el('div', 'row-wrap');
      const prevBtn = el('button', 'btn btn-line btn-sm', '‹ Earlier');
      prevBtn.type = 'button';
      prevBtn.addEventListener('click', () => monthWidget?.pan(-1));
      const nextBtn = el('button', 'btn btn-line btn-sm', 'Later ›');
      nextBtn.type = 'button';
      nextBtn.addEventListener('click', () => monthWidget?.pan(1));
      left.append(prevBtn, nextBtn, el('span', 'faint', 'Drag the sky, scroll sideways, or press [ and ].'));

      const rightStat = el(
        'span',
        'serif',
        `All-time sky: ${allStars} ${starsWord(allStars)} · ${duration(allStars * HALF)} kept`
      );
      rightStat.style.fontSize = '1.15rem';
      row.append(left, rightStat);
      groundBody.appendChild(row);
    }
  }

  mountDevClock(
    () => tonight,
    async (payload) => {
      await sendMsg({ type: 'SKY_ACTION', ...payload });
      await refreshAll();
    }
  );

  let storageDebounce = null;
  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area && area !== 'local') return;
    if (storageDebounce) clearTimeout(storageDebounce);
    storageDebounce = window.setTimeout(() => {
      storageDebounce = null;
      void refreshAll({ flush: false, backgroundTick: true });
    }, 150);
  });

  window.setInterval(() => {
    if (!document.hidden) {
      void refreshAll({ flush: false, backgroundTick: true });
    }
  }, 30_000);

  await refreshAll({ flush: true, backgroundTick: false });
})();
