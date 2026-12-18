/* RelicFX — 四类遗物的登场粒子特效（Canvas 2D，无外部依赖） */
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  function hexA(hex, a) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  const PALETTES = {
    wild: {
      glow: ['#d7ff7a', '#9be15d', '#ffe08a', '#6fe0a4', '#f6ffd9'],
      leaf: ['#8fe056', '#b7ef69', '#e7c85b', '#4fbd7e', '#d0ff7a', '#a5d65a'],
      ring: ['#d7ff7a', '#6fe0a4', '#f0d37a']
    },
    dark: {
      glow: ['#ffb057', '#ff5f8f', '#c774ff', '#ffd28a', '#e75cff'],
      smoke: ['#6e2aa6', '#47206f', '#9b2c73', '#34204f', '#7e35b8'],
      ink: ['#a34bff', '#e04d9a', '#5e2bb0', '#ff5b6e', '#7f3bd1'],
      bolt: ['#ff7ac8', '#c982ff', '#ffe0fb']
    },
    snack: {
      candy: ['#ffd24d', '#ffb93d', '#ff7b6b', '#ffe28a', '#6fe3c2', '#ff9fbe', '#fff4dc', '#ff9250'],
      star: ['#ffe08a', '#fff3d4', '#ffbe47', '#ffa1bd']
    },
    fruit: {
      drop: ['#ff6f91', '#ff477e', '#ffb347', '#ffd166', '#7de08a', '#62c8ff', '#ff8a5c', '#ffe4a8'],
      bubble: ['#ff7fae', '#62d8ff', '#ffd166', '#86f29b', '#ffa4d2'],
      slice: [
        { rind: '#ff9e3d', flesh: '#ffd36e' },
        { rind: '#ff4f7d', flesh: '#ff9eb8' },
        { rind: '#8bcf55', flesh: '#d6f29a' },
        { rind: '#ffd23f', flesh: '#fff2a8' }
      ]
    }
  };

  function starPath(ctx, spikes, outer, inner) {
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i * Math.PI) / spikes - Math.PI / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  class RelicFX {
    constructor(canvas, backCanvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.backCanvas = backCanvas || null;
      this.backCtx = backCanvas ? backCanvas.getContext('2d') : null;
      this.w = 0;
      this.h = 0;
      this.dpr = 1;
      this.category = null;
      this.parts = [];
      this.back = [];
      this.rings = [];
      this.bolts = [];
      this.timers = [];
      this.raf = 0;
      this.running = false;
      this.time = 0;
      this.last = 0;
      this.emitterX = 0;
      this.emitterY = 0;
      this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this._glowCache = {};
      this._smokeCache = {};
      this._onResize = () => {
        if (this.running) this.resize();
      };
      window.addEventListener('resize', this._onResize);
    }

    resize() {
      const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
      const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = w;
      this.h = h;
      const pxW = Math.round(w * this.dpr);
      const pxH = Math.round(h * this.dpr);
      for (const [cv, cx] of [[this.canvas, this.ctx], [this.backCanvas, this.backCtx]]) {
        if (!cv || !cx) continue;
        cv.width = pxW;
        cv.height = pxH;
        cx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      }
    }

    glowSprite(color) {
      if (this._glowCache[color]) return this._glowCache[color];
      const size = 72;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      const half = size / 2;
      const grad = g.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.13, color);
      grad.addColorStop(0.36, hexA(color, 0.72));
      grad.addColorStop(0.68, hexA(color, 0.18));
      grad.addColorStop(1, hexA(color, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, size, size);
      this._glowCache[color] = c;
      return c;
    }

    smokeSprite(color) {
      if (this._smokeCache[color]) return this._smokeCache[color];
      const size = 160;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      const half = size / 2;
      const grad = g.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, hexA(color, 0.42));
      grad.addColorStop(0.42, hexA(color, 0.22));
      grad.addColorStop(0.75, hexA(color, 0.06));
      grad.addColorStop(1, hexA(color, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, size, size);
      this._smokeCache[color] = c;
      return c;
    }

    // ---------- lifecycle ----------
    start(category, center) {
      this.stop();
      this.category = category;
      this.pal = PALETTES[category] || PALETTES.wild;
      this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.resize();
      if (center && isFinite(center.x) && isFinite(center.y)) {
        this.emitterX = center.x;
        this.emitterY = center.y;
      } else {
        this.emitterX = this.w / 2;
        this.emitterY = Math.min(this.h * 0.4, 360);
      }
      this.parts = [];
      this.back = [];
      this.rings = [];
      this.bolts = [];
      this.timers = [];
      this.ambient = { smoke: 0, ember: 0, bolt: 0, rain: 0, bubble: 0, slice: 0, star: 0, leaf: 0, firefly: 0 };
      this.time = 0;
      if (this.reduced) return;
      this.spawnIntro();
      this.last = performance.now();
      this.running = true;
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame((t) => this.frame(t));
    }

    stop() {
      this.running = false;
      cancelAnimationFrame(this.raf);
      if (this.ctx) this.ctx.clearRect(0, 0, this.w, this.h);
      if (this.backCtx) this.backCtx.clearRect(0, 0, this.w, this.h);
    }

    schedule(delay, fn) {
      this.timers.push({ t: 0, delay, fn });
    }

    frame(now) {
      if (!this.running) return;
      const dt = Math.min(0.034, Math.max(0.001, (now - this.last) / 1000));
      this.last = now;
      this.time += dt;
      this.update(dt);
      this.draw();
      this.raf = requestAnimationFrame((t) => this.frame(t));
    }

    // ---------- particle plumbing ----------
    add(p) {
      p.age = p.age || 0;
      p.seed = p.seed !== undefined ? p.seed : rand(0, TAU);
      p.rot = p.rot || 0;
      p.vr = p.vr || 0;
      p.vx = p.vx || 0;
      p.vy = p.vy || 0;
      p.g = p.g || 0;
      p.drag = p.drag !== undefined ? p.drag : 1;
      p.alpha = p.alpha !== undefined ? p.alpha : 1;
      p.invisible = false;
      (p.layer === 'back' ? this.back : this.parts).push(p);
      return p;
    }

    addRing(x, y, r0, r1, life, color, width, delay) {
      this.rings.push({ x, y, r0, r1, life, age: -(delay || 0), color, width });
    }

    updateList(list, dt) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.age += dt;
        if (p.age >= p.life || p.age < 0) {
          if (p.age >= p.life) list.splice(i, 1);
          continue;
        }
        p.vy += p.g * dt;
        const dr = Math.pow(p.drag, dt * 60);
        p.vx *= dr;
        p.vy *= dr;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.vr) p.rot += p.vr * dt;
        if (p.grow) p.size += p.grow * dt;
        if (p.sway) p.x += Math.sin(p.seed + p.age * p.swaySpeed) * p.sway * dt;
      }
    }

    spawnAmbient(category, dt) {
      const a = this.ambient;
      const pal = this.pal;
      const w = this.w;
      const h = this.h;
      if (this.parts.length + this.back.length > 250) return;

      if (category === 'wild') {
        a.firefly += dt;
        a.leaf += dt;
        if (a.firefly > 0.09) {
          a.firefly = 0;
          this.add({
            shape: 'dot', x: rand(0, w), y: rand(h * 0.72, h + 10), vx: rand(-8, 8), vy: rand(-68, -26),
            size: rand(1, 2.4), life: rand(4, 7.5), color: pick(pal.glow), add: true, fadeIn: 0.7,
            wobbleAmp: rand(8, 26), wobbleSpeed: rand(0.7, 2), wobblePhase: rand(0, TAU)
          });
        }
        if (a.leaf > 0.55) {
          a.leaf = 0;
          this.add({
            shape: 'leaf', x: rand(-10, w + 10), y: -24, vx: rand(-28, 28), vy: rand(34, 72), g: 12,
            rot: rand(0, TAU), vr: rand(-1.4, 1.4), size: rand(6, 12), life: rand(6, 9),
            color: pick(pal.leaf), sway: 20, swaySpeed: rand(0.8, 1.6), fadeOut: 1.2, alpha: 0.85
          });
        }
      } else if (category === 'dark') {
        a.smoke += dt;
        a.ember += dt;
        a.bolt += dt;
        if (a.smoke > 0.18) {
          a.smoke = 0;
          this.add({
            shape: 'smoke', layer: 'back', x: rand(-20, w + 20), y: h + 50, vx: rand(-18, 18), vy: rand(-70, -28),
            g: 0, size: rand(46, 90), grow: rand(12, 28), life: rand(4.5, 7.5), color: pick(pal.smoke), alpha: 0.8,
            fadeIn: 0.8, fadePow: 1.5
          });
        }
        if (a.ember > 0.06) {
          a.ember = 0;
          this.add({
            shape: 'dot', x: rand(0, w), y: h + 10, vx: rand(-16, 16), vy: rand(-150, -55),
            size: rand(0.9, 2.6), life: rand(3, 5.5), color: pick(pal.glow), add: true, fadeIn: 0.25, fadePow: 0.85,
            wobbleAmp: rand(8, 24), wobbleSpeed: rand(1, 2.6), wobblePhase: rand(0, TAU)
          });
        }
        if (a.bolt > 2.1) {
          a.bolt = 0;
          const sx = rand(w * 0.1, w * 0.9);
          const sy = rand(h * 0.05, h * 0.3);
          this.spawnBolt(sx, sy, sx + rand(-w * 0.35, w * 0.35), sy + rand(h * 0.18, h * 0.4), 0.55);
        }
      } else if (category === 'snack') {
        a.rain += dt;
        a.star += dt;
        if (a.rain > 0.11) {
          a.rain = 0;
          const strip = Math.random() < 0.72;
          this.add({
            shape: strip ? 'rect' : 'bead', x: rand(-10, w + 10), y: -24, vx: rand(-34, 34), vy: rand(55, 125),
            g: strip ? 34 : 110, drag: 0.999, rot: rand(0, TAU), vr: rand(-6, 6),
            w: rand(4, 8), h: rand(9, 17), size: rand(2.4, 5), flutter: rand(4, 10),
            life: rand(5.5, 8), color: pick(pal.candy), sway: 35, swaySpeed: rand(0.8, 2), fadeOut: 0.9, fadePow: 0.55
          });
        }
        if (a.star > 0.17) {
          a.star = 0;
          this.add({
            shape: 'star', x: rand(0, w), y: rand(0, h * 0.86), vx: rand(-6, 6), vy: rand(-18, -4),
            size: rand(4, 9), inner: 0.32, spikes: 4, life: rand(1.2, 2.3), color: pick(pal.star),
            add: true, fadeIn: 0.15, fadeOut: 0.5, alpha: 1, fadePow: 0.55
          });
        }
      } else if (category === 'fruit') {
        a.rain += dt;
        a.bubble += dt;
        a.slice += dt;
        if (a.rain > 0.085) {
          a.rain = 0;
          const dropSize = rand(2.6, 6.6);
          this.add({
            shape: 'drop', x: rand(-10, w + 10), y: -20, vx: rand(-24, 24), vy: rand(90, 190), g: 520,
            drag: 0.997, size: dropSize, life: rand(2.8, 4), color: pick(pal.drop), fadeOut: 0.5, fadePow: 0.55
          });
        }
        if (a.bubble > 0.45) {
          a.bubble = 0;
          this.add({
            shape: 'bubble', x: rand(0, w), y: h + 16, vx: rand(-14, 14), vy: rand(-95, -40), g: -12,
            size: rand(7, 19), life: rand(4.2, 6.5), color: pick(pal.bubble), alpha: 0.92, fadeIn: 0.5, fadePow: 0.55,
            wobbleAmp: rand(8, 22), wobbleSpeed: rand(0.8, 1.8), wobblePhase: rand(0, TAU)
          });
        }
        if (a.slice > 1.0) {
          a.slice = 0;
          const s = pick(pal.slice);
          this.add({
            shape: 'slice', x: rand(0, w), y: -36, vx: rand(-32, 32), vy: rand(46, 86), g: 160,
            drag: 0.999, rot: rand(0, TAU), vr: rand(-2.6, 2.6), size: rand(13, 22),
            life: rand(4.8, 6.8), color: s.rind, flesh: s.flesh, alpha: 0.98, fadeOut: 1, fadePow: 0.55
          });
        }
      }
    }

    update(dt) {
      for (let i = this.timers.length - 1; i >= 0; i--) {
        const tm = this.timers[i];
        tm.t += dt;
        if (tm.t >= tm.delay) {
          this.timers.splice(i, 1);
          tm.fn();
        }
      }
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.age += dt;
        if (r.age >= r.life) this.rings.splice(i, 1);
      }
      for (let i = this.bolts.length - 1; i >= 0; i--) {
        const b = this.bolts[i];
        b.age += dt;
        if (b.age >= b.life) this.bolts.splice(i, 1);
      }
      this.updateList(this.back, dt);
      this.updateList(this.parts, dt);
      this.spawnAmbient(this.category, dt);
    }

    // ---------- intro bursts ----------
    spawnIntro() {
      const c = this.category;
      const cx = this.emitterX;
      const cy = this.emitterY;
      const pal = this.pal;
      const reach = Math.max(this.w, this.h) * 0.62;

      if (c === 'wild') {
        this.addRing(cx, cy, 12, Math.min(reach, 360), 1.0, pal.ring[0], 3.2);
        this.addRing(cx, cy, 8, Math.min(reach, 300) * 0.7, 1.2, pal.ring[1], 1.6, 0.08);
        this.addRing(cx, cy, 8, Math.min(reach, 240) * 0.55, 1.25, pal.ring[2], 1.2, 0.18);
        for (let i = 0; i < 62; i++) {
          const a = rand(0, TAU);
          const sp = rand(70, 470);
          this.add({
            shape: 'dot', x: cx + Math.cos(a) * rand(0, 38), y: cy + Math.sin(a) * rand(0, 38),
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 50, g: 18, drag: 0.962,
            size: rand(1.1, 3.1), life: rand(1.9, 4.4), color: pick(pal.glow), add: true,
            fadeIn: 0.18, wobbleAmp: rand(3, 15), wobbleSpeed: rand(0.8, 2.2), wobblePhase: rand(0, TAU)
          });
        }
        for (let i = 0; i < 30; i++) {
          const a = rand(0, TAU);
          const sp = rand(170, 580);
          this.add({
            shape: 'leaf', x: cx + Math.cos(a) * 18, y: cy + Math.sin(a) * 18,
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 70, g: 150, drag: 0.972,
            rot: rand(0, TAU), vr: rand(-5, 5), size: rand(6, 14), life: rand(1.6, 3.2),
            color: pick(pal.leaf), fadeOut: 0.8
          });
        }
        for (let i = 0; i < 16; i++) {
          const a = rand(0, TAU);
          const sp = rand(120, 440);
          this.add({
            shape: 'star', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, g: 30, drag: 0.95,
            rot: rand(0, TAU), vr: rand(-2, 2), size: rand(5, 11), inner: 0.28, spikes: 4,
            life: rand(0.9, 1.8), color: pick(pal.glow), add: true, fadeIn: 0.1
          });
        }
      } else if (c === 'dark') {
        this.addRing(cx, cy, 16, Math.min(reach, 380), 1.05, '#b961ff', 3.4);
        this.addRing(cx, cy, 12, Math.min(reach, 280) * 0.72, 1.15, '#ff4d7d', 1.8, 0.1);
        for (let i = 0; i < 18; i++) {
          const a = rand(0, TAU);
          const sp = rand(30, 170);
          this.add({
            shape: 'smoke', layer: 'back', x: cx + Math.cos(a) * rand(0, 50), y: cy + Math.sin(a) * rand(0, 50),
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 20, drag: 0.975, size: rand(42, 86),
            grow: rand(22, 52), life: rand(1.5, 3.2), color: pick(pal.smoke), alpha: 0.85, fadeIn: 0.16, fadePow: 1.8
          });
        }
        for (let i = 0; i < 46; i++) {
          const a = rand(0, TAU);
          const sp = rand(70, 430);
          this.add({
            shape: 'dot', x: cx + Math.cos(a) * rand(6, 34), y: cy + Math.sin(a) * rand(6, 34),
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 20, g: -26, drag: 0.972,
            size: rand(1, 2.9), life: rand(1.6, 3.8), color: pick(pal.glow), add: true, fadeIn: 0.15,
            wobbleAmp: rand(4, 16), wobbleSpeed: rand(1, 3), wobblePhase: rand(0, TAU)
          });
        }
        for (let i = 0; i < 30; i++) {
          const a = rand(0, TAU);
          const sp = rand(220, 640);
          this.add({
            shape: 'drop', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80, g: 560, drag: 0.992,
            size: rand(3.2, 7.4), life: rand(1.0, 1.9), color: pick(pal.ink), fadeOut: 0.35
          });
        }
        for (let i = 0; i < 14; i++) {
          const a = rand(0, TAU);
          const sp = rand(140, 460);
          this.add({
            shape: 'star', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, g: 40, drag: 0.955,
            rot: rand(0, TAU), vr: rand(-3, 3), size: rand(5, 12), inner: 0.2, spikes: 4,
            life: rand(0.7, 1.5), color: pick(pal.glow), add: true, fadeIn: 0.08
          });
        }
        this.spawnBolt(cx, cy, cx + rand(-this.w * 0.42, this.w * 0.42), cy - rand(90, 230), 0.9);
        this.schedule(0.17, () => {
          this.spawnBolt(cx, cy, cx + rand(-this.w * 0.46, this.w * 0.46), cy + rand(80, 210), 0.7);
        });
        this.schedule(0.34, () => {
          if (this.running) this.spawnBolt(cx, cy, cx + rand(-220, 220), cy - rand(110, 240), 0.75);
        });
      } else if (c === 'snack') {
        this.addRing(cx, cy, 12, Math.min(reach, 350), 0.9, pal.star[0], 3);
        this.addRing(cx, cy, 8, Math.min(reach, 280) * 0.72, 1.0, pal.star[3], 1.8, 0.07);
        for (let i = 0; i < 118; i++) {
          const a = rand(0, TAU);
          const sp = rand(170, 720);
          this.add({
            shape: 'rect', x: cx + Math.cos(a) * rand(0, 30), y: cy + Math.sin(a) * rand(0, 30),
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 150, g: rand(380, 640), drag: 0.987,
            rot: rand(0, TAU), vr: rand(-9, 9), w: rand(5, 10), h: rand(10, 20), flutter: rand(5, 12),
            life: rand(2.8, 4.4), color: pick(pal.candy), fadeOut: 1.0, fadePow: 0.65
          });
        }
        for (let i = 0; i < 24; i++) {
          const a = rand(0, TAU);
          const sp = rand(100, 480);
          this.add({
            shape: 'star', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 100, g: 95, drag: 0.976,
            rot: rand(0, TAU), vr: rand(-4, 4), size: rand(7, 15), inner: 0.44, spikes: 5,
            life: rand(2.8, 4.4), color: pick(pal.star), fadeOut: 1.0, fadePow: 0.55, add: true
          });
        }
        for (let i = 0; i < 22; i++) {
          const a = rand(0, TAU);
          const sp = rand(150, 540);
          this.add({
            shape: 'bead', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 150, g: 520, drag: 0.988,
            size: rand(3.2, 6.6), life: rand(1.8, 3.0), color: pick(pal.candy), fadeOut: 0.5, fadePow: 0.8
          });
        }
        for (let i = 0; i < 16; i++) {
          const a = rand(0, TAU);
          const sp = rand(120, 420);
          this.add({
            shape: 'star', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, g: 20, drag: 0.95,
            rot: rand(0, TAU), vr: rand(-2, 2), size: rand(5, 11), inner: 0.3, spikes: 4,
            life: rand(1.1, 2.1), color: '#fff6df', add: true, fadeIn: 0.08, fadePow: 0.6
          });
        }
      } else if (c === 'fruit') {
        this.addRing(cx, cy, 12, Math.min(reach, 360), 0.95, '#ffb3c7', 3.2);
        this.addRing(cx, cy, 8, Math.min(reach, 300) * 0.7, 1.1, '#9fe8ff', 1.8, 0.08);
        this.addRing(cx, cy, 8, Math.min(reach, 240) * 0.6, 1.2, '#ffe9a8', 1.3, 0.17);
        for (let i = 0; i < 82; i++) {
          const a = rand(0, TAU);
          const sp = rand(180, 740);
          this.add({
            shape: 'drop', x: cx + Math.cos(a) * rand(0, 28), y: cy + Math.sin(a) * rand(0, 28),
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 170, g: rand(520, 800), drag: 0.992,
            size: rand(3.8, 10.5), life: rand(1.7, 2.9), color: pick(pal.drop), fadeOut: 0.5, fadePow: 0.7
          });
        }
        for (let i = 0; i < 22; i++) {
          const a = rand(0, TAU);
          const sp = rand(70, 360);
          this.add({
            shape: 'bubble', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 70, g: -34, drag: 0.968,
            size: rand(7, 20), life: rand(2.2, 4.0), color: pick(pal.bubble), alpha: 0.95, fadeIn: 0.1, fadePow: 0.65,
            wobbleAmp: rand(4, 16), wobbleSpeed: rand(0.8, 2), wobblePhase: rand(0, TAU)
          });
        }
        for (let i = 0; i < 12; i++) {
          const a = rand(0, TAU);
          const sp = rand(150, 470);
          const s = pick(pal.slice);
          this.add({
            shape: 'slice', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 140, g: 470, drag: 0.988,
            rot: rand(0, TAU), vr: rand(-5, 5), size: rand(13, 24), life: rand(2.2, 3.6),
            color: s.rind, flesh: s.flesh, fadeOut: 0.8, fadePow: 0.7
          });
        }
        for (let i = 0; i < 18; i++) {
          const a = rand(0, TAU);
          const sp = rand(110, 430);
          this.add({
            shape: 'star', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 50, g: 30, drag: 0.95,
            rot: rand(0, TAU), vr: rand(-2, 2), size: rand(5, 11), inner: 0.28, spikes: 4,
            life: rand(1.1, 2.1), color: pick(['#fff2c2', '#ffd0e0', '#bff5ff']), add: true, fadeIn: 0.08, fadePow: 0.6
          });
        }
        for (let i = 0; i < 16; i++) {
          const a = rand(0, TAU);
          const sp = rand(160, 540);
          this.add({
            shape: 'bead', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 150, g: 580, drag: 0.99,
            size: rand(3, 6), life: rand(1.6, 2.7), color: pick(pal.drop), fadeOut: 0.4, fadePow: 0.7
          });
        }
      }
    }

    spawnBolt(x0, y0, x1, y1, life) {
      const segs = 9;
      const pts = [[x0, y0]];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      for (let i = 1; i < segs; i++) {
        const t = i / segs;
        const jitter = Math.sin(t * Math.PI) * len * 0.075 * rand(-1, 1);
        pts.push([x0 + dx * t + nx * jitter + rand(-6, 6), y0 + dy * t + ny * jitter + rand(-6, 6)]);
      }
      pts.push([x1, y1]);
      const main = { pts, width: rand(1.6, 2.6) };
      const branches = [];
      for (let b = 0; b < 1; b++) {
        const start = Math.floor(rand(2, segs - 1));
        const sp = pts[start];
        const ang = Math.atan2(dy, dx) + rand(-0.9, 0.9);
        const brLen = len * rand(0.22, 0.4);
        const end = [sp[0] + Math.cos(ang) * brLen, sp[1] + Math.sin(ang) * brLen];
        const bp = [sp];
        for (let i = 1; i < 5; i++) {
          const t = i / 5;
          bp.push([sp[0] + (end[0] - sp[0]) * t + rand(-10, 10), sp[1] + (end[1] - sp[1]) * t + rand(-10, 10)]);
        }
        bp.push(end);
        branches.push({ pts: bp, width: 1.1 });
      }
      this.bolts.push({ main, branches, age: 0, life, color: pick(this.pal.bolt) });
    }

    // ---------- drawing ----------
    draw() {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.w, this.h);

      // 烟雾单独画在卡片后方的画布上，避免遮住文字影响阅读
      if (this.backCtx) {
        const bx = this.backCtx;
        bx.clearRect(0, 0, this.w, this.h);
        for (let i = 0; i < this.back.length; i++) {
          const p = this.back[i];
          if (p.age < 0) continue;
          const t = Math.min(1, p.age / p.life);
          let a = (p.alpha || 1) * (1 - Math.pow(t, p.fadePow || 2));
          if (p.fadeIn) a *= Math.min(1, p.age / p.fadeIn);
          if (a <= 0.002) continue;
          bx.save();
          bx.globalAlpha = a;
          const r = p.size * 2;
          bx.drawImage(this.smokeSprite(p.color), p.x - r, p.y - r, r * 2, r * 2);
          bx.restore();
        }
      }

      // expanding rings
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < this.rings.length; i++) {
        const r = this.rings[i];
        if (r.age < 0) continue;
        const t = Math.min(1, r.age / r.life);
        const rad = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - t, 2.4));
        ctx.globalAlpha = Math.pow(1 - t, 1.6) * 0.9;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = Math.max(0.6, r.width * (1 - t * 0.65));
        ctx.beginPath();
        ctx.arc(r.x, r.y, rad, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();

      // main particles
      for (let i = 0; i < this.parts.length; i++) {
        const p = this.parts[i];
        if (p.age < 0) continue;
        this.drawParticle(p);
      }

      // lightning
      for (let i = 0; i < this.bolts.length; i++) {
        this.drawBolt(this.bolts[i]);
      }
    }

    drawBolt(b) {
      const ctx = this.ctx;
      const t = Math.min(1, b.age / b.life);
      const flicker = 0.55 + 0.45 * Math.abs(Math.sin(b.age * 47 + 1));
      const alpha = Math.pow(1 - t, 1.25) * flicker;
      if (alpha <= 0.01) return;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      const strokeAll = (width, alphaMul) => {
        ctx.lineWidth = width;
        ctx.globalAlpha = alpha * alphaMul;
        ctx.strokeStyle = b.color;
        ctx.beginPath();
        const pts = b.main.pts;
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0], pts[j][1]);
        for (let k = 0; k < b.branches.length; k++) {
          const bp = b.branches[k].pts;
          ctx.moveTo(bp[0][0], bp[0][1]);
          for (let j = 1; j < bp.length; j++) ctx.lineTo(bp[j][0], bp[j][1]);
        }
        ctx.stroke();
      };
      strokeAll(b.main.width * 6, 0.16);
      strokeAll(b.main.width * 2.6, 0.35);
      strokeAll(b.main.width, 0.95);
      ctx.globalAlpha = alpha * 0.95;
      ctx.strokeStyle = '#fff3fd';
      ctx.lineWidth = Math.max(0.8, b.main.width * 0.42);
      ctx.beginPath();
      const pts = b.main.pts;
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0], pts[j][1]);
      ctx.stroke();
      ctx.restore();
    }

    drawParticle(p) {
      const ctx = this.ctx;
      const t = p.age / p.life;
      let alpha = (p.alpha !== undefined ? p.alpha : 1) * Math.pow(1 - t, p.fadePow || 1.6);
      if (p.fadeIn) alpha *= Math.min(1, p.age / p.fadeIn);
      if (p.fadeOut) alpha *= Math.min(1, (p.life - p.age) / p.fadeOut);
      if (alpha <= 0.004) return;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

      switch (p.shape) {
        case 'dot': {
          const x = p.x + (p.wobbleAmp ? Math.sin(p.seed + p.age * p.wobbleSpeed) * p.wobbleAmp : 0);
          const y = p.y;
          const r = p.size * 4.6;
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(this.glowSprite(p.color), x - r, y - r, r * 2, r * 2);
          break;
        }
        case 'leaf': {
          const x = p.x + (p.wobbleAmp ? Math.sin(p.wobblePhase + p.age * p.wobbleSpeed) * p.wobbleAmp : 0);
          ctx.translate(x, p.y);
          ctx.rotate(p.rot);
          const s = p.size;
          ctx.beginPath();
          ctx.moveTo(0, -s);
          ctx.bezierCurveTo(s * 0.9, -s * 0.55, s * 0.86, s * 0.5, 0, s);
          ctx.bezierCurveTo(-s * 0.86, s * 0.5, -s * 0.9, -s * 0.55, 0, -s);
          ctx.closePath();
          ctx.fillStyle = p.color;
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.32)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(0, -s * 0.82);
          ctx.lineTo(0, s * 0.82);
          ctx.stroke();
          ctx.fillStyle = 'rgba(255,255,255,0.14)';
          ctx.beginPath();
          ctx.ellipse(-s * 0.26, -s * 0.16, s * 0.2, s * 0.48, -0.35, 0, TAU);
          ctx.fill();
          break;
        }
        case 'star': {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          if (p.add) ctx.globalCompositeOperation = 'lighter';
          starPath(ctx, p.spikes || 4, p.size, p.size * (p.inner || 0.4));
          ctx.fillStyle = p.color;
          ctx.fill();
          break;
        }
        case 'rect': {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          const flip = Math.cos(p.seed + p.age * (p.flutter || 8));
          ctx.scale(Math.max(0.16, Math.abs(flip)), 1);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, Math.max(1, p.h * 0.16));
          break;
        }
        case 'bead': {
          ctx.translate(p.x, p.y);
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, TAU);
          ctx.fillStyle = p.color;
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          ctx.beginPath();
          ctx.arc(-p.size * 0.3, -p.size * 0.32, p.size * 0.26, 0, TAU);
          ctx.fill();
          break;
        }
        case 'drop': {
          ctx.translate(p.x, p.y);
          const ang = Math.atan2(p.vy, p.vx) + Math.PI / 2;
          ctx.rotate(ang);
          const s = p.size;
          ctx.beginPath();
          ctx.moveTo(0, -s * 1.55);
          ctx.bezierCurveTo(s * 0.8, -s * 0.45, s * 0.9, s * 0.55, 0, s);
          ctx.bezierCurveTo(-s * 0.9, s * 0.55, -s * 0.8, -s * 0.45, 0, -s * 1.55);
          ctx.closePath();
          ctx.fillStyle = p.color;
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.5)';
          ctx.beginPath();
          ctx.ellipse(-s * 0.3, s * 0.16, s * 0.16, s * 0.32, 0.35, 0, TAU);
          ctx.fill();
          break;
        }
        case 'bubble': {
          const x = p.x + (p.wobbleAmp ? Math.sin(p.wobblePhase + p.age * p.wobbleSpeed) * p.wobbleAmp : 0);
          ctx.translate(x, p.y);
          ctx.rotate(p.rot);
          const r = p.size;
          ctx.fillStyle = hexA(p.color, 0.08);
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, TAU);
          ctx.fill();
          ctx.strokeStyle = hexA(p.color, 0.8);
          ctx.lineWidth = Math.max(1, r * 0.1);
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, TAU);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
          ctx.lineWidth = Math.max(1, r * 0.11);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.68, Math.PI * 1.08, Math.PI * 1.42);
          ctx.stroke();
          break;
        }
        case 'slice': {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          const R = p.size;
          ctx.beginPath();
          ctx.arc(0, 0, R, Math.PI, 0);
          ctx.closePath();
          ctx.fillStyle = p.color;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(0, 0, R * 0.83, Math.PI, 0);
          ctx.closePath();
          ctx.fillStyle = p.flesh;
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,249,228,0.9)';
          ctx.lineWidth = Math.max(1, R * 0.085);
          ctx.beginPath();
          ctx.arc(0, 0, R * 0.86, Math.PI, 0);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.55)';
          ctx.lineWidth = Math.max(0.8, R * 0.05);
          for (let k = 1; k <= 4; k++) {
            const a = Math.PI + (k * Math.PI) / 5;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(a) * R * 0.8, Math.sin(a) * R * 0.8);
            ctx.stroke();
          }
          ctx.fillStyle = 'rgba(255,255,255,0.7)';
          ctx.beginPath();
          ctx.arc(0, 0, R * 0.09, 0, TAU);
          ctx.fill();
          break;
        }
        default:
          break;
      }
      ctx.restore();
    }
  }

  window.RelicFX = RelicFX;
})();
