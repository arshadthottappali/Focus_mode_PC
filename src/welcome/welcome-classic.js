import { DEFAULT_SETTINGS } from '../shared/defaults.js';
import { normalizeDomain } from '../shared/engine.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SUGGESTED_SITES = [
  'tiktok.com',
  'reddit.com',
  'x.com',
  'facebook.com',
  'netflix.com',
  'twitch.tv'
];

const PRESETS = {
  workday: { name: 'Workday Focus', days: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '17:00', enabled: true },
  morning: { name: 'Deep Morning', days: [1, 2, 3, 4, 5], startTime: '08:00', endTime: '12:00', enabled: true },
  evening: { name: 'Evening Study', days: [0, 1, 2, 3, 4, 5, 6], startTime: '20:00', endTime: '23:00', enabled: true },
  manual: { name: 'Workday Focus', days: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '17:00', enabled: false }
};

let currentSettings = structuredClone(DEFAULT_SETTINGS);
let selectedPreset = 'workday';
let selectedDays = [1, 2, 3, 4, 5];
let knownSites = [...SUGGESTED_SITES];
let selectedSites = new Set(DEFAULT_SETTINGS.blockedSites);

function send(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => resolve(res || { ok: false, error: 'No response' }));
  });
}

function showNotice(text) {
  const el = document.getElementById('strictNotice');
  el.textContent = text;
  el.classList.remove('hidden');
}

function renderDays() {
  const wrap = document.getElementById('welcomeDays');
  wrap.innerHTML = '';
  DAY_NAMES.forEach((label, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `day-pill ${selectedDays.includes(idx) ? 'on' : ''}`;
    btn.textContent = label;
    btn.addEventListener('click', () => {
      if (selectedDays.includes(idx)) {
        if (selectedDays.length > 1) {
          selectedDays = selectedDays.filter((d) => d !== idx);
        }
      } else {
        selectedDays = [...selectedDays, idx].sort();
      }
      renderDays();
    });
    wrap.appendChild(btn);
  });
}

function renderSiteChips() {
  const wrap = document.getElementById('siteChips');
  wrap.innerHTML = '';
  knownSites.forEach((domain) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isOn = selectedSites.has(domain);
    btn.className = `site-chip ${isOn ? 'on' : ''}`;
    btn.textContent = `${isOn ? '✓ ' : '+ '}${domain}`;
    btn.addEventListener('click', () => {
      if (selectedSites.has(domain)) {
        selectedSites.delete(domain);
      } else {
        selectedSites.add(domain);
      }
      renderSiteChips();
    });
    wrap.appendChild(btn);
  });
}

function applyPresetUI(presetKey) {
  selectedPreset = presetKey;
  document.querySelectorAll('#schedulePresets .choice-card').forEach((card) => {
    card.classList.toggle('active', card.dataset.preset === presetKey);
  });
  const customRow = document.getElementById('customHoursRow');
  if (presetKey === 'manual') {
    customRow.classList.add('hidden');
  } else {
    customRow.classList.remove('hidden');
    const p = PRESETS[presetKey];
    if (p) {
      selectedDays = [...p.days];
      document.getElementById('welcomeStart').value = p.startTime;
      document.getElementById('welcomeEnd').value = p.endTime;
      renderDays();
    }
  }
}

document.querySelectorAll('#schedulePresets .choice-card').forEach((card) => {
  card.addEventListener('click', () => applyPresetUI(card.dataset.preset));
});

// If user enables Clean LinkedIn & X feeds, offer partial X mode by unchecking full x.com block
document.getElementById('w-cleanLinkedinX').addEventListener('change', (e) => {
  if (e.target.checked && selectedSites.has('x.com')) {
    selectedSites.delete('x.com');
    renderSiteChips();
  }
});

function addCustomSite() {
  const input = document.getElementById('customSiteInput');
  const norm = normalizeDomain(input.value);
  if (!norm) return;
  if (!knownSites.includes(norm)) {
    knownSites.push(norm);
  }
  selectedSites.add(norm);
  input.value = '';
  renderSiteChips();
}

document.getElementById('addCustomSiteBtn').addEventListener('click', addCustomSite);
document.getElementById('customSiteInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') addCustomSite();
});

function openDashboard() {
  window.location.href = chrome.runtime.getURL('src/options/options.html');
}

const switchToSkySetupBtn = document.getElementById('switchToSkySetupBtn');
if (switchToSkySetupBtn) {
  switchToSkySetupBtn.addEventListener('click', async () => {
    switchToSkySetupBtn.disabled = true;
    await send({ type: 'SET_THEME', uiTheme: 'sky' });
    window.location.replace('welcome-sky.html');
  });
}

document.getElementById('skipWelcomeBtn').addEventListener('click', async () => {
  await send({ type: 'SET_THEME', uiTheme: 'classic', markOnboarded: true });
  openDashboard();
});

document.getElementById('saveWelcomeBtn').addEventListener('click', async () => {
  const next = structuredClone(currentSettings);
  next.masterEnabled = true;
  next.uiTheme = 'classic';
  next.overlayTheme = 'match';

  // Step 1: Schedule
  const presetInfo = PRESETS[selectedPreset] || PRESETS.workday;
  const primarySchedule = {
    id: next.schedules?.[0]?.id || 'workday-9-5',
    name: presetInfo.name,
    enabled: selectedPreset !== 'manual',
    days: selectedPreset === 'manual' ? [1, 2, 3, 4, 5] : [...selectedDays],
    startTime: document.getElementById('welcomeStart').value || '09:00',
    endTime: document.getElementById('welcomeEnd').value || '17:00'
  };
  next.schedules = [primarySchedule, ...(next.schedules || []).slice(1)];

  // Step 2: Feeds & Blocked Sites
  const cleanYt = document.getElementById('w-cleanYoutube').checked;
  next.feeds.youtubeHome = cleanYt;
  next.feeds.youtubeShorts = cleanYt;

  const cleanIg = document.getElementById('w-cleanInstagram').checked;
  next.feeds.instagramFeed = cleanIg;
  next.feeds.instagramReels = cleanIg;
  next.feeds.instagramExplore = cleanIg;

  const cleanLx = document.getElementById('w-cleanLinkedinX').checked;
  next.feeds.linkedinFeed = cleanLx;
  next.feeds.xFeed = cleanLx;

  next.blockedSites = Array.from(selectedSites);

  // Step 3: Self-Control Level
  const strictChoice = document.querySelector('input[name="wStrict"]:checked')?.value || 'balanced';
  if (strictChoice === 'flexible') {
    next.strictMode.enabled = false;
  } else if (strictChoice === 'unbreakable') {
    next.strictMode.enabled = true;
    next.strictMode.unlockMethod = 'none';
  } else {
    next.strictMode.enabled = true;
    next.strictMode.unlockMethod = 'challenge';
    next.breaks.emergencyEnabled = true;
    next.breaks.hardPauseEnabled = true;
  }

  const res = await send({ type: 'SAVE_SETTINGS', settings: next });
  if (!res.ok) {
    showNotice(res.error || 'Could not save setup right now (Strict Mode may be active).');
    return;
  }
  await send({ type: 'SET_THEME', uiTheme: 'classic', markOnboarded: true });
  openDashboard();
});

async function init() {
  if (chrome.runtime.getURL('').startsWith('moz-extension:')) {
    const h = document.getElementById('tipHeading');
    const p1 = document.getElementById('tipPinBody');
    const p2 = document.getElementById('tipPrivateBody');
    if (h) h.textContent = 'One quick tip: Pin Focus Mode to your Firefox toolbar';
    if (p1) {
      p1.textContent =
        'Click the 🧩 Extensions puzzle icon at the top-right of Firefox, click the ⚙️ gear next to Focus Mode, and select Pin to Toolbar so your timer and breaks stay one click away.';
    }
    if (p2) {
      p2.textContent =
        'Optional: Want protection in Private Windows too? Open about:addons → Focus Mode → turn on Run in Private Windows.';
    }
  }

  renderDays();
  renderSiteChips();

  const res = await send({ type: 'GET_STATE' });
  if (!res.ok || !res.settings) return;

  currentSettings = res.settings;
  if (res.focusState?.isStrictLocked) {
    showNotice(
      'Focus Mode is currently in an active Strict Mode window — you can add stricter blocks right now, or adjust lenient options after your session ends.'
    );
  }

  // Hydrate existing user settings if re-opened from Dashboard
  const firstSched = currentSettings.schedules?.[0];
  if (firstSched) {
    if (!firstSched.enabled) {
      applyPresetUI('manual');
    } else {
      selectedDays = Array.isArray(firstSched.days) && firstSched.days.length ? [...firstSched.days] : [1, 2, 3, 4, 5];
      document.getElementById('welcomeStart').value = firstSched.startTime || '09:00';
      document.getElementById('welcomeEnd').value = firstSched.endTime || '17:00';
      renderDays();
    }
  }

  document.getElementById('w-cleanYoutube').checked =
    Boolean(currentSettings.feeds?.youtubeHome || currentSettings.feeds?.youtubeShorts);
  document.getElementById('w-cleanInstagram').checked =
    Boolean(currentSettings.feeds?.instagramFeed || currentSettings.feeds?.instagramReels);
  document.getElementById('w-cleanLinkedinX').checked =
    Boolean(currentSettings.feeds?.linkedinFeed || currentSettings.feeds?.xFeed);

  selectedSites = new Set(currentSettings.blockedSites || []);
  for (const s of selectedSites) {
    if (!knownSites.includes(s)) knownSites.push(s);
  }
  renderSiteChips();

  let strictRadio = 'balanced';
  if (!currentSettings.strictMode?.enabled) {
    strictRadio = 'flexible';
  } else if (currentSettings.strictMode?.unlockMethod === 'none') {
    strictRadio = 'unbreakable';
  }
  const radioEl = document.querySelector(`input[name="wStrict"][value="${strictRadio}"]`);
  if (radioEl) radioEl.checked = true;
}

init();
