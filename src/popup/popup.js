import {
  formatCountdown,
  formatDuration,
  extractDomainFromUrl,
  normalizeDomain,
  getNextScheduleText
} from '../shared/engine.js';

const masterToggle = document.getElementById('masterToggle');
const modeBadge = document.getElementById('modeBadge');
const heroBg = document.getElementById('heroBg');
const statusDot = document.getElementById('statusDot');
const statusLabel = document.getElementById('statusLabel');
const countdownText = document.getElementById('countdownText');
const countdownSub = document.getElementById('countdownSub');
const heroActions = document.getElementById('heroActions');
const strictChip = document.getElementById('strictChip');
const usageList = document.getElementById('usageList');
const todayTotal = document.getElementById('todayTotal');
const toastMsg = document.getElementById('toastMsg');

const strictPanel = document.getElementById('strictPanel');
const strictDesc = document.getElementById('strictDesc');
const strictPinBox = document.getElementById('strictPinBox');
const strictPinInput = document.getElementById('strictPinInput');
const strictPinSubmit = document.getElementById('strictPinSubmit');
const strictChallengeBox = document.getElementById('strictChallengeBox');
const challengeCodeEl = document.getElementById('challengeCode');
const challengeInput = document.getElementById('challengeInput');
const challengeSubmit = document.getElementById('challengeSubmit');

let currentData = null;
let ticker = null;
let pendingStrictAction = null;
let activeChallenge = '';
let challengeCooldownTimer = null;
let challengeSecondsLeft = 0;

function showToast(text, isError = false) {
  toastMsg.textContent = text;
  toastMsg.classList.remove('hidden', 'error');
  if (isError) toastMsg.classList.add('error');
  setTimeout(() => toastMsg.classList.add('hidden'), 3200);
}

function send(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => {
      resolve(res || { ok: false, error: 'No response' });
    });
  });
}

function renderHeroTimer() {
  if (!currentData) return;
  const { focusState, settings } = currentData;
  const now = Date.now();

  if (focusState.activeBreak) {
    const rem = focusState.activeBreak.endsAt - now;
    if (rem <= 0) {
      refresh();
      return;
    }
    statusDot.className = 'status-dot break';
    statusLabel.textContent =
      focusState.activeBreak.type === 'periodic'
        ? 'Periodic Break'
        : focusState.activeBreak.type === 'hard-pause'
          ? '15m Pause Active'
          : 'Quick Break';
    countdownText.textContent = formatCountdown(rem);
    countdownSub.textContent = 'Focus resumes automatically when timer ends';
    return;
  }

  if (focusState.isBlocking && focusState.endsAt) {
    const rem = focusState.endsAt - now;
    if (rem <= 0) {
      refresh();
      return;
    }
    statusDot.className = 'status-dot active';
    statusLabel.textContent = focusState.primaryReason?.name || 'Focus Active';
    countdownText.textContent = formatCountdown(rem);
    const endStr = new Date(focusState.endsAt).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit'
    });
    const siteCount = (settings.blockedSites || []).length;
    countdownSub.textContent =
      settings.blockingMode === 'allowlist'
        ? `Free at ${endStr} · Allowing work sites only`
        : `Free at ${endStr} · Hiding feeds & ${siteCount} site${siteCount === 1 ? '' : 's'}`;
    return;
  }

  if (!settings.masterEnabled) {
    statusDot.className = 'status-dot';
    statusLabel.textContent = 'Schedules Paused';
    countdownText.textContent = 'Off';
    countdownSub.textContent = 'Flip the switch above to turn schedules back on';
    return;
  }

  statusDot.className = 'status-dot';
  statusLabel.textContent = 'Free Time';
  countdownText.textContent = 'Relaxed';
  countdownSub.textContent =
    focusState.exceededUsageDomains.length > 0
      ? `${focusState.exceededUsageDomains.length} site(s) locked for hitting today's time limit`
      : getNextScheduleText(settings, new Date(now));
}

function render() {
  if (!currentData) return;
  const { settings, runtime, focusState, calmPicture } = currentData;

  masterToggle.checked = Boolean(settings.masterEnabled);
  const lockIcon = document.getElementById('toggleLockIcon');
  if (lockIcon) lockIcon.classList.toggle('hidden', !focusState.isStrictLocked);
  modeBadge.textContent =
    settings.blockingMode === 'allowlist' ? 'Work Sites Only' : 'Blocking Distractions';
  strictChip.textContent = settings.strictMode.enabled ? '🔒 Strict ON' : 'Easy Toggle';

  const heroImgUrl =
    typeof calmPicture?.dataUrl === 'string' && calmPicture.dataUrl.startsWith('data:image/')
      ? calmPicture.dataUrl
      : chrome.runtime.getURL(calmPicture.path);
  heroBg.style.backgroundImage = `url("${heroImgUrl}")`;
  renderHeroTimer();

  // Hero action buttons
  heroActions.innerHTML = '';
  if (focusState.activeBreak) {
    const btn = document.createElement('button');
    btn.className = 'hero-btn';
    btn.textContent = 'Resume Focus Now';
    btn.addEventListener('click', async () => {
      await send({ type: 'END_BREAK_NOW' });
      await refresh();
    });
    heroActions.appendChild(btn);
  } else if (focusState.isBlocking) {
    if (settings.breaks.emergencyEnabled && focusState.emergencyRemaining > 0) {
      const btn = document.createElement('button');
      btn.className = 'hero-btn';
      btn.textContent = `${settings.breaks.emergencyDurationMin}m Break (${focusState.emergencyRemaining} left)`;
      btn.addEventListener('click', async () => {
        const res = await send({ type: 'START_EMERGENCY_BREAK' });
        if (!res.ok) showToast(res.error, true);
        await refresh();
      });
      heroActions.appendChild(btn);
    } else if (settings.breaks.hardPauseEnabled !== false) {
      const dur = settings.breaks.hardPauseDurationMin || 15;
      const btn = document.createElement('button');
      btn.className = 'hero-btn';
      btn.textContent = `Pause ${dur}m (Hard Task)`;
      btn.addEventListener('click', () => openHardPauseTask());
      heroActions.appendChild(btn);
    }
    if (runtime.activeDetox && runtime.activeDetox.endsAt > Date.now()) {
      const btn = document.createElement('button');
      btn.className = 'hero-btn';
      btn.textContent = 'Stop Timer';
      btn.addEventListener('click', () => handleEndDetox());
      heroActions.appendChild(btn);
    }
  }

  // Blocked websites quick count & current tab button
  const blockedList = settings.blockedSites || [];
  const blockedCountHint = document.getElementById('blockedCountHint');
  if (blockedCountHint) {
    blockedCountHint.textContent = `${blockedList.length} site${blockedList.length === 1 ? '' : 's'}`;
  }
  updateCurrentTabBlockButton(blockedList);

  // Usage summary
  const todayMap = (runtime.usageByDate && runtime.usageByDate[focusState.dateKey]) || {};
  const entries = Object.entries(todayMap)
    .map(([domain, stat]) => ({ domain, seconds: stat.seconds || 0, opens: stat.opens || 0 }))
    .sort((a, b) => b.seconds - a.seconds);

  const totalSec = entries.reduce((sum, e) => sum + e.seconds, 0);
  todayTotal.textContent = formatDuration(totalSec);

  if (entries.length === 0) {
    usageList.innerHTML = '<div class="empty-note">No tracked browsing yet today.</div>';
  } else {
    usageList.textContent = '';
    for (const item of entries.slice(0, 4)) {
      const row = document.createElement('div');
      row.className = 'usage-row';
      const domEl = document.createElement('span');
      domEl.className = 'usage-domain';
      domEl.textContent = item.domain;
      const metaEl = document.createElement('span');
      metaEl.className = 'usage-meta';
      metaEl.textContent = `${formatDuration(item.seconds)} · ${item.opens} opens`;
      row.append(domEl, metaEl);
      usageList.appendChild(row);
    }
  }
}

function closeStrictPanel() {
  strictPanel.classList.add('hidden');
  pendingStrictAction = null;
  if (challengeCooldownTimer) {
    clearInterval(challengeCooldownTimer);
    challengeCooldownTimer = null;
  }
}

async function openHardPauseTask() {
  const titleEl = document.getElementById('strictTitle');
  const chal = await send({ type: 'REQUEST_HARD_PAUSE_CHALLENGE' });
  if (!chal.ok) {
    showToast(chal.error || 'Could not start pause task.', true);
    return;
  }
  const dur = chal.durationMin || 15;
  if (titleEl) titleEl.textContent = `Pause Focus for ${dur} Minutes`;
  strictPanel.classList.remove('hidden');
  strictPinBox.classList.add('hidden');
  strictChallengeBox.classList.remove('hidden');

  strictDesc.textContent =
    `Quick 5m breaks are used up today. Complete this hard task to pause Focus Mode for ${dur} minutes (resumes automatically).`;
  activeChallenge = chal.code;
  challengeCodeEl.textContent = activeChallenge;
  challengeInput.value = '';

  pendingStrictAction = async (proof) => {
    const res = await send({ type: 'START_HARD_PAUSE', code: proof.code });
    if (!res.ok) {
      showToast(res.error || 'Could not start pause.', true);
      return false;
    }
    showToast(`Paused for ${dur} minutes.`);
    await refresh();
    return true;
  };

  challengeSecondsLeft = chal.cooldownSec || 25;
  const updateBtn = () => {
    const matched = challengeInput.value === activeChallenge;
    if (challengeSecondsLeft > 0) {
      challengeSubmit.disabled = true;
      challengeSubmit.textContent = `Wait ${challengeSecondsLeft}s…`;
    } else if (!matched) {
      challengeSubmit.disabled = true;
      challengeSubmit.textContent = 'Type exact code';
    } else {
      challengeSubmit.disabled = false;
      challengeSubmit.textContent = `Start ${dur}m Pause`;
    }
  };
  updateBtn();

  if (challengeCooldownTimer) clearInterval(challengeCooldownTimer);
  challengeCooldownTimer = setInterval(() => {
    challengeSecondsLeft = Math.max(0, challengeSecondsLeft - 1);
    updateBtn();
    if (challengeSecondsLeft === 0) {
      clearInterval(challengeCooldownTimer);
      challengeCooldownTimer = null;
    }
  }, 1000);

  challengeInput.oninput = updateBtn;
  challengeInput.focus();
}

async function openStrictUnlock(actionFn, reasonText) {
  const titleEl = document.getElementById('strictTitle');
  if (titleEl) titleEl.textContent = 'Strict Mode Protection';
  const sm = currentData.settings.strictMode;
  pendingStrictAction = actionFn;
  strictPanel.classList.remove('hidden');
  strictPinBox.classList.add('hidden');
  strictChallengeBox.classList.add('hidden');

  if (sm.unlockMethod === 'none') {
    strictDesc.textContent = `${reasonText} Strict Mode is set to Unbreakable until the timer finishes.`;
    return;
  }

  if (sm.unlockMethod === 'pin') {
    strictDesc.textContent = `${reasonText} Enter your Strict Mode PIN to proceed.`;
    strictPinInput.value = '';
    strictPinBox.classList.remove('hidden');
    strictPinInput.focus();
    return;
  }

  // Challenge friction mode — request single-use challenge from service worker
  strictDesc.textContent = `${reasonText} Complete the typing challenge and wait out the cooldown to unlock.`;
  const chal = await send({ type: 'GET_UNLOCK_CHALLENGE' });
  if (!chal.ok) {
    showToast(chal.error || 'Could not generate challenge.', true);
    closeStrictPanel();
    return;
  }

  activeChallenge = chal.code;
  challengeCodeEl.textContent = activeChallenge;
  challengeInput.value = '';
  strictChallengeBox.classList.remove('hidden');

  challengeSecondsLeft = chal.cooldownSec || 20;
  const updateBtn = () => {
    const matched = challengeInput.value === activeChallenge;
    if (challengeSecondsLeft > 0) {
      challengeSubmit.disabled = true;
      challengeSubmit.textContent = `Wait ${challengeSecondsLeft}s…`;
    } else if (!matched) {
      challengeSubmit.disabled = true;
      challengeSubmit.textContent = 'Type exact code to unlock';
    } else {
      challengeSubmit.disabled = false;
      challengeSubmit.textContent = 'Unlock Now';
    }
  };
  updateBtn();

  if (challengeCooldownTimer) clearInterval(challengeCooldownTimer);
  challengeCooldownTimer = setInterval(() => {
    challengeSecondsLeft = Math.max(0, challengeSecondsLeft - 1);
    updateBtn();
    if (challengeSecondsLeft === 0) {
      clearInterval(challengeCooldownTimer);
      challengeCooldownTimer = null;
    }
  }, 1000);

  challengeInput.oninput = updateBtn;
}

async function handleEndDetox() {
  const res = await send({ type: 'END_DETOX' });
  if (res.ok) {
    showToast('Detox ended.');
    await refresh();
    return;
  }
  if (res.strictLocked) {
    openStrictUnlock(async (unlockProof) => {
      const retry = await send({ type: 'END_DETOX', unlockProof });
      if (!retry.ok) {
        showToast(retry.error || 'Unlock failed.', true);
        return false;
      }
      showToast('Detox unlocked.');
      await refresh();
      return true;
    }, res.error);
  } else {
    showToast(res.error || 'Could not end detox.', true);
  }
}

masterToggle.addEventListener('change', async () => {
  const desired = masterToggle.checked;
  const res = await send({ type: 'TOGGLE_MASTER', enabled: desired });
  if (res.ok) {
    await refresh();
    return;
  }
  masterToggle.checked = !desired;
  if (res.strictLocked) {
    openStrictUnlock(async (unlockProof) => {
      const retry = await send({ type: 'TOGGLE_MASTER', enabled: desired, unlockProof });
      if (!retry.ok) {
        showToast(retry.error || 'Unlock failed.', true);
        return false;
      }
      showToast('Focus Mode turned off.');
      await refresh();
      return true;
    }, res.error);
  } else {
    showToast(res.error || 'Action blocked.', true);
  }
});

document.getElementById('closeStrictBtn').addEventListener('click', closeStrictPanel);

strictPinSubmit.addEventListener('click', async () => {
  if (!pendingStrictAction) return;
  const ok = await pendingStrictAction({ type: 'pin', pin: strictPinInput.value });
  if (ok) closeStrictPanel();
});

challengeInput.addEventListener('paste', (e) => {
  e.preventDefault();
  showToast('Pasting is disabled for the challenge.', true);
});

challengeSubmit.addEventListener('click', async () => {
  if (challengeInput.value !== activeChallenge || challengeSecondsLeft > 0 || !pendingStrictAction) return;
  const ok = await pendingStrictAction({ type: 'challenge', code: challengeInput.value });
  if (ok) closeStrictPanel();
});

document.querySelectorAll('.chip[data-min]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const minutes = Number(btn.dataset.min);
    const res = await send({ type: 'START_DETOX', minutes });
    if (!res.ok) {
      showToast(res.error, true);
    } else {
      showToast(`Detox started for ${minutes} minutes.`);
    }
    await refresh();
  });
});

document.getElementById('startCustomDetox').addEventListener('click', async () => {
  const input = document.getElementById('customMinutes');
  const minutes = Number(input.value);
  if (!minutes || minutes < 1) {
    showToast('Enter a valid number of minutes.', true);
    return;
  }
  const res = await send({ type: 'START_DETOX', minutes });
  if (!res.ok) {
    showToast(res.error, true);
  } else {
    input.value = '';
    showToast(`Detox started for ${minutes} minutes.`);
  }
  await refresh();
});

async function quickBlockSite(rawInput) {
  if (!currentData) return;
  const norm = normalizeDomain(rawInput);
  if (!norm) {
    showToast('Enter a valid website (e.g. facebook.com).', true);
    return;
  }
  const next = structuredClone(currentData.settings);
  if (next.blockedSites.includes(norm)) {
    showToast(`${norm} is already blocked.`);
    return;
  }
  next.blockedSites.push(norm);
  const res = await send({ type: 'SAVE_SETTINGS', settings: next });
  if (!res.ok) {
    showToast(res.error || 'Could not block site.', true);
    return;
  }
  showToast(`Blocked ${norm}`);
  await refresh();
}

function updateCurrentTabBlockButton(blockedList) {
  const btn = document.getElementById('blockCurrentSiteBtn');
  if (!btn) return;
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    const domain = tab?.url ? extractDomainFromUrl(tab.url) : '';
    if (!domain || blockedList.includes(domain)) {
      btn.classList.add('hidden');
      btn.dataset.domain = '';
      return;
    }
    btn.dataset.domain = domain;
    btn.textContent = `+ Block ${domain}`;
    btn.classList.remove('hidden');
  });
}

document.getElementById('blockCurrentSiteBtn').addEventListener('click', (e) => {
  const dom = e.currentTarget.dataset.domain;
  if (dom) quickBlockSite(dom);
});

document.getElementById('quickBlockBtn').addEventListener('click', () => {
  const input = document.getElementById('quickBlockInput');
  quickBlockSite(input.value);
  input.value = '';
});

document.getElementById('quickBlockInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const input = e.currentTarget;
    quickBlockSite(input.value);
    input.value = '';
  }
});

document.getElementById('usageToggleBtn').addEventListener('click', (e) => {
  const expanded = usageList.classList.toggle('hidden') === false;
  e.currentTarget.setAttribute('aria-expanded', String(expanded));
  const caret = document.getElementById('usageCaret');
  if (caret) caret.textContent = expanded ? '▴' : '▾';
});

document.getElementById('openOptionsBtn').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

const switchToSkyBtn = document.getElementById('switchToSkyBtn');
if (switchToSkyBtn) {
  switchToSkyBtn.addEventListener('click', async () => {
    switchToSkyBtn.disabled = true;
    await send({ type: 'SET_THEME', uiTheme: 'sky', markOnboarded: true });
    window.location.replace('popup-sky.html');
  });
}

async function refresh(flush = false) {
  const res = await send({ type: 'GET_STATE', flush });
  if (res.ok) {
    if (flush && res.settings?.uiTheme === 'sky') {
      window.location.replace('popup-sky.html');
      return;
    }
    currentData = res;
    render();
  }
}

refresh(true);
ticker = setInterval(renderHeroTimer, 1000);
