import { CALM_PICTURES } from '../shared/defaults.js';
import {
  normalizeDomain,
  formatDuration,
  getDateKey,
  hashPin
} from '../shared/engine.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FEED_KEYS = [
  'youtubeHome',
  'youtubeShorts',
  'youtubeRecommendations',
  'youtubeComments',
  'youtubeFullSite',
  'instagramFeed',
  'instagramReels',
  'instagramExplore',
  'instagramFullSite',
  'linkedinFeed',
  'xFeed'
];

let stateData = null;

function send(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => resolve(res || { ok: false, error: 'No response' }));
  });
}

let toastTimer = null;
function showToast(text, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.remove('hidden', 'error');
  if (isError) el.classList.add('error');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3400);
}

async function saveSettings(nextSettings, successMsg = 'Saved') {
  const res = await send({ type: 'SAVE_SETTINGS', settings: nextSettings });
  if (!res.ok) {
    showToast(res.error || 'Could not save changes.', true);
    await loadAndRender();
    return false;
  }
  stateData.settings = res.settings;
  stateData.focusState = res.focusState;
  showToast(successMsg);
  renderAll();
  return true;
}

// Tab switching
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    if (btn.dataset.tab === 'stats' || btn.dataset.tab === 'schedules') {
      loadAndRender();
    }
  });
});

document.getElementById('refreshStatsBtn').addEventListener('click', async () => {
  await loadAndRender();
  showToast('Usage stats refreshed');
});

function renderSidebar() {
  const { focusState, settings } = stateData;
  const sub = document.getElementById('sidebarStatus');
  if (focusState.isBlocking) {
    sub.textContent = `Active · ${focusState.primaryReason?.name || 'Focus'}`;
  } else if (!settings.masterEnabled) {
    sub.textContent = 'Paused (Off)';
  } else {
    sub.textContent = 'Ready · Free Time';
  }

  const banner = document.getElementById('strictBanner');
  if (focusState.isStrictLocked) {
    banner.textContent =
      'Self-Control Lock is active right now. You can add stricter rules, while relaxing changes wait until your focus window ends.';
  } else if (settings.strictMode.enabled) {
    banner.textContent =
      'Self-Control Lock is ready and will protect your settings as soon as a schedule or focus timer starts.';
  } else {
    banner.textContent =
      'Self-Control Lock is off. Turn it on under "Strictness & Breaks" if you want impulse protection.';
  }
}

function renderSchedules() {
  const container = document.getElementById('schedulesList');
  const schedules = stateData.settings.schedules || [];
  container.innerHTML = '';

  if (schedules.length === 0) {
    container.innerHTML = '<div class="card"><p class="muted">No schedules yet. Click "+ Add Schedule" to create one.</p></div>';
    return;
  }

  schedules.forEach((sched) => {
    const card = document.createElement('div');
    card.className = 'rule-card';

    card.innerHTML = `
      <div class="rule-top">
        <div class="rule-top-left">
          <input type="checkbox" class="sched-enable" />
          <input type="text" class="input sched-name" value="" placeholder="Schedule Name" />
        </div>
        <button class="btn btn-danger sched-del">Delete</button>
      </div>
      <div class="day-pills"></div>
      <div class="time-row">
        <span class="muted">From</span>
        <input type="time" class="input sched-start" />
        <span class="muted">to</span>
        <input type="time" class="input sched-end" />
      </div>
    `;

    card.querySelector('.sched-enable').checked = Boolean(sched.enabled);
    card.querySelector('.sched-name').value = sched.name || '';
    card.querySelector('.sched-start').value = sched.startTime || '09:00';
    card.querySelector('.sched-end').value = sched.endTime || '17:00';
    const pillsEl = card.querySelector('.day-pills');

    DAY_NAMES.forEach((label, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `day-pill ${(sched.days || []).includes(idx) ? 'on' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        const next = structuredClone(stateData.settings);
        const target = next.schedules.find((s) => s.id === sched.id);
        if (!target) return;
        if (target.days.includes(idx)) {
          target.days = target.days.filter((d) => d !== idx);
        } else {
          target.days = [...target.days, idx].sort();
        }
        saveSettings(next, 'Schedule updated');
      });
      pillsEl.appendChild(btn);
    });

    card.querySelector('.sched-enable').addEventListener('change', (e) => {
      const next = structuredClone(stateData.settings);
      const target = next.schedules.find((s) => s.id === sched.id);
      if (target) target.enabled = e.target.checked;
      saveSettings(next, 'Schedule updated');
    });

    card.querySelector('.sched-name').addEventListener('change', (e) => {
      const next = structuredClone(stateData.settings);
      const target = next.schedules.find((s) => s.id === sched.id);
      if (target) target.name = e.target.value.trim() || 'Focus Schedule';
      saveSettings(next, 'Schedule renamed');
    });

    card.querySelector('.sched-start').addEventListener('change', (e) => {
      const next = structuredClone(stateData.settings);
      const target = next.schedules.find((s) => s.id === sched.id);
      if (target) target.startTime = e.target.value;
      saveSettings(next, 'Schedule time updated');
    });

    card.querySelector('.sched-end').addEventListener('change', (e) => {
      const next = structuredClone(stateData.settings);
      const target = next.schedules.find((s) => s.id === sched.id);
      if (target) target.endTime = e.target.value;
      saveSettings(next, 'Schedule time updated');
    });

    card.querySelector('.sched-del').addEventListener('click', () => {
      const next = structuredClone(stateData.settings);
      next.schedules = next.schedules.filter((s) => s.id !== sched.id);
      saveSettings(next, 'Schedule removed');
    });

    container.appendChild(card);
  });
}

document.getElementById('addScheduleBtn').addEventListener('click', () => {
  const next = structuredClone(stateData.settings);
  next.schedules.push({
    id: `sched-${Date.now()}`,
    name: 'Evening Wind-Down',
    enabled: true,
    days: [0, 1, 2, 3, 4, 5, 6],
    startTime: '22:00',
    endTime: '07:00'
  });
  saveSettings(next, 'Schedule added');
});

const SCHEDULE_PRESETS = {
  workday: { name: 'Workday Focus', days: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '17:00' },
  morning: { name: 'Deep Morning', days: [1, 2, 3, 4, 5], startTime: '08:00', endTime: '12:00' },
  sleep: { name: 'Sleep Guard', days: [0, 1, 2, 3, 4, 5, 6], startTime: '22:00', endTime: '07:00' }
};

document.querySelectorAll('.preset-chip[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!stateData) return;
    const preset = SCHEDULE_PRESETS[btn.dataset.preset];
    if (!preset) return;
    const next = structuredClone(stateData.settings);
    next.schedules.push({
      id: `sched-${Date.now()}`,
      enabled: true,
      ...preset
    });
    saveSettings(next, `Added "${preset.name}"`);
  });
});

function renderSitesAndFeeds() {
  const s = stateData.settings;
  document.querySelectorAll('input[name="blockingMode"]').forEach((r) => {
    r.checked = r.value === s.blockingMode;
  });

  FEED_KEYS.forEach((key) => {
    const el = document.getElementById(`feed-${key}`);
    if (el) el.checked = Boolean(s.feeds[key]);
  });

  const removeBlockedSite = (site) => {
    const next = structuredClone(stateData.settings);
    next.blockedSites = next.blockedSites.filter((x) => x !== site);
    saveSettings(next, `Removed ${site}`);
  };

  renderTagList('blockedSitesList', s.blockedSites, removeBlockedSite);
  renderTagList('homeBlockedSitesList', s.blockedSites, removeBlockedSite);

  renderTagList('allowedSitesList', s.allowedDomains, (site) => {
    const next = structuredClone(stateData.settings);
    next.allowedDomains = next.allowedDomains.filter((x) => x !== site);
    saveSettings(next, `Removed ${site}`);
  });

  const pauseSecEl = document.getElementById('mindfulPauseSec');
  if (pauseSecEl) pauseSecEl.value = String(s.mindfulPauseSec || 8);

  renderTagList('mindfulSitesList', s.mindfulPauseSites || [], (site) => {
    const next = structuredClone(stateData.settings);
    next.mindfulPauseSites = (next.mindfulPauseSites || []).filter((x) => x !== site);
    saveSettings(next, `Removed ${site}`);
  });
}

function renderTagList(elementId, list, onRemove) {
  const container = document.getElementById(elementId);
  if (!container) return;
  container.innerHTML = '';
  if (!list || list.length === 0) {
    container.innerHTML = '<span class="muted">None added yet.</span>';
    return;
  }
  list.forEach((site) => {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.innerHTML = `<span></span><button type="button" title="Remove">×</button>`;
    tag.querySelector('span').textContent = site;
    const btn = tag.querySelector('button');
    btn.setAttribute('aria-label', `Remove ${site}`);
    btn.addEventListener('click', () => onRemove(site));
    container.appendChild(tag);
  });
}

document.querySelectorAll('input[name="blockingMode"]').forEach((r) => {
  r.addEventListener('change', () => {
    const next = structuredClone(stateData.settings);
    next.blockingMode = r.value;
    saveSettings(next, `Switched to ${r.value} mode`);
  });
});

FEED_KEYS.forEach((key) => {
  const el = document.getElementById(`feed-${key}`);
  if (!el) return;
  el.addEventListener('change', () => {
    const next = structuredClone(stateData.settings);
    next.feeds[key] = el.checked;
    let msg = 'Feed rule updated';
    if (
      key === 'xFeed' &&
      el.checked &&
      !stateData.focusState?.isStrictLocked &&
      Array.isArray(next.blockedSites) &&
      next.blockedSites.includes('x.com')
    ) {
      next.blockedSites = next.blockedSites.filter((s) => s !== 'x.com');
      msg = 'Enabled X Home Feed hiding (removed full x.com block so Search & DMs stay open)';
    }
    saveSettings(next, msg);
  });
});

function addBlockedSiteFromInput(inputId) {
  const input = document.getElementById(inputId);
  const norm = normalizeDomain(input.value);
  if (!norm) return;
  const next = structuredClone(stateData.settings);
  if (!next.blockedSites.includes(norm)) {
    next.blockedSites.push(norm);
    input.value = '';
    saveSettings(next, `Added ${norm}`);
  }
}

document.getElementById('addBlockedSiteBtn').addEventListener('click', () => addBlockedSiteFromInput('newBlockedSite'));
document.getElementById('homeAddBlockedSiteBtn').addEventListener('click', () => addBlockedSiteFromInput('homeNewBlockedSite'));
document.getElementById('homeNewBlockedSite').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') addBlockedSiteFromInput('homeNewBlockedSite');
});
document.getElementById('newBlockedSite').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') addBlockedSiteFromInput('newBlockedSite');
});

document.getElementById('addAllowedSiteBtn').addEventListener('click', () => {
  const input = document.getElementById('newAllowedSite');
  const norm = normalizeDomain(input.value);
  if (!norm) return;
  const next = structuredClone(stateData.settings);
  if (!next.allowedDomains.includes(norm)) {
    next.allowedDomains.push(norm);
    input.value = '';
    saveSettings(next, `Allowed ${norm}`);
  }
});

function addMindfulSite() {
  const input = document.getElementById('newMindfulSite');
  const norm = normalizeDomain(input.value);
  if (!norm || !stateData) return;
  const next = structuredClone(stateData.settings);
  next.mindfulPauseSites = next.mindfulPauseSites || [];
  if (!next.mindfulPauseSites.includes(norm)) {
    next.mindfulPauseSites.push(norm);
    input.value = '';
    saveSettings(next, `Added Mindful Pause for ${norm}`);
  }
}

document.getElementById('addMindfulSiteBtn').addEventListener('click', addMindfulSite);
document.getElementById('newMindfulSite').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') addMindfulSite();
});
document.getElementById('mindfulPauseSec').addEventListener('change', (e) => {
  if (!stateData) return;
  const next = structuredClone(stateData.settings);
  next.mindfulPauseSec = Math.max(3, Math.min(30, Number(e.target.value) || 8));
  saveSettings(next, 'Mindful pause duration updated');
});

function renderUsageRules() {
  const container = document.getElementById('usageRulesList');
  const rules = stateData.settings.usageRules || [];
  container.innerHTML = '';

  if (rules.length === 0) {
    container.innerHTML = '<div class="card"><p class="muted">No usage limits configured yet.</p></div>';
    return;
  }

  rules.forEach((rule) => {
    const card = document.createElement('div');
    card.className = 'rule-card';
    card.innerHTML = `
      <div class="rule-top">
        <div class="rule-top-left">
          <input type="checkbox" class="ur-enable" />
          <input type="text" class="input ur-domain" value="" placeholder="Domain (e.g. youtube.com)" />
        </div>
        <button class="btn btn-danger ur-del">Delete</button>
      </div>
      <div class="two-col-tight">
        <div class="field-row">
          <label>Max Minutes / Day (0 = off)</label>
          <input type="number" class="input ur-mins" min="0" max="1440" />
        </div>
        <div class="field-row">
          <label>Max Opens / Day (0 = off)</label>
          <input type="number" class="input ur-opens" min="0" max="500" />
        </div>
      </div>
    `;

    card.querySelector('.ur-enable').checked = Boolean(rule.enabled);
    card.querySelector('.ur-domain').value = rule.domain || '';
    card.querySelector('.ur-mins').value = String(Number(rule.maxMinutesPerDay) || 0);
    card.querySelector('.ur-opens').value = String(Number(rule.maxOpensPerDay) || 0);

    const updateRule = (patch) => {
      const next = structuredClone(stateData.settings);
      const target = next.usageRules.find((r) => r.id === rule.id);
      if (target) Object.assign(target, patch);
      saveSettings(next, 'Usage limit updated');
    };

    card.querySelector('.ur-enable').addEventListener('change', (e) => updateRule({ enabled: e.target.checked }));
    card.querySelector('.ur-domain').addEventListener('change', (e) => updateRule({ domain: normalizeDomain(e.target.value) }));
    card.querySelector('.ur-mins').addEventListener('change', (e) => updateRule({ maxMinutesPerDay: Math.max(0, Number(e.target.value) || 0) }));
    card.querySelector('.ur-opens').addEventListener('change', (e) => updateRule({ maxOpensPerDay: Math.max(0, Number(e.target.value) || 0) }));
    card.querySelector('.ur-del').addEventListener('click', () => {
      const next = structuredClone(stateData.settings);
      next.usageRules = next.usageRules.filter((r) => r.id !== rule.id);
      saveSettings(next, 'Usage limit removed');
    });

    container.appendChild(card);
  });
}

document.getElementById('addUsageRuleBtn').addEventListener('click', () => {
  const next = structuredClone(stateData.settings);
  next.usageRules.push({
    id: `usage-${Date.now()}`,
    domain: 'reddit.com',
    enabled: true,
    maxMinutesPerDay: 20,
    maxOpensPerDay: 0,
    warnAtPercent: 80
  });
  saveSettings(next, 'Usage rule added');
});

function renderStrictAndBreaks() {
  const sm = stateData.settings.strictMode;
  const br = stateData.settings.breaks;

  document.getElementById('strictEnabled').checked = Boolean(sm.enabled);
  document.getElementById('unlockMethod').value = sm.unlockMethod || 'challenge';
  document.getElementById('challengeLength').value = sm.challengeLength || 36;
  document.getElementById('challengeCooldown').value = sm.challengeCooldownSec || 20;

  document.getElementById('challengeConfig').classList.toggle('hidden', sm.unlockMethod !== 'challenge');
  document.getElementById('pinConfig').classList.toggle('hidden', sm.unlockMethod !== 'pin');
  document.getElementById('pinStatusText').textContent = sm.pinHash
    ? 'PIN is currently set.'
    : 'No PIN set yet — set one before relying on PIN protection.';

  document.getElementById('emergencyEnabled').checked = Boolean(br.emergencyEnabled);
  document.getElementById('emergencyDuration').value = br.emergencyDurationMin || 5;
  document.getElementById('emergencyMax').value = br.emergencyMaxPerDay ?? 2;
  document.getElementById('hardPauseEnabled').checked = br.hardPauseEnabled !== false;
  document.getElementById('hardPauseDuration').value = br.hardPauseDurationMin || 15;
  document.getElementById('periodicEnabled').checked = Boolean(br.periodicEnabled);
  document.getElementById('periodicWork').value = br.periodicWorkMin || 55;
  document.getElementById('periodicBreak').value = br.periodicBreakMin || 5;
}

document.getElementById('strictEnabled').addEventListener('change', (e) => {
  const next = structuredClone(stateData.settings);
  next.strictMode.enabled = e.target.checked;
  saveSettings(next, e.target.checked ? 'Strict Mode enabled' : 'Strict Mode disabled');
});

document.getElementById('unlockMethod').addEventListener('change', (e) => {
  const next = structuredClone(stateData.settings);
  next.strictMode.unlockMethod = e.target.value;
  saveSettings(next, 'Unlock method updated');
});

document.getElementById('challengeLength').addEventListener('change', (e) => {
  const next = structuredClone(stateData.settings);
  next.strictMode.challengeLength = Math.max(12, Math.min(80, Number(e.target.value) || 36));
  saveSettings(next, 'Challenge updated');
});

document.getElementById('challengeCooldown').addEventListener('change', (e) => {
  const next = structuredClone(stateData.settings);
  next.strictMode.challengeCooldownSec = Math.max(5, Math.min(120, Number(e.target.value) || 20));
  saveSettings(next, 'Cooldown updated');
});

document.getElementById('savePinBtn').addEventListener('click', async () => {
  const pinInput = document.getElementById('newPinInput');
  const pin = pinInput.value.trim();
  if (pin.length < 6) {
    showToast('PIN must be at least 6 characters.', true);
    return;
  }
  const next = structuredClone(stateData.settings);
  next.strictMode.pinHash = await hashPin(pin);
  pinInput.value = '';
  saveSettings(next, 'Strict Mode PIN saved');
});

['emergencyEnabled', 'hardPauseEnabled', 'periodicEnabled'].forEach((id) => {
  document.getElementById(id).addEventListener('change', (e) => {
    const next = structuredClone(stateData.settings);
    next.breaks[id] = e.target.checked;
    saveSettings(next, 'Break settings updated');
  });
});

document.getElementById('emergencyDuration').addEventListener('change', (e) => {
  const next = structuredClone(stateData.settings);
  next.breaks.emergencyDurationMin = Math.max(1, Math.min(30, Number(e.target.value) || 5));
  saveSettings(next, 'Quick break updated');
});

document.getElementById('emergencyMax').addEventListener('change', (e) => {
  const next = structuredClone(stateData.settings);
  next.breaks.emergencyMaxPerDay = Math.max(0, Math.min(10, Number(e.target.value) || 0));
  saveSettings(next, 'Quick break limit updated');
});

document.getElementById('hardPauseDuration').addEventListener('change', (e) => {
  const next = structuredClone(stateData.settings);
  next.breaks.hardPauseDurationMin = Math.max(5, Math.min(30, Number(e.target.value) || 15));
  saveSettings(next, 'Hard-Task Pause duration updated');
});

document.getElementById('periodicWork').addEventListener('change', (e) => {
  const next = structuredClone(stateData.settings);
  next.breaks.periodicWorkMin = Math.max(10, Math.min(180, Number(e.target.value) || 55));
  saveSettings(next, 'Periodic focus interval updated');
});

document.getElementById('periodicBreak').addEventListener('change', (e) => {
  const next = structuredClone(stateData.settings);
  next.breaks.periodicBreakMin = Math.max(1, Math.min(30, Number(e.target.value) || 5));
  saveSettings(next, 'Periodic break length updated');
});

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    if (!allowedTypes.has(file.type)) {
      reject(new Error('Please choose a JPG, PNG, or WebP image.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxW = 1600;
        const maxH = 900;
        let w = img.width;
        let h = img.height;
        const scale = Math.min(1, maxW / Math.max(1, w), maxH / Math.max(1, h));
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        let quality = 0.82;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 550000 && quality > 0.4) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 590000) {
          reject(new Error('Image is still too large after compression. Try a smaller photo.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function renderArtwork() {
  const mode = stateData.settings.calmPictureMode || 'rotate-daily';
  document.querySelectorAll('input[name="calmMode"]').forEach((r) => {
    r.checked = r.value === mode;
  });

  const overlayVal = stateData.settings.overlayTheme || 'match';
  document.querySelectorAll('input[name="overlayThemeRadio"]').forEach((r) => {
    r.checked = r.value === overlayVal;
  });

  const grid = document.getElementById('artworkGrid');
  grid.innerHTML = '';

  const allPics = [
    ...CALM_PICTURES.map((p) => ({ ...p, isCustom: false })),
    ...(stateData.settings.customPictures || []).map((p) => ({ ...p, isCustom: true }))
  ];

  allPics.forEach((pic) => {
    const card = document.createElement('div');
    card.className = `art-card ${mode === pic.id ? 'selected' : ''}`;

    const img = document.createElement('img');
    img.src = pic.isCustom ? pic.dataUrl : chrome.runtime.getURL(pic.path);
    img.alt = pic.name;

    const meta = document.createElement('div');
    meta.className = 'art-meta';

    const head = document.createElement('div');
    head.className = 'art-card-head';

    const title = document.createElement('strong');
    title.textContent = pic.name;
    head.appendChild(title);

    if (pic.isCustom) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'art-del-btn';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = structuredClone(stateData.settings);
        next.customPictures = (next.customPictures || []).filter((c) => c.id !== pic.id);
        if (next.calmPictureMode === pic.id) {
          next.calmPictureMode = 'rotate-daily';
        }
        saveSettings(next, `Deleted "${pic.name}"`);
      });
      head.appendChild(delBtn);
    }

    const quote = document.createElement('span');
    quote.textContent = `“${pic.quote}”`;

    meta.appendChild(head);
    meta.appendChild(quote);
    card.appendChild(img);
    card.appendChild(meta);

    card.addEventListener('click', () => {
      const next = structuredClone(stateData.settings);
      next.calmPictureMode = pic.id;
      saveSettings(next, `Pinned "${pic.name}"`);
    });
    grid.appendChild(card);
  });
}

document.getElementById('uploadCalmBtn').addEventListener('click', async () => {
  if (!stateData) return;
  const fileInput = document.getElementById('uploadCalmInput');
  const file = fileInput.files && fileInput.files[0];
  if (!file) {
    showToast('Please choose an image file first.', true);
    return;
  }
  const existing = stateData.settings.customPictures || [];
  if (existing.length >= 6) {
    showToast('You can store up to 6 custom pictures. Delete one first.', true);
    return;
  }
  try {
    const dataUrl = await compressImageFile(file);
    const nameInput = document.getElementById('customPicName');
    const quoteInput = document.getElementById('customPicQuote');
    const defaultName = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'My Calm Picture';
    const newPic = {
      id: `custom-${Date.now()}`,
      name: nameInput.value.trim() || defaultName,
      quote: quoteInput.value.trim() || 'Stay present.',
      dataUrl
    };
    const next = structuredClone(stateData.settings);
    next.customPictures = [...(next.customPictures || []), newPic];
    next.calmPictureMode = newPic.id;
    const saved = await saveSettings(next, `Uploaded "${newPic.name}"`);
    if (saved) {
      fileInput.value = '';
      nameInput.value = '';
      quoteInput.value = '';
    }
  } catch (err) {
    showToast(err?.message || 'Failed to upload image.', true);
  }
});

document.querySelectorAll('input[name="calmMode"]').forEach((r) => {
  r.addEventListener('change', () => {
    const next = structuredClone(stateData.settings);
    next.calmPictureMode = r.value;
    saveSettings(next, 'Artwork rotation updated');
  });
});

let selectedChartDays = 7;
let selectedDateKey = null;

document.querySelectorAll('.preset-chip[data-range]').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedChartDays = Number(btn.dataset.range) === 30 ? 30 : 7;
    document.querySelectorAll('.preset-chip[data-range]').forEach((b) => {
      b.classList.toggle('active-range', Number(b.dataset.range) === selectedChartDays);
    });
    if (stateData) renderStats();
  });
});

document.getElementById('backToTodayBtn').addEventListener('click', () => {
  if (!stateData) return;
  selectedDateKey = stateData.focusState.dateKey;
  renderStats();
});

document.getElementById('jumpToStatsBtn').addEventListener('click', () => {
  const statsNavBtn = document.querySelector('.nav-btn[data-tab="stats"]');
  if (statsNavBtn) statsNavBtn.click();
});

function renderHomeStatsGlimpse(usageByDate, todayKey, todayEntries, todayTotalSec, todayTotalOpens) {
  const summaryEl = document.getElementById('homeStatsSummary');
  const miniWeekEl = document.getElementById('homeMiniWeek');
  const topDomainsEl = document.getElementById('homeTopDomains');
  if (!summaryEl || !miniWeekEl || !topDomainsEl) return;

  // Compute 7-day mini bars + average
  const weekDays = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = getDateKey(d);
    const map = usageByDate[key] || {};
    const sec = Object.values(map).reduce((sum, x) => sum + (x.seconds || 0), 0);
    weekDays.push({
      key,
      label: DAY_NAMES[d.getDay()],
      sec,
      isToday: key === todayKey
    });
  }
  const weekAvgSec = Math.round(weekDays.reduce((s, d) => s + d.sec, 0) / 7);
  summaryEl.textContent =
    `${formatDuration(todayTotalSec)} tracked today · ${todayTotalOpens} opens · 7-day avg ${formatDuration(weekAvgSec)}`;

function createDomainBreakdownRow(item, sharePct, barPct) {
  const row = document.createElement('div');
  row.className = 'domain-row-rich';

  const top = document.createElement('div');
  top.className = 'domain-row-top';

  const nameEl = document.createElement('strong');
  nameEl.className = 'dom-name';
  nameEl.textContent = item.domain;

  const metaEl = document.createElement('span');
  metaEl.className = 'muted';
  metaEl.textContent = `${formatDuration(item.seconds)} (${sharePct}%) · ${item.opens} opens`;

  top.append(nameEl, metaEl);

  const track = document.createElement('div');
  track.className = 'domain-bar-track';

  const fill = document.createElement('div');
  fill.className = 'domain-bar-fill';
  fill.style.width = `${barPct}%`;

  track.appendChild(fill);
  row.append(top, track);
  return row;
}

  const maxWeekSec = Math.max(60, ...weekDays.map((d) => d.sec));
  miniWeekEl.textContent = '';
  weekDays.forEach((d) => {
    const pct = Math.max(8, Math.round((d.sec / maxWeekSec) * 100));
    const col = document.createElement('div');
    col.className = `mini-bar-col ${d.isToday ? 'today' : ''}`;
    col.title = `${d.key}: ${formatDuration(d.sec)}`;

    const fill = document.createElement('div');
    fill.className = 'mini-bar-fill';
    fill.style.height = `${pct}%`;

    const daySpan = document.createElement('span');
    daySpan.className = 'mini-bar-day';
    daySpan.textContent = d.label;

    col.append(fill, daySpan);
    miniWeekEl.appendChild(col);
  });

  // Top 3 domains today
  topDomainsEl.textContent = '';
  const sortedToday = [...todayEntries].sort((a, b) => b.seconds - a.seconds).slice(0, 3);
  if (sortedToday.length === 0) {
    topDomainsEl.innerHTML = '<p class="muted">No browsing tracked yet today.</p>';
    return;
  }
  const denom = Math.max(1, todayTotalSec);
  sortedToday.forEach((item) => {
    const sharePct = Math.round((item.seconds / denom) * 100);
    const barPct = Math.max(3, sharePct);
    topDomainsEl.appendChild(createDomainBreakdownRow(item, sharePct, barPct));
  });
}

function renderStats() {
  const { runtime, focusState } = stateData;
  const usageByDate = runtime.usageByDate || {};
  const todayKey = focusState.dateKey;
  if (!selectedDateKey) selectedDateKey = todayKey;

  const todayMap = usageByDate[todayKey] || {};
  const todayEntries = Object.entries(todayMap)
    .map(([domain, stat]) => ({ domain, seconds: stat.seconds || 0, opens: stat.opens || 0 }));

  const todayTotalSec = todayEntries.reduce((s, e) => s + e.seconds, 0);
  const todayTotalOpens = todayEntries.reduce((s, e) => s + e.opens, 0);

  renderHomeStatsGlimpse(usageByDate, todayKey, todayEntries, todayTotalSec, todayTotalOpens);

  document.getElementById('kpiTodayTime').textContent = formatDuration(todayTotalSec);
  document.getElementById('kpiTodayOpens').textContent = String(todayTotalOpens);
  document.getElementById('kpiDetoxCount').textContent = String(runtime.completedDetoxCount || 0);

  const titleEl = document.getElementById('chartTitle');
  if (titleEl) titleEl.textContent = `Last ${selectedChartDays} Days`;

  const chart = document.getElementById('weekChart');
  chart.textContent = '';
  chart.classList.toggle('range-30', selectedChartDays === 30);

  const days = [];
  for (let i = selectedChartDays - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = getDateKey(d);
    const map = usageByDate[key] || {};
    const sec = Object.values(map).reduce((sum, x) => sum + (x.seconds || 0), 0);
    days.push({
      key,
      dateObj: d,
      label: selectedChartDays === 7 ? DAY_NAMES[d.getDay()] : (i % 5 === 0 ? `${d.getDate()}` : ''),
      tooltip: `${key}: ${formatDuration(sec)} (click to view)`,
      sec
    });
  }

  const rangeTotalSec = days.reduce((sum, d) => sum + d.sec, 0);
  const avgSec = Math.round(rangeTotalSec / Math.max(1, days.length));
  const avgEl = document.getElementById('chartAvg');
  if (avgEl) {
    avgEl.textContent = `Daily avg: ${formatDuration(avgSec)} · Click any bar to inspect that day`;
  }

  const maxSec = Math.max(60, ...days.map((d) => d.sec));
  days.forEach((d) => {
    const pct = Math.max(4, Math.round((d.sec / maxSec) * 100));
    const col = document.createElement('div');
    col.className = `bar-col ${d.key === selectedDateKey ? 'selected' : ''}`;
    col.title = d.tooltip;

    const valSpan = document.createElement('span');
    valSpan.className = 'bar-val';
    valSpan.textContent = selectedChartDays === 7 ? formatDuration(d.sec) : '';

    const fillDiv = document.createElement('div');
    fillDiv.className = 'bar-fill';
    fillDiv.style.height = `${pct}%`;

    const daySpan = document.createElement('span');
    daySpan.className = 'bar-day';
    daySpan.textContent = d.label;

    col.append(valSpan, fillDiv, daySpan);
    col.addEventListener('click', () => {
      selectedDateKey = d.key;
      renderStats();
    });
    chart.appendChild(col);
  });

  // Selected day's domain breakdown with proportional horizontal progress bars
  const isToday = selectedDateKey === todayKey;
  const breakdownTitle = document.getElementById('breakdownTitle');
  const backBtn = document.getElementById('backToTodayBtn');
  const selectedMap = usageByDate[selectedDateKey] || {};
  const selectedEntries = Object.entries(selectedMap)
    .map(([domain, stat]) => ({ domain, seconds: stat.seconds || 0, opens: stat.opens || 0 }))
    .sort((a, b) => b.seconds - a.seconds);
  const selectedTotalSec = selectedEntries.reduce((s, e) => s + e.seconds, 0);

  if (breakdownTitle) {
    breakdownTitle.textContent = isToday
      ? `Today's Breakdown (${formatDuration(selectedTotalSec)})`
      : `${selectedDateKey} Breakdown (${formatDuration(selectedTotalSec)})`;
  }
  if (backBtn) {
    backBtn.classList.toggle('hidden', isToday);
  }

  const table = document.getElementById('domainTable');
  table.textContent = '';
  if (selectedEntries.length === 0) {
    const emptyP = document.createElement('p');
    emptyP.className = 'muted';
    emptyP.textContent = `No browsing recorded on ${isToday ? 'today' : selectedDateKey}.`;
    table.appendChild(emptyP);
    return;
  }

  const denom = Math.max(1, selectedTotalSec);
  selectedEntries.forEach((item) => {
    const sharePct = Math.round((item.seconds / denom) * 100);
    const barPct = Math.max(3, sharePct);
    table.appendChild(createDomainBreakdownRow(item, sharePct, barPct));
  });
}

// 1-Click Private Local Backup (Export & Import .json)
document.getElementById('exportBackupBtn').addEventListener('click', async () => {
  const res = await send({ type: 'GET_STATE' });
  if (!res.ok) {
    showToast('Could not read data for export.', true);
    return;
  }
  const backup = {
    app: 'Focus Mode Chrome Extension',
    version: '2.0.0',
    exportedAt: new Date().toISOString(),
    settings: res.settings,
    runtime: {
      usageByDate: res.runtime?.usageByDate || {},
      completedDetoxCount: res.runtime?.completedDetoxCount || 0,
      sky: res.runtime?.sky || undefined
    }
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `focus-mode-backup-${getDateKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  showToast('Backup exported');
});

document.getElementById('importBackupBtn').addEventListener('click', () => {
  document.getElementById('importBackupInput').click();
});

document.getElementById('importBackupInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    showToast('Backup file is too large.', true);
    return;
  }
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const res = await send({ type: 'IMPORT_BACKUP', backup: parsed });
    if (!res.ok) {
      showToast(res.error || 'Could not import backup.', true);
      return;
    }
    stateData = { ...stateData, settings: res.settings, runtime: res.runtime, focusState: res.focusState };
    renderAll();
    showToast('Backup imported successfully');
  } catch {
    showToast('Invalid JSON backup file.', true);
  }
});

const sidebarSwitchToSkyBtn = document.getElementById('sidebarSwitchToSkyBtn');
if (sidebarSwitchToSkyBtn) {
  sidebarSwitchToSkyBtn.addEventListener('click', async () => {
    sidebarSwitchToSkyBtn.disabled = true;
    await send({ type: 'SET_THEME', uiTheme: 'sky', markOnboarded: true });
    window.location.replace('options-sky.html');
  });
}

document.querySelectorAll('input[name="overlayThemeRadio"]').forEach((radio) => {
  radio.addEventListener('change', async (e) => {
    if (!stateData) return;
    const val = e.target.value;
    const res = await send({ type: 'SET_THEME', uiTheme: 'classic', overlayTheme: val });
    if (res.ok) {
      stateData.settings = res.settings;
      showToast('Blocked-site screen style updated');
    }
  });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings?.newValue?.uiTheme === 'sky') {
    window.location.replace('options-sky.html');
  }
});

function renderAll() {
  renderSidebar();
  renderSchedules();
  renderSitesAndFeeds();
  renderUsageRules();
  renderStrictAndBreaks();
  renderArtwork();
  renderStats();
}

async function loadAndRender() {
  if (chrome.runtime.getURL('').startsWith('moz-extension:')) {
    const tipBody = document.getElementById('optTipBody');
    if (tipBody) {
      tipBody.textContent =
        'Click the 🧩 Extensions icon in Firefox’s top-right toolbar → ⚙️ gear next to Focus Mode → Pin to Toolbar. To keep distractions blocked in Private Windows too, open about:addons → Focus Mode → allow Run in Private Windows.';
    }
  }

  const res = await send({ type: 'GET_STATE', flush: true });
  if (res.ok) {
    if (res.settings?.uiTheme === 'sky') {
      window.location.replace('options-sky.html' + window.location.hash);
      return;
    }
    stateData = res;
    renderAll();
  } else {
    showToast(res.error || 'Could not load Focus Mode state. Try reloading the extension.', true);
  }
}

loadAndRender();
