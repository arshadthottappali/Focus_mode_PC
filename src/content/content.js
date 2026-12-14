(() => {
  const OVERLAY_ID = 'focus-mode-calm-host';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const HALF = 30;
  let countdownInterval = null;
  let breathInterval = null;
  let lastUrl = location.href;
  let checkTimeout = null;
  let breakEndTimeout = null;
  let entrancePlayedForUrl = '';

  const pausedPassUntilByHost = {};

  const HOST_NAMES = {
    'youtube.com': 'YouTube',
    'm.youtube.com': 'YouTube',
    'instagram.com': 'Instagram',
    'm.instagram.com': 'Instagram',
    'x.com': 'X',
    'twitter.com': 'X',
    'reddit.com': 'Reddit',
    'facebook.com': 'Facebook',
    'tiktok.com': 'TikTok',
    'netflix.com': 'Netflix',
    'news.ycombinator.com': 'Hacker News',
    'linkedin.com': 'LinkedIn'
  };

  function cleanHost(h) {
    return String(h || '').toLowerCase().replace(/^www\./, '');
  }

  function siteName(host) {
    const c = cleanHost(host);
    if (HOST_NAMES[c]) return HOST_NAMES[c];
    const parts = c.split('.');
    const base = parts.length >= 2 ? parts[parts.length - 2] : c;
    return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'This site';
  }

  function glowFor(host) {
    let h = 0;
    const s = cleanHost(host);
    for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `hsl(${26 + (h % 22)}, 92%, ${76 + (h % 9)}%)`;
  }

  function clockStr(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function durationStr(mins) {
    const h = Math.floor(mins / 60);
    const m = Math.round(mins % 60);
    if (h && m) return `${h} h ${m} m`;
    if (h) return `${h} h`;
    return `${m} m`;
  }

  function starsSummary(stars) {
    if (!stars || stars <= 0) return 'Your next star is forming.';
    return `${stars} ${stars === 1 ? 'star' : 'stars'} · ${durationStr(stars * HALF)} kept.`;
  }

  const reducedMotion = () =>
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function pauseAllMedia() {
    document.querySelectorAll('video, audio').forEach((node) => {
      try {
        if (!node.paused) node.pause();
      } catch {
        // ignore
      }
    });
  }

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

  function clearTimers() {
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    if (breathInterval) {
      clearInterval(breathInterval);
      breathInterval = null;
    }
  }

  function removeOverlay() {
    clearTimers();
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) existing.remove();
  }

  /* ---------- deterministic mini SVG constellation & rooftops for Shadow DOM ---------- */

  function svgNode(tag, attrs = {}) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) n.setAttribute(k, String(v));
    }
    return n;
  }

  function hashSeed(s) {
    let h = 2166136261;
    for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return h;
  }

  function seededRng(seed) {
    let s = (seed >>> 0) || 1;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function buildConstellationSvg(tonight, heldOverride = false) {
    const seed = tonight?.date || 'today';
    const slots = Math.max(1, Number(tonight?.slots) || 8);
    const stars = Math.min(slots, Math.max(0, Number(tonight?.stars) || 0));
    const p = Math.min(1, Math.max(0, (Number(tonight?.progress) || 0) / HALF));
    const forming = stars < slots;
    const held = Boolean(heldOverride || tonight?.phase === 'paused' || tonight?.phase === 'break');

    const r = seededRng(hashSeed(seed));
    const phase = r() * Math.PI * 2;
    const freq = 0.9 + r() * 0.9;
    const amp = 0.22 + r() * 0.12;
    const pts = [];
    for (let i = 0; i < slots; i++) {
      const f = slots === 1 ? 0.5 : i / (slots - 1);
      const x = (0.08 + 0.84 * f + (r() - 0.5) * (0.5 / Math.max(slots, 2))) * 1000;
      const y = Math.min(0.9, Math.max(0.1, 0.5 + amp * Math.sin(phase + f * Math.PI * freq * 2) + (r() - 0.5) * 0.16)) * 440;
      pts.push({ x, y, rad: (2.4 + r() * 2.2) * 3, sparkle: r() > 0.45 });
    }

    const svg = svgNode('svg', { viewBox: '0 0 1000 440', class: 'sky-const', 'aria-hidden': 'true' });
    const defs = svgNode('defs');
    const grad = svgNode('radialGradient', { id: 'fmStarHalo', cx: '0.5', cy: '0.5', r: '0.5' });
    grad.append(
      svgNode('stop', { offset: '0', 'stop-color': '#FFC86E', 'stop-opacity': '0.75' }),
      svgNode('stop', { offset: '0.3', 'stop-color': '#FFC86E', 'stop-opacity': '0.25' }),
      svgNode('stop', { offset: '1', 'stop-color': '#FFC86E', 'stop-opacity': '0' })
    );
    defs.appendChild(grad);
    svg.appendChild(defs);

    for (let i = 0; i < Math.max(0, stars - 1); i++) {
      const a = pts[i];
      const b = pts[i + 1];
      svg.appendChild(
        svgNode('line', {
          x1: a.x.toFixed(1),
          y1: a.y.toFixed(1),
          x2: b.x.toFixed(1),
          y2: b.y.toFixed(1),
          stroke: 'rgba(251,235,208,0.48)',
          'stroke-width': '2'
        })
      );
    }

    if (forming && pts[stars] && pts[stars - 1]) {
      const a = pts[stars - 1];
      const b = pts[stars];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const reach = svgNode('line', {
        x1: a.x.toFixed(1),
        y1: a.y.toFixed(1),
        x2: b.x.toFixed(1),
        y2: b.y.toFixed(1),
        stroke: 'rgba(251,235,208,0.4)',
        'stroke-width': '1.8'
      });
      reach.style.strokeDasharray = String(len);
      reach.style.strokeDashoffset = String(len * (1 - p));
      svg.appendChild(reach);
    }

    pts.forEach((pt, i) => {
      if (i > stars) {
        const g = svgNode('g', { transform: `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})` });
        g.append(
          svgNode('circle', { r: (pt.rad * 1.4).toFixed(1), fill: 'none', stroke: 'rgba(251,235,208,0.32)', 'stroke-width': '1.4', 'stroke-dasharray': '3 4' }),
          svgNode('circle', { r: (pt.rad * 0.32).toFixed(1), fill: 'rgba(251,235,208,0.35)' })
        );
        svg.appendChild(g);
      }
    });

    if (forming && pts[stars]) {
      const nxt = pts[stars];
      const g = svgNode('g', {
        class: held ? 'forming held' : 'forming',
        transform: `translate(${nxt.x.toFixed(1)} ${nxt.y.toFixed(1)})`
      });
      g.append(
        svgNode('circle', { r: (nxt.rad * (4 + p * 4)).toFixed(1), fill: 'url(#fmStarHalo)', opacity: held ? '0.35' : String(0.25 + p * 0.65) }),
        svgNode('circle', { r: (nxt.rad * 2).toFixed(1), fill: 'none', stroke: '#FFC86E', 'stroke-width': '1.5', 'stroke-dasharray': '3 4', opacity: '0.6' }),
        svgNode('circle', { r: (nxt.rad * (0.45 + 0.55 * p)).toFixed(1), fill: '#FFF8EA', opacity: held ? '0.45' : String(0.3 + p * 0.7) })
      );
      svg.appendChild(g);
    }

    pts.slice(0, stars).forEach((pt) => {
      const g = svgNode('g', { transform: `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})` });
      g.appendChild(svgNode('circle', { r: (pt.rad * 6.5).toFixed(1), fill: 'url(#fmStarHalo)' }));
      if (pt.sparkle) {
        const a = pt.rad * 3.4;
        const w = pt.rad * 0.5;
        g.appendChild(
          svgNode('path', {
            d: `M 0 ${-a} Q ${w} ${-w} ${a} 0 Q ${w} ${w} 0 ${a} Q ${-w} ${w} ${-a} 0 Q ${-w} ${-w} 0 ${-a} Z`,
            fill: '#FFF8EA'
          })
        );
      }
      g.appendChild(svgNode('circle', { r: pt.rad.toFixed(1), fill: '#FFF8EA' }));
      svg.appendChild(g);
    });

    return svg;
  }

  function buildRooftopsSvg() {
    const r = seededRng(17);
    const svg = svgNode('svg', { viewBox: '0 0 1600 280', preserveAspectRatio: 'xMidYMax slice', class: 'sky-roofs', 'aria-hidden': 'true' });
    svg.appendChild(
      svgNode('path', {
        d: 'M 0 150 C 300 80, 520 135, 800 108 S 1300 72, 1600 140 L 1600 280 L 0 280 Z',
        fill: '#5c4132',
        opacity: '0.55'
      })
    );
    const wallColors = ['#7c5a44', '#6d4e3b', '#86604a'];
    let x = -20;
    while (x < 1620) {
      const w = 135 + Math.round(r() * 105);
      const h = 105 + Math.round(r() * 105);
      const top = 280 - h;
      const g = svgNode('g');
      g.appendChild(svgNode('rect', { x, y: top, width: w, height: h + 4, rx: '5', fill: wallColors[Math.floor(r() * wallColors.length)] }));
      if (r() < 0.55) {
        g.appendChild(svgNode('path', { d: `M ${x - 8} ${top + 4} L ${x + w / 2} ${top - 42} L ${x + w + 8} ${top + 4} Z`, fill: '#5b3626' }));
      } else {
        g.appendChild(svgNode('rect', { x: x - 5, y: top - 9, width: w + 10, height: '12', rx: '3', fill: '#5b3626' }));
      }
      const cols = w > 185 ? 3 : 2;
      const gap = (w - cols * 24) / (cols + 1);
      for (let c = 0; c < cols; c++) {
        const wx = x + gap + c * (24 + gap);
        const wy = top + 24;
        g.appendChild(
          svgNode('path', {
            d: `M ${wx} ${wy + 32} L ${wx} ${wy + 9} Q ${wx + 12} ${wy - 3} ${wx + 24} ${wy + 9} L ${wx + 24} ${wy + 32} Z`,
            fill: '#432f24'
          })
        );
      }
      svg.appendChild(g);
      x += w + 8 + Math.round(r() * 18);
    }
    return svg;
  }

  function headlineForTarget(policy) {
    const host = siteName(location.hostname);
    switch (policy.target) {
      case 'youtube-home':
        return 'YouTube Home is dark for your hours.';
      case 'youtube-shorts':
        return 'YouTube Shorts is dark for your hours.';
      case 'instagram-feed':
        return 'Instagram Feed is dark for your hours.';
      case 'instagram-reels':
        return 'Instagram Reels is dark for your hours.';
      case 'instagram-explore':
        return 'Instagram Explore is dark for your hours.';
      case 'linkedin-feed':
        return 'LinkedIn Feed is dark for your hours.';
      case 'x-feed':
        return 'X Home timeline is dark for your hours.';
      default:
        return `${host} is dark for your hours.`;
    }
  }

  function hintForTarget(policy) {
    switch (policy.target) {
      case 'youtube-home':
        return 'Need a tutorial or lecture? The YouTube search bar above still works.';
      case 'instagram-feed':
        return 'Your home feed is quiet. Direct Messages remain open on the left.';
      case 'linkedin-feed':
        return 'Your feed is quiet. Jobs, Messaging, and Search above remain open.';
      case 'x-feed':
        return 'Your home timeline is quiet. Search and Direct Messages on the left remain open.';
      default:
        return '';
    }
  }

  /* ---------- Classic Calm Photo + Quote Shadow-DOM overlay ---------- */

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

  function mountClassicOverlay(host, shadow, policy, calmPicture, settings, imgUrl) {
    const isFull = policy.action === 'block-full';
    const isYtHome = policy.target === 'youtube-home';
    const endsAt = policy.endsAt;
    const endClock = clockStr(endsAt);
    const emergencyRem = Number(policy.state?.emergencyRemaining) || 0;
    const emergencyAllowed = Boolean(settings?.breaks?.emergencyEnabled) && emergencyRem > 0;
    const emergencyDur = Number(settings?.breaks?.emergencyDurationMin) || 5;
    const hardPauseAllowed = !emergencyAllowed && settings?.breaks?.hardPauseEnabled !== false;
    const hardPauseDur = Number(settings?.breaks?.hardPauseDurationMin) || 15;

    const classicSig = [
      'classic',
      policy.action,
      policy.target || '',
      policy.reason || '',
      endsAt || 0,
      emergencyAllowed ? emergencyRem : 0,
      hardPauseAllowed ? 1 : 0,
      calmPicture?.id || ''
    ].join('|');

    if (host.dataset.sig === classicSig && shadow.getElementById('fm-card')) {
      return;
    }
    clearTimers();
    host.dataset.sig = classicSig;
    host.dataset.constSig = '';

    // Pure static template string (zero ${...} interpolation for strict Mozilla AMO safety)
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
        .btn-primary-classic {
          background: #4c9a7b;
          color: #ffffff;
        }
        .btn-primary-classic:hover:not(:disabled) {
          background: #3f8569;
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
            <button type="button" class="btn-primary-classic" id="fm-hard-submit" disabled>Wait…</button>
          </div>
        </div>
      </div>
      <button type="button" class="art-toggle" id="fm-art-toggle">View art</button>
      <div class="art-caption" id="fm-caption"></div>
    `;

    shadow.getElementById('fm-backdrop').style.backgroundImage = `url("${imgUrl}")`;
    shadow.getElementById('fm-reason').textContent = policy.reason || 'Focus Mode';
    shadow.getElementById('fm-quote').textContent = `“${calmPicture?.quote || 'Stay present.'}”`;
    shadow.getElementById('fm-until').textContent = endClock ? `Ends at ${endClock}` : '';
    shadow.getElementById('fm-caption').textContent = `${calmPicture?.name || 'Calm Picture'} · Focus Mode`;
    shadow.getElementById('fm-hard-title').textContent =
      `Quick 5m breaks used up — Complete task to pause for ${hardPauseDur} minutes`;
    shadow.getElementById('fm-hard-sub').textContent =
      `Type the exact code below (copy/paste disabled) and wait for the timer. Focus resumes automatically after ${hardPauseDur}m.`;

    const hintText = hintForTarget(policy);
    const hintEl = shadow.getElementById('fm-hint');
    if (hintText) {
      hintEl.textContent = hintText;
      hintEl.style.display = 'block';
    }

    const actionsEl = shadow.getElementById('fm-actions');
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'btn-primary-classic';
    backBtn.textContent = !isFull && isYtHome ? '↑ Search YouTube above' : '← Go Back';
    backBtn.addEventListener('click', () => {
      if (!isFull && isYtHome) {
        const ytInput = document.querySelector('input#search, input[name="search_query"]');
        if (ytInput) {
          ytInput.focus();
          return;
        }
      }
      if (history.length > 1) history.back();
      else location.href = 'about:blank';
    });
    actionsEl.appendChild(backBtn);

    if (emergencyAllowed) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn-break';
      b.id = 'fm-break-btn';
      b.textContent = `Take ${emergencyDur}m Quick Break (${emergencyRem} left today)`;
      b.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'START_EMERGENCY_BREAK' }, (res) => {
          if (res?.ok) evaluateAndApply();
        });
      });
      actionsEl.appendChild(b);
    }

    if (hardPauseAllowed) {
      const hb = document.createElement('button');
      hb.type = 'button';
      hb.className = 'btn-break';
      hb.id = 'fm-hard-pause-btn';
      hb.textContent = `Pause for ${hardPauseDur}m (Hard Task)`;
      actionsEl.appendChild(hb);

      let hardTimer = null;
      let targetCode = '';
      let secsLeft = 0;
      const hardBox = shadow.getElementById('fm-hard-box');
      const codeEl = shadow.getElementById('fm-hard-code');
      const inputEl = shadow.getElementById('fm-hard-input');
      const submitEl = shadow.getElementById('fm-hard-submit');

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
          submitEl.textContent = `Pause ${hardPauseDur}m`;
        }
      };

      hb.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'REQUEST_HARD_PAUSE_CHALLENGE' }, (res) => {
          if (!res?.ok) return;
          host.dataset.hardTaskOpen = '1';
          targetCode = res.code;
          secsLeft = res.cooldownSec || 25;
          codeEl.textContent = targetCode;
          inputEl.value = '';
          hardBox.classList.add('open');
          hb.style.display = 'none';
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
        hb.style.display = '';
      });

      submitEl.addEventListener('click', () => {
        if (submitEl.disabled) return;
        chrome.runtime.sendMessage({ type: 'START_HARD_PAUSE', code: inputEl.value }, (res) => {
          if (res?.ok) {
            if (hardTimer) clearInterval(hardTimer);
            host.dataset.hardTaskOpen = '0';
            evaluateAndApply();
          }
        });
      });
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
    countdownInterval = setInterval(updateTimer, 1000);
  }

  /* ---------- main Shadow-DOM overlay router (Classic or Sky) ---------- */

  function mountOverlay(policy, calmPicture, tonight, settings) {
    const isFull = policy.action === 'block-full';
    const isYtHome = policy.target === 'youtube-home';
    const isIgFeed = policy.target === 'instagram-feed';
    const isLiFeed = policy.target === 'linkedin-feed';
    const isXFeed = policy.target === 'x-feed';

    let host = document.getElementById(OVERLAY_ID);
    if (host && (host.dataset.hardTaskOpen === '1' || host.dataset.breathing === '1')) {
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
        : chrome.runtime.getURL(calmPicture?.path || 'assets/calm/misty-lake.jpg');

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
    host.style.setProperty('--site-glow', glowFor(location.hostname));

    const effectiveOverlay =
      settings?.effectiveOverlay === 'sky' || settings?.overlayTheme === 'sky'
        ? 'sky'
        : settings?.effectiveOverlay === 'classic' || settings?.overlayTheme === 'classic' || settings?.overlayTheme === 'art'
          ? 'classic'
          : settings?.uiTheme === 'sky'
            ? 'sky'
            : 'classic';

    if (effectiveOverlay === 'classic') {
      mountClassicOverlay(host, shadow, policy, calmPicture, settings, imgUrl);
      return;
    }

    const endsAt = policy.endsAt;
    const endClock = clockStr(endsAt);
    const answerKind = policy.state?.isStrictLocked ? 'full' : (settings?.windowAnswer || 'full');
    const emergencyRem = Number(policy.state?.emergencyRemaining) || 0;
    const emergencyAllowed = Boolean(settings?.breaks?.emergencyEnabled) && emergencyRem > 0;
    const emergencyDur = Number(settings?.breaks?.emergencyDurationMin) || 5;
    const hardPauseAllowed = !emergencyAllowed && settings?.breaks?.hardPauseEnabled !== false;
    const hardPauseDur = Number(settings?.breaks?.hardPauseDurationMin) || 15;
    const showArtByDefault = false;

    const overlaySig = [
      'sky',
      policy.action,
      policy.target || '',
      policy.reason || '',
      endsAt || 0,
      answerKind,
      emergencyAllowed ? emergencyRem : 0,
      hardPauseAllowed ? 1 : 0,
      calmPicture?.id || ''
    ].join('|');

    if (host.dataset.sig === overlaySig && shadow.getElementById('fm-const-slot')) {
      const existingSub = shadow.getElementById('fm-subline');
      const existingConst = shadow.getElementById('fm-const-slot');
      if (existingSub) {
        existingSub.textContent = endClock
          ? `It opens again by itself at ${endClock}. ${starsSummary(tonight?.stars || 0)}`
          : starsSummary(tonight?.stars || 0);
      }
      const nextConstSig = `${tonight?.date || ''}|${tonight?.slots || 0}|${tonight?.stars || 0}|${Math.round((Number(tonight?.progress) || 0) * 2)}`;
      if (existingConst && host.dataset.constSig !== nextConstSig) {
        host.dataset.constSig = nextConstSig;
        existingConst.replaceChildren(buildConstellationSvg(tonight, false));
      }
      return;
    }
    clearTimers();
    host.dataset.sig = overlaySig;
    host.dataset.constSig = `${tonight?.date || ''}|${tonight?.slots || 0}|${tonight?.stars || 0}|${Math.round((Number(tonight?.progress) || 0) * 2)}`;

    // Pure static template string (zero ${...} interpolation for strict Mozilla AMO safety)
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
          display: block;
          font-family: "Inter Variable", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: #fbebd0;
          background: linear-gradient(180deg, #33241c 0%, #53382d 55%, #8f573a 100%);
          overflow: hidden;
          -webkit-font-smoothing: antialiased;
        }
        *, *::before, *::after { box-sizing: border-box; }
        .art-bg {
          position: absolute;
          inset: 0;
          background-size: cover;
          background-position: center;
          filter: brightness(0.66) saturate(0.92);
          opacity: 0;
          transition: opacity 450ms ease;
          pointer-events: none;
        }
        .art-bg.visible {
          opacity: 1;
        }
        .stage {
          position: absolute;
          left: 0;
          right: 0;
          top: 0;
          bottom: 162px;
          overflow: hidden;
        }
        .topbar {
          position: absolute;
          top: 18px;
          left: 5vw;
          right: 5vw;
          z-index: 5;
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .brand {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          font-family: "Fraunces Variable", Fraunces, "Iowan Old Style", Georgia, serif;
          font-size: 17px;
          font-weight: 600;
          color: #fbebd0;
        }
        .brand-tile {
          width: 28px;
          height: 28px;
          border-radius: 8px;
          background: #241a14;
          display: grid;
          place-items: center;
          box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        }
        .brand-star {
          width: 14px;
          height: 14px;
          background: #fff3da;
          clip-path: polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%);
        }
        .art-btn {
          cursor: pointer;
          border: 1px solid rgba(251, 235, 208, 0.28);
          background: rgba(36, 26, 20, 0.38);
          color: #ecd6b4;
          padding: 6px 13px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 600;
        }
        .art-btn:hover {
          background: rgba(36, 26, 20, 0.65);
          color: #fff9ef;
        }
        .copy {
          position: absolute;
          left: 5.5vw;
          top: clamp(64px, 11vh, 118px);
          max-width: min(530px, 52vw);
          z-index: 4;
        }
        .eyebrow {
          margin: 0 0 8px 0;
          font-size: 11.5px;
          letter-spacing: 0.17em;
          text-transform: uppercase;
          font-weight: 600;
          color: #d9bf98;
        }
        .headline {
          margin: 0 0 12px 0;
          font-family: "Fraunces Variable", Fraunces, "Iowan Old Style", Georgia, serif;
          font-size: clamp(28px, 3.8vw, 52px);
          line-height: 1.04;
          font-weight: 500;
          color: #fbebd0;
        }
        .subline {
          margin: 0 0 10px 0;
          font-size: 15.5px;
          line-height: 1.5;
          color: #ecd6b4;
        }
        .hint {
          margin: 0;
          font-size: 13.5px;
          line-height: 1.45;
          color: #ffd9a0;
          font-weight: 500;
        }
        .const-slot {
          position: absolute;
          right: 4%;
          top: 8%;
          width: 38%;
          height: 36%;
          z-index: 2;
          pointer-events: none;
        }
        .sky-const {
          width: 100%;
          height: 100%;
          overflow: visible;
        }
        .roofs-slot {
          position: absolute;
          left: 0;
          right: 0;
          bottom: -2px;
          height: 33%;
          z-index: 1;
          pointer-events: none;
        }
        .sky-roofs {
          width: 100%;
          height: 100%;
          display: block;
        }
        .treat-slot {
          position: absolute;
          right: 11vw;
          bottom: 4%;
          z-index: 3;
          width: 186px;
        }
        .t-frame {
          position: relative;
          height: 226px;
          border-radius: 93px 93px 10px 10px;
          background: #b87a58;
          padding: 11px;
          perspective: 560px;
          box-shadow: inset 0 3px 0 rgba(255, 230, 200, 0.4), 0 26px 44px -20px rgba(36, 26, 20, 0.72);
        }
        .t-glass {
          position: absolute;
          inset: 11px;
          border-radius: 82px 82px 4px 4px;
          background: #4d372b;
          overflow: hidden;
          display: grid;
          place-items: center;
        }
        .t-orb {
          width: 104px;
          height: 104px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(255, 200, 110, 0.88), rgba(255, 184, 77, 0.16) 62%, transparent 72%);
          opacity: 0;
          transition: opacity 500ms;
        }
        .treat-slot[data-kind="breath"] .t-orb {
          opacity: 1;
          animation: fmOrb 8s ease-in-out infinite;
        }
        @keyframes fmOrb {
          0%, 100% { transform: scale(0.55); }
          50% { transform: scale(1.06); }
        }
        .t-word {
          position: absolute;
          inset: 0;
          display: grid;
          place-items: center;
          font-family: "Fraunces Variable", Fraunces, Georgia, serif;
          font-size: 18px;
          color: #fff9ef;
          pointer-events: none;
        }
        .t-curtain {
          position: absolute;
          top: 11px;
          bottom: 11px;
          width: calc(50% - 11px);
          background: repeating-linear-gradient(90deg, #f3e2c6 0 9px, #e6cfab 9px 16px);
          transition: transform 700ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .t-curtain.l { left: 11px; border-radius: 82px 0 0 4px; transform-origin: left; transform: scaleX(0.12); }
        .t-curtain.r { right: 11px; border-radius: 0 82px 4px 0; transform-origin: right; transform: scaleX(0.12); }
        .treat-slot[data-kind="soft"] .t-curtain { transform: scaleX(1); }
        .t-shutter {
          position: absolute;
          top: 11px;
          bottom: 11px;
          width: calc(50% - 11px);
          background: repeating-linear-gradient(180deg, #6b4632 0 9px, #5a3a29 9px 12px);
          transition: transform 700ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .t-shutter.l { left: 11px; border-radius: 82px 0 0 4px; transform-origin: left; transform: rotateY(-110deg); }
        .t-shutter.r { right: 11px; border-radius: 0 82px 4px 0; transform-origin: right; transform: rotateY(110deg); }
        .treat-slot[data-kind="full"] .t-shutter { transform: none; }
        .t-bar {
          position: absolute;
          left: 4px;
          right: 4px;
          top: 58%;
          height: 13px;
          border-radius: 6px;
          background: linear-gradient(180deg, #8e4a33, #5e3323);
          opacity: 0;
          transition: opacity 400ms;
        }
        .treat-slot[data-kind="full"] .t-bar { opacity: 1; }
        .t-sill {
          height: 12px;
          margin: 0 -10px;
          border-radius: 6px;
          background: #b98f68;
        }
        .ground {
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          min-height: 162px;
          z-index: 6;
          background: linear-gradient(180deg, #3a2a20 0%, #2a1e17 16%, #241a14 100%);
          box-shadow: 0 -1px 0 rgba(246, 226, 196, 0.16);
          padding: 20px 5.5vw;
          display: flex;
          flex-direction: column;
          justify-content: center;
          gap: 10px;
        }
        .actions {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 12px;
        }
        button {
          font-family: inherit;
          cursor: pointer;
          border: none;
        }
        button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
        .btn-primary {
          min-height: 44px;
          padding: 0 18px;
          border-radius: 13px;
          background: #f2a93b;
          color: #241a14;
          font-size: 14.5px;
          font-weight: 600;
          box-shadow: 0 1px 0 rgba(255, 246, 220, 0.55) inset, 0 10px 22px -12px rgba(242, 169, 59, 0.9);
        }
        .btn-primary:hover:not(:disabled) {
          background: #f7b955;
        }
        .btn-cream {
          min-height: 42px;
          padding: 0 16px;
          border-radius: 13px;
          background: #fbebd0;
          color: #241a14;
          font-size: 14px;
          font-weight: 600;
        }
        .btn-line {
          min-height: 42px;
          padding: 0 16px;
          border-radius: 13px;
          background: transparent;
          color: #fbebd0;
          box-shadow: inset 0 0 0 1.5px rgba(251, 235, 208, 0.36);
          font-size: 14px;
          font-weight: 600;
        }
        .btn-text {
          background: transparent;
          color: #ecd6b4;
          font-size: 14px;
          font-weight: 600;
          padding: 6px 8px;
          text-decoration: underline;
          text-underline-offset: 4px;
        }
        .foot-note {
          margin: 0;
          font-size: 13px;
          color: #d9bf98;
        }
        .hard-box {
          display: none;
          gap: 8px;
          padding: 12px 14px;
          border-radius: 13px;
          background: rgba(251, 235, 208, 0.07);
          border: 1px solid rgba(251, 235, 208, 0.22);
        }
        .hard-box.open {
          display: grid;
        }
        .hard-title {
          margin: 0;
          font-size: 12px;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          font-weight: 700;
          color: #ffd9a0;
        }
        .hard-row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
        }
        .hard-code {
          user-select: none;
          -webkit-user-select: none;
          padding: 8px 10px;
          border-radius: 8px;
          background: rgba(0, 0, 0, 0.32);
          border: 1px dashed rgba(251, 235, 208, 0.32);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 12px;
          color: #fff9ef;
          word-break: break-all;
          flex: 1;
          min-width: 200px;
        }
        .hard-input {
          min-height: 38px;
          padding: 0 12px;
          border-radius: 10px;
          border: 1.5px solid rgba(251, 235, 208, 0.32);
          background: rgba(251, 235, 208, 0.08);
          color: #fff9ef;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 12.5px;
          width: min(280px, 65vw);
          outline: none;
        }
        .enter-veil {
          position: absolute;
          inset: 0;
          z-index: 30;
          transform-origin: 0 0;
          overflow: hidden;
          background: #241a14;
          cursor: pointer;
        }
        .enter-ghost {
          position: absolute;
          inset: 0;
          background: #fffaf0;
        }
        .enter-shutter {
          position: absolute;
          top: 0;
          bottom: 0;
          width: 50%;
          transform: scaleX(0);
          background: repeating-linear-gradient(180deg, #6b4632 0 24px, #5a3a29 24px 30px);
        }
        .enter-shutter.l { left: 0; transform-origin: 0 50%; }
        .enter-shutter.r { right: 0; transform-origin: 100% 50%; }
        @media (max-width: 820px) {
          .copy { max-width: 88vw; }
          .treat-slot, .const-slot { display: none; }
        }
      </style>
      <div class="art-bg" id="fm-art-bg"></div>
      <div class="stage" id="fm-stage">
        <div class="topbar">
          <div class="brand">
            <span class="brand-tile"><span class="brand-star"></span></span>
            <span>Focus Mode</span>
          </div>
          <button type="button" class="art-btn" id="fm-art-btn">Calm art</button>
        </div>
        <div class="copy">
          <p class="eyebrow" id="fm-eyebrow"></p>
          <h1 class="headline" id="fm-headline"></h1>
          <p class="subline" id="fm-subline"></p>
          <p class="hint" id="fm-hint"></p>
        </div>
        <div class="const-slot" id="fm-const-slot"></div>
        <div class="roofs-slot" id="fm-roofs-slot"></div>
        <div class="treat-slot" id="fm-treat-slot">
          <div class="t-frame" id="fm-t-frame">
            <div class="t-glass">
              <div class="t-orb"></div>
              <div class="t-word" id="fm-t-word"></div>
            </div>
            <div class="t-curtain l"></div>
            <div class="t-curtain r"></div>
            <div class="t-shutter l"></div>
            <div class="t-shutter r"></div>
            <div class="t-bar"></div>
          </div>
          <div class="t-sill"></div>
        </div>
      </div>
      <div class="ground">
        <div class="actions" id="fm-actions"></div>
        <div class="hard-box" id="fm-hard-box">
          <p class="hard-title" id="fm-hard-title"></p>
          <div class="hard-row">
            <div class="hard-code" id="fm-hard-code"></div>
            <input type="text" class="hard-input" id="fm-hard-input" placeholder="Type exact code (no paste)…" autocomplete="off" />
            <button type="button" class="btn-primary" id="fm-hard-submit" disabled>Wait…</button>
            <button type="button" class="btn-text" id="fm-hard-cancel">Cancel</button>
          </div>
        </div>
        <p class="foot-note" id="fm-footnote"></p>
      </div>
    `;

    const artBg = shadow.getElementById('fm-art-bg');
    artBg.style.backgroundImage = `url("${imgUrl}")`;
    if (showArtByDefault) artBg.classList.add('visible');

    const artBtn = shadow.getElementById('fm-art-btn');
    artBtn.textContent = showArtByDefault ? 'Show sky' : 'Calm art';
    artBtn.addEventListener('click', () => {
      const showingArt = artBg.classList.toggle('visible');
      artBtn.textContent = showingArt ? 'Show sky' : 'Calm art';
    });

    const eyebrowEl = shadow.getElementById('fm-eyebrow');
    const headEl = shadow.getElementById('fm-headline');
    const subEl = shadow.getElementById('fm-subline');
    const hintEl = shadow.getElementById('fm-hint');
    const constSlot = shadow.getElementById('fm-const-slot');
    const roofsSlot = shadow.getElementById('fm-roofs-slot');
    const treatSlot = shadow.getElementById('fm-treat-slot');
    const treatWord = shadow.getElementById('fm-t-word');
    const actionsEl = shadow.getElementById('fm-actions');
    const footEl = shadow.getElementById('fm-footnote');

    eyebrowEl.textContent = policy.reason || cleanHost(location.hostname);
    headEl.textContent = headlineForTarget(policy);
    subEl.textContent = endClock
      ? `It opens again by itself at ${endClock}. ${starsSummary(tonight?.stars || 0)}`
      : starsSummary(tonight?.stars || 0);
    hintEl.textContent = hintForTarget(policy);

    constSlot.appendChild(buildConstellationSvg(tonight, false));
    roofsSlot.appendChild(buildRooftopsSvg());
    treatSlot.dataset.kind = answerKind === 'breath' ? 'soft' : answerKind;

    // Back / Focus Search primary action
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'btn-primary';
    backBtn.textContent = !isFull && isYtHome ? '↑ Search YouTube above' : '← Back to what I was doing';
    backBtn.addEventListener('click', () => {
      if (!isFull && isYtHome) {
        const ytInput = document.querySelector('input#search, input[name="search_query"]');
        if (ytInput) {
          ytInput.focus();
          return;
        }
      }
      if (history.length > 1) history.back();
      else location.href = 'about:blank';
    });
    actionsEl.appendChild(backBtn);

    const doPutBackOpen = () => {
      headEl.textContent = 'Holding your star.';
      subEl.textContent = 'It waits right where it is. Set this window aside again whenever you like — earned stars never go out.';
      constSlot.replaceChildren(buildConstellationSvg(tonight, true));
      chrome.runtime.sendMessage({ type: 'PUT_BACK_HOST', host: cleanHost(location.hostname) }, () => {
        window.setTimeout(
          () => {
            host.dataset.breathing = '0';
            evaluateAndApply();
          },
          reducedMotion() ? 350 : 1100
        );
      });
    };

    if (answerKind === 'soft') {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn-text';
      openBtn.textContent = 'Open it for tonight';
      openBtn.addEventListener('click', doPutBackOpen);
      actionsEl.appendChild(openBtn);
      footEl.textContent = endClock
        ? `If you open it, it stays open until ${endClock} and the next star waits. The stars you have stay out either way.`
        : 'If you open it, the next star waits while the stars you already earned stay out.';
    } else if (answerKind === 'breath') {
      const breathTrigger = document.createElement('button');
      breathTrigger.type = 'button';
      breathTrigger.className = 'btn-text';
      breathTrigger.textContent = 'Open it anyway';
      actionsEl.appendChild(breathTrigger);
      footEl.textContent = 'One slow 8-second breath first, then the choice is yours.';

      breathTrigger.addEventListener('click', () => {
        host.dataset.breathing = '1';
        treatSlot.dataset.kind = 'breath';
        let ms = 0;
        breathTrigger.disabled = true;
        const tickBreath = () => {
          const left = Math.ceil((8000 - ms) / 1000);
          if (ms >= 8000) {
            if (breathInterval) clearInterval(breathInterval);
            breathInterval = null;
            treatWord.textContent = '';
            breathTrigger.disabled = false;
            breathTrigger.className = 'btn-cream';
            breathTrigger.textContent = 'Open it for tonight';
            breathTrigger.onclick = doPutBackOpen;
            return;
          }
          treatWord.textContent = ms < 4000 ? 'Breathe in' : 'and out';
          breathTrigger.textContent = `One slow breath first · ${left}s`;
          ms += 250;
        };
        tickBreath();
        if (breathInterval) clearInterval(breathInterval);
        breathInterval = setInterval(tickBreath, 250);
      });
    } else {
      // Shutters (Strict Mode): Quick 5m step-outs + 15m Hard-Task safety valve
      if (emergencyAllowed) {
        const stepBtn = document.createElement('button');
        stepBtn.type = 'button';
        stepBtn.className = 'btn-cream';
        stepBtn.textContent = `Step out ${emergencyDur} min (${emergencyRem} left)`;
        stepBtn.addEventListener('click', () => {
          chrome.runtime.sendMessage({ type: 'START_EMERGENCY_BREAK' }, (res) => {
            if (res?.ok) evaluateAndApply();
          });
        });
        actionsEl.appendChild(stepBtn);
        footEl.textContent = 'Stars wait while you step out; none are lost.';
      } else if (hardPauseAllowed) {
        const hardBtn = document.createElement('button');
        hardBtn.type = 'button';
        hardBtn.className = 'btn-line';
        hardBtn.textContent = `Step out ${hardPauseDur} min (Hard Task)`;
        actionsEl.appendChild(hardBtn);
        footEl.textContent = `Quick step-outs used today. Need ${hardPauseDur} minutes urgently? Complete the typing task.`;

        let hardTimer = null;
        let targetCode = '';
        let secsLeft = 0;
        const hardBox = shadow.getElementById('fm-hard-box');
        const hardTitle = shadow.getElementById('fm-hard-title');
        const codeEl = shadow.getElementById('fm-hard-code');
        const inputEl = shadow.getElementById('fm-hard-input');
        const submitEl = shadow.getElementById('fm-hard-submit');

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
            submitEl.textContent = `Step out ${hardPauseDur}m`;
          }
        };

        hardBtn.addEventListener('click', () => {
          chrome.runtime.sendMessage({ type: 'REQUEST_HARD_PAUSE_CHALLENGE' }, (res) => {
            if (!res?.ok) return;
            host.dataset.hardTaskOpen = '1';
            targetCode = res.code;
            secsLeft = res.cooldownSec || 25;
            hardTitle.textContent = `Step out for ${hardPauseDur} minutes · Shutters close again automatically`;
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
            } else {
              footEl.textContent = res?.error || 'Could not start step-out. Try again.';
            }
          });
        });
      } else {
        footEl.textContent = endClock ? `The shutters stay closed until ${endClock}.` : 'The shutters stay closed until your hours end.';
      }
    }

    // Auto-clear when focus window finishes
    if (countdownInterval) clearInterval(countdownInterval);
    if (endsAt) {
      countdownInterval = setInterval(() => {
        if (endsAt - Date.now() <= 0) {
          host.dataset.hardTaskOpen = '0';
          host.dataset.breathing = '0';
          evaluateAndApply();
        }
      }, 1000);
    }

    // Full-site shutter-closing fold entrance animation (once per navigation, skipped on reduced motion)
    if (isFull && !reducedMotion() && entrancePlayedForUrl !== location.href) {
      entrancePlayedForUrl = location.href;
      const veil = document.createElement('div');
      veil.className = 'enter-veil';
      veil.setAttribute('aria-hidden', 'true');
      const ghost = document.createElement('div');
      ghost.className = 'enter-ghost';
      const shL = document.createElement('div');
      shL.className = 'enter-shutter l';
      const shR = document.createElement('div');
      shR.className = 'enter-shutter r';
      veil.append(ghost, shL, shR);
      shadow.appendChild(veil);

      let alive = true;
      const done = () => {
        if (!alive) return;
        alive = false;
        veil.remove();
      };
      veil.addEventListener('pointerdown', done, { once: true });
      window.addEventListener('keydown', done, { once: true });

      try {
        ghost.animate([{ filter: 'brightness(0.95)' }, { filter: 'brightness(0.4)' }], { duration: 480, fill: 'forwards' });
        setTimeout(() => {
          if (!alive) return;
          [shL, shR].forEach((s) =>
            s.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
              duration: 460,
              easing: 'cubic-bezier(0.34, 1.25, 0.64, 1)',
              fill: 'forwards'
            })
          );
        }, 180);
        setTimeout(() => {
          if (!alive) return;
          const frame = shadow.getElementById('fm-t-frame');
          const r = frame?.getBoundingClientRect();
          const anim =
            r && r.width > 0
              ? veil.animate(
                  [
                    { transform: 'none', borderRadius: '0px', opacity: 1 },
                    {
                      transform: `translate(${r.left}px, ${r.top}px) scale(${r.width / Math.max(1, window.innerWidth)}, ${r.height / Math.max(1, window.innerHeight)})`,
                      borderRadius: '44px',
                      opacity: 0
                    }
                  ],
                  { duration: 640, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' }
                )
              : veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, fill: 'forwards' });
          anim.finished.then(done, done);
        }, 720);
      } catch {
        done();
      }
    }
  }

  /* ---------- 8-second Mindful Intention Breath overlay ---------- */

  function mountMindfulPauseOverlay(policy, tonight) {
    let host = document.getElementById(OVERLAY_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = OVERLAY_ID;
      const targetParent = document.documentElement || document.body;
      if (!targetParent) return;
      targetParent.appendChild(host);
    }

    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const totalSec = Math.max(3, Math.min(30, Number(policy.pauseSec) || 8));

    shadow.innerHTML = `
      <style>
        :host {
          all: initial;
          position: fixed;
          inset: 0;
          z-index: 2147483640;
          display: block;
          font-family: "Inter Variable", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: #fbebd0;
          background: linear-gradient(180deg, #33241c 0%, #53382d 55%, #8f573a 100%);
          overflow: hidden;
        }
        *, *::before, *::after { box-sizing: border-box; }
        .center {
          position: absolute;
          inset: 0 0 150px 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 18px;
          text-align: center;
          padding: 24px;
        }
        .window {
          width: 170px;
          height: 206px;
          border-radius: 85px 85px 10px 10px;
          background: #b87a58;
          padding: 10px;
          box-shadow: 0 24px 48px -20px rgba(0,0,0,0.65);
        }
        .glass {
          width: 100%;
          height: 100%;
          border-radius: 75px 75px 4px 4px;
          background: #4d372b;
          display: grid;
          place-items: center;
          position: relative;
        }
        .orb {
          width: 96px;
          height: 96px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(255, 200, 110, 0.9), rgba(255, 184, 77, 0.16) 65%, transparent 74%);
          animation: fmBreath 8s ease-in-out infinite;
        }
        @keyframes fmBreath {
          0%, 100% { transform: scale(0.55); }
          50% { transform: scale(1.08); }
        }
        .word {
          position: absolute;
          font-family: "Fraunces Variable", Fraunces, Georgia, serif;
          font-size: 17px;
          color: #fff9ef;
        }
        h2 {
          margin: 0;
          font-family: "Fraunces Variable", Fraunces, Georgia, serif;
          font-size: 32px;
          font-weight: 500;
        }
        p {
          margin: 0;
          font-size: 15px;
          color: #ecd6b4;
          max-width: 44ch;
        }
        .ground {
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          height: 150px;
          background: linear-gradient(180deg, #3a2a20 0%, #241a14 100%);
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 14px;
          padding: 0 24px;
        }
        button {
          font-family: inherit;
          cursor: pointer;
          border: none;
          min-height: 44px;
          padding: 0 18px;
          border-radius: 13px;
          font-size: 14px;
          font-weight: 600;
        }
        .btn-primary { background: #f2a93b; color: #241a14; }
        .btn-cream { background: #fbebd0; color: #241a14; }
        .btn-cream:disabled { opacity: 0.45; cursor: not-allowed; }
      </style>
      <div class="center">
        <div class="window">
          <div class="glass">
            <div class="orb"></div>
            <div class="word" id="fm-b-word">Breathe in</div>
          </div>
        </div>
        <h2 id="fm-b-head"></h2>
        <p id="fm-b-sub"></p>
      </div>
      <div class="ground">
        <button type="button" class="btn-primary" id="fm-b-leave">← Back to what I was doing</button>
        <button type="button" class="btn-cream" id="fm-b-cont" disabled></button>
      </div>
    `;

    const name = siteName(location.hostname);
    shadow.getElementById('fm-b-head').textContent = `One slow breath before ${name}.`;
    shadow.getElementById('fm-b-sub').textContent = starsSummary(tonight?.stars || 0);

    const wordEl = shadow.getElementById('fm-b-word');
    const contBtn = shadow.getElementById('fm-b-cont');
    let left = totalSec;
    contBtn.textContent = `One slow breath · ${left}s`;

    clearTimers();
    countdownInterval = setInterval(() => {
      left = Math.max(0, left - 1);
      wordEl.textContent = left > totalSec / 2 ? 'Breathe in' : left > 0 ? 'and out' : 'Ready';
      if (left > 0) {
        contBtn.textContent = `One slow breath · ${left}s`;
      } else {
        contBtn.disabled = false;
        contBtn.textContent = `Open ${name} (10 min)`;
        clearTimers();
      }
    }, 1000);

    shadow.getElementById('fm-b-leave').addEventListener('click', () => {
      if (history.length > 1) history.back();
      else location.href = 'about:blank';
    });

    contBtn.addEventListener('click', () => {
      if (left > 0) return;
      pausedPassUntilByHost[location.hostname] = Date.now() + 10 * 60 * 1000;
      clearClasses();
      removeOverlay();
    });
  }

  function applyPolicy(policy, calmPicture, tonight, settings) {
    clearClasses();

    if (breakEndTimeout) {
      clearTimeout(breakEndTimeout);
      breakEndTimeout = null;
    }

    if (!policy || policy.action === 'none') {
      removeOverlay();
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
      if (document.getElementById(OVERLAY_ID)?.dataset?.mode === 'pause') {
        root.classList.add('fm-lock-full');
        pauseAllMedia();
        return;
      }
      root.classList.add('fm-lock-full');
      pauseAllMedia();
      mountMindfulPauseOverlay(policy, tonight);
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
      if (policy.target === 'youtube-home') root.classList.add('fm-hide-yt-home');
      else if (policy.target === 'instagram-feed') root.classList.add('fm-hide-ig-feed');
      else if (policy.target === 'linkedin-feed') root.classList.add('fm-hide-li-feed');
      else if (policy.target === 'x-feed') root.classList.add('fm-hide-x-feed');
      pauseAllMedia();
      mountOverlay(policy, calmPicture, tonight, settings);
      return;
    }

    if (policy.action === 'block-full') {
      root.classList.add('fm-lock-full');
      pauseAllMedia();
      mountOverlay(policy, calmPicture, tonight, settings);
    }
  }

  let lastReevalAt = Date.now();

  function evaluateAndApply() {
    if (!chrome?.runtime?.id) return;
    lastReevalAt = Date.now();
    try {
      chrome.runtime.sendMessage({ type: 'EVALUATE_URL', url: location.href }, (res) => {
        if (chrome.runtime.lastError || !res?.ok) return;
        applyPolicy(res.policy, res.calmPicture, res.tonight, res.settings);
      });
    } catch {
      // Extension context invalidated during reload
    }
  }

  function scheduleEvaluation() {
    if (checkTimeout) clearTimeout(checkTimeout);
    checkTimeout = setTimeout(evaluateAndApply, 80);
  }

  window.addEventListener('yt-navigate-finish', scheduleEvaluation, true);
  window.addEventListener('popstate', scheduleEvaluation, true);
  window.addEventListener('focus', scheduleEvaluation, true);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) scheduleEvaluation();
  });

  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      evaluateAndApply();
      return;
    }
    if (!document.hidden && Date.now() - lastReevalAt >= 15000) {
      evaluateAndApply();
    }
  }, 600);

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((_changes, area) => {
      if (area && area !== 'local') return;
      scheduleEvaluation();
    });
  }

  evaluateAndApply();
})();
