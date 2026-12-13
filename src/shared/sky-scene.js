import {
  CH,
  CW,
  HALF,
  RH,
  ROOFTOP_PLAN,
  RW,
  clock,
  constellationPoints,
  duration,
  glowFor,
  settle,
  siteName,
  skyVars,
  sparklePath,
  starsWord,
  waveLit
} from './sky-core.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  return node;
}

export function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '' && text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/* ---------- single animation frame clock, spring physics & parallax ---------- */

const subscribers = new Set();
let rafId = 0;
let lastFrameMs = 0;

function frameLoop(nowMs) {
  const dt = lastFrameMs ? Math.min(0.05, (nowMs - lastFrameMs) / 1000) : 1 / 60;
  lastFrameMs = nowMs;
  subscribers.forEach((cb) => cb(nowMs / 1000, dt));
  rafId = subscribers.size ? requestAnimationFrame(frameLoop) : 0;
  if (!rafId) lastFrameMs = 0;
}

export function onFrame(cb) {
  subscribers.add(cb);
  if (!rafId) rafId = requestAnimationFrame(frameLoop);
  return () => {
    subscribers.delete(cb);
  };
}

export const reducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function spring(x, v, target, dt, stiffness = 90, damping = 18) {
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / steps;
  let cx = x;
  let cv = v;
  for (let i = 0; i < steps; i++) {
    cv += (stiffness * (target - cx) - damping * cv) * h;
    cx += cv * h;
  }
  return [cx, cv];
}

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
let pointerBound = false;

export function bindPointer() {
  if (pointerBound || typeof window === 'undefined') return;
  pointerBound = true;
  window.addEventListener('pointermove', (e) => {
    pointer.tx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    pointer.ty = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
  });
  let vx = 0;
  let vy = 0;
  onFrame((_, dt) => {
    [pointer.x, vx] = spring(pointer.x, vx, reducedMotion() ? 0 : pointer.tx, dt, 30, 11);
    [pointer.y, vy] = spring(pointer.y, vy, reducedMotion() ? 0 : pointer.ty, dt, 30, 11);
  });
}

export const skyNow = { depth: 0 };
let skyPaintedOnce = false;

export function applySkyVars(depth, live = false) {
  const p = clamp(Number(depth) || 0, 0, 1);
  skyNow.depth = live ? p : settle(p);
  const root = document.documentElement;
  const first = !skyPaintedOnce;
  skyPaintedOnce = true;
  root.classList.toggle('sky-live', Boolean(live || first));
  for (const [k, v] of Object.entries(skyVars(p, live))) {
    root.style.setProperty(k, v);
  }
  if (first && !live) {
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('sky-live')));
  }
}

/* ---------- canvas light layers: far starfield, chimney smoke, birds, bloom & flares ---------- */

const flares = [];

export function flare(x, y, size = 1) {
  if (reducedMotion()) return;
  const sparks = Array.from({ length: 14 }, () => ({
    a: -Math.PI / 2 + (Math.random() - 0.5) * 2.6,
    v: 30 + Math.random() * 70,
    r: 0.6 + Math.random() * 1.4
  }));
  flares.push({ x, y, t0: performance.now() / 1000, size, sparks });
}

export function flareAt(targetEl, size = 1) {
  if (!targetEl) return;
  const layer = targetEl.closest('.layer');
  if (layer && Number(getComputedStyle(layer).opacity) < 0.3) return;
  const r = targetEl.getBoundingClientRect();
  if (!r.width && !r.height) return;
  flare(r.left + r.width / 2, r.top + r.height / 2, size);
}

function sizeCanvas(c) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = c.clientWidth || 1;
  const h = c.clientHeight || 1;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  return { dpr, w, h };
}

const STAR_FIELD = (() => {
  let s = 4242;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  return Array.from({ length: 165 }, () => ({
    x: r(),
    y: r() * 0.7,
    z: [0.25, 0.5, 1][Math.floor(r() * 3)],
    r: 0.4 + r() * 1.1,
    ph: r() * Math.PI * 2,
    sp: 0.4 + r() * 1.2
  }));
})();

export function createStarDefsSvg() {
  const svg = svgEl('svg', { width: '0', height: '0', 'aria-hidden': 'true', focusable: 'false' });
  svg.style.position = 'absolute';
  const defs = svgEl('defs');

  const starHalo = svgEl('radialGradient', { id: 'starHalo', cx: '0.5', cy: '0.5', r: '0.5' });
  const sh0 = svgEl('stop', { offset: '0' });
  sh0.style.stopColor = 'var(--star-glow)';
  sh0.style.stopOpacity = '0.75';
  const sh1 = svgEl('stop', { offset: '0.25' });
  sh1.style.stopColor = 'var(--star-glow)';
  sh1.style.stopOpacity = '0.28';
  const sh2 = svgEl('stop', { offset: '1' });
  sh2.style.stopColor = 'var(--star-glow)';
  sh2.style.stopOpacity = '0';
  starHalo.append(sh0, sh1, sh2);

  const screenGlow = svgEl('radialGradient', { id: 'screenGlow', cx: '0.5', cy: '0.5', r: '0.5' });
  screenGlow.append(
    svgEl('stop', { offset: '0', 'stop-color': '#FFF4DE', 'stop-opacity': '0.9' }),
    svgEl('stop', { offset: '1', 'stop-color': '#FFF4DE', 'stop-opacity': '0' })
  );

  const mkLin = (id, c0, c1, diag = false) => {
    const g = svgEl('linearGradient', diag ? { id, x1: '0', x2: '1', y1: '0', y2: '1' } : { id, x1: '0', x2: '1' });
    g.append(svgEl('stop', { offset: '0', 'stop-color': c0 }), svgEl('stop', { offset: '1', 'stop-color': c1 }));
    return g;
  };

  defs.append(
    starHalo,
    screenGlow,
    mkLin('roofA', '#E3A487', '#A8644A'),
    mkLin('roofB', '#F0D9B6', '#C9A47A'),
    mkLin('roofC', '#EBC9A2', '#B88C63'),
    mkLin('tile', '#C77656', '#8E4A33', true)
  );
  svg.appendChild(defs);
  return svg;
}

export function mountSkyBackdrop(container, { cloudy = false } = {}) {
  bindPointer();
  const defs = createStarDefsSvg();
  const skyDiv = el('div', cloudy ? 'sky is-cloudy' : 'sky');
  skyDiv.setAttribute('aria-hidden', 'true');
  const sunDiv = el('div', 'sun');
  sunDiv.setAttribute('aria-hidden', 'true');
  const backCanvas = el('canvas', 'light-back');
  backCanvas.setAttribute('aria-hidden', 'true');
  const frontCanvas = el('canvas', 'light-front');
  frontCanvas.setAttribute('aria-hidden', 'true');

  container.prepend(defs, skyDiv, sunDiv, backCanvas, frontCanvas);

  const backCtx = backCanvas.getContext('2d');
  const frontCtx = frontCanvas.getContext('2d');
  let depthB = skyNow.depth;
  let dvB = 0;
  let depthF = skyNow.depth;
  let dvF = 0;
  const puffs = [];
  let nextPuff = 0;
  let flock = null;
  let nextFlock = performance.now() / 1000 + 4;
  let chimneys = [];
  let measured = 0;

  const offBack = onFrame((time, dt) => {
    if (!backCtx) return;
    const { dpr, w, h } = sizeCanvas(backCanvas);
    const calm = reducedMotion();
    [depthB, dvB] = spring(depthB, dvB, skyNow.depth, dt, 3, 3.4);
    backCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    backCtx.clearRect(0, 0, w, h);

    const vis = clamp((depthB - 0.45) * 2.2);
    if (vis > 0.01) {
      for (const s of STAR_FIELD) {
        const tw = calm ? 0.8 : 0.55 + 0.45 * Math.sin(time * s.sp + s.ph);
        const x = s.x * w + pointer.x * s.z * -10;
        const y = s.y * h + pointer.y * s.z * -6;
        backCtx.globalAlpha = vis * tw * (0.35 + s.z * 0.6);
        backCtx.fillStyle = '#FFF4DE';
        backCtx.beginPath();
        backCtx.arc(x, y, s.r * (0.6 + s.z * 0.5), 0, Math.PI * 2);
        backCtx.fill();
      }
    }
    if (calm) return;

    if (time - measured > 0.5) {
      measured = time;
      chimneys = [...container.querySelectorAll('[data-smoke]')]
        .filter((node) => {
          const r = node.getBoundingClientRect();
          return r.width > 0 && r.top > 0 && r.left > -20 && r.right < w + 20;
        })
        .slice(0, 7);
    }

    const where = new Map();
    const at = (node) => {
      let v = where.get(node);
      if (!v) {
        const r = node.getBoundingClientRect();
        const layer = node.closest('.layer');
        const a = layer ? (getComputedStyle(layer).visibility === 'hidden' ? 0 : Number(getComputedStyle(layer).opacity)) : 1;
        v = { x: r.left + r.width / 2, y: r.top + 2, a: r.width > 0 ? a : 0 };
        where.set(node, v);
      }
      return v;
    };

    if (time > nextPuff && chimneys.length) {
      nextPuff = time + 0.34;
      const target = chimneys[Math.floor(Math.random() * chimneys.length)];
      puffs.push({ el: target, t0: time, life: 5 + Math.random() * 3, drift: 6 + Math.random() * 10 });
    }

    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      const t = (time - p.t0) / p.life;
      if (t >= 1) {
        puffs.splice(i, 1);
        continue;
      }
      const base = at(p.el);
      const x = base.x + p.drift * t * 4 + Math.sin(time * 0.8 + p.t0) * 4 * t;
      const y = base.y - t * 60;
      const rad = 5 + t * 20;
      const a = base.a * (1 - t) * Math.min(1, t * 6) * (0.14 + depthB * 0.08);
      if (a < 0.004) continue;
      const g = backCtx.createRadialGradient(x, y, 0, x, y, rad);
      const tone = depthB > 0.5 ? '232, 214, 190' : '250, 240, 226';
      g.addColorStop(0, `rgba(${tone}, ${a})`);
      g.addColorStop(1, `rgba(${tone}, 0)`);
      backCtx.globalAlpha = 1;
      backCtx.fillStyle = g;
      backCtx.beginPath();
      backCtx.arc(x, y, rad, 0, Math.PI * 2);
      backCtx.fill();
    }

    if (!flock && depthB < 0.4 && time > nextFlock) {
      flock = {
        t0: time,
        y: h * (0.12 + Math.random() * 0.22),
        speed: 55 + Math.random() * 25,
        birds: Array.from({ length: 3 + Math.floor(Math.random() * 3) }, (_, i) => ({
          dx: -i * 26 - Math.random() * 10,
          dy: (i % 2 ? 1 : -1) * i * 7,
          ph: Math.random() * 6
        }))
      };
    }
    if (flock) {
      const x0 = -60 + (time - flock.t0) * flock.speed;
      backCtx.strokeStyle = 'rgba(74, 55, 43, 0.55)';
      backCtx.lineWidth = 1.4;
      backCtx.lineCap = 'round';
      backCtx.globalAlpha = clamp((0.45 - depthB) * 4);
      for (const b of flock.birds) {
        const x = x0 + b.dx;
        const y = flock.y + b.dy + Math.sin((time - flock.t0) * 0.9 + b.ph) * 6;
        const flap = Math.sin(time * 7 + b.ph) * 4;
        backCtx.beginPath();
        backCtx.moveTo(x - 7, y - flap);
        backCtx.quadraticCurveTo(x - 3, y - 2, x, y);
        backCtx.quadraticCurveTo(x + 3, y - 2, x + 7, y - flap);
        backCtx.stroke();
      }
      if (x0 > w + 160) {
        flock = null;
        nextFlock = time + 14 + Math.random() * 14;
      }
    }
  });

  const offFront = onFrame((_, dt) => {
    if (!frontCtx) return;
    const { dpr, w, h } = sizeCanvas(frontCanvas);
    [depthF, dvF] = spring(depthF, dvF, skyNow.depth, dt, 3, 3.4);
    frontCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    frontCtx.clearRect(0, 0, w, h);
    frontCtx.globalCompositeOperation = 'lighter';
    const gain = 0.3 + depthF * 0.7;

    const layerAlpha = new Map();
    for (const node of container.querySelectorAll('[data-glow]')) {
      const layer = node.closest('.layer');
      let la = 1;
      if (layer) {
        if (!layerAlpha.has(layer)) {
          const st = getComputedStyle(layer);
          layerAlpha.set(layer, st.visibility === 'hidden' ? 0 : Number(st.opacity));
        }
        la = layerAlpha.get(layer);
      }
      const k = Number(node.dataset.glow) * la * gain;
      if (k < 0.02) continue;
      const r = node.getBoundingClientRect();
      if (r.bottom < 0 || r.top > h || r.right < 0 || r.left > w) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const rad = Math.max(8, Math.max(r.width, r.height) * Number(node.dataset.glowSize || 6));
      const g = frontCtx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      g.addColorStop(0, `rgba(255, 206, 140, ${0.42 * k})`);
      g.addColorStop(0.35, `rgba(255, 184, 100, ${0.14 * k})`);
      g.addColorStop(1, 'rgba(255, 170, 90, 0)');
      frontCtx.fillStyle = g;
      frontCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }

    const now = performance.now() / 1000;
    for (let i = flares.length - 1; i >= 0; i--) {
      const f = flares[i];
      const t = (now - f.t0) / 1.8;
      if (t >= 1) {
        flares.splice(i, 1);
        continue;
      }
      const ease = 1 - (1 - t) ** 3;
      const a = (1 - t) ** 1.6;
      const R = 26 + 120 * ease * f.size;
      const g = frontCtx.createRadialGradient(f.x, f.y, 0, f.x, f.y, R);
      g.addColorStop(0, `rgba(255, 240, 210, ${0.85 * a})`);
      g.addColorStop(0.25, `rgba(255, 200, 120, ${0.35 * a})`);
      g.addColorStop(1, 'rgba(255, 180, 90, 0)');
      frontCtx.fillStyle = g;
      frontCtx.fillRect(f.x - R, f.y - R, R * 2, R * 2);

      const L = (60 + 190 * ease) * f.size;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const lg = frontCtx.createLinearGradient(f.x - dx * L, f.y - dy * L, f.x + dx * L, f.y + dy * L);
        lg.addColorStop(0, 'rgba(255, 220, 170, 0)');
        lg.addColorStop(0.5, `rgba(255, 236, 200, ${0.7 * a})`);
        lg.addColorStop(1, 'rgba(255, 220, 170, 0)');
        frontCtx.strokeStyle = lg;
        frontCtx.lineWidth = 1.6;
        frontCtx.beginPath();
        frontCtx.moveTo(f.x - dx * L, f.y - dy * L);
        frontCtx.lineTo(f.x + dx * L, f.y + dy * L);
        frontCtx.stroke();
      }

      frontCtx.strokeStyle = `rgba(255, 214, 160, ${0.4 * a})`;
      frontCtx.lineWidth = 1.2;
      frontCtx.beginPath();
      frontCtx.arc(f.x, f.y, 10 + 70 * ease * f.size, 0, Math.PI * 2);
      frontCtx.stroke();

      frontCtx.fillStyle = `rgba(255, 232, 190, ${a})`;
      for (const s of f.sparks) {
        const d = s.v * ease * f.size;
        frontCtx.beginPath();
        frontCtx.arc(f.x + Math.cos(s.a) * d, f.y + Math.sin(s.a) * d - 18 * t, s.r * (1 - t * 0.6), 0, Math.PI * 2);
        frontCtx.fill();
      }
    }
    frontCtx.globalCompositeOperation = 'source-over';
  });

  return {
    setCloudy(isCloudy) {
      skyDiv.classList.toggle('is-cloudy', Boolean(isCloudy));
    },
    destroy() {
      offBack();
      offFront();
    }
  };
}

/* ---------- spring camera rig ---------- */

const REST_POSE = { x: 0, y: 0, s: 1, o: 1 };
const INTERACTIVE_SEL = 'button, a, input, select, textarea, label, [role="slider"], [role="switch"], .win, [data-own-gesture]';

export class Rig {
  constructor(specs, count, initial = 0) {
    this.specs = specs;
    this.count = count;
    this.settled = initial;
    this.to = initial;
    this.els = [];
    this.stage = null;
    this.w = 1;
    this.h = 1;
    this.cur = specs.map((_, i) => this.pose(i, initial));
    this.from = this.cur.map((p) => ({ ...p }));
    this.f = 1;
    this.v = 0;
    this.goal = 1;
    this.scrubbing = false;
    this.scrubDir = 0;
    this.blocked = false;
    this.lastInput = 0;
    this.canGo = () => true;
    this.onIndex = () => undefined;
  }

  pose(layer, place) {
    return { ...REST_POSE, ...(this.specs[layer]?.poses[place] ?? {}) };
  }

  go(i) {
    const target = clamp(Math.round(i), 0, this.count - 1);
    if (!this.scrubbing && target === this.to && this.goal === 1) return;
    this.from = this.cur.map((p) => ({ ...p }));
    this.to = target;
    this.f = 0;
    this.v = 0;
    this.goal = 1;
    this.scrubbing = false;
    this.commit();
  }

  scrub(delta) {
    if (!delta) return;
    if (!this.scrubbing) {
      const dir = Math.sign(delta);
      const next = this.settled + dir;
      if (next < 0 || next >= this.count) return;
      this.from = this.cur.map((p) => ({ ...p }));
      this.to = next;
      this.f = 0;
      this.v = 0;
      this.goal = 0;
      this.scrubbing = true;
      this.scrubDir = dir;
      this.blocked = !this.canGo(this.settled, next);
    }
    this.goal = clamp(this.goal + (delta * this.scrubDir) / 560, 0, this.blocked ? 0.1 : 1);
    this.lastInput = performance.now();
    if (this.goal >= 1) {
      this.scrubbing = false;
      this.commit();
    }
  }

  release() {
    if (!this.scrubbing) return;
    this.scrubbing = false;
    if (this.goal > 0.32 && !this.blocked) {
      this.goal = 1;
      this.commit();
    } else {
      this.goal = 0;
    }
  }

  commit() {
    if (this.settled === this.to) return;
    this.settled = this.to;
    this.onIndex(this.settled);
  }

  tick(dt) {
    const reduce = reducedMotion();
    if (this.scrubbing && performance.now() - this.lastInput > 170) this.release();
    if (reduce) {
      this.f = this.goal;
      this.v = 0;
    } else if (this.scrubbing) {
      [this.f, this.v] = spring(this.f, this.v, this.goal, dt, 260, 32);
    } else {
      [this.f, this.v] = spring(this.f, this.v, this.goal, dt, 70, 15.5);
    }
    for (let i = 0; i < this.specs.length; i++) {
      const a = this.from[i] ?? this.pose(i, this.to);
      const b = this.pose(i, this.to);
      const t = this.f;
      this.cur[i] = {
        x: lerp(a.x, b.x, t),
        y: lerp(a.y, b.y, t),
        s: lerp(a.s, b.s, t),
        o: clamp(lerp(a.o, b.o, t))
      };
    }
    this.paint(reduce);
  }

  paint(reduce = reducedMotion()) {
    for (let i = 0; i < this.els.length; i++) {
      const node = this.els[i];
      const p = this.cur[i];
      if (!node || !p) continue;
      const d = reduce ? 0 : (this.specs[i]?.depth ?? 0);
      const px = pointer.x * d * 26;
      const py = pointer.y * d * 14;
      node.style.transform = `translate3d(${(p.x * this.w + px).toFixed(2)}px, ${(p.y * this.h + py).toFixed(2)}px, 0) scale(${p.s.toFixed(4)})`;
      node.style.opacity = p.o.toFixed(3);
      node.style.visibility = p.o < 0.02 ? 'hidden' : 'visible';
      node.style.pointerEvents = p.o > 0.6 ? 'auto' : 'none';
    }
  }
}

export function bindRig(rig, stageEl, layerEls, { canGo, onIndex, isEnabled = () => true } = {}) {
  bindPointer();
  rig.stage = stageEl;
  rig.els = layerEls;
  if (canGo) rig.canGo = canGo;
  if (onIndex) rig.onIndex = onIndex;

  const measure = () => {
    rig.w = stageEl.clientWidth || 1;
    rig.h = stageEl.clientHeight || 1;
  };
  measure();
  rig.paint();

  const ro = new ResizeObserver(measure);
  ro.observe(stageEl);
  const off = onFrame((_, dt) => rig.tick(dt));

  const onWheel = (e) => {
    if (!isEnabled()) return;
    if (e.target?.closest?.('.ground, .devpanel, [data-own-gesture]')) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    rig.scrub(e.deltaY * unit);
  };
  let dragY = null;
  const onDown = (e) => {
    if (!isEnabled() || e.button !== 0) return;
    if (!stageEl.contains(e.target) || e.target?.closest?.(INTERACTIVE_SEL)) return;
    dragY = e.clientY;
  };
  const onMove = (e) => {
    if (dragY === null) return;
    rig.scrub((dragY - e.clientY) * 1.8);
    dragY = e.clientY;
  };
  const onUp = () => {
    if (dragY !== null) rig.release();
    dragY = null;
  };

  window.addEventListener('wheel', onWheel, { passive: true });
  window.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  return () => {
    off();
    ro.disconnect();
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
  };
}

/* ---------- shared icons, switches & constellation / rooftop / window builders ---------- */

let uidSeq = 1;

export function createMarkSvg(size = 30) {
  const id = `mg${uidSeq++}`;
  const svg = svgEl('svg', { width: size, height: size, viewBox: '0 0 64 64', 'aria-hidden': 'true', focusable: 'false' });
  const defs = svgEl('defs');
  const g = svgEl('radialGradient', { id, cx: '0.5', cy: '0.5', r: '0.5' });
  g.append(
    svgEl('stop', { offset: '0', 'stop-color': '#FFC86E', 'stop-opacity': '0.8' }),
    svgEl('stop', { offset: '1', 'stop-color': '#FFC86E', 'stop-opacity': '0' })
  );
  defs.appendChild(g);
  svg.append(
    defs,
    svgEl('rect', { width: '64', height: '64', rx: '16', fill: '#241A14' }),
    svgEl('circle', { cx: '32', cy: '32', r: '24', fill: `url(#${id})` }),
    svgEl('path', { d: 'M32 12 Q34.5 29.5 52 32 Q34.5 34.5 32 52 Q29.5 34.5 12 32 Q29.5 29.5 32 12 Z', fill: '#FFF3DA' })
  );
  return svg;
}

const LIVE_STAR_PATH = 'M32 7 Q36 28 57 32 Q36 36 32 57 Q28 36 7 32 Q28 28 32 7Z';

export function createLiveIconSvg({ size = 26, progress = 0, stars = 0, held = false, off = false, flareNow = false } = {}) {
  const id = `li${uidSeq++}`;
  const p = clamp(progress, 0, 1);
  const cls = ['live-icon', held ? 'held' : '', off ? 'off' : ''].filter(Boolean).join(' ');
  const svg = svgEl('svg', { width: size, height: size, viewBox: '0 0 64 64', class: cls, 'aria-hidden': 'true', focusable: 'false' });
  const defs = svgEl('defs');
  const g = svgEl('radialGradient', { id: `g${id}`, cx: '0.5', cy: '0.5', r: '0.5' });
  g.append(
    svgEl('stop', { offset: '0', 'stop-color': '#FFC86E', 'stop-opacity': '0.9' }),
    svgEl('stop', { offset: '1', 'stop-color': '#FFC86E', 'stop-opacity': '0' })
  );
  const clip = svgEl('clipPath', { id: `c${id}` });
  clip.appendChild(svgEl('rect', { x: '0', y: (64 - 64 * p).toFixed(2), width: '64', height: (64 * p).toFixed(2) }));
  defs.append(g, clip);

  svg.append(
    defs,
    svgEl('rect', { width: '64', height: '64', rx: '15', fill: '#241A14' }),
    svgEl('circle', { cx: '32', cy: '32', r: '27', fill: `url(#g${id})`, opacity: (0.25 + p * 0.6).toFixed(3) }),
    svgEl('path', { d: LIVE_STAR_PATH, fill: 'none', stroke: '#FFF3DA', 'stroke-opacity': '0.45', 'stroke-width': '2.2' }),
    svgEl('path', { d: LIVE_STAR_PATH, fill: '#FFF3DA', 'clip-path': `url(#c${id})` })
  );
  if (flareNow && stars > 0) {
    const fg = svgEl('g', { class: 'live-flare' });
    fg.append(
      svgEl('circle', { cx: '32', cy: '32', r: '12', fill: 'none', stroke: '#FFE2B0', 'stroke-width': '3' }),
      svgEl('path', { d: LIVE_STAR_PATH, fill: '#FFF8EA' })
    );
    svg.appendChild(fg);
  }
  return svg;
}

export function createArrowSvg(back = false, size = 18) {
  const svg = svgEl('svg', { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' });
  if (back) svg.style.transform = 'scaleX(-1)';
  svg.appendChild(
    svgEl('path', {
      d: 'M5 12h14M13 6l6 6-6 6',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.9',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    })
  );
  return svg;
}

export function createSwitch({ checked, label, onSky = false, locked = false, onChange }) {
  const btn = el('button', `switch${onSky ? ' on-sky' : ''}`);
  btn.type = 'button';
  btn.setAttribute('role', 'switch');
  btn.setAttribute('aria-checked', String(Boolean(checked)));
  btn.setAttribute('aria-label', label);
  if (locked) btn.dataset.locked = 'true';
  btn.addEventListener('click', () => onChange(!checked));
  return btn;
}

export function createConstellationSvg({
  seed,
  slots,
  stars,
  progress = 0,
  forming = false,
  held = false,
  cloudy = false,
  label,
  className = '',
  quiet = false,
  scale = 2,
  replayFrom,
  igniteDelay = 0,
  glow = true,
  settling = false
}) {
  const pts = constellationPoints(seed, Math.max(slots, 1)).slice(0, slots);
  const settled = replayFrom !== undefined ? Math.min(stars, replayFrom) : stars;
  const next = pts[stars];
  const prev = pts[stars - 1];
  const p = clamp(progress, 0, 1);
  const delayOf = (i) => igniteDelay + Math.max(0, i - settled) * (stars - settled > 1 ? 0.7 : 0);

  const cls = ['constellation', cloudy ? 'is-cloudy' : '', settling ? 'is-settling' : '', className].filter(Boolean).join(' ');
  const svg = svgEl('svg', { viewBox: `0 0 ${CW} ${CH}`, class: cls, preserveAspectRatio: 'xMidYMid meet' });
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }

  for (let i = 0; i < Math.max(0, stars - 1); i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const line = svgEl('line', {
      class: `c-line${i + 1 >= settled ? ' draw' : ''}`,
      x1: a.x.toFixed(1),
      y1: a.y.toFixed(1),
      x2: b.x.toFixed(1),
      y2: b.y.toFixed(1)
    });
    line.style.strokeDasharray = String(len);
    line.style.setProperty('--len', String(len));
    if (i + 1 >= settled) line.style.animationDelay = `${(delayOf(i + 1) + 0.5).toFixed(2)}s`;
    svg.appendChild(line);
  }

  if (forming && next && prev) {
    const len = Math.hypot(next.x - prev.x, next.y - prev.y);
    const reach = svgEl('line', {
      class: `c-line reaching${held ? ' held' : ''}`,
      x1: prev.x.toFixed(1),
      y1: prev.y.toFixed(1),
      x2: next.x.toFixed(1),
      y2: next.y.toFixed(1)
    });
    reach.style.strokeDasharray = String(len);
    reach.style.strokeDashoffset = String(len * (1 - p));
    svg.appendChild(reach);
  }

  if (!quiet) {
    pts.forEach((pt, i) => {
      if (i > stars || (i === stars && !forming)) {
        const g = svgEl('g', { class: 'c-slot' });
        g.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px)`;
        g.append(
          svgEl('circle', { class: 'c-slot-ring', r: (pt.r * scale * 1.5).toFixed(2) }),
          svgEl('circle', { class: 'c-slot-dot', r: (pt.r * scale * 0.32).toFixed(2) })
        );
        svg.appendChild(g);
      }
    });
  }

  if (forming && next) {
    const g = svgEl('g', { class: `c-forming${held ? ' held' : ''}` });
    g.style.setProperty('--p', p.toFixed(3));
    g.style.transform = `translate(${next.x.toFixed(1)}px, ${next.y.toFixed(1)}px)`;
    const core = svgEl('circle', { class: 'c-forming-core', r: (next.r * scale * (0.45 + 0.55 * p)).toFixed(2) });
    if (glow) {
      core.dataset.glow = (held ? 0.15 : 0.15 + p * 0.5).toFixed(2);
      core.dataset.glowSize = '9';
    }
    g.append(
      svgEl('circle', { class: 'c-forming-halo', r: (next.r * scale * 11).toFixed(1), fill: 'url(#starHalo)' }),
      svgEl('circle', { class: 'c-forming-ring', r: (next.r * scale * 2.2).toFixed(2) }),
      core
    );
    svg.appendChild(g);
  }

  pts.slice(0, stars).forEach((pt, i) => {
    const ignite = i >= settled;
    const delayStr = ignite ? `${delayOf(i).toFixed(2)}s` : '';
    const g = svgEl('g', { class: `c-star${ignite ? ' ignite' : ''}`, 'data-star': i });
    g.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px)`;
    const halo = svgEl('circle', { class: 'c-halo', r: (pt.r * scale * 8).toFixed(1), fill: 'url(#starHalo)' });
    if (delayStr) halo.style.animationDelay = delayStr;
    g.appendChild(halo);
    if (pt.sparkle) {
      const sp = svgEl('path', { class: 'c-sparkle', d: sparklePath(pt.r * scale) });
      if (delayStr) sp.style.animationDelay = delayStr;
      g.appendChild(sp);
    }
    const core = svgEl('circle', { class: 'c-core', r: (pt.r * scale).toFixed(2) });
    if (delayStr) core.style.animationDelay = delayStr;
    if (glow && !cloudy) {
      core.dataset.glow = '0.7';
      core.dataset.glowSize = '7';
    }
    g.appendChild(core);
    svg.appendChild(g);

    if (glow && ignite) {
      window.setTimeout(() => flareAt(core, 0.9), (delayOf(i) + 0.35) * 1000);
    }
  });

  if (cloudy) {
    const cg = svgEl('g', { class: 'c-clouds', 'aria-hidden': 'true' });
    [0.22, 0.5, 0.78].forEach((f, i) => {
      const cl = svgEl('g', {
        class: 'c-cloud',
        transform: `translate(${(f * CW).toFixed(1)} ${(CH * (0.42 + (i % 2) * 0.16)).toFixed(1)})`
      });
      cl.style.animationDelay = `${-i * 9}s`;
      cl.append(
        svgEl('ellipse', { rx: '150', ry: '44' }),
        svgEl('ellipse', { cx: '-60', cy: '-26', rx: '80', ry: '50' }),
        svgEl('ellipse', { cx: '50', cy: '-34', rx: '92', ry: '58' })
      );
      cg.appendChild(cl);
    });
    svg.appendChild(cg);
  }

  return svg;
}

export function createRooftopsSvg({ screens = [false], wave = null, className = '' } = {}) {
  const svg = svgEl('svg', {
    class: `rooftops ${className}`.trim(),
    viewBox: `0 0 ${RW} ${RH}`,
    preserveAspectRatio: 'xMidYMax slice',
    'aria-hidden': 'true'
  });

  svg.appendChild(
    svgEl('path', {
      d: `M 0 ${RH - 150} C 300 ${RH - 230}, 520 ${RH - 170}, 800 ${RH - 200} S 1300 ${RH - 240}, ${RW} ${RH - 160} L ${RW} ${RH} L 0 ${RH} Z`,
      class: 'r-hill'
    })
  );

  const screenNodes = [];

  for (const h of ROOFTOP_PLAN) {
    const top = RH - h.h;
    const g = svgEl('g');
    if (h.chimney) {
      const ch = svgEl('rect', {
        x: (h.x + h.w * 0.68).toFixed(1),
        y: top - 44,
        width: '18',
        height: '40',
        rx: '3',
        fill: 'url(#roofA)',
        class: 'r-wall',
        'data-smoke': ''
      });
      g.appendChild(ch);
    }
    g.appendChild(svgEl('rect', { x: h.x, y: top, width: h.w, height: h.h + 4, rx: '6', fill: `url(#${h.wall})`, class: 'r-wall' }));
    g.appendChild(
      svgEl('path', {
        d: `M ${h.x + 2.5} ${RH} L ${h.x + 2.5} ${top + 6}`,
        stroke: '#FFF1DA',
        'stroke-opacity': '0.5',
        'stroke-width': '2',
        class: 'r-rim'
      })
    );
    if (h.roof === 'gable') {
      g.appendChild(
        svgEl('path', {
          d: `M ${h.x - 10} ${top + 4} L ${h.x + h.w / 2} ${top - 50} L ${h.x + h.w + 10} ${top + 4} Z`,
          fill: 'url(#tile)',
          class: 'r-wall'
        })
      );
    } else if (h.roof === 'hip') {
      g.appendChild(
        svgEl('path', {
          d: `M ${h.x - 10} ${top + 4} L ${h.x + 26} ${top - 32} L ${h.x + h.w - 26} ${top - 32} L ${h.x + h.w + 10} ${top + 4} Z`,
          fill: 'url(#tile)',
          class: 'r-wall'
        })
      );
    } else {
      g.appendChild(svgEl('rect', { x: h.x - 6, y: top - 10, width: h.w + 12, height: '14', rx: '4', fill: 'url(#tile)', class: 'r-wall' }));
    }

    for (const w of h.windows) {
      const wg = svgEl('g');
      const d = `M ${w.x} ${w.y + w.h} L ${w.x} ${w.y + 10} Q ${w.x + w.w / 2} ${w.y - 4} ${w.x + w.w} ${w.y + 10} L ${w.x + w.w} ${w.y + w.h} Z`;
      if (w.screen !== null) {
        const glowCircle = svgEl('circle', {
          class: 'r-screen-glow',
          cx: (w.x + w.w / 2).toFixed(1),
          cy: (w.y + w.h / 2).toFixed(1),
          r: '34',
          fill: 'url(#screenGlow)'
        });
        const pane = svgEl('path', { d, class: 'r-screen' });
        pane.dataset.glowSize = '2.6';
        wg.append(glowCircle, pane);
        screenNodes.push({ idx: w.screen, glowCircle, pane });
      } else {
        wg.appendChild(svgEl('path', { d, class: 'r-home' }));
      }
      wg.appendChild(svgEl('rect', { x: w.x - 3, y: w.y + w.h - 1, width: w.w + 6, height: '4', rx: '2', class: 'r-sill' }));
      g.appendChild(wg);
    }
    svg.appendChild(g);
  }

  svg._screenNodes = screenNodes;
  updateRooftopsSvg(svg, { screens, wave });
  return svg;
}

export function updateRooftopsSvg(svg, { screens = [false], wave = null } = {}) {
  const nodes = svg?._screenNodes;
  if (!nodes) return;
  for (const item of nodes) {
    const isLit = wave ? waveLit(item.idx, wave) : screens.length ? Boolean(screens[item.idx % screens.length]) : false;
    const delay = wave ? '0ms' : `${(item.idx % 7) * 120}ms`;
    item.glowCircle.classList.toggle('on', isLit);
    item.glowCircle.style.transitionDelay = delay;
    item.pane.classList.toggle('on', isLit);
    item.pane.style.transitionDelay = delay;
    if (isLit) item.pane.dataset.glow = '0.55';
    else delete item.pane.dataset.glow;
  }
}

export function createTreatmentEl(kind = 'full') {
  const wrap = el('div', 'treatment');
  wrap.dataset.kind = kind;
  wrap.setAttribute('aria-hidden', 'true');

  const frame = el('div', 't-frame');
  const glass = el('div', 't-glass');
  const breath = el('div', 't-breath');
  if (kind === 'breath') breath.dataset.glow = '0.8';
  breath.dataset.glowSize = '1.4';
  glass.appendChild(breath);

  frame.append(
    glass,
    el('div', 't-curtain l'),
    el('div', 't-curtain r'),
    el('div', 't-shutter l'),
    el('div', 't-shutter r'),
    el('div', 't-bar')
  );
  wrap.append(frame, el('div', 't-sill'));
  wrap._breath = breath;
  return wrap;
}

export function updateTreatmentEl(wrap, kind) {
  if (!wrap) return;
  wrap.dataset.kind = kind;
  if (wrap._breath) {
    if (kind === 'breath') wrap._breath.dataset.glow = '0.8';
    else delete wrap._breath.dataset.glow;
  }
}

export function createFacadeEl({ sites = [], onToggle, onAdd, onRemove, addLabel = 'Add a window', maxWindows = 12 }) {
  const facade = el('div', 'facade');
  const cornice = el('div', 'facade-cornice');
  cornice.setAttribute('aria-hidden', 'true');
  const ul = el('ul', 'facade-grid');
  ul.setAttribute('aria-label', 'Windows');

  const shown = sites.slice(0, maxWindows);
  for (const s of shown) {
    const li = el('li');
    const btn = el('button', 'win');
    btn.type = 'button';
    btn.dataset.state = s.dark ? 'dark' : 'open';
    btn.style.setProperty('--site-glow', glowFor(s.host));
    btn.setAttribute('aria-pressed', String(Boolean(s.dark)));
    btn.setAttribute('aria-label', `${siteName(s.host)}, ${s.dark ? 'dark. Tap to open' : 'open. Tap to close shutters'}`);

    const frame = el('span', 'win-frame');
    frame.setAttribute('aria-hidden', 'true');
    const glass = el('span', 'win-glass');
    if (!s.dark) {
      glass.dataset.glow = '0.5';
      glass.dataset.glowSize = '1.6';
    }
    glass.appendChild(el('span', 'win-screen', siteName(s.host).charAt(0)));
    frame.append(glass, el('span', 'shutter l'), el('span', 'shutter r'));

    const plaque = el('span', 'win-plaque');
    plaque.append(
      el('span', 'win-name', siteName(s.host)),
      el('span', s.dark ? 'tag-dark' : 'tag-open', s.dark ? 'DARK' : 'BACK')
    );

    btn.append(frame, plaque);
    if (s.note) btn.appendChild(el('span', 'win-note', s.note));

    let drag = null;
    let swiped = false;
    const base = s.dark ? 0 : 1;
    const setOpen = (val) => {
      if (val === null) {
        btn.style.removeProperty('--open');
        btn.classList.remove('dragging');
      } else {
        btn.style.setProperty('--open', val.toFixed(3));
        btn.classList.add('dragging');
      }
    };

    btn.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, moved: false };
      swiped = false;
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    });
    btn.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 6) drag.moved = true;
      if (!drag.moved) return;
      setOpen(clamp(base + (Math.abs(dx) / 80) * (s.dark ? 1 : -1), 0, 1));
    });
    btn.addEventListener('pointerup', (e) => {
      const d = drag;
      drag = null;
      if (!d?.moved) return;
      swiped = true;
      setOpen(null);
      if (Math.abs(e.clientX - d.x) > 34) onToggle?.(s.host);
    });
    btn.addEventListener('pointercancel', () => {
      drag = null;
      setOpen(null);
    });
    btn.addEventListener('click', () => {
      if (swiped) {
        swiped = false;
        return;
      }
      onToggle?.(s.host);
    });

    li.appendChild(btn);
    if (onRemove && s.removable !== false) {
      const rm = el('button', 'win-remove');
      rm.type = 'button';
      rm.setAttribute('aria-label', `Remove ${siteName(s.host)}`);
      const xSpan = el('span', '', '×');
      xSpan.setAttribute('aria-hidden', 'true');
      rm.appendChild(xSpan);
      rm.addEventListener('click', (e) => {
        e.stopPropagation();
        onRemove(s.host);
      });
      li.appendChild(rm);
    }
    ul.appendChild(li);
  }

  if (onAdd && shown.length < maxWindows) {
    const li = el('li');
    const addBtn = el('button', 'win win-add');
    addBtn.type = 'button';
    const frame = el('span', 'win-frame');
    frame.setAttribute('aria-hidden', 'true');
    const glass = el('span', 'win-glass');
    glass.appendChild(el('span', 'win-plus', '+'));
    frame.appendChild(glass);
    const plaque = el('span', 'win-plaque');
    plaque.appendChild(el('span', 'win-name', addLabel));
    addBtn.append(frame, plaque);
    addBtn.addEventListener('click', onAdd);
    li.appendChild(addBtn);
    ul.appendChild(li);
  }

  facade.append(cornice, ul);
  return facade;
}

/* ---------- day arc & interactive hours arc ---------- */

function buildArcPath(a, b, base, amp) {
  const X = (m) => 40 + (920 * m) / 1440;
  const Y = (m) => base - amp * Math.sin((Math.PI * (((m % 1440) + 1440) % 1440)) / 1440);
  const pts = [];
  for (let m = a; m < b; m += 10) pts.push(`${X(m).toFixed(1)} ${Y(m).toFixed(1)}`);
  pts.push(`${X(b).toFixed(1)} ${Y(b).toFixed(1)}`);
  return `M ${pts.join(' L ')}`;
}

export function createDayArcSvg({ windows = [], nowMin = 720, label = '' }) {
  const BASE = 250;
  const AMP = 190;
  const X = (m) => 40 + (920 * m) / 1440;
  const Y = (m) => BASE - AMP * Math.sin((Math.PI * m) / 1440);

  const svg = svgEl('svg', { class: 'dayarc', viewBox: '0 0 1000 300', role: 'img', 'aria-label': label });
  svg.append(
    svgEl('line', { x1: '20', x2: '980', y1: BASE, y2: BASE, class: 'da-horizon' }),
    svgEl('path', { d: buildArcPath(0, 1440, BASE, AMP), class: 'da-path' })
  );

  const segs = [];
  for (const [a, b] of windows) {
    if (b <= 1440) segs.push([a, b]);
    else segs.push([a, 1440], [0, b - 1440]);
  }
  for (const [a, b] of segs) {
    const g = svgEl('g');
    const d = buildArcPath(a, b, BASE, AMP);
    const tA = svgEl('text', { x: X(a).toFixed(1), y: (Y(a) - 18).toFixed(1), class: 'da-label', 'text-anchor': 'middle' });
    tA.textContent = clock(a);
    const tB = svgEl('text', { x: X(b).toFixed(1), y: (Y(b) - 18).toFixed(1), class: 'da-label', 'text-anchor': 'middle' });
    tB.textContent = clock(b);
    g.append(svgEl('path', { d, class: 'da-glow' }), svgEl('path', { d, class: 'da-hours' }), tA, tB);
    svg.appendChild(g);
  }

  for (const h of [0, 6, 12, 18, 24]) {
    const g = svgEl('g');
    const txt = svgEl('text', { x: X(h * 60).toFixed(1), y: BASE + 30, 'text-anchor': 'middle', class: 'da-tick-label' });
    txt.textContent = `${String(h % 24).padStart(2, '0')}:00`;
    g.append(svgEl('line', { x1: X(h * 60).toFixed(1), x2: X(h * 60).toFixed(1), y1: BASE - 5, y2: BASE + 5, class: 'da-tick' }), txt);
    svg.appendChild(g);
  }

  const clampedNow = clamp(nowMin, 0, 1439);
  const nowG = svgEl('g', { transform: `translate(${X(clampedNow).toFixed(1)} ${Y(clampedNow).toFixed(1)})` });
  nowG.append(svgEl('circle', { r: '22', fill: 'url(#starHalo)' }), svgEl('circle', { r: '6', class: 'da-now' }));
  svg.appendChild(nowG);
  return svg;
}

export function createHoursArcSvg({ start = 540, len = 480, onChange }) {
  const BASE = 262;
  const AMP = 200;
  const X = (m) => 40 + (920 * m) / 1440;
  const Y = (m) => BASE - AMP * Math.sin((Math.PI * (((m % 1440) + 1440) % 1440)) / 1440);
  const snap = (m) => Math.round(m / 30) * 30;

  const svg = svgEl('svg', { class: 'hoursarc', viewBox: '0 0 1000 320', 'data-own-gesture': '' });
  let curStart = start;
  let curLen = len;
  let drag = null;

  const minuteAt = (e) => {
    const ctm = svg.getScreenCTM();
    if (!ctm) return 540;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return clamp(((pt.x - 40) / 920) * 1440, 0, 1440);
  };
  const span = (a, b) => {
    let l = snap(b) - snap(a);
    if (l <= 0) l += 1440;
    return clamp(l, 30, 720);
  };

  const paintContents = () => {
    while (svg.firstChild) svg.firstChild.remove();
    svg.append(
      svgEl('line', { x1: '20', x2: '980', y1: BASE, y2: BASE, class: 'da-horizon' }),
      svgEl('path', { d: buildArcPath(0, 1440, BASE, AMP), class: 'da-path' })
    );
    const hit = svgEl('path', { d: buildArcPath(0, 1440, BASE, AMP), class: 'ha-hit' });
    hit.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      try {
        hit.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const m = snap(minuteAt(e)) % 1440;
      drag = { mode: 'paint', anchor: m };
      curStart = m;
      curLen = 30;
      paintContents();
      onChange?.(curStart, curLen);
    });
    svg.appendChild(hit);

    const end = curStart + curLen;
    const segs = end <= 1440 ? [[curStart, end]] : [[curStart, 1440], [0, end - 1440]];
    for (const [a, b] of segs) {
      const g = svgEl('g', { 'pointer-events': 'none' });
      const d = buildArcPath(a, b, BASE, AMP);
      g.append(svgEl('path', { d, class: 'da-glow' }), svgEl('path', { d, class: 'da-hours' }));
      svg.appendChild(g);
    }

    const slots = Math.round(curLen / 30);
    for (let i = 0; i < slots; i++) {
      const m = curStart + 15 + i * 30;
      const g = svgEl('g', { class: 'ha-slot', 'pointer-events': 'none' });
      g.style.transform = `translate(${X(m % 1440).toFixed(1)}px, ${(Y(m) - 26).toFixed(1)}px)`;
      g.append(svgEl('circle', { r: '9', class: 'c-slot-ring' }), svgEl('circle', { r: '2.6', class: 'c-slot-dot' }));
      svg.appendChild(g);
    }

    for (const h of [0, 6, 12, 18, 24]) {
      const txt = svgEl('text', { x: X(h * 60).toFixed(1), y: BASE + 30, 'text-anchor': 'middle', class: 'da-tick-label' });
      txt.textContent = `${String(h % 24).padStart(2, '0')}:00`;
      svg.appendChild(txt);
    }

    for (const which of ['start', 'end']) {
      const m = which === 'start' ? curStart : end % 1440;
      const xPos = m === 0 && which === 'end' ? 1440 : m;
      const handle = svgEl('g', {
        class: 'ha-handle',
        transform: `translate(${X(xPos).toFixed(1)} ${Y(m).toFixed(1)})`,
        role: 'slider',
        tabindex: '0',
        'aria-label': which === 'start' ? 'Hours start' : 'Hours end',
        'aria-valuemin': '0',
        'aria-valuemax': '1439',
        'aria-valuenow': m,
        'aria-valuetext': which === 'start' ? clock(curStart) : `${clock(end)}, ${duration(curLen)} in all`
      });
      const lbl = svgEl('text', { y: '-24', 'text-anchor': 'middle', class: 'da-label' });
      lbl.textContent = clock(m);
      handle.append(
        svgEl('circle', { r: '26', class: 'ha-handle-hit' }),
        svgEl('circle', { r: '13', fill: 'url(#starHalo)' }),
        svgEl('circle', { r: '9', class: 'ha-handle-dot' }),
        lbl
      );

      handle.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        try {
          svg.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        drag = { mode: which, anchor: which === 'start' ? (curStart + curLen) % 1440 : curStart };
      });
      handle.addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 30 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -30 : 0;
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        if (which === 'start') curStart = (curStart + step + 1440) % 1440;
        else curLen = clamp(curLen + step, 30, 720);
        paintContents();
        onChange?.(curStart, curLen);
      });
      svg.appendChild(handle);
    }
  };

  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const m = snap(minuteAt(e)) % 1440;
    if (drag.mode === 'start') {
      curStart = m;
      curLen = span(m, drag.anchor);
    } else {
      curStart = drag.anchor;
      curLen = span(drag.anchor, m === drag.anchor ? m + 30 : m);
    }
    paintContents();
    onChange?.(curStart, curLen);
  });
  const stopDrag = () => {
    drag = null;
  };
  svg.addEventListener('pointerup', stopDrag);
  svg.addEventListener('pointercancel', stopDrag);

  svg.setValues = (s, l) => {
    curStart = s;
    curLen = l;
    paintContents();
  };
  paintContents();
  return svg;
}

/* ---------- dimmer slider ---------- */

export function createDimmerEl({ value = 0, done = false, onChange, onDone }) {
  const track = el('div', 'dimmer');
  track.setAttribute('role', 'slider');
  track.tabIndex = 0;
  track.setAttribute('aria-label', 'Dim the noise');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');

  const fill = el('span', 'dimmer-fill');
  fill.setAttribute('aria-hidden', 'true');
  const ticks = el('span', 'dimmer-ticks');
  ticks.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 9; i++) ticks.appendChild(el('i'));
  const knob = el('span', 'dimmer-knob');
  knob.setAttribute('aria-hidden', 'true');
  knob.appendChild(el('span', 'dimmer-star'));
  track.append(fill, ticks, knob);

  let curV = value;
  let isDone = done;
  let drag = null;
  let cancelTween = null;

  const originAt = (val) => {
    const r = track.getBoundingClientRect();
    if (!r.width) return 0.2;
    return (r.left + 24 + (r.width - 48) * val) / Math.max(1, window.innerWidth);
  };

  const syncDom = () => {
    track.dataset.done = String(Boolean(isDone));
    track.style.setProperty('--v', curV.toFixed(4));
    track.setAttribute('aria-valuenow', String(Math.round(curV * 100)));
    track.setAttribute('aria-valuetext', isDone ? 'The noise is off' : `${Math.round(curV * 100)} percent quiet`);
  };

  const setVal = (val) => {
    curV = clamp(val, 0, 1);
    syncDom();
    onChange?.(curV, originAt(curV));
    if (!isDone && curV >= 0.999 && !drag && !cancelTween) {
      isDone = true;
      syncDom();
      onDone?.();
    }
  };

  const animateTo = (target, seconds) => {
    cancelTween?.();
    cancelTween = null;
    const from = curV;
    if (reducedMotion()) {
      curV = target;
      if (target === 1) isDone = true;
      syncDom();
      onChange?.(curV, originAt(curV));
      if (target === 1) onDone?.();
      return;
    }
    let t = 0;
    cancelTween = onFrame((_, dt) => {
      t = Math.min(1, t + dt / seconds);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      curV = from + (target - from) * e;
      syncDom();
      onChange?.(curV, originAt(curV));
      if (t >= 1) {
        const stop = cancelTween;
        cancelTween = null;
        stop?.();
        if (target === 1 && !isDone) {
          isDone = true;
          syncDom();
          onDone?.();
        }
      }
    });
  };

  track.addEventListener('pointerdown', (e) => {
    if (isDone) return;
    cancelTween?.();
    cancelTween = null;
    try {
      track.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    drag = { x: e.clientX, moved: false };
  });
  track.addEventListener('pointermove', (e) => {
    if (!drag || isDone) return;
    if (Math.abs(e.clientX - drag.x) > 4) drag.moved = true;
    if (drag.moved) {
      const r = track.getBoundingClientRect();
      setVal((e.clientX - r.left - 24) / Math.max(1, r.width - 48));
    }
  });
  const finishPointer = () => {
    const d = drag;
    drag = null;
    if (!d || isDone) return;
    if (!d.moved) animateTo(1, 2.2);
    else if (curV > 0.52) animateTo(1, 0.85 * (1 - curV) + 0.25);
    else animateTo(0, 0.55);
  };
  track.addEventListener('pointerup', finishPointer);
  track.addEventListener('pointercancel', finishPointer);
  track.addEventListener('keydown', (e) => {
    if (isDone) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setVal(curV + 0.12);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setVal(curV - 0.12);
    else if (e.key === 'Home') setVal(0);
    else if (e.key === 'End' || e.key === 'Enter' || e.key === ' ') animateTo(1, 2.0);
    else return;
    e.preventDefault();
  });

  syncDom();
  return track;
}

/* ---------- horizontally draggable Month sky ---------- */

export function createMonthSkyEl({ nights = [] }) {
  const COL = 230;
  const wrap = el('div', 'monthsky-wide');
  wrap.dataset.ownGesture = '';
  const strip = el('div', 'monthsky-strip');
  strip.style.width = `${Math.max(1, nights.length) * COL}px`;

  const fmt = (k) => new Date(`${k}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  nights.forEach((n, i) => {
    const fig = el('figure', 'month-night');
    fig.style.left = `${i * COL}px`;
    fig.style.top = `${8 + ((i * 37) % 5) * 9}%`;
    fig.appendChild(
      createConstellationSvg({
        seed: n.date,
        slots: n.slots,
        stars: n.stars,
        cloudy: n.cloudy,
        quiet: true,
        scale: 4.6,
        glow: false,
        label: `${fmt(n.date)}: ${n.cloudy ? 'cloudy' : `${n.stars} ${starsWord(n.stars)}, ${duration(n.stars * HALF)} kept`}`
      })
    );
    const capText = `${fmt(n.date)} · ${
      n.cloudy ? 'cloudy' : n.stars ? `${n.stars} ${starsWord(n.stars)}` : i === nights.length - 1 ? 'today' : 'sky began'
    }`;
    fig.appendChild(el('figcaption', '', capText));
    strip.appendChild(fig);
  });
  wrap.appendChild(strip);

  const st = { x: 0, v: 0, target: Number.NEGATIVE_INFINITY, drag: null };
  const maxPan = () => Math.max(0, nights.length * COL + 160 - (wrap.clientWidth || 0));

  const off = onFrame((_, dt) => {
    if (st.target === Number.NEGATIVE_INFINITY) {
      st.target = maxPan();
      st.x = st.target;
    }
    st.target = clamp(st.target, 0, maxPan());
    if (reducedMotion()) st.x = st.target;
    else [st.x, st.v] = spring(st.x, st.v, st.target, dt, 60, 14);
    strip.style.transform = `translate3d(${(-st.x + 80).toFixed(1)}px, 0, 0)`;
  });

  wrap.addEventListener(
    'wheel',
    (e) => {
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (d) st.target = clamp(st.target + d, 0, maxPan());
    },
    { passive: true }
  );
  wrap.addEventListener('pointerdown', (e) => {
    st.drag = e.clientX;
    try {
      wrap.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  });
  wrap.addEventListener('pointermove', (e) => {
    if (st.drag === null) return;
    st.target -= e.clientX - st.drag;
    st.drag = e.clientX;
  });
  const up = () => {
    st.drag = null;
  };
  wrap.addEventListener('pointerup', up);
  wrap.addEventListener('pointercancel', up);

  return {
    el: wrap,
    pan(dir) {
      st.target = clamp(st.target + dir * COL * 2.5, 0, maxPan());
    },
    destroy() {
      off();
    }
  };
}

/* ---------- Dev Clock (press D twice on Sky / Welcome to test an entire month in 1 minute) ---------- */

export function mountDevClock(getTonight, sendAction) {
  let lastD = 0;
  let panel = null;

  const close = () => {
    if (panel) {
      panel.remove();
      panel = null;
    }
  };

  const render = () => {
    if (!panel) return;
    const t = getTonight();
    const headEl = panel.querySelector('[data-dev-time]');
    if (headEl && t) {
      headEl.textContent = `${t.date} · ${clock(t.now, true)} · ${t.stars}/${t.slots} stars`;
    }
  };

  const open = () => {
    if (panel) {
      close();
      return;
    }
    panel = el('aside', 'devpanel');
    panel.setAttribute('aria-label', 'Sky test clock');

    const top = el('div', 'row-between');
    const title = el('strong', 'smallcaps', 'Sky Test Clock (D×2)');
    const closeBtn = el('button', 'btn-text', 'Close');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', close);
    top.append(title, closeBtn);

    const timeLine = el('div', 'faint tabular-nums');
    timeLine.dataset.devTime = '1';

    const grid = el('div', 'devgrid');
    const btns = [
      ['+15 min', { op: 'advance', ms: 15 * 60_000 }],
      ['+30 min (★)', { op: 'advance', ms: 30 * 60_000 }],
      ['+2 hours', { op: 'advance', ms: 120 * 60_000 }],
      ['Light 1 star', { op: 'lightNow' }],
      ['Fill week', { op: 'simulateWeek' }],
      ['Fill month', { op: 'simulateMonth' }],
      ['Cloudy night', { op: 'rest', on: true }],
      ['End hours', { op: 'jumpEnd' }],
      ['Real time', { op: 'resetClock' }]
    ];
    for (const [lbl, payload] of btns) {
      const b = el('button', '', lbl);
      b.type = 'button';
      b.addEventListener('click', async () => {
        await sendAction(payload);
        render();
      });
      grid.appendChild(b);
    }

    panel.append(top, timeLine, grid);
    document.body.appendChild(panel);
    render();
  };

  window.addEventListener('keydown', (e) => {
    if (e.target?.closest?.('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'd' || e.key === 'D') {
      const now = performance.now();
      if (now - lastD < 420) {
        lastD = 0;
        open();
      } else {
        lastD = now;
      }
    }
  });

  return { refresh: render, close };
}
