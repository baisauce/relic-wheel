/* RelicAmbient — 全屏 Canvas 2D 氛围层：鎏金星夜 / 羊皮纸微尘
 * 纯绘制层：只监听窗口尺寸、页面可见性与“减少动态效果”偏好，不处理指针/键盘等 DOM 事件。
 * 无依赖、无 import/export；所有光点 sprite 与光斑渐变都在初始化时预渲染，不在每帧重建。
 */
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const MAX_DPR = 2;
  const MAX_METEORS = 3;

  // 双主题调色板：
  //  gilded   —— 深色底上的金色/暖白星尘 + 少量青绿萤光，外加极慢漂浮的暖金/青绿光斑与偶发流星
  //  parchment —— 浅色底上的铜金/暖金微尘 + 少量玫瑰金与墨绿纸屑，整体更轻、不出现大面积深色
  const THEMES = {
    gilded: {
      count: 86,
      flecks: 0,
      fireflies: 7,
      roses: 0,
      inks: 0,
      starColors: [[255, 208, 122], [255, 236, 196], [255, 224, 154], [255, 216, 140], [255, 240, 214]],
      fireflyColors: [[108, 226, 186], [84, 204, 170]],
      roseColors: [],
      inkColors: [],
      fleckColors: [],
      blobColors: [[255, 196, 96], [255, 214, 140], [86, 190, 164]],
      blobCount: 6,
      blobAlpha: [0.05, 0.105],
      blend: 'lighter',
      meteors: true,
      dustKind: 'star'
    },
    parchment: {
      count: 84,
      flecks: 12,
      fireflies: 0,
      roses: 8,
      inks: 6,
      starColors: [[156, 102, 36], [186, 134, 54], [124, 82, 34], [198, 148, 74]],
      fireflyColors: [],
      roseColors: [[186, 122, 108], [206, 148, 130]],
      inkColors: [[78, 104, 76], [96, 120, 86]],
      fleckColors: [[150, 96, 34], [176, 118, 50], [170, 106, 92], [74, 100, 72], [112, 72, 34]],
      blobColors: [[224, 188, 118], [210, 172, 146]],
      blobCount: 4,
      blobAlpha: [0.035, 0.07],
      blend: 'source-over',
      meteors: false,
      dustKind: 'dust'
    }
  };

  function dotColorsOf(pal) {
    return pal.starColors.concat(pal.fireflyColors, pal.roseColors, pal.inkColors);
  }

  function rgba(rgb, a) {
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')';
  }

  // 小光点 sprite：中心亮核 + 柔和光晕（48×48，径向渐变只在建表时创建一次）
  function makeDotSprite(doc, rgb) {
    const size = 48;
    const c = doc.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (!g) return null;
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, rgba(rgb, 1));
    grad.addColorStop(0.18, rgba(rgb, 0.92));
    grad.addColorStop(0.42, rgba(rgb, 0.3));
    grad.addColorStop(1, rgba(rgb, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  // 模糊光斑 sprite（128×128）：画的时候被拉大到几百像素，只改 globalAlpha，不逐帧建渐变
  function makeBlobSprite(doc, rgb) {
    const size = 128;
    const c = doc.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (!g) return null;
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, rgba(rgb, 0.55));
    grad.addColorStop(0.35, rgba(rgb, 0.3));
    grad.addColorStop(0.7, rgba(rgb, 0.08));
    grad.addColorStop(1, rgba(rgb, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  class RelicAmbient {
    constructor(canvas) {
      this.canvas = canvas || null;
      this.ctx = null;
      try {
        this.ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
      } catch (err) {
        this.ctx = null;
      }

      this.theme = 'gilded';
      this.palette = THEMES.gilded;
      this.w = 0;
      this.h = 0;
      this.dpr = 1;

      this.started = false;
      this.reduced = false;
      this._raf = 0;
      this._lastFrame = 0;
      this._time = 0;
      this._nextMeteorAt = 0;

      this.particles = [];
      this.blobs = [];
      this.meteors = [];

      this._sprites = {}; // rgbKey -> 预渲染小光点 canvas
      this._blobSprites = { gilded: [], parchment: [] };
      this._mql = null;
      this._mqlHandler = null;

      this._onFrame = this._frame.bind(this);
      this._onVisibility = this._handleVisibility.bind(this);
      this._onResize = this._handleResize.bind(this);

      // prefers-reduced-motion（可能随系统设置变化）
      if (typeof window.matchMedia === 'function') {
        try {
          this._mql = window.matchMedia('(prefers-reduced-motion: reduce)');
          this.reduced = !!this._mql.matches;
          const handler = (e) => { this._handleMotionPref(!!(e && e.matches)); };
          if (this._mql.addEventListener) this._mql.addEventListener('change', handler);
          else if (this._mql.addListener) this._mql.addListener(handler);
          this._mqlHandler = handler;
        } catch (err) {
          this._mql = null;
          this._mqlHandler = null;
        }
      }

      if (typeof window.addEventListener === 'function') {
        window.addEventListener('resize', this._onResize, { passive: true });
        if (window.visualViewport && window.visualViewport.addEventListener) {
          window.visualViewport.addEventListener('resize', this._onResize, { passive: true });
        }
      }
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', this._onVisibility);
      }

      if (this.ctx) {
        this._buildSprites();
        this._measure();
        this._seed();
      }
    }

    /* ---------- 调色与预渲染 ---------- */

    _buildSprites() {
      const doc = (this.canvas && this.canvas.ownerDocument) || (typeof document !== 'undefined' ? document : null);
      if (!doc || !doc.createElement) return;
      try {
        ['gilded', 'parchment'].forEach((name) => {
          const pal = THEMES[name];
          const dots = dotColorsOf(pal);
          for (const rgb of dots) {
            const key = rgb.join(',');
            if (!this._sprites[key]) this._sprites[key] = makeDotSprite(doc, rgb);
          }
          this._blobSprites[name] = pal.blobColors.map((rgb) => makeBlobSprite(doc, rgb));
        });
      } catch (err) {
        // 离屏 canvas 不可用时，绘制阶段会退回 arc + 预计算 CSS 颜色，不影响其它功能
        this._sprites = this._sprites || {};
      }
    }

    /* ---------- 尺寸 / DPR ---------- */

    // 读取 canvas 的 CSS 尺寸与设备像素比；DPR 上限 2；clientWidth 为 0 时用窗口尺寸兜底
    _measure() {
      const c = this.canvas;
      const ctx = this.ctx;
      if (!c || !ctx) return false;
      let w = c.clientWidth || 0;
      let h = c.clientHeight || 0;
      if (!w) w = (typeof window !== 'undefined' && window.innerWidth) || 1;
      if (!h) h = (typeof window !== 'undefined' && window.innerHeight) || 1;
      w = Math.max(1, Math.round(w));
      h = Math.max(1, Math.round(h));
      const rawDpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      const dpr = Math.max(1, Math.min(MAX_DPR, rawDpr));
      const pw = Math.max(1, Math.round(w * dpr));
      const ph = Math.max(1, Math.round(h * dpr));
      const changed = this.w !== w || this.h !== h || this.dpr !== dpr || c.width !== pw || c.height !== ph;
      if (c.width !== pw) c.width = pw;
      if (c.height !== ph) c.height = ph;
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      return changed;
    }

    _handleResize() {
      if (!this.ctx) return;
      const changed = this._measure();
      if (!changed) return;
      // 粒子与光斑用归一化坐标，尺寸变化时自动铺满新画布；流星是像素坐标，直接清掉避免错位
      this.meteors.length = 0;
      if (!this.started) return;
      this._lastFrame = 0;
      const hidden = typeof document !== 'undefined' && document.hidden;
      if (this.reduced || !hidden) this._paint(this._time);
      this._schedule();
    }

    /* ---------- 粒子种子 ---------- */

    _seed() {
      const pal = this.palette;
      const rnd = Math.random;
      const pick = (arr) => arr[Math.floor(rnd() * arr.length)] || [255, 255, 255];
      const parts = [];
      const f0 = pal.flecks;
      const f1 = f0 + pal.fireflies;
      const f2 = f1 + pal.roses;
      const f3 = f2 + pal.inks;
      for (let i = 0; i < pal.count; i++) {
        let kind;
        if (i < f0) kind = 'fleck';
        else if (i < f1) kind = 'firefly';
        else if (i < f2) kind = 'rose';
        else if (i < f3) kind = 'ink';
        else kind = pal.dustKind;

        const p = {
          kind: kind,
          nx: rnd(),
          ny: rnd(),
          phase: rnd() * TAU,
          tw: 0.35 + rnd() * 1.35,
          size: 1,
          alpha: 0.5,
          vx: (rnd() - 0.5) * 10,
          vy: (rnd() - 0.5) * 8,
          glow: 3.4,
          key: '',
          css: '',
          rot: 0,
          vr: 0,
          w: 0,
          h: 0
        };

        if (kind === 'fleck') {
          // 纸屑：很小的旋转矩形，带一点角速度
          const rgb = pick(pal.fleckColors);
          p.alpha = 0.26 + rnd() * 0.3;
          p.vx = (rnd() - 0.5) * 13;
          p.vy = 4 + rnd() * 8;
          p.w = 2.2 + rnd() * 3.6;
          p.h = 0.9 + rnd() * 1.0;
          p.rot = rnd() * TAU;
          p.vr = (rnd() - 0.5) * 0.7;
          p.tw = 0.5 + rnd() * 1.1;
          p.key = rgb.join(',');
          p.css = 'rgb(' + p.key + ')';
        } else if (kind === 'firefly') {
          // 青绿萤光：更慢、更大的脉冲式呼吸
          const rgb = pick(pal.fireflyColors);
          p.size = 1.9 + rnd() * 1.3;
          p.alpha = 0.42 + rnd() * 0.38;
          p.vx = (rnd() - 0.5) * 9;
          p.vy = (rnd() - 0.5) * 7;
          p.tw = 0.45 + rnd() * 0.8;
          p.glow = 5.2 + rnd() * 1.6;
          p.key = rgb.join(',');
        } else if (kind === 'rose' || kind === 'ink') {
          const rgb = pick(kind === 'rose' ? pal.roseColors : pal.inkColors);
          p.size = kind === 'rose' ? 0.9 + rnd() * 1.4 : 0.7 + rnd() * 1.1;
          p.alpha = kind === 'rose' ? 0.3 + rnd() * 0.3 : 0.24 + rnd() * 0.26;
          p.vx = (rnd() - 0.5) * 11;
          p.vy = (rnd() - 0.5) * 8;
          p.glow = 3.5 + rnd() * 1.3;
          p.key = rgb.join(',');
        } else {
          // star（鎏金星尘）/ dust（羊皮纸微尘）
          const rgb = pick(pal.starColors);
          p.size = 0.6 + Math.pow(rnd(), 1.8) * 1.7;
          p.alpha = 0.24 + rnd() * 0.55;
          p.vx = (rnd() - 0.5) * (pal.meteors ? 8 : 11);
          p.vy = (rnd() - 0.5) * (pal.meteors ? 7 : 9);
          p.glow = 3.1 + rnd() * 1.5;
          p.key = rgb.join(',');
        }
        parts.push(p);
      }
      this.particles = parts;

      // 极慢漂浮的大光斑：每个主题 4–6 个，远低于文字的对比度
      const blobs = [];
      const bsrc = this._blobSprites[this.theme] || [];
      const base = Math.max(this.w, this.h, 320);
      for (let i = 0; i < pal.blobCount; i++) {
        blobs.push({
          nx: rnd(),
          ny: rnd(),
          vx: (rnd() - 0.5) * 3.4,
          vy: (rnd() - 0.5) * 2.6,
          size: base * (0.34 + rnd() * 0.34),
          alpha: pal.blobAlpha[0] + rnd() * (pal.blobAlpha[1] - pal.blobAlpha[0]),
          phase: rnd() * TAU,
          pulse: 0.05 + rnd() * 0.09,
          sprite: bsrc.length ? bsrc[i % bsrc.length] : null
        });
      }
      this.blobs = blobs;
      this.meteors = [];
      this._nextMeteorAt = this._time + 1.6 + rnd() * 3.2;
    }

    /* ---------- 动画循环 ---------- */

    _schedule() {
      if (this._raf || !this.started || this.reduced || !this.ctx) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      this._raf = window.requestAnimationFrame(this._onFrame);
    }

    _frame(now) {
      this._raf = 0;
      if (!this.started || this.reduced) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const ts = typeof now === 'number'
        ? now
        : (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
      let dt = this._lastFrame ? (ts - this._lastFrame) / 1000 : 0.016;
      this._lastFrame = ts;
      if (!(dt > 0)) dt = 0.016;
      if (dt > 0.05) dt = 0.05; // 限制单帧步长，切回标签页时不会瞬移
      this._measure(); // 同时兜住 DPR 变化（只换分辨率、不触发 resize 的场合）
      this._time += dt;
      this._step(dt, this._time);
      this._paint(this._time);
      this._schedule();
    }

    _step(dt, t) {
      const w = this.w;
      const h = this.h;
      if (!(w > 0) || !(h > 0)) return;
      for (const p of this.particles) {
        p.nx += (p.vx * dt) / w;
        p.ny += (p.vy * dt) / h;
        if (p.kind === 'fleck') p.rot += p.vr * dt;
        if (p.nx < -0.03) p.nx += 1.06;
        else if (p.nx > 1.03) p.nx -= 1.06;
        if (p.ny < -0.03) p.ny += 1.06;
        else if (p.ny > 1.03) p.ny -= 1.06;
      }
      for (const b of this.blobs) {
        b.nx += (b.vx * dt) / w;
        b.ny += (b.vy * dt) / h;
        if (b.nx < -0.3) b.nx += 1.6;
        else if (b.nx > 1.3) b.nx -= 1.6;
        if (b.ny < -0.3) b.ny += 1.6;
        else if (b.ny > 1.3) b.ny -= 1.6;
      }
      if (this.palette.meteors) {
        if (t >= this._nextMeteorAt) {
          this._spawnMeteor();
          this._nextMeteorAt = t + 3.4 + Math.random() * 5.2;
        }
        for (let i = this.meteors.length - 1; i >= 0; i--) {
          const m = this.meteors[i];
          m.age += dt;
          m.x += m.vx * dt;
          m.y += m.vy * dt;
          if (m.age >= m.life || m.x < -m.len - 40 || m.x > w + m.len + 40 || m.y > h + 40) {
            this.meteors.splice(i, 1);
          }
        }
      } else if (this.meteors.length) {
        this.meteors.length = 0;
      }
    }

    _spawnMeteor() {
      if (!this.palette.meteors || this.meteors.length >= MAX_METEORS) return;
      const rnd = Math.random;
      const w = this.w;
      const h = this.h;
      const dir = rnd() < 0.5 ? 1 : -1;
      // 约 22°–42° 斜向下，左右两个方向都可能出现
      const angle = (dir === 1 ? 0.55 : Math.PI - 0.55) + (rnd() - 0.5) * 0.36;
      const speed = 470 + rnd() * 330;
      const len = 120 + rnd() * 130;
      this.meteors.push({
        x: dir === 1 ? -len + rnd() * w * 0.5 : w + len - rnd() * w * 0.5,
        y: -0.05 * h + rnd() * h * 0.36,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        dx: Math.cos(angle),
        dy: Math.sin(angle),
        age: 0,
        life: 0.9 + rnd() * 0.55,
        len: len,
        width: 1.1 + rnd() * 0.9
      });
    }

    _paint(t) {
      const ctx = this.ctx;
      if (!ctx || !this.w || !this.h) return;
      const w = this.w;
      const h = this.h;
      const pal = this.palette;

      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, w, h);

      // 1) 预渲染的模糊光斑：只改 alpha 与位置，不逐帧建渐变
      for (const b of this.blobs) {
        if (!b.sprite) continue;
        const a = b.alpha * (0.78 + 0.22 * Math.sin(t * b.pulse + b.phase));
        ctx.globalAlpha = Math.max(0, Math.min(1, a));
        ctx.drawImage(b.sprite, b.nx * w - b.size / 2, b.ny * h - b.size / 2, b.size, b.size);
      }

      // 2) 星尘 / 微尘 / 萤光 / 纸屑
      ctx.globalCompositeOperation = pal.blend;
      for (const p of this.particles) {
        const x = p.nx * w;
        const y = p.ny * h;
        if (x < -30 || x > w + 30 || y < -30 || y > h + 30) continue;
        if (p.kind === 'fleck') {
          const fa = p.alpha * (0.8 + 0.2 * Math.sin(t * p.tw + p.phase));
          ctx.globalAlpha = Math.max(0, Math.min(1, fa));
          ctx.fillStyle = p.css;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(p.rot);
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
          continue;
        }
        let a = p.alpha * (0.62 + 0.38 * Math.sin(t * p.tw + p.phase));
        if (p.kind === 'firefly') {
          const s = 0.5 + 0.5 * Math.sin(t * p.tw + p.phase);
          a = p.alpha * Math.pow(s, 2.2);
        }
        a = Math.max(0, Math.min(1, a));
        if (a < 0.004) continue;
        ctx.globalAlpha = a;
        const spr = this._sprites[p.key];
        const r = p.size * p.glow;
        if (spr) {
          ctx.drawImage(spr, x - r, y - r, r * 2, r * 2);
        } else {
          // 退化路径：只用 arc + 颜色，仍然不建渐变
          ctx.fillStyle = 'rgba(' + p.key + ',' + a.toFixed(3) + ')';
          ctx.beginPath();
          ctx.arc(x, y, Math.max(0.5, p.size * 0.7), 0, TAU);
          ctx.fill();
        }
      }

      // 3) 偶发流星：仅鎏金星夜；最多同时 3 条，每条只建 1 个线性渐变
      if (this.meteors.length) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        for (const m of this.meteors) {
          const fade = Math.max(0, 1 - m.age / m.life);
          if (fade <= 0) continue;
          const reach = m.len * (0.55 + 0.45 * fade);
          const tx = m.x - m.dx * reach;
          const ty = m.y - m.dy * reach;
          const grad = ctx.createLinearGradient(m.x, m.y, tx, ty);
          grad.addColorStop(0, 'rgba(255, 246, 220, ' + (0.9 * fade).toFixed(3) + ')');
          grad.addColorStop(0.3, 'rgba(255, 222, 150, ' + (0.42 * fade).toFixed(3) + ')');
          grad.addColorStop(1, 'rgba(255, 200, 120, 0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = m.width;
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.moveTo(m.x, m.y);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          const head = this._sprites['255,240,214'];
          if (head) {
            ctx.globalAlpha = 0.9 * fade;
            ctx.drawImage(head, m.x - 9, m.y - 9, 18, 18);
          }
        }
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    /* ---------- 对外 API ---------- */

    start() {
      if (!this.ctx || this.started) return;
      this.started = true;
      this._measure();
      if (!this.particles.length || !this.blobs.length) this._seed();
      this._lastFrame = 0;
      if (this.reduced) {
        // 减少动态效果：只画一帧静态星尘，不启动 rAF
        this._paint(this._time);
        return;
      }
      this._schedule();
    }

    stop() {
      this.started = false;
      if (this._raf) {
        try { window.cancelAnimationFrame(this._raf); } catch (err) { /* ignore */ }
        this._raf = 0;
      }
      this._lastFrame = 0;
      this.meteors.length = 0;
      const ctx = this.ctx;
      if (ctx && this.canvas) {
        try {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
          ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
          ctx.restore();
        } catch (err) { /* ignore */ }
      }
    }

    // 接受 'gilded' | 'parchment'；其它值一律回退鎏金星夜。切主题会按新调色重铺粒子并立即重绘。
    setTheme(theme) {
      const next = theme === 'parchment' ? 'parchment' : 'gilded';
      const changed = next !== this.theme;
      this.theme = next;
      this.palette = THEMES[next];
      if (!this.ctx) return this.theme;
      if (changed || !this.particles.length) {
        this._measure();
        this._seed();
      }
      if (this.started) {
        const hidden = typeof document !== 'undefined' && document.hidden;
        if (this.reduced) {
          this._paint(this._time);
        } else if (!hidden) {
          this._paint(this._time);
          this._lastFrame = 0;
          this._schedule();
        }
      }
      return this.theme;
    }

    /* ---------- 可见性 / 动态偏好 ---------- */

    _handleVisibility() {
      if (!this.started) return;
      if (typeof document !== 'undefined' && document.hidden) {
        // 隐藏时暂停 rAF（粒子位置与时间保留在字段里，回来时接着走）
        if (this._raf) {
          try { window.cancelAnimationFrame(this._raf); } catch (err) { /* ignore */ }
          this._raf = 0;
        }
        this._lastFrame = 0;
        return;
      }
      this._lastFrame = 0;
      if (!this.reduced) this._schedule();
    }

    _handleMotionPref(reduced) {
      this.reduced = !!reduced;
      if (!this.started) return;
      if (this.reduced) {
        if (this._raf) {
          try { window.cancelAnimationFrame(this._raf); } catch (err) { /* ignore */ }
          this._raf = 0;
        }
        this._lastFrame = 0;
        this._paint(this._time);
      } else {
        this._lastFrame = 0;
        this._schedule();
      }
    }
  }

  window.RelicAmbient = RelicAmbient;
})();
