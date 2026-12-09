(() => {
  const OVERLAY_ID = 'focus-mode-calm-host';
  let currentPolicy = null;
  let currentPicture = null;
  let countdownInterval = null;
  let lastUrl = location.href;
  let checkTimeout = null;

  function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) {
      return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
    }
    return `${m}m ${String(s).padStart(2, '0')}s`;
  }

  function formatEndClock(endsAt) {
    if (!endsAt) return '';
    try {
      return new Date(endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function pauseAllMedia() {
    document.querySelectorAll('video, audio').forEach((el) => {
      try {
        if (!el.paused) el.pause();
      } catch {
        // ignore
      }
    });
  }

  const pausedPassUntilByHost = {};

  function clearClasses() {
    const root = document.documentElement;
    if (!root) return;
    root.classList.remove(
      'fm-hide-yt-shorts',
      'fm-hide-yt-home',
      'fm-hide-yt-recs',
      'fm-hide-yt-comments',
      'fm-hide-ig-feed',
      'fm-hide-li-feed',
      'fm-hide-x-feed',
      'fm-lock-full'
    );
  }

  function removeOverlay() {
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) existing.remove();
  }

  function mountOverlay(policy, calmPicture, settings) {
    const isFull = policy.action === 'block-full';
    const isYtHome = policy.target === 'youtube-home';
    const isIgFeed = policy.target === 'instagram-feed';
    const isLiFeed = policy.target === 'linkedin-feed';
    const isXFeed = policy.target === 'x-feed';

    let host = document.getElementById(OVERLAY_ID);
    if (host && host.dataset.hardTaskOpen === '1') {
      return;
    }
    if (!host) {
      host = document.createElement('div');
      host.id = OVERLAY_ID;
      const targetParent = document.documentElement || document.body;
      if (!targetParent) return;
      targetParent.appendChild(host);
    }

    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const imgUrl =
      typeof calmPicture?.dataUrl === 'string' && calmPicture.dataUrl.startsWith('data:image/')
        ? calmPicture.dataUrl
        : chrome.runtime.getURL(calmPicture.path);
    const endsAt = policy.endsAt;
    const endClock = formatEndClock(endsAt);
    const emergencyRem = Number(policy.state?.emergencyRemaining) || 0;
    const emergencyAllowed =
      Boolean(settings?.breaks?.emergencyEnabled) && emergencyRem > 0;
    const emergencyDur = Number(settings?.breaks?.emergencyDurationMin) || 5;
    const hardPauseAllowed =
      !emergencyAllowed && settings?.breaks?.hardPauseEnabled !== false;
    const hardPauseDur = Number(settings?.breaks?.hardPauseDurationMin) || 15;

    // Position offset: keep search/DMs/Jobs navigation accessible on surgical feed hides
    let topOffset = '0px';
    let leftOffset = '0px';
    if (!isFull && isYtHome) {
      topOffset = '56px';
    } else if (!isFull && isLiFeed) {
      topOffset = '53px';
    } else if (!isFull && isIgFeed) {
      leftOffset = window.innerWidth >= 1264 ? '245px' : window.innerWidth >= 768 ? '72px' : '0px';
    } else if (!isFull && isXFeed) {
      leftOffset = window.innerWidth >= 1280 ? '275px' : window.innerWidth >= 688 ? '88px' : '0px';
    }

    host.style.setProperty('--fm-top', topOffset);
    host.style.setProperty('--fm-left', leftOffset);

    shadow.innerHTML = `
      <style>
        :host {
          all: initial;
          position: fixed;
          top: var(--fm-top, 0px);
          left: var(--fm-left, 0px);
          right: 0;
          bottom: 0;
          z-index: 2147483640;
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
          color: #f7f5f0;
          background: #1c2824;
          overflow: hidden;
        }
        .backdrop {
          position: absolute;
          inset: 0;
          background-size: cover;
          background-position: center;
          filter: brightness(0.74) saturate(0.95);
          transform: scale(1.02);
        }
        .scrim {
          position: absolute;
          inset: 0;
          background: radial-gradient(circle at center, rgba(20, 31, 27, 0.32) 0%, rgba(15, 24, 21, 0.72) 100%);
        }
        .card {
          position: relative;
          z-index: 2;
          max-width: 520px;
          width: calc(100% - 40px);
          padding: 36px 34px;
          border-radius: 22px;
          background: rgba(20, 32, 28, 0.62);
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
          border: 1px solid rgba(244, 241, 234, 0.18);
          box-shadow: 0 24px 64px rgba(0, 0, 0, 0.38);
          text-align: center;
          animation: fmFadeIn 0.35s ease-out;
          transition: opacity 0.25s ease, transform 0.25s ease;
        }
        .card.art-only {
          opacity: 0;
          transform: scale(0.97);
          pointer-events: none;
        }
        .art-toggle {
          position: absolute;
          bottom: 14px;
          left: 20px;
          z-index: 3;
          background: rgba(20, 32, 28, 0.45);
          color: rgba(247, 245, 240, 0.8);
          border: 1px solid rgba(244, 241, 234, 0.18);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          padding: 6px 12px;
          border-radius: 999px;
          font-size: 11.5px;
          font-weight: 500;
          letter-spacing: 0.02em;
        }
        .art-toggle:hover {
          background: rgba(20, 32, 28, 0.68);
          color: #ffffff;
        }
        @keyframes fmFadeIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .pill {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 6px 14px;
          border-radius: 999px;
          background: rgba(244, 241, 234, 0.13);
          border: 1px solid rgba(244, 241, 234, 0.2);
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: #dce9e2;
          margin-bottom: 18px;
        }
        .dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #86d4a8;
          box-shadow: 0 0 10px #86d4a8;
        }
        .heading {
          margin: 0 0 8px 0;
          font-size: 15px;
          font-weight: 500;
          color: rgba(247, 245, 240, 0.8);
          letter-spacing: 0.02em;
        }
        .countdown {
          margin: 0 0 6px 0;
          font-size: 46px;
          font-weight: 700;
          letter-spacing: -0.02em;
          font-variant-numeric: tabular-nums;
          color: #ffffff;
          line-height: 1.1;
        }
        .until {
          margin: 0 0 22px 0;
          font-size: 13px;
          color: rgba(220, 233, 226, 0.82);
        }
        .quote {
          margin: 0 0 26px 0;
          font-size: 15px;
          line-height: 1.55;
          font-style: italic;
          color: rgba(247, 245, 240, 0.9);
          padding-top: 18px;
          border-top: 1px solid rgba(244, 241, 234, 0.14);
        }
        .hint {
          display: none;
          margin: 0 0 18px 0;
          font-size: 12.5px;
          color: rgba(220, 233, 226, 0.72);
        }
        .actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          justify-content: center;
        }
        button {
          cursor: pointer;
          border: none;
          border-radius: 10px;
          padding: 10px 16px;
          font-size: 13px;
          font-weight: 600;
          font-family: inherit;
          transition: transform 0.12s ease, background 0.15s ease;
        }
        button:active {
          transform: scale(0.98);
        }
        button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
        .btn-break {
          background: rgba(244, 241, 234, 0.16);
          color: #f7f5f0;
          border: 1px solid rgba(244, 241, 234, 0.28);
        }
        .btn-break:hover:not(:disabled) {
          background: rgba(244, 241, 234, 0.26);
        }
        .hard-box {
          display: none;
          margin-top: 18px;
          padding: 16px;
          border-radius: 14px;
          background: rgba(12, 20, 17, 0.58);
          border: 1px solid rgba(244, 241, 234, 0.2);
          text-align: left;
        }
        .hard-box.open {
          display: block;
        }
        .hard-title {
          margin: 0 0 6px 0;
          font-size: 13px;
          font-weight: 700;
          color: #f3d999;
        }
        .hard-sub {
          margin: 0 0 10px 0;
          font-size: 12px;
          color: rgba(220, 233, 226, 0.85);
          line-height: 1.45;
        }
        .hard-code {
          user-select: none;
          -webkit-user-select: none;
          padding: 10px;
          border-radius: 8px;
          background: rgba(0, 0, 0, 0.35);
          border: 1px dashed rgba(244, 241, 234, 0.3);
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 12px;
          letter-spacing: 0.04em;
          word-break: break-all;
          color: #ffffff;
          margin-bottom: 10px;
        }
        .hard-input {
          width: 100%;
          box-sizing: border-box;
          padding: 9px 11px;
          border-radius: 8px;
          border: 1px solid rgba(244, 241, 234, 0.28);
          background: rgba(255, 255, 255, 0.1);
          color: #ffffff;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 12.5px;
          outline: none;
          margin-bottom: 10px;
        }
        .hard-input::placeholder {
          color: rgba(247, 245, 240, 0.5);
        }
        .hard-row {
          display: flex;
          gap: 8px;
          justify-content: flex-end;
        }
        .btn-confirm {
          background: #4c9a7b;
          color: #ffffff;
        }
        .art-caption {
          position: absolute;
          bottom: 16px;
          right: 22px;
          z-index: 2;
          font-size: 11.5px;
          color: rgba(247, 245, 240, 0.65);
          letter-spacing: 0.03em;
        }
      </style>
      <div class="backdrop" id="fm-backdrop"></div>
      <div class="scrim"></div>
      <div class="card" id="fm-card">
        <div class="pill"><span class="dot"></span><span id="fm-reason"></span></div>
        <p class="heading">You're free in</p>
        <div class="countdown" id="fm-countdown">--:--</div>
        <p class="until" id="fm-until"></p>
        <p class="quote" id="fm-quote"></p>
        <p class="hint" id="fm-hint"></p>
        <div class="actions" id="fm-actions"></div>
        <div class="hard-box" id="fm-hard-box">
          <p class="hard-title" id="fm-hard-title"></p>
          <p class="hard-sub" id="fm-hard-sub"></p>
          <div class="hard-code" id="fm-hard-code">Loading…</div>
          <input type="text" class="hard-input" id="fm-hard-input" placeholder="Type exact code here…" autocomplete="off" />
          <div class="hard-row">
            <button type="button" class="btn-break" id="fm-hard-cancel">Cancel</button>
            <button type="button" class="btn-confirm" id="fm-hard-submit" disabled>Wait…</button>
          </div>
        </div>
      </div>
      <button type="button" class="art-toggle" id="fm-art-toggle">View art</button>
      <div class="art-caption" id="fm-caption"></div>
    `;

    shadow.getElementById('fm-backdrop').style.backgroundImage = `url("${imgUrl}")`;
    shadow.getElementById('fm-reason').textContent = policy.reason || 'Focus Mode';
    shadow.getElementById('fm-quote').textContent = `“${calmPicture.quote || 'Stay present.'}”`;
    shadow.getElementById('fm-until').textContent = endClock ? `Ends at ${endClock}` : '';
    shadow.getElementById('fm-caption').textContent = `${calmPicture.name || 'Calm Picture'} · Focus Mode`;
    shadow.getElementById('fm-hard-title').textContent =
      `Quick 5m breaks used up — Complete task to pause for ${hardPauseDur} minutes`;
    shadow.getElementById('fm-hard-sub').textContent =
      `Type the exact code below (copy/paste disabled) and wait for the timer. Focus resumes automatically after ${hardPauseDur}m.`;

    const hintEl = shadow.getElementById('fm-hint');
    if (isYtHome) {
      hintEl.textContent = 'Need a specific tutorial? The YouTube search bar above still works.';
      hintEl.style.display = 'block';
    } else if (isIgFeed) {
      hintEl.textContent = 'Your home feed is hidden. Messages remain available on the left.';
      hintEl.style.display = 'block';
    }

    const actionsEl = shadow.getElementById('fm-actions');
    if (emergencyAllowed) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn-break';
      b.id = 'fm-break-btn';
      b.textContent = `Take ${emergencyDur}m Quick Break (${emergencyRem} left today)`;
      actionsEl.appendChild(b);
    }
    if (hardPauseAllowed) {
      const hb = document.createElement('button');
      hb.type = 'button';
      hb.className = 'btn-break';
      hb.id = 'fm-hard-pause-btn';
      hb.textContent = `Pause for ${hardPauseDur}m (Hard Task)`;
      actionsEl.appendChild(hb);
    }

    const artToggleBtn = shadow.getElementById('fm-art-toggle');
    const cardEl = shadow.getElementById('fm-card');
    if (artToggleBtn && cardEl) {
      artToggleBtn.addEventListener('click', () => {
        const hiding = cardEl.classList.toggle('art-only');
        artToggleBtn.textContent = hiding ? 'Show timer' : 'View art';
      });
    }

    const countdownEl = shadow.getElementById('fm-countdown');
    const updateTimer = () => {
      if (!endsAt) {
        countdownEl.textContent = 'Active';
        return;
      }
      const remaining = endsAt - Date.now();
      if (remaining <= 0) {
        host.dataset.hardTaskOpen = '0';
        evaluateAndApply();
        return;
      }
      countdownEl.textContent = formatCountdown(remaining);
    };
    updateTimer();

    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(updateTimer, 1000);

    const breakBtn = shadow.getElementById('fm-break-btn');
    if (breakBtn) {
      breakBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'START_EMERGENCY_BREAK' }, (res) => {
          if (res?.ok) {
            evaluateAndApply();
          }
        });
      });
    }

    const hardBtn = shadow.getElementById('fm-hard-pause-btn');
    if (hardBtn) {
      let hardTimer = null;
      let targetCode = '';
      let secsLeft = 0;
      const hardBox = shadow.getElementById('fm-hard-box');
      const codeEl = shadow.getElementById('fm-hard-code');
      const inputEl = shadow.getElementById('fm-hard-input');
      const submitEl = shadow.getElementById('fm-hard-submit');
      const subEl = shadow.getElementById('fm-hard-sub');

      const syncHardBtn = () => {
        const matched = targetCode && inputEl.value === targetCode;
        if (secsLeft > 0) {
          submitEl.disabled = true;
          submitEl.textContent = `Wait ${secsLeft}s…`;
        } else if (!matched) {
          submitEl.disabled = true;
          submitEl.textContent = 'Type exact code';
        } else {
          submitEl.disabled = false;
          submitEl.textContent = `Start ${hardPauseDur}m Pause`;
        }
      };

      hardBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'REQUEST_HARD_PAUSE_CHALLENGE' }, (res) => {
          if (!res?.ok) return;
          host.dataset.hardTaskOpen = '1';
          targetCode = res.code;
          secsLeft = res.cooldownSec || 25;
          codeEl.textContent = targetCode;
          inputEl.value = '';
          hardBox.classList.add('open');
          hardBtn.style.display = 'none';
          syncHardBtn();
          inputEl.focus();

          if (hardTimer) clearInterval(hardTimer);
          hardTimer = setInterval(() => {
            secsLeft = Math.max(0, secsLeft - 1);
            syncHardBtn();
            if (secsLeft === 0) {
              clearInterval(hardTimer);
              hardTimer = null;
            }
          }, 1000);
        });
      });

      inputEl.addEventListener('paste', (e) => e.preventDefault());
      inputEl.addEventListener('input', syncHardBtn);

      shadow.getElementById('fm-hard-cancel').addEventListener('click', () => {
        if (hardTimer) clearInterval(hardTimer);
        host.dataset.hardTaskOpen = '0';
        hardBox.classList.remove('open');
        hardBtn.style.display = '';
      });

      submitEl.addEventListener('click', () => {
        if (secsLeft > 0 || inputEl.value !== targetCode) return;
        chrome.runtime.sendMessage({ type: 'START_HARD_PAUSE', code: inputEl.value }, (res) => {
          if (res?.ok) {
            if (hardTimer) clearInterval(hardTimer);
            host.dataset.hardTaskOpen = '0';
            evaluateAndApply();
          } else if (subEl) {
            subEl.textContent = res?.error || 'Could not start pause. Try again.';
          }
        });
      });
    }
  }

  function mountMindfulPauseOverlay(policy, calmPicture) {
    let host = document.getElementById(OVERLAY_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = OVERLAY_ID;
      const targetParent = document.documentElement || document.body;
      if (!targetParent) return;
      targetParent.appendChild(host);
    }

    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const imgUrl =
      typeof calmPicture?.dataUrl === 'string' && calmPicture.dataUrl.startsWith('data:image/')
        ? calmPicture.dataUrl
        : chrome.runtime.getURL(calmPicture.path);
    const totalSec = Math.max(3, Math.min(30, Number(policy.pauseSec) || 8));

    shadow.innerHTML = `
      <style>
        :host {
          all: initial;
          position: fixed;
          inset: 0;
          z-index: 2147483640;
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
          color: #f7f5f0;
          background: #18231f;
        }
        .backdrop {
          position: absolute;
          inset: 0;
          background-size: cover;
          background-position: center;
          filter: brightness(0.68) saturate(0.92);
        }
        .scrim {
          position: absolute;
          inset: 0;
          background: radial-gradient(circle at center, rgba(16, 26, 22, 0.42), rgba(12, 20, 17, 0.8));
        }
        .card {
          position: relative;
          z-index: 2;
          max-width: 460px;
          width: calc(100% - 40px);
          padding: 36px 32px;
          border-radius: 22px;
          background: rgba(18, 30, 26, 0.68);
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
          border: 1px solid rgba(244, 241, 234, 0.18);
          text-align: center;
          box-shadow: 0 24px 64px rgba(0, 0, 0, 0.42);
        }
        .breath-orb {
          width: 82px;
          height: 82px;
          margin: 0 auto 20px auto;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(134, 212, 168, 0.65) 0%, rgba(76, 154, 123, 0.18) 70%);
          border: 1.5px solid rgba(167, 232, 195, 0.55);
          animation: fmBreathe 4s ease-in-out infinite;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 22px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }
        @keyframes fmBreathe {
          0%, 100% { transform: scale(0.86); opacity: 0.78; }
          50% { transform: scale(1.16); opacity: 1; }
        }
        h2 {
          margin: 0 0 8px 0;
          font-size: 21px;
          font-weight: 700;
        }
        p {
          margin: 0 0 24px 0;
          font-size: 14px;
          color: rgba(226, 238, 232, 0.85);
          line-height: 1.5;
        }
        .actions {
          display: flex;
          gap: 10px;
          justify-content: center;
          flex-wrap: wrap;
        }
        button {
          cursor: pointer;
          border: none;
          border-radius: 10px;
          padding: 10px 18px;
          font-size: 13px;
          font-weight: 600;
          font-family: inherit;
        }
        .btn-leave {
          background: #4c9a7b;
          color: #ffffff;
        }
        .btn-continue {
          background: rgba(244, 241, 234, 0.14);
          color: #f7f5f0;
          border: 1px solid rgba(244, 241, 234, 0.24);
        }
        .btn-continue:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
      </style>
      <div class="backdrop" id="fm-pause-bg"></div>
      <div class="scrim"></div>
      <div class="card">
        <div class="breath-orb" id="fm-pause-sec"></div>
        <h2>Take one calm breath</h2>
        <p id="fm-pause-host"></p>
        <div class="actions">
          <button type="button" class="btn-leave" id="fm-pause-leave">Close / Go Back</button>
          <button type="button" class="btn-continue" id="fm-pause-continue" disabled></button>
        </div>
      </div>
    `;

    shadow.getElementById('fm-pause-bg').style.backgroundImage = `url("${imgUrl}")`;
    shadow.getElementById('fm-pause-host').textContent =
      `Are you opening ${location.hostname.replace(/^www\./, '')} intentionally right now?`;

    const secEl = shadow.getElementById('fm-pause-sec');
    const contBtn = shadow.getElementById('fm-pause-continue');
    secEl.textContent = String(totalSec);
    contBtn.textContent = `Wait ${totalSec}s…`;
    let left = totalSec;

    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(() => {
      left = Math.max(0, left - 1);
      secEl.textContent = left > 0 ? String(left) : '✓';
      if (left > 0) {
        contBtn.textContent = `Wait ${left}s…`;
      } else {
        contBtn.disabled = false;
        contBtn.textContent = 'Continue intentionally (10m)';
        clearInterval(countdownInterval);
        countdownInterval = null;
      }
    }, 1000);

    shadow.getElementById('fm-pause-leave').addEventListener('click', () => {
      if (history.length > 1) {
        history.back();
      } else {
        location.href = 'about:blank';
      }
    });

    contBtn.addEventListener('click', () => {
      if (left > 0) return;
      // Grant a 10-minute intentional pass for this tab/hostname
      pausedPassUntilByHost[location.hostname] = Date.now() + 10 * 60 * 1000;
      clearClasses();
      removeOverlay();
    });
  }

  let breakEndTimeout = null;
  let lastReevalAt = Date.now();

  function applyPolicy(policy, calmPicture, settings) {
    currentPolicy = policy;
    currentPicture = calmPicture;
    clearClasses();

    if (breakEndTimeout) {
      clearTimeout(breakEndTimeout);
      breakEndTimeout = null;
    }

    if (!policy || policy.action === 'none') {
      removeOverlay();
      // If currently on an emergency or periodic break, snap back to the calm screen the exact second it ends
      const breakEndsAt = policy?.state?.activeBreak?.endsAt;
      if (breakEndsAt && breakEndsAt > Date.now()) {
        const delay = Math.min(breakEndsAt - Date.now() + 150, 2147483647);
        breakEndTimeout = setTimeout(evaluateAndApply, delay);
      }
      return;
    }

    const root = document.documentElement;

    if (policy.action === 'mindful-pause') {
      const passUntil = pausedPassUntilByHost[location.hostname] || 0;
      if (passUntil > Date.now()) {
        removeOverlay();
        return;
      }
      // Don't reset an already-running breathing countdown on the same page
      if (document.getElementById(OVERLAY_ID)?.dataset?.mode === 'pause') {
        root.classList.add('fm-lock-full');
        pauseAllMedia();
        return;
      }
      root.classList.add('fm-lock-full');
      pauseAllMedia();
      mountMindfulPauseOverlay(policy, calmPicture);
      const hostEl = document.getElementById(OVERLAY_ID);
      if (hostEl) hostEl.dataset.mode = 'pause';
      return;
    }

    const existingHost = document.getElementById(OVERLAY_ID);
    if (existingHost) existingHost.dataset.mode = 'block';

    if (location.hostname.includes('youtube.com')) {
      if (settings?.feeds?.youtubeShorts) root.classList.add('fm-hide-yt-shorts');
      if (settings?.feeds?.youtubeRecommendations) root.classList.add('fm-hide-yt-recs');
      if (settings?.feeds?.youtubeComments) root.classList.add('fm-hide-yt-comments');
    }

    if (policy.action === 'hide-shorts-shelf') {
      removeOverlay();
      return;
    }

    if (policy.action === 'hide-feed') {
      if (policy.target === 'youtube-home') {
        root.classList.add('fm-hide-yt-home');
      } else if (policy.target === 'instagram-feed') {
        root.classList.add('fm-hide-ig-feed');
      } else if (policy.target === 'linkedin-feed') {
        root.classList.add('fm-hide-li-feed');
      } else if (policy.target === 'x-feed') {
        root.classList.add('fm-hide-x-feed');
      }
      pauseAllMedia();
      mountOverlay(policy, calmPicture, settings);
      return;
    }

    if (policy.action === 'block-full') {
      root.classList.add('fm-lock-full');
      pauseAllMedia();
      mountOverlay(policy, calmPicture, settings);
    }
  }

  function evaluateAndApply() {
    if (!chrome?.runtime?.id) return;
    lastReevalAt = Date.now();
    try {
      chrome.runtime.sendMessage({ type: 'EVALUATE_URL', url: location.href }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) return;
        applyPolicy(res.policy, res.calmPicture, res.settings);
      });
    } catch {
      // Extension context invalidated during reload
    }
  }

  function scheduleEvaluation() {
    if (checkTimeout) clearTimeout(checkTimeout);
    checkTimeout = setTimeout(evaluateAndApply, 80);
  }

  // React to SPA navigations (YouTube & Instagram)
  window.addEventListener('yt-navigate-finish', scheduleEvaluation, true);
  window.addEventListener('popstate', scheduleEvaluation, true);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) evaluateAndApply();
  });
  window.addEventListener('resize', () => {
    if (currentPolicy?.target === 'instagram-feed') {
      scheduleEvaluation();
    }
  });

  // Detect pushState / replaceState changes, keep media paused when locked, and re-check schedules/breaks periodically
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      evaluateAndApply();
    } else if (currentPolicy && (currentPolicy.action === 'block-full' || currentPolicy.action === 'hide-feed')) {
      pauseAllMedia();
    } else if (!document.hidden && Date.now() - lastReevalAt >= 15000) {
      evaluateAndApply();
    }
  }, 800);

  // React immediately to storage changes (e.g. toggling switch in popup, break ending, or starting Detox)
  chrome.storage.onChanged.addListener(() => {
    evaluateAndApply();
  });

  // Initial check
  evaluateAndApply();
})();
