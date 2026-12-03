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

  function clearClasses() {
    const root = document.documentElement;
    if (!root) return;
    root.classList.remove('fm-hide-yt-shorts', 'fm-hide-yt-home', 'fm-hide-ig-feed', 'fm-lock-full');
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
    const endsAt = policy.endsAt;
    const endClock = formatEndClock(endsAt);
    const emergencyAllowed =
      Boolean(settings?.breaks?.emergencyEnabled) &&
      (policy.state?.emergencyRemaining ?? 0) > 0;
    const emergencyDur = Number(settings?.breaks?.emergencyDurationMin) || 5;
    const emergencyRem = Number(policy.state?.emergencyRemaining) || 0;

    // Position offset: keep YouTube search bar visible on YT Home, keep IG left nav visible on IG Feed
    let topOffset = '0px';
    let leftOffset = '0px';
    if (!isFull && isYtHome) {
      topOffset = '56px';
    } else if (!isFull && isIgFeed) {
      leftOffset = window.innerWidth >= 1264 ? '245px' : window.innerWidth >= 768 ? '72px' : '0px';
    }

    shadow.innerHTML = `
      <style>
        :host {
          all: initial;
          position: fixed;
          top: ${topOffset};
          left: ${leftOffset};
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
        .btn-break {
          background: rgba(244, 241, 234, 0.16);
          color: #f7f5f0;
          border: 1px solid rgba(244, 241, 234, 0.28);
        }
        .btn-break:hover {
          background: rgba(244, 241, 234, 0.26);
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
        ${isYtHome ? '<p class="hint">Need a specific tutorial? The YouTube search bar above still works.</p>' : ''}
        ${isIgFeed ? '<p class="hint">Your home feed is hidden. Messages remain available on the left.</p>' : ''}
        <div class="actions">
          ${emergencyAllowed ? `<button class="btn-break" id="fm-break-btn">Take ${emergencyDur}m Emergency Break (${emergencyRem} left)</button>` : ''}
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
    if (settings?.feeds?.youtubeShorts && (location.hostname.includes('youtube.com'))) {
      root.classList.add('fm-hide-yt-shorts');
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
