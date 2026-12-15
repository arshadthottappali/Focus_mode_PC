import { extractDomainFromUrl, normalizeDomain } from '../shared/engine.js';
import {
  HALF,
  describeSky,
  duration,
  getFacadeWindows,
  isFirstNight,
  screensFor,
  siteName,
  statusLines
} from '../shared/sky-core.js';
import {
  applySkyVars,
  createArrowSvg,
  createConstellationSvg,
  createLiveIconSvg,
  createRooftopsSvg,
  createSwitch,
  el,
  mountSkyBackdrop,
  updateRooftopsSvg
} from '../shared/sky-scene.js';

function sendMsg(payload) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(payload, (res) => resolve(res || { ok: false }));
    } catch {
      resolve({ ok: false });
    }
  });
}

function openSkyPage(hash = '') {
  const url = chrome.runtime.getURL(`src/options/options-sky.html${hash ? `#${hash}` : ''}`);
  chrome.tabs.create({ url });
  window.close();
}

function openWelcomePage() {
  const url = chrome.runtime.getURL('src/welcome/welcome.html?mode=sky');
  chrome.tabs.create({ url });
  window.close();
}

const FOCUS_PRESETS = [30, 60, 120, 240];

(async function initPopup() {
  const app = document.getElementById('app');
  if (!app) return;

  let settings = null;
  let runtime = null;
  let tonight = null;
  let activeTabDomain = '';
  let chosenMins = 60;
  let customMins = '';
  let prevStars = null;

  // Inline task state inside ground (either Strict Mode unlock or 15m Hard-Task step-out)
  let inlineMode = null; // null | { kind: 'unlock', pendingAction, code, secs, timer } | { kind: 'hard-pause', code, secs, dur, timer }

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) activeTabDomain = extractDomainFromUrl(tab.url);
  } catch {
    // ignore
  }

  const backdrop = mountSkyBackdrop(app, { cloudy: false });

  const topRow = el('div', 'popup-top');
  const copyBox = el('div', 'popup-copy');
  copyBox.setAttribute('aria-live', 'polite');
  const constBtn = el('button', 'popup-const');
  constBtn.type = 'button';
  constBtn.setAttribute('aria-label', 'Open your sky');
  constBtn.addEventListener('click', () => openSkyPage('tonight'));

  const roofsWrap = el('div', 'popup-roofs');
  const roofsSvg = createRooftopsSvg({ screens: [false] });
  roofsWrap.appendChild(roofsSvg);

  const ground = el('footer', 'ground popup-ground');
  app.append(topRow, copyBox, constBtn, roofsWrap, ground);

  function clearInlineMode() {
    if (inlineMode?.timer) clearInterval(inlineMode.timer);
    inlineMode = null;
  }

  async function requestInlineUnlock(pendingAction, reasonLabel) {
    clearInlineMode();
    const method = settings?.strictMode?.unlockMethod || 'challenge';
    if (method === 'none') {
      inlineMode = { kind: 'unbreakable', message: 'Shutters are set to Unbreakable until your hours end.' };
      renderGround();
      return;
    }
    if (method === 'pin') {
      inlineMode = { kind: 'unlock-pin', pendingAction, reasonLabel, error: '' };
      renderGround();
      return;
    }
    const ch = await sendMsg({ type: 'GET_UNLOCK_CHALLENGE' });
    if (!ch?.ok) return;
    inlineMode = {
      kind: 'unlock-challenge',
      pendingAction,
      reasonLabel,
      code: ch.code,
      secs: ch.cooldownSec || 20,
      typed: '',
      error: '',
      timer: null
    };
    inlineMode.timer = setInterval(() => {
      if (!inlineMode || inlineMode.kind !== 'unlock-challenge') return;
      inlineMode.secs = Math.max(0, inlineMode.secs - 1);
      const submitBtn = ground.querySelector('[data-unlock-submit]');
      if (submitBtn) {
        const matched = inlineMode.typed === inlineMode.code;
        submitBtn.disabled = inlineMode.secs > 0 || !matched;
        submitBtn.textContent = inlineMode.secs > 0 ? `Wait ${inlineMode.secs}s…` : 'Unlock';
      }
      if (inlineMode.secs === 0 && inlineMode.timer) {
        clearInterval(inlineMode.timer);
        inlineMode.timer = null;
      }
    }, 1000);
    renderGround();
  }

  async function requestHardPauseInline() {
    clearInlineMode();
    const res = await sendMsg({ type: 'REQUEST_HARD_PAUSE_CHALLENGE' });
    if (!res?.ok) return;
    inlineMode = {
      kind: 'hard-pause',
      code: res.code,
      secs: res.cooldownSec || 25,
      dur: res.durationMin || 15,
      typed: '',
      error: '',
      timer: null
    };
    inlineMode.timer = setInterval(() => {
      if (!inlineMode || inlineMode.kind !== 'hard-pause') return;
      inlineMode.secs = Math.max(0, inlineMode.secs - 1);
      const submitBtn = ground.querySelector('[data-hard-submit]');
      if (submitBtn) {
        const matched = inlineMode.typed === inlineMode.code;
        submitBtn.disabled = inlineMode.secs > 0 || !matched;
        submitBtn.textContent = inlineMode.secs > 0 ? `Wait ${inlineMode.secs}s…` : `Step out ${inlineMode.dur}m`;
      }
      if (inlineMode.secs === 0 && inlineMode.timer) {
        clearInterval(inlineMode.timer);
        inlineMode.timer = null;
      }
    }, 1000);
    renderGround();
  }

  async function refreshState(flush = false) {
    const res = await sendMsg({ type: 'GET_STATE', flush });
    if (!res?.ok) return;
    if (flush && res.settings?.uiTheme !== 'sky') {
      window.location.replace('popup.html');
      return;
    }
    settings = res.settings;
    runtime = res.runtime;
    tonight = res.tonight;
    renderAll();
  }

  function renderAll() {
    if (!settings || !runtime || !tonight) return;
    applySkyVars(tonight.depth ?? 0.08, false);
    backdrop.setCloudy(tonight.phase === 'rest');
    updateRooftopsSvg(roofsSvg, { screens: screensFor(tonight) });

    // Header
    topRow.replaceChildren();
    const held = tonight.phase === 'paused' || tonight.phase === 'break';
    const flareNow = prevStars !== null && tonight.stars > prevStars;
    prevStars = tonight.stars;
    const prog = tonight.stars >= tonight.slots && tonight.slots > 0 ? 1 : tonight.progress / HALF;
    topRow.append(
      createLiveIconSvg({ size: 26, progress: prog, stars: tonight.stars, held, off: !settings.masterEnabled, flareNow }),
      el('span', 'serif', 'Focus Mode')
    );
    const spacer = el('span', 'ml-auto');
    const classicBtn = el('button', 'btn btn-line btn-sm', '☀ Classic');
    classicBtn.type = 'button';
    classicBtn.title = 'Switch to Classic theme';
    classicBtn.style.padding = '3px 9px';
    classicBtn.style.fontSize = '0.73rem';
    classicBtn.addEventListener('click', async () => {
      classicBtn.disabled = true;
      await sendMsg({ type: 'SET_THEME', uiTheme: 'classic' });
      window.location.replace('popup.html');
    });
    const masterSwitch = createSwitch({
      checked: settings.masterEnabled,
      label: 'Focus Mode',
      onSky: true,
      locked: settings.masterEnabled && tonight.isStrictLocked,
      async onChange(nextOn) {
        const res = await sendMsg({ type: 'TOGGLE_MASTER', enabled: nextOn });
        if (res?.strictLocked) {
          await requestInlineUnlock(
            (proof) => sendMsg({ type: 'TOGGLE_MASTER', enabled: false, unlockProof: proof }),
            'Switch off Focus Mode early'
          );
          return;
        }
        await refreshState();
      }
    });
    topRow.append(spacer, classicBtn, masterSwitch);

    // Copy
    const { head, sub } = statusLines(settings, runtime, tonight);
    copyBox.replaceChildren(el('h1', 'serif', head), el('p', 'soft', sub));

    // Constellation
    const inHours = tonight.phase === 'active' || tonight.phase === 'paused' || tonight.phase === 'break';
    const forming = inHours && tonight.stars < tonight.slots;
    const awayStars = runtime.sky?.away?.stars;
    constBtn.replaceChildren(
      createConstellationSvg({
        seed: tonight.date,
        slots: Math.max(tonight.slots, 1),
        stars: tonight.stars,
        forming,
        held,
        progress: tonight.progress / HALF,
        replayFrom: awayStars ? Math.max(0, tonight.stars - awayStars) : undefined,
        igniteDelay: awayStars ? 0.6 : 0,
        cloudy: tonight.phase === 'rest' || (tonight.phase === 'after' && tonight.stars === 0 && !isFirstNight(runtime, tonight)),
        label: describeSky(tonight),
        scale: 3.4
      })
    );

    renderGround();
  }

  function renderGround() {
    ground.replaceChildren();
    if (!settings || !runtime || !tonight) return;

    // 1. Inline Strict Unlock or 15m Hard-Task Step-out
    if (inlineMode) {
      const box = el('div', 'unlock-bar');
      if (inlineMode.kind === 'unbreakable') {
        box.append(
          el('p', 'soft', inlineMode.message),
          (() => {
            const b = el('button', 'btn btn-line btn-sm', 'Got it');
            b.type = 'button';
            b.addEventListener('click', () => {
              clearInlineMode();
              renderGround();
            });
            return b;
          })()
        );
      } else if (inlineMode.kind === 'unlock-pin') {
        const title = el('span', 'smallcaps faint', `${inlineMode.reasonLabel} · Enter PIN`);
        const row = el('div', 'row');
        const inp = el('input', 'field');
        inp.type = 'password';
        inp.placeholder = '6+ char PIN';
        inp.style.flex = '1';
        inp.style.minHeight = '34px';
        const okBtn = el('button', 'btn btn-primary btn-sm', 'Unlock');
        okBtn.type = 'button';
        const cancelBtn = el('button', 'btn-text', 'Cancel');
        cancelBtn.type = 'button';
        cancelBtn.addEventListener('click', () => {
          clearInlineMode();
          renderGround();
        });
        okBtn.addEventListener('click', async () => {
          const r = await inlineMode.pendingAction({ type: 'pin', pin: inp.value });
          if (r?.ok) {
            clearInlineMode();
            await refreshState();
          } else {
            inlineMode.error = r?.error || 'Incorrect PIN.';
            renderGround();
          }
        });
        row.append(inp, okBtn, cancelBtn);
        box.append(title, row);
        if (inlineMode.error) {
          const err = el('p', '', inlineMode.error);
          err.style.color = '#ffd9a0';
          err.style.fontSize = '0.76rem';
          box.appendChild(err);
        }
      } else if (inlineMode.kind === 'unlock-challenge' || inlineMode.kind === 'hard-pause') {
        const isHard = inlineMode.kind === 'hard-pause';
        const title = el(
          'span',
          'smallcaps faint',
          isHard ? `Step out ${inlineMode.dur}m · Type code (no paste)` : `${inlineMode.reasonLabel}`
        );
        const codeEl = el('div', 'challenge-code', inlineMode.code);
        const row = el('div', 'row');
        const inp = el('input', 'field');
        inp.placeholder = 'Type exact code…';
        inp.style.flex = '1';
        inp.style.minHeight = '34px';
        inp.value = inlineMode.typed;
        inp.addEventListener('paste', (e) => e.preventDefault());

        const submitBtn = el(
          'button',
          'btn btn-primary btn-sm',
          inlineMode.secs > 0 ? `Wait ${inlineMode.secs}s…` : isHard ? `Step out ${inlineMode.dur}m` : 'Unlock'
        );
        submitBtn.type = 'button';
        submitBtn.disabled = inlineMode.secs > 0 || inlineMode.typed !== inlineMode.code;
        if (isHard) submitBtn.dataset.hardSubmit = '1';
        else submitBtn.dataset.unlockSubmit = '1';

        inp.addEventListener('input', () => {
          inlineMode.typed = inp.value;
          submitBtn.disabled = inlineMode.secs > 0 || inlineMode.typed !== inlineMode.code;
        });

        const cancelBtn = el('button', 'btn-text', 'Cancel');
        cancelBtn.type = 'button';
        cancelBtn.addEventListener('click', () => {
          clearInlineMode();
          renderGround();
        });

        submitBtn.addEventListener('click', async () => {
          const r = isHard
            ? await sendMsg({ type: 'START_HARD_PAUSE', code: inlineMode.typed })
            : await inlineMode.pendingAction({ type: 'challenge', code: inlineMode.typed });
          if (r?.ok) {
            clearInlineMode();
            await refreshState();
          } else {
            inlineMode.error = r?.error || 'Verification failed.';
            renderGround();
          }
        });

        row.append(inp, submitBtn, cancelBtn);
        box.append(title, codeEl, row);
        if (inlineMode.error) {
          const err = el('p', '', inlineMode.error);
          err.style.color = '#ffd9a0';
          err.style.fontSize = '0.75rem';
          box.appendChild(err);
        }
      }
      ground.appendChild(box);
      return;
    }

    // 2. First-run onboarding nudge if not onboarded yet
    if (!runtime.sky?.onboarded) {
      const nudge = el('div', 'row-between');
      nudge.append(
        el('span', 'soft', 'Set your hours & windows in 1 minute:'),
        (() => {
          const b = el('button', 'btn btn-primary btn-sm', 'Set your sky');
          b.type = 'button';
          b.appendChild(createArrowSvg(false, 14));
          b.addEventListener('click', openWelcomePage);
          return b;
        })()
      );
      ground.appendChild(nudge);
    } else if (runtime.sky?.away) {
      const n = runtime.sky.away.stars;
      const away = el('div', 'away popup-away');
      away.setAttribute('role', 'status');
      away.append(
        el('span', 'serif', `While you were away, ${n} ${n === 1 ? 'star' : 'stars'} came out.`),
        (() => {
          const b = el('button', 'btn btn-primary btn-sm', 'Lovely');
          b.type = 'button';
          b.addEventListener('click', async () => {
            await sendMsg({ type: 'SKY_ACTION', op: 'dismissAway' });
            await refreshState();
          });
          return b;
        })()
      );
      ground.appendChild(away);
    } else if (tonight.phase === 'off') {
      const box = el('div', 'row-between');
      box.append(
        el('span', 'soft', 'Focus Mode is off.'),
        (() => {
          const b = el('button', 'btn btn-primary', 'Switch back on');
          b.type = 'button';
          b.addEventListener('click', async () => {
            await sendMsg({ type: 'TOGGLE_MASTER', enabled: true });
            await refreshState();
          });
          return b;
        })()
      );
      ground.appendChild(box);
    } else if (tonight.phase === 'rest') {
      const box = el('div', 'row-between');
      box.append(
        el('span', 'soft', 'Resting. Clouds spoil nothing.'),
        (() => {
          const b = el('button', 'btn btn-cream', 'Clear sky again');
          b.type = 'button';
          b.addEventListener('click', async () => {
            await sendMsg({ type: 'SKY_ACTION', op: 'rest', on: false });
            await refreshState();
          });
          return b;
        })()
      );
      ground.appendChild(box);
    } else if (tonight.phase === 'active' || tonight.phase === 'paused' || tonight.phase === 'break') {
      const ctrlWrap = el('div', 'stack-sm');
      const row = el('div', 'row-wrap');

      if (tonight.phase === 'paused' && tonight.openSites.length) {
        const label =
          tonight.openSites.length === 1 ? `Set ${siteName(tonight.openSites[0])} aside` : 'Set windows aside';
        const setAsideBtn = el('button', 'btn btn-primary', label);
        setAsideBtn.type = 'button';
        setAsideBtn.addEventListener('click', async () => {
          for (const host of tonight.openSites) {
            await sendMsg({ type: 'SKY_ACTION', op: 'setAside', host });
          }
          await refreshState();
        });
        row.appendChild(setAsideBtn);
      }

      if (tonight.phase === 'break') {
        const backBtn = el('button', 'btn btn-cream', "I'm back");
        backBtn.type = 'button';
        backBtn.addEventListener('click', async () => {
          await sendMsg({ type: 'END_BREAK_NOW' });
          await refreshState();
        });
        row.appendChild(backBtn);
      } else if (tonight.breaksLeft > 0 && settings.breaks?.emergencyEnabled) {
        const dur = settings.breaks?.emergencyDurationMin || 5;
        const stepBtn = el('button', 'btn btn-cream', `Step out ${dur} min`);
        stepBtn.type = 'button';
        stepBtn.addEventListener('click', async () => {
          await sendMsg({ type: 'START_EMERGENCY_BREAK' });
          await refreshState();
        });
        row.appendChild(stepBtn);
      } else if (tonight.hardPauseAllowed) {
        const hDur = settings.breaks?.hardPauseDurationMin || 15;
        const hardBtn = el('button', 'btn btn-cream', `Step out ${hDur}m (Task)`);
        hardBtn.type = 'button';
        hardBtn.addEventListener('click', requestHardPauseInline);
        row.appendChild(hardBtn);
      }

      const restBtn = el('button', 'btn btn-line', 'Rest tonight');
      restBtn.type = 'button';
      restBtn.addEventListener('click', async () => {
        const res = await sendMsg({ type: 'SKY_ACTION', op: 'rest', on: true });
        if (res?.strictLocked) {
          await requestInlineUnlock(
            (proof) => sendMsg({ type: 'SKY_ACTION', op: 'rest', on: true, unlockProof: proof }),
            'Rest tonight'
          );
          return;
        }
        await refreshState();
      });
      row.appendChild(restBtn);

      ctrlWrap.appendChild(row);
      if (tonight.phase !== 'break') {
        const note = el(
          'p',
          'faint',
          tonight.breaksLeft > 0
            ? `${tonight.breaksLeft} quick ${tonight.breaksLeft === 1 ? 'step-out' : 'step-outs'} left. Stars wait while you're out.`
            : 'Quick step-outs used. Need 15m urgently? Complete the typing task.'
        );
        note.style.fontSize = '0.78rem';
        ctrlWrap.appendChild(note);
      }
      ground.appendChild(ctrlWrap);
    } else {
      // Focus right now chips
      const fnWrap = el('div', 'stack-sm');
      fnWrap.appendChild(el('span', 'smallcaps faint', 'Focus right now'));
      const row = el('div', 'row-wrap');
      row.style.gap = '6px';
      for (const m of FOCUS_PRESETS) {
        const chip = el('button', 'chip', duration(m));
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String(!customMins && chosenMins === m));
        chip.addEventListener('click', () => {
          chosenMins = m;
          customMins = '';
          renderGround();
        });
        row.appendChild(chip);
      }
      const cInp = el('input', 'field');
      cInp.placeholder = 'min';
      cInp.inputMode = 'numeric';
      cInp.style.width = '56px';
      cInp.style.minHeight = '32px';
      cInp.style.padding = '0 8px';
      cInp.style.borderRadius = '999px';
      cInp.style.textAlign = 'center';
      cInp.value = customMins;

      const startBtn = el('button', 'btn btn-primary ml-auto', 'Start');
      startBtn.type = 'button';

      const getValidMins = () => {
        if (!customMins) return chosenMins;
        const n = Number(customMins);
        return Number.isFinite(n) && n >= 5 && n <= 720 ? Math.round(n) : null;
      };

      cInp.addEventListener('input', () => {
        customMins = cInp.value.replace(/[^0-9]/g, '').slice(0, 3);
        startBtn.disabled = getValidMins() === null;
      });
      startBtn.disabled = getValidMins() === null;
      startBtn.addEventListener('click', async () => {
        const mins = getValidMins();
        if (!mins) return;
        await sendMsg({ type: 'START_DETOX', minutes: mins, label: `Focus (${duration(mins)})` });
        await refreshState();
      });

      row.append(cInp, startBtn);
      fnWrap.appendChild(row);
      ground.appendChild(fnWrap);
    }

    // Bottom footer links + 1-click current tab shutter
    const linksRow = el('div', 'popup-links');
    const wins = getFacadeWindows(settings, runtime);
    const darkCount = wins.filter((w) => w.dark).length;

    if (activeTabDomain && !activeTabDomain.includes('chrome.google.com') && !activeTabDomain.includes('addons.mozilla.org')) {
      const cleanTab = normalizeDomain(activeTabDomain);
      const alreadyBlocked = wins.some((w) => w.host === cleanTab || cleanTab.endsWith(`.${w.host}`));
      const quickBtn = el(
        'button',
        'btn-text',
        alreadyBlocked ? `✓ ${siteName(cleanTab)} dark` : `+ Shut ${siteName(cleanTab)}`
      );
      quickBtn.type = 'button';
      quickBtn.style.fontSize = '0.8rem';
      quickBtn.disabled = alreadyBlocked;
      quickBtn.addEventListener('click', async () => {
        if (alreadyBlocked) return;
        const nextSites = [...new Set([...(settings.blockedSites || []), cleanTab])];
        await sendMsg({ type: 'SAVE_SETTINGS', settings: { ...settings, blockedSites: nextSites } });
        await refreshState();
      });
      linksRow.appendChild(quickBtn);
    } else {
      const winLink = el('button', 'btn-text', `${darkCount} ${darkCount === 1 ? 'window' : 'windows'} dark`);
      winLink.type = 'button';
      winLink.style.fontSize = '0.8rem';
      winLink.addEventListener('click', () => openSkyPage('windows'));
      linksRow.appendChild(winLink);
    }

    const skyBtn = el('button', 'btn btn-line btn-sm', 'Open your sky');
    skyBtn.type = 'button';
    skyBtn.appendChild(createArrowSvg(false, 14));
    skyBtn.addEventListener('click', () => openSkyPage('tonight'));
    linksRow.appendChild(skyBtn);

    ground.appendChild(linksRow);
  }

  await refreshState(true);
})();
