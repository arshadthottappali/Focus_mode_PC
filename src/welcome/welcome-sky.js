import {
  HALF,
  SCREEN_COUNT,
  SUGGESTED_SITES,
  WEEKDAYS_SHORT,
  clock,
  duration,
  eveningAria,
  normaliseHost,
  siteName
} from '../shared/sky-core.js';
import {
  Rig,
  applySkyVars,
  bindRig,
  createArrowSvg,
  createConstellationSvg,
  createDimmerEl,
  createFacadeEl,
  createHoursArcSvg,
  createMarkSvg,
  createRooftopsSvg,
  createTreatmentEl,
  el,
  mountSkyBackdrop,
  svgEl,
  updateRooftopsSvg,
  updateTreatmentEl
} from '../shared/sky-scene.js';

const PRESETS = [
  { name: 'Work day', start: 9 * 60, len: 480 },
  { name: 'Evenings', start: 18 * 60, len: 240 },
  { name: 'Mornings', start: 7 * 60, len: 120 },
  { name: 'Late', start: 21 * 60, len: 180 }
];

const STRICT_CHOICES = [
  {
    kind: 'full',
    name: 'Shutters (Strict)',
    line: 'Closed until your hours end, with two quick 5m step-outs and a 15m emergency typing task.'
  },
  {
    kind: 'breath',
    name: 'A breath',
    line: 'Eight slow seconds first. Then the choice is still yours.'
  },
  {
    kind: 'soft',
    name: 'A curtain',
    line: 'It asks once. One tap holds your forming star and opens the window for tonight.'
  }
];

const SAMPLE_WEEK = [1, 0.75, 0, 1, 0.5, 0.875, 0.625];
const GROUND_H = [166, 186, 206, 206, 152, 160];
const DEPTHS = [0.06, 0.66, 0.72, 0.78, 0.9, 1];
const LAST = 5;

const LAYERS = [
  /* 0 constellation */ {
    depth: 0.9,
    poses: [{}, { y: -0.04, s: 0.92, o: 0.16 }, { y: -0.22, s: 0.8, o: 0.35 }, { y: -0.12, s: 0.86, o: 0.28 }, { y: 0.3, s: 0.32, o: 0 }, {}]
  },
  /* 1 hours arc */ {
    depth: 0.6,
    poses: [{ o: 0, y: 0.05 }, {}, { o: 0, y: -0.12 }, { o: 0, y: -0.12 }, { o: 0 }, { o: 0 }]
  },
  /* 2 sample week */ {
    depth: 0.5,
    poses: [{ o: 0, s: 1.15 }, { o: 0, s: 1.15 }, { o: 0, s: 1.15 }, { o: 0, s: 1.12 }, {}, { o: 0, s: 0.9 }]
  },
  /* 3 rooftops */ {
    depth: 0.25,
    poses: [{}, { y: 0.03 }, { y: 0.08, s: 1.2, o: 0.45 }, {}, { y: 0.16, s: 0.97 }, {}]
  },
  /* 4 treatment */ {
    depth: 0.2,
    poses: [{ o: 0, y: 0.06 }, { o: 0, y: 0.06 }, { o: 0, y: 0.06 }, {}, { o: 0, y: 0.06 }, { o: 0, y: 0.06 }]
  },
  /* 5 facade */ {
    depth: 0.1,
    poses: [{ y: 1.05, o: 0 }, { y: 1.05, o: 0 }, {}, { y: 1.05, o: 0 }, { y: 1.05, o: 0 }, { y: 1.05, o: 0 }]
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

(function initWelcome() {
  const app = document.getElementById('app');
  if (!app) return;

  let step = 0;
  let dim = { v: 0, origin: 0.2 };
  let switched = false;
  let start = 9 * 60;
  let len = 480;
  let everyDay = false;
  let cleanFeeds = true;
  let sites = SUGGESTED_SITES.map((host, i) => ({ host, dark: i < 4 }));
  let addingText = '';
  let addError = '';
  let strict = 'full';
  let completed = false;

  mountSkyBackdrop(app, { cloudy: false });

  // Topbar
  const topbar = el('header', 'topbar');
  const brand = el('div', 'brand-mark');
  brand.append(createMarkSvg(30), el('span', 'serif brand-title', 'Focus Mode'));
  const stepsOl = el('ol', 'steps');
  const stepDots = Array.from({ length: LAST + 1 }, () => {
    const li = el('li');
    const s = svgEl('svg', { viewBox: '-10 -10 20 20', 'aria-hidden': 'true' });
    s.appendChild(svgEl('path', { d: 'M0 -8 Q1.2 -1.2 8 0 Q1.2 1.2 0 8 Q-1.2 1.2 -8 0 Q-1.2 -1.2 0 -8Z' }));
    li.appendChild(s);
    stepsOl.appendChild(li);
    return li;
  });
  const rightTop = el('div', 'row');
  rightTop.style.gap = '12px';
  const classicSetupBtn = el('button', 'btn btn-line btn-sm', '☀ Classic Setup');
  classicSetupBtn.type = 'button';
  classicSetupBtn.addEventListener('click', async () => {
    classicSetupBtn.disabled = true;
    await sendMsg({ type: 'SET_THEME', uiTheme: 'classic' });
    window.location.replace('welcome-classic.html');
  });
  rightTop.append(stepsOl, classicSetupBtn);
  topbar.append(brand, rightTop);

  // Stage & 6 camera layers
  const stage = el('div', 'stage');
  const lConst = el('div', 'layer l-const');
  const lArc = el('div', 'layer l-arc');
  const lWeek = el('div', 'layer l-week');
  const lRoofs = el('div', 'layer l-roofs');
  const lTreat = el('div', 'layer l-treat');
  const lFacade = el('div', 'layer l-facade');
  const layerEls = [lConst, lArc, lWeek, lRoofs, lTreat, lFacade];
  stage.append(...layerEls);

  const roofsSvg = createRooftopsSvg({ screens: Array.from({ length: SCREEN_COUNT }, () => true), wave: dim });
  lRoofs.appendChild(roofsSvg);
  const treatEl = createTreatmentEl(strict);
  lTreat.appendChild(treatEl);

  const hoursArcSvg = createHoursArcSvg({
    start,
    len,
    onChange(nextS, nextL) {
      start = nextS;
      len = nextL;
      refreshConstellationAndWeek();
      renderGround();
    }
  });
  lArc.appendChild(hoursArcSvg);

  // Copy block
  const copySec = el('section', 'copy welcome-copy');
  copySec.setAttribute('aria-live', 'polite');

  // Pin hint on final step
  const pinHint = el('div', 'pin-hint rise');
  pinHint.style.display = 'none';
  const pinSvg = svgEl('svg', { width: '74', height: '64', viewBox: '0 0 74 64', 'aria-hidden': 'true' });
  pinSvg.append(
    svgEl('path', {
      d: 'M6 58 C 20 40, 44 40, 62 10',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-dasharray': '3 6'
    }),
    svgEl('path', {
      d: 'M54 12 L 63 8 L 64 18',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    })
  );
  const pinP = el('p');
  const pinStrong = el('strong', '', 'Pin it to your toolbar. ');
  pinP.append(
    pinStrong,
    document.createTextNode('Click the puzzle icon in your browser toolbar, then pin Focus Mode. Its star fills as each of yours forms.')
  );
  pinHint.append(pinSvg, pinP);

  // Ground footer
  const ground = el('footer', 'ground');
  const groundInner = el('div', 'ground-inner has-nav');
  const groundBody = el('div', 'ground-body');
  const groundNav = el('nav', 'ground-nav');
  groundNav.setAttribute('aria-label', 'Steps');
  groundInner.append(groundBody, groundNav);
  ground.appendChild(groundInner);

  app.append(topbar, stage, copySec, pinHint, ground);

  const getDarkSites = () => sites.filter((s) => s.dark);
  const canGo = (a, b) => {
    if (b < a) return a !== LAST;
    if (a === 0) return switched;
    if (a === 2) return getDarkSites().length > 0;
    return a < LAST;
  };

  const finishOnboarding = async () => {
    if (completed) return;
    completed = true;
    const end = (start + len) % (24 * 60);
    await sendMsg({
      type: 'SKY_ACTION',
      op: 'completeOnboarding',
      uiTheme: 'sky',
      start,
      end,
      days: everyDay ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5],
      sites: getDarkSites().map((s) => s.host),
      cleanFeeds,
      windowAnswer: strict
    });
  };

  const rig = new Rig(LAYERS, LAST + 1, 0);

  function syncSkyDepth(live = false) {
    const d = step === 0 ? (switched ? 0.62 : 0.06 + dim.v * 0.56) : DEPTHS[step];
    applySkyVars(d, live);
  }

  function refreshRooftops() {
    const wave = step === 0 && !switched ? dim : null;
    const screens = Array.from({ length: SCREEN_COUNT }, () => step === 0 && !switched);
    updateRooftopsSvg(roofsSvg, { screens, wave });
  }

  function refreshConstellationAndWeek() {
    const slots = Math.max(1, Math.round(len / HALF));
    const end = (start + len) % (24 * 60);
    lConst.replaceChildren(
      createConstellationSvg({
        seed: step >= LAST ? `tonight-${start}-${len}` : `welcome-${len}`,
        slots: step === 0 && !switched ? 0 : slots,
        stars: step >= LAST ? 0 : switched ? 1 : 0,
        forming: step >= LAST,
        progress: 0.35,
        igniteDelay: 0.12,
        label:
          step === 0
            ? undefined
            : step >= LAST
              ? `${slots} stars can come out`
              : `${slots} stars per session, ${clock(start)} to ${clock(end)}`
      })
    );

    lWeek.replaceChildren();
    SAMPLE_WEEK.forEach((f, i) => {
      const n = Math.round(slots * f);
      const wd = (i + 1) % 7;
      const fig = el('figure', 'week-night');
      fig.appendChild(
        createConstellationSvg({
          seed: `sample-${i}`,
          slots,
          stars: n,
          cloudy: n === 0,
          quiet: true,
          scale: 5.5,
          glow: false,
          label: eveningAria(wd, n, n === 0 ? 'cloudy' : undefined)
        })
      );
      const cap = el('figcaption');
      cap.append(
        el('span', 'smallcaps', WEEKDAYS_SHORT[wd]),
        el('span', '', n ? `${n} ${n === 1 ? 'star' : 'stars'}` : 'cloudy')
      );
      fig.appendChild(cap);
      lWeek.appendChild(fig);
    });
  }

  function refreshFacade() {
    lFacade.replaceChildren(
      createFacadeEl({
        sites: sites.map((s) => ({
          ...s,
          removable: false,
          note:
            cleanFeeds && (s.host === 'youtube.com' || s.host === 'instagram.com')
              ? s.host === 'youtube.com'
                ? 'Search stays open'
                : 'DMs stay open'
              : ''
        })),
        maxWindows: 7,
        onToggle(host) {
          sites = sites.map((s) => (s.host === host ? { ...s, dark: !s.dark } : s));
          refreshFacade();
          renderGround();
          renderNav();
        }
      })
    );
  }

  function renderCopy() {
    const slots = Math.max(1, Math.round(len / HALF));
    const copies = [
      switched
        ? {
            eyebrow: 'Focus Mode',
            h: 'There. Your first star.',
            p: 'Each half hour you keep with the noise off, another one comes out. Your day becomes a constellation.'
          }
        : {
            eyebrow: 'Focus Mode',
            h: 'Every window is lit.',
            p: 'Feeds, Shorts, a dozen tabs. The day hums with them. Slide the dimmer and watch the town go quiet.'
          },
      {
        eyebrow: 'Your hours',
        h: 'When is your sky?',
        p: "Paint your hours onto the sun's path. Press anywhere on the arc and drag. A star waits in every half hour."
      },
      {
        eyebrow: 'Your windows',
        h: 'Which windows go dark?',
        p: 'Swipe across a window, or tap it, to close its shutters for your hours. Outside them, everything opens again.'
      },
      {
        eyebrow: 'If you open one',
        h: 'Calm, or locked tight.',
        p: 'Choose how a dark window answers when you knock anyway. You can change this anytime in your sky.'
      },
      {
        eyebrow: 'Over time',
        h: 'A week is seven constellations.',
        p: 'Some days are bright, some are cloudy. A cloudy day spoils nothing: the sky keeps every star you made.'
      },
      {
        eyebrow: 'Ready',
        h: 'Your sky is set.',
        p: `At ${clock(start)} your first star begins to form. Each half hour you keep, another comes out — up to ${slots} a session.`
      }
    ];
    const c = copies[step];
    const eye = el('p', 'smallcaps faint fade-swap', c.eyebrow);
    const h1 = el('h1', 'serif fade-swap', c.h);
    const lede = el('p', 'soft lede fade-swap', c.p);
    lede.style.animationDelay = '110ms';
    copySec.replaceChildren(eye, h1, lede);
  }

  let dimmerNode = null;

  function renderGround() {
    app.dataset.step = String(step);
    app.style.setProperty('--ground-h', `${GROUND_H[step]}px`);
    stepsOl.setAttribute('aria-label', `Step ${step + 1} of ${LAST + 1}`);
    stepsOl.style.visibility = step === LAST ? 'hidden' : 'visible';
    stepDots.forEach((li, i) => {
      li.dataset.on = String(i <= step);
      if (i === step) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
    pinHint.style.display = step === LAST ? 'flex' : 'none';
    groundInner.classList.toggle('has-nav', step < LAST);

    groundBody.replaceChildren();
    const slots = Math.max(1, Math.round(len / HALF));
    const end = (start + len) % (24 * 60);

    if (step === 0) {
      const row = el('div', 'row-wrap');
      row.style.gap = '14px 26px';
      const titleSpan = el('span', 'serif', switched ? 'The noise is off' : dim.v > 0 ? 'Keep going…' : 'Slide to dim the noise');
      titleSpan.style.fontSize = '1.3rem';
      const subSpan = el(
        'span',
        'faint',
        switched
          ? 'The town went quiet, and the sky came out. That star is yours.'
          : 'Drag, or just tap it. Nothing is blocked yet; this is only to show you.'
      );
      subSpan.style.fontSize = '0.86rem';

      dimmerNode = createDimmerEl({
        value: switched ? 1 : dim.v,
        done: switched,
        onChange(v, origin) {
          dim = { v, origin };
          if (!switched) {
            titleSpan.textContent = v > 0 ? 'Keep going…' : 'Slide to dim the noise';
            syncSkyDepth(true);
            refreshRooftops();
          }
        },
        onDone() {
          switched = true;
          syncSkyDepth(false);
          refreshRooftops();
          refreshConstellationAndWeek();
          renderCopy();
          renderGround();
          renderNav();
        }
      });

      const txtCol = el('div', 'stack-sm');
      txtCol.append(titleSpan, subSpan);
      row.append(dimmerNode, txtCol);
      groundBody.appendChild(row);
    } else if (step === 1) {
      const wrap = el('div', 'stack');
      const chips = el('div', 'row-wrap');
      chips.setAttribute('role', 'radiogroup');
      chips.setAttribute('aria-label', 'Suggested hours');
      for (const p of PRESETS) {
        const b = el('button', 'chip', `${p.name} · ${clock(p.start)}–${clock((p.start + p.len) % 1440)}`);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(p.start === start && p.len === len));
        b.addEventListener('click', () => {
          start = p.start;
          len = p.len;
          hoursArcSvg.setValues(start, len);
          refreshConstellationAndWeek();
          renderGround();
        });
        chips.appendChild(b);
      }

      const daysBtn = el('button', 'chip', everyDay ? 'Days: Every day' : 'Days: Mon–Fri');
      daysBtn.type = 'button';
      daysBtn.setAttribute('aria-pressed', String(everyDay));
      daysBtn.addEventListener('click', () => {
        everyDay = !everyDay;
        renderGround();
      });
      chips.appendChild(daysBtn);

      const summary = el('p', 'row-wrap');
      const sumMain = el('span', 'serif', `${clock(start)}–${clock(end)} · ${duration(len)} · ${slots} ${slots === 1 ? 'star' : 'stars'}`);
      sumMain.style.fontSize = '1.2rem';
      const sumHint = el('span', 'faint', 'Drag on the sun path above, or move either handle with arrow keys.');
      sumHint.style.fontSize = '0.84rem';
      summary.append(sumMain, sumHint);
      wrap.append(chips, summary);
      groundBody.appendChild(wrap);
    } else if (step === 2) {
      const wrap = el('div', 'stack');
      const form = el('form', 'row-wrap');
      const input = el('input', 'field');
      input.style.width = 'min(290px, 65vw)';
      input.placeholder = 'Add a site, like netflix.com';
      input.value = addingText;
      input.setAttribute('aria-label', 'Add a site');
      input.addEventListener('input', () => {
        addingText = input.value;
        addBtn.disabled = !addingText.trim();
      });

      const addBtn = el('button', 'btn btn-cream', 'Add a window');
      addBtn.type = 'submit';
      addBtn.disabled = !addingText.trim();

      const feedToggle = el(
        'button',
        'chip',
        cleanFeeds ? '✓ Keep YouTube Search & IG DMs open' : 'Block entire YouTube & Instagram'
      );
      feedToggle.type = 'button';
      feedToggle.setAttribute('aria-pressed', String(cleanFeeds));
      feedToggle.addEventListener('click', () => {
        cleanFeeds = !cleanFeeds;
        refreshFacade();
        renderGround();
      });

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const host = normaliseHost(addingText);
        if (!host) {
          addError = "That doesn't look like a web address. Try something like netflix.com.";
          renderGround();
          return;
        }
        addError = '';
        addingText = '';
        if (sites.some((s) => s.host === host)) {
          sites = sites.map((s) => (s.host === host ? { ...s, dark: true } : s));
        } else {
          sites = [...sites, { host, dark: true }];
        }
        refreshFacade();
        renderGround();
        renderNav();
      });

      form.append(input, addBtn, feedToggle);
      const dark = getDarkSites();
      const msg = el(
        'p',
        addError ? '' : 'faint',
        addError ||
          (dark.length
            ? `${dark.map((s) => siteName(s.host)).join(', ')} ${dark.length === 1 ? 'goes' : 'go'} dark during your hours.`
            : 'Close at least one window shutter above to continue.')
      );
      msg.style.fontSize = '0.84rem';
      if (addError) msg.style.color = '#ffd9a0';
      wrap.append(form, msg);
      groundBody.appendChild(wrap);
    } else if (step === 3) {
      const wrap = el('div', 'stack');
      const chips = el('div', 'row-wrap');
      chips.setAttribute('role', 'radiogroup');
      chips.setAttribute('aria-label', 'How a dark window answers');
      for (const item of STRICT_CHOICES) {
        const b = el('button', 'chip', item.name);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(strict === item.kind));
        b.addEventListener('click', () => {
          strict = item.kind;
          updateTreatmentEl(treatEl, strict);
          renderGround();
        });
        chips.appendChild(b);
      }
      const desc = el('p', 'serif fade-swap', STRICT_CHOICES.find((x) => x.kind === strict)?.line || '');
      desc.style.fontSize = '1.15rem';
      wrap.append(chips, desc);
      groundBody.appendChild(wrap);
    } else if (step === 4) {
      const p = el('p', 'soft', 'This is a sample week, to show you. Your real sky starts today, and fills in one half-hour star at a time.');
      groundBody.appendChild(p);
    } else if (step === LAST) {
      const row = el('div', 'row-wrap');
      row.style.gap = '18px';
      const openBtn = el('a', 'btn btn-primary', "Open your sky");
      openBtn.href = '../options/options-sky.html';
      openBtn.style.minHeight = '50px';
      openBtn.style.padding = '0 1.4rem';
      openBtn.appendChild(createArrowSvg(false, 18));

      const dark = getDarkSites();
      const chosenName = STRICT_CHOICES.find((x) => x.kind === strict)?.name.toLowerCase() || 'shutters';
      const summary = el(
        'p',
        'faint',
        `${clock(start)}–${clock(end)} · ${dark.length} ${dark.length === 1 ? 'window' : 'windows'} dark · ${chosenName}. You can close this tab anytime.`
      );
      summary.style.fontSize = '0.86rem';
      row.append(openBtn, summary);
      groundBody.appendChild(row);
    }
  }

  function renderNav() {
    groundNav.replaceChildren();
    if (step >= LAST) {
      groundNav.style.display = 'none';
      return;
    }
    groundNav.style.display = 'flex';

    if (step > 0) {
      const backBtn = el('button', 'btn-text row');
      backBtn.type = 'button';
      backBtn.append(createArrowSvg(true, 16), document.createTextNode('Back'));
      backBtn.addEventListener('click', () => go(step - 1));
      groundNav.appendChild(backBtn);
    } else {
      groundNav.appendChild(el('span'));
    }

    if (step > 0) {
      const hint = el('span', 'faint', 'Scroll, drag the sky, or use ← → to move');
      hint.style.fontSize = '0.76rem';
      groundNav.appendChild(hint);
    }

    const labels = ['Choose your hours', 'Choose your windows', 'One last choice', 'See a week', 'Set my sky'];
    const nextBtn = el('button', `btn ${step === 4 ? 'btn-primary' : 'btn-cream'}`, labels[step]);
    nextBtn.type = 'button';
    nextBtn.disabled = !canGo(step, step + 1);
    nextBtn.appendChild(createArrowSvg(false, 16));
    nextBtn.addEventListener('click', () => go(step + 1));
    groundNav.appendChild(nextBtn);
  }

  function go(to) {
    if (to === step || !canGo(step, to)) return;
    rig.go(to);
  }

  bindRig(rig, stage, layerEls, {
    canGo,
    onIndex(i) {
      step = i;
      if (i === LAST) void finishOnboarding();
      syncSkyDepth(false);
      refreshRooftops();
      refreshConstellationAndWeek();
      renderCopy();
      renderGround();
      renderNav();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.target?.closest?.('input, select, textarea, [role="slider"]:not([data-done="true"]), [role="radio"]')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') go(step + 1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(step - 1);
  });

  syncSkyDepth(false);
  refreshRooftops();
  refreshConstellationAndWeek();
  refreshFacade();
  renderCopy();
  renderGround();
  renderNav();
})();
