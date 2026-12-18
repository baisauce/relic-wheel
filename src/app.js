/* 尖塔遗赠 — 主逻辑（无依赖，离线可用） */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
  const DATA = JSON.parse($('#relic-data').textContent);
  const ICONS = window.__RELIC_ICONS__ || {};
  const RELICS = DATA.relics.slice().sort((a, b) => a.wheelIndex - b.wheelIndex);
  const N = RELICS.length;
  const SEG = 360 / N;
  const BY_ID = new Map(RELICS.map((r) => [r.id, r]));
  const BY_NAME = new Map(RELICS.map((r) => [r.name, r]));
  const REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const STORE_KEY = 'relic-wheel:v1';
  const SOURCE_LABEL = 'https://dood.gg/zh/%E6%9D%80%E6%88%AE%E5%B0%96%E5%A1%942/%E9%81%97%E7%89%A9/';

  const CAT_ICON = {
    wild: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21v-8"/><path d="M12 13C12 8.6 15.2 6 20 6c0 4.8-2.8 8-8 8"/><path d="M12 16C12 12.7 9.6 10.5 5 10.5c0 3.6 2.3 6.5 7 6.5"/></svg>',
    dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5h16"/><path d="M5.2 10.5c0 4.5 2.4 7.6 6.8 7.6s6.8-3.1 6.8-7.6"/><path d="M7.5 20.5h9"/><path d="M8.7 7.5c-1-1.5-.1-3 1.2-3.7M12.6 7.2c-.8-1.6.2-3 1.4-3.6M16 7.5c-.4-1 .2-2.1 1-2.7"/></svg>',
    snack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.6 12.2a8.2 8.2 0 1 1-7.8-8.1"/><path d="M4.8 8.7c1.5.3 2.5 1.4 2.8 2.8M9.1 4.9c.1 1.5.9 2.7 2.3 3.2"/><circle cx="9" cy="13.5" r="1" fill="currentColor" stroke="none"/><circle cx="13.6" cy="16.3" r="1" fill="currentColor" stroke="none"/><circle cx="15.2" cy="10.2" r="1" fill="currentColor" stroke="none"/></svg>',
    fruit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.6" cy="16" r="3.6"/><circle cx="16.4" cy="17.4" r="3.2"/><path d="M8.6 12.4c.5-4 2.3-6.7 6.9-8.2M16.6 14.2c-.3-4.1-1.1-6.6-1.8-10"/><path d="M14.4 4.5c2.3-.5 4.2.1 5.5 1.7-2.2.7-4.2.6-5.5-1.7Z" fill="currentColor" stroke="none"/></svg>'
  };
  const TASTE = {
    wild: { rgb: '155,225,93', glowRgb: '215,255,122', icon: CAT_ICON.wild },
    dark: { rgb: '201,91,255', glowRgb: '255,155,212', icon: CAT_ICON.dark },
    snack: { rgb: '255,198,92', glowRgb: '255,232,163', icon: CAT_ICON.snack },
    fruit: { rgb: '255,111,145', glowRgb: '255,209,102', icon: CAT_ICON.fruit }
  };
  const CATS = {};
  DATA.categories.forEach((c) => {
    CATS[c.key] = Object.assign({}, c, TASTE[c.key]);
  });

  const HAPTIC = {
    wild: [18, 35, 45, 30, 65],
    dark: [75, 35, 40, 35, 95],
    snack: [12, 25, 12, 25, 35, 25, 25],
    fruit: [18, 25, 25, 25, 48]
  };

  /* ---------- 状态与持久化 ---------- */
  const THEMES = { gilded: { name: '鎏金星夜', color: '#07110f' }, parchment: { name: '羊皮纸', color: '#efe3c9' } };
  const DEFAULT_VOLUME = 0.65;
  function clampVolume(v) {
    const n = Number(v);
    if (!isFinite(n)) return DEFAULT_VOLUME;
    return Math.min(1, Math.max(0, n));
  }
  function loadState() {
    let raw = null;
    try {
      raw = JSON.parse(window.localStorage.getItem(STORE_KEY) || 'null');
    } catch (err) {
      raw = null;
    }
    const s = raw && typeof raw === 'object' ? raw : {};
    const clean = {
      v: 3,
      soundOn: s.soundOn !== false,
      musicOn: s.musicOn === true,
      volume: typeof s.volume === 'number' ? clampVolume(s.volume) : DEFAULT_VOLUME,
      theme: s.theme === 'parchment' ? 'parchment' : 'gilded'
    };
    // 升级旧版偏好；同时顺手清掉更早版本遗留的抽到统计字段
    if (raw && (s.v !== 3 || 'collected' in s || 'history' in s)) {
      try { window.localStorage.setItem(STORE_KEY, JSON.stringify(clean)); } catch (err) { /* ignore */ }
    }
    return clean;
  }
  const state = loadState();
  const ui = {
    dexOpen: false,
    moodOpen: false,
    revealOpen: false,
    revealOrigin: 'spin',
    revealFromDex: false,
    dexFilter: 'all',
    currentReveal: null,
    dexReturnFocus: null,
    dexReturnTile: null,
    dexScroll: 0,
    revealReturnFocus: null,
    moodReturnFocus: null
  };
  const spinState = { active: false, rotation: 0, raf: 0, lastTick: 0, lastIndex: -1 };

  function saveState() {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify({
        v: 3,
        soundOn: state.soundOn,
        musicOn: state.musicOn,
        volume: Math.round(state.volume * 100) / 100,
        theme: state.theme
      }));
    } catch (err) { /* 无痕模式 / 存储被禁用时静默降级 */ }
  }

  /* ---------- 元素 ---------- */
  const page = $('#page');
  const moodBtn = $('#moodBtn');
  const dexBtn = $('#dexBtn');
  const ambientCanvas = $('#ambientCanvas');
  const themeColorMeta = $('#themeColorMeta');
  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  const themeFlash = $('#themeFlash');
  const wheelStage = $('#wheelStage');
  const wheelDisc = $('#wheelDisc');
  const wheelSvg = $('#wheelSvg');
  const frameSvg = $('#frameSvg');
  const hubBtn = $('#hubBtn');
  const hubLabel = $('#hubLabel');
  const spinBtn = $('#spinBtn');
  const spinLabel = $('#spinLabel');
  const tickerDot = $('#tickerDot');
  const tickerText = $('#tickerText');
  const bgStars = $('#bgStars');
  const tasteList = $('#tasteList');
  const legend = $('#legend');

  const reveal = $('#reveal');
  const revealScroll = $('#revealScroll');
  const revealTop = $('.reveal-top');
  const revealKicker = $('#revealKicker');
  const revealClose = $('#revealClose');
  const replayBtn = $('#replayBtn');
  const fxCanvas = $('#fxCanvas');
  const fxCanvasBack = $('#fxCanvasBack');
  const fxFlash = $('#fxFlash');
  const lootCard = $('#lootCard');
  const lootBadge = $('#lootBadge');
  const lootCat = $('#lootCat');
  const lootIcon = $('#lootIcon');
  const lootName = $('#lootName');
  const lootEn = $('#lootEn');
  const lootDesc = $('#lootDesc');
  const lootSource = $('#lootSource');
  const lootPrimary = $('#lootPrimary');
  const lootSecondary = $('#lootSecondary');

  const dex = $('#dex');
  const dexSheet = $('.dex-sheet');
  const dexClose = $('#dexClose');
  const dexFilters = $('#dexFilters');
  const dexGrid = $('#dexGrid');
  const toastEl = $('#toast');

  const mood = $('#mood');
  const moodClose = $('#moodClose');
  const themeGrid = $('#themeGrid');
  const themeCards = $$('.theme-card', themeGrid);
  const sfxSwitch = $('#sfxSwitch');
  const musicSwitch = $('#musicSwitch');
  const volumeRange = $('#volumeRange');
  const volumeOut = $('#volumeOut');

  const sound = new window.RelicSound();
  sound.muted = !state.soundOn;
  sound.volume = state.volume;
  sound.musicOn = state.musicOn;
  const ambient = window.RelicAmbient ? new window.RelicAmbient(ambientCanvas) : null;
  const fx = new window.RelicFX(fxCanvas, fxCanvasBack);

  /* ---------- 工具 ---------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const iconFor = (relic) => ICONS[relic.iconFile] || '';
  const catStyle = (cat) => '--crgb:' + TASTE[cat].rgb + ';--cglow:' + TASTE[cat].glowRgb + ';';

  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-show'), 2300);
  }

  function haptic(pattern) {
    if (!state.soundOn) return;
    if (navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (err) { /* ignore */ }
    }
  }

  function randomIndex() {
    if (window.crypto && window.crypto.getRandomValues) {
      const limit = Math.floor(0x100000000 / N) * N;
      const buf = new Uint32Array(1);
      let v;
      do {
        window.crypto.getRandomValues(buf);
        v = buf[0];
      } while (v >= limit);
      return v % N;
    }
    return Math.floor(Math.random() * N);
  }

  /* ---------- 背景星点 ---------- */
  function buildBackgroundStars() {
    let html = '';
    for (let i = 0; i < 30; i++) {
      const colors = ['#ffe9bb', '#d7ff7a', '#ffd0e0', '#bfefff', '#fff7e6'];
      html += '<i style="left:' + (Math.random() * 100).toFixed(2) + '%;top:' + (Math.random() * 100).toFixed(2) + '%;width:' +
        (1 + Math.random() * 1.8).toFixed(1) + 'px;height:' + (1 + Math.random() * 1.8).toFixed(1) + 'px;--c:' +
        colors[i % colors.length] + ';--o:' + (0.22 + Math.random() * 0.4).toFixed(2) + ';--dur:' + (3.4 + Math.random() * 4.2).toFixed(2) +
        's;--d:-' + (Math.random() * 5).toFixed(2) + 's;"></i>';
    }
    bgStars.innerHTML = html;
  }

  /* ---------- 外圈与转盘 ---------- */
  function buildFrame() {
    const C = 420;
    let ticks = '';
    for (let i = 0; i < 72; i++) {
      const deg = i * 5;
      const a = ((deg - 90) * Math.PI) / 180;
      const major = i % 6 === 0;
      const mid = i % 3 === 0;
      const r1 = major ? 409 : mid ? 412 : 414;
      const r2 = major ? 426 : mid ? 421 : 419;
      ticks += '<line x1="' + (C + Math.cos(a) * r1).toFixed(2) + '" y1="' + (C + Math.sin(a) * r1).toFixed(2) +
        '" x2="' + (C + Math.cos(a) * r2).toFixed(2) + '" y2="' + (C + Math.sin(a) * r2).toFixed(2) +
        '" stroke="' + (major ? '#ffe0a0' : '#e9b45c') + '" stroke-width="' + (major ? 2.2 : mid ? 1.3 : 1) +
        '" stroke-linecap="round" opacity="' + (major ? 0.9 : mid ? 0.55 : 0.38) + '"/>';
    }
    let studs = '';
    for (let i = 0; i < 12; i++) {
      const a = ((i * 30 - 90) * Math.PI) / 180;
      const major = i % 3 === 0;
      const r = 417.5;
      const x = C + Math.cos(a) * r;
      const y = C + Math.sin(a) * r;
      studs += '<g transform="translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') rotate(' + (i * 30) + ')">' +
        '<circle r="' + (major ? 3.6 : 2.5) + '" fill="' + (major ? '#ffe7ad' : '#caa05c') + '" stroke="#44280a" stroke-width="1.2"/>' +
        (major ? '<circle r="1.2" fill="#5d350e"/>' : '') + '</g>';
    }
    frameSvg.innerHTML =
      '<defs>' +
      '<linearGradient id="ringGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0c4"/><stop offset=".28" stop-color="#dca553"/><stop offset=".55" stop-color="#8b5a24"/><stop offset=".78" stop-color="#e9b45c"/><stop offset="1" stop-color="#fff0c4"/></linearGradient>' +
      '<linearGradient id="goldStroke" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0c4"/><stop offset=".35" stop-color="#dcab5d"/><stop offset=".7" stop-color="#9d6c2d"/><stop offset="1" stop-color="#f1c778"/></linearGradient>' +
      '<radialGradient id="frameGlow" cx=".5" cy=".5" r=".5"><stop offset=".86" stop-color="#e9b45c" stop-opacity="0"/><stop offset=".97" stop-color="#e9b45c" stop-opacity=".08"/><stop offset="1" stop-color="#e9b45c" stop-opacity="0"/></radialGradient>' +
      '</defs>' +
      '<circle cx="420" cy="420" r="419" fill="url(#frameGlow)"/>' +
      '<circle cx="420" cy="420" r="440" fill="none" stroke="rgba(233,180,92,.07)" stroke-width="1"/>' +
      '<circle cx="420" cy="420" r="434" fill="none" stroke="rgba(233,180,92,.16)" stroke-width="1" stroke-dasharray="1 7" stroke-linecap="round"/>' +
      '<g>' + ticks + '</g>' +
      '<circle cx="420" cy="420" r="426" fill="none" stroke="url(#ringGold)" stroke-width="2.8"/>' +
      '<circle cx="420" cy="420" r="408" fill="none" stroke="rgba(233,180,92,.48)" stroke-width="1.2"/>' +
      '<circle cx="420" cy="420" r="404" fill="none" stroke="rgba(8,17,14,.9)" stroke-width="5"/>' +
      '<g>' + studs + '</g>';
  }

  function buildWheel() {
    const C = 400;
    const R = 358;
    const ICON_R = 270;
    const PALETTE = {
      wild: ['#143b2a', '#1c4833'],
      dark: ['#2b1941', '#36214f'],
      snack: ['#3f2b15', '#4c351a'],
      fruit: ['#441d2d', '#532435']
    };
    let body = '';
    let dividers = '';
    let arcs = '';
    let icons = '';

    for (let i = 0; i < N; i++) {
      const relic = RELICS[i];
      const cat = relic.category;
      const a0 = ((i * SEG - 90) * Math.PI) / 180;
      const a1 = (((i + 1) * SEG - 90) * Math.PI) / 180;
      const x0 = C + R * Math.cos(a0);
      const y0 = C + R * Math.sin(a0);
      const x1 = C + R * Math.cos(a1);
      const y1 = C + R * Math.sin(a1);
      body += '<path d="M ' + C + ' ' + C + ' L ' + x0.toFixed(2) + ' ' + y0.toFixed(2) +
        ' A ' + R + ' ' + R + ' 0 0 1 ' + x1.toFixed(2) + ' ' + y1.toFixed(2) + ' Z" fill="' +
        PALETTE[cat][i % 2] + '" stroke="rgba(247,226,185,.16)" stroke-width="1.1"/>';

      // 外缘的品类色带
      const br = 344;
      const ba0 = (((i * SEG + 1.4) - 90) * Math.PI) / 180;
      const ba1 = ((((i + 1) * SEG - 1.4) - 90) * Math.PI) / 180;
      arcs += '<path d="M ' + (C + br * Math.cos(ba0)).toFixed(2) + ' ' + (C + br * Math.sin(ba0)).toFixed(2) +
        ' A ' + br + ' ' + br + ' 0 0 1 ' + (C + br * Math.cos(ba1)).toFixed(2) + ' ' + (C + br * Math.sin(ba1)).toFixed(2) +
        '" fill="none" stroke="' + CATS[cat].color + '" stroke-width="4.2" stroke-linecap="round" opacity=".82"/>';

      // 分隔线
      dividers += '<line x1="' + (C + 126 * Math.cos(a0)).toFixed(2) + '" y1="' + (C + 126 * Math.sin(a0)).toFixed(2) +
        '" x2="' + (C + (R - 2) * Math.cos(a0)).toFixed(2) + '" y2="' + (C + (R - 2) * Math.sin(a0)).toFixed(2) +
        '" stroke="rgba(255,235,195,.22)" stroke-width="1.1"/>';

      // 图标
      const mid = ((i + 0.5) * SEG - 90) * Math.PI / 180;
      const ix = C + ICON_R * Math.cos(mid);
      const iy = C + ICON_R * Math.sin(mid);
      const rot = (i + 0.5) * SEG;
      icons += '<g transform="translate(' + ix.toFixed(2) + ' ' + iy.toFixed(2) + ') rotate(' + rot.toFixed(2) + ')">' +
        '<circle r="29" fill="rgba(4,10,9,.68)" stroke="rgba(' + TASTE[cat].rgb + ',.58)" stroke-width="1.6"/>' +
        '<circle r="32.5" fill="none" stroke="rgba(' + TASTE[cat].rgb + ',.14)" stroke-width="1"/>' +
        '<image href="' + iconFor(relic) + '" x="-23" y="-23" width="46" height="46" preserveAspectRatio="xMidYMid meet"/>' +
        '</g>';
    }

    wheelSvg.innerHTML =
      '<defs>' +
      '<radialGradient id="wShade" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#020605" stop-opacity=".96"/><stop offset=".3" stop-color="#020605" stop-opacity=".7"/><stop offset=".62" stop-color="#020605" stop-opacity="0"/><stop offset=".86" stop-color="#020605" stop-opacity="0"/><stop offset="1" stop-color="#020605" stop-opacity=".5"/></radialGradient>' +
      '<radialGradient id="hubWell" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#1d2b24"/><stop offset=".72" stop-color="#0c1714"/><stop offset="1" stop-color="#060d0b"/></radialGradient>' +
      '<linearGradient id="rimGoldW" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0c4"/><stop offset=".28" stop-color="#dba553"/><stop offset=".56" stop-color="#8a5924"/><stop offset=".8" stop-color="#e9b45c"/><stop offset="1" stop-color="#fff0c4"/></linearGradient>' +
      '<radialGradient id="rimLite" cx=".5" cy=".5" r=".5"><stop offset=".88" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></radialGradient>' +
      '</defs>' +
      '<circle cx="400" cy="400" r="362" fill="#08120f"/>' +
      '<g>' + body + '</g>' +
      '<g>' + dividers + '</g>' +
      '<circle cx="400" cy="400" r="360" fill="url(#wShade)"/>' +
      '<g>' + arcs + '</g>' +
      '<g>' + icons + '</g>' +
      '<circle cx="400" cy="400" r="360" fill="none" stroke="url(#rimGoldW)" stroke-width="4.2"/>' +
      '<circle cx="400" cy="400" r="352" fill="none" stroke="rgba(7,17,15,.55)" stroke-width="2"/>' +
      '<circle cx="400" cy="400" r="364" fill="none" stroke="#08110e" stroke-width="7"/>' +
      '<circle cx="400" cy="400" r="131" fill="url(#hubWell)" stroke="rgba(233,180,92,.74)" stroke-width="2.4"/>' +
      '<circle cx="400" cy="400" r="123" fill="none" stroke="rgba(233,180,92,.3)" stroke-width="1" stroke-dasharray="2.5 5.5"/>';
  }

  /* ---------- 风味入口 ---------- */
  function renderTasteNav() {
    tasteList.innerHTML = DATA.categories.map((c) => {
      const t = TASTE[c.key];
      return '<button type="button" class="taste-row" data-taste="' + c.key + '" style="' + catStyle(c.key) + '" aria-label="打开' + c.name + '图鉴，共 ' + c.count + ' 件">' +
        '<span class="taste-icon">' + t.icon + '</span>' +
        '<span class="taste-copy"><span class="taste-name">' + c.name + '</span><span class="taste-tag">' + c.tagline + '</span></span>' +
        '<span class="taste-count"><b>' + c.count + '</b>件</span></button>';
    }).join('');
    legend.innerHTML = DATA.categories.map((c) => {
      const t = TASTE[c.key];
      return '<button type="button" class="legend-pill" data-taste="' + c.key + '" style="' + catStyle(c.key) + '" aria-label="打开' + c.name + '图鉴，共 ' + c.count + ' 件">' +
        '<span class="legend-dot"></span><span>' + c.name + '</span><span class="legend-num">' + c.count + '</span></button>';
    }).join('');
  }

  function onTasteClick(e) {
    const btn = e.target.closest('[data-taste]');
    if (!btn) return;
    openDex({ filter: btn.getAttribute('data-taste') || 'all' });
  }

  /* ---------- 主题与氛围偏好 ---------- */
  function syncMoodUI() {
    themeCards.forEach((card) => card.setAttribute('aria-checked', String(card.getAttribute('data-theme') === state.theme)));
    sfxSwitch.setAttribute('aria-checked', String(state.soundOn));
    musicSwitch.setAttribute('aria-checked', String(state.musicOn));
    const pct = Math.round(state.volume * 100);
    volumeRange.value = String(pct);
    volumeRange.style.setProperty('--vol', pct + '%');
    volumeOut.textContent = pct + '%';
  }

  function applyTheme(theme, opts) {
    opts = opts || {};
    const next = theme === 'parchment' ? 'parchment' : 'gilded';
    const changed = document.documentElement.getAttribute('data-theme') !== next;
    state.theme = next;
    document.documentElement.setAttribute('data-theme', next);
    if (themeColorMeta) themeColorMeta.setAttribute('content', THEMES[next].color);
    if (colorSchemeMeta) colorSchemeMeta.setAttribute('content', next === 'parchment' ? 'light' : 'dark');
    if (ambient) ambient.setTheme(next);
    syncMoodUI();
    if (opts.persist !== false) saveState();
    if (opts.announce && changed) {
      themeFlash.classList.remove('is-pulsing');
      void themeFlash.offsetWidth;
      themeFlash.classList.add('is-pulsing');
      if (state.soundOn) {
        sound.ensure();
        sound.uiOn();
      }
      toast('主题已切换 · ' + THEMES[next].name);
    }
  }

  function openMood() {
    if (ui.revealOpen || ui.moodOpen) return;
    sound.ensure();
    if (state.musicOn) sound.startMusic();
    sound.uiOpen();
    ui.moodReturnFocus = document.activeElement;
    ui.moodOpen = true;
    syncMoodUI();
    mood.classList.add('is-open');
    mood.setAttribute('aria-hidden', 'false');
    syncInert();
    try { moodClose.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
  }

  function closeMood(opts) {
    opts = opts || {};
    if (!ui.moodOpen) return;
    ui.moodOpen = false;
    mood.classList.remove('is-open');
    mood.setAttribute('aria-hidden', 'true');
    syncInert();
    if (opts.restoreFocus !== false) {
      const f = ui.moodReturnFocus;
      if (f && document.contains(f) && !f.disabled && !f.inert) {
        try { f.focus({ preventScroll: true }); } catch (err) { moodBtn.focus({ preventScroll: true }); }
      } else {
        moodBtn.focus({ preventScroll: true });
      }
    }
  }

  function toggleSfx() {
    state.soundOn = !state.soundOn;
    sound.setMuted(!state.soundOn);
    saveState();
    if (state.soundOn) {
      sound.ensure();
      sound.uiOn();
      if (state.musicOn) sound.startMusic();
    }
    syncMoodUI();
    toast(state.soundOn ? '音效与震动已开启' : '音效与震动已关闭');
  }

  function toggleMusic() {
    state.musicOn = !state.musicOn;
    saveState();
    if (state.musicOn) {
      sound.ensure();
      sound.setMusicOn(true);
      toast('氛围配乐已开启 · 原创合成');
    } else {
      sound.setMusicOn(false);
      toast('氛围配乐已关闭');
    }
    syncMoodUI();
  }

  function onVolumeInput() {
    const v = clampVolume(Number(volumeRange.value) / 100);
    state.volume = v;
    sound.setVolume(v);
    const pct = Math.round(v * 100);
    volumeRange.style.setProperty('--vol', pct + '%');
    volumeOut.textContent = pct + '%';
  }

  /* ---------- 无障碍 / 焦点 ---------- */
  function syncInert() {
    const any = ui.dexOpen || ui.revealOpen || ui.moodOpen;
    page.inert = any;
    dex.inert = !(ui.dexOpen && !ui.revealOpen && !ui.moodOpen);
    mood.inert = !(ui.moodOpen && !ui.revealOpen);
    reveal.inert = !ui.revealOpen;
    document.documentElement.classList.toggle('is-locked', any);
  }
  function getFocusable(root) {
    return $$('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])', root).filter((el) => el.getClientRects().length > 0);
  }
  function trapFocus(e, root) {
    const nodes = getFocusable(root);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || !root.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (active === last || !root.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  }

  /* ---------- 图鉴 ---------- */
  function dexFilterList() {
    return [{ key: 'all', name: '全部', count: N, rgb: '233,180,92' }].concat(DATA.categories.map((c) => ({ key: c.key, name: c.name, count: c.count, rgb: TASTE[c.key].rgb })));
  }
  function renderDexFilters() {
    dexFilters.innerHTML = dexFilterList().map((f) =>
      '<button type="button" class="filter-chip" data-filter="' + f.key + '" aria-pressed="' + String(f.key === ui.dexFilter) + '" style="--crgb:' + f.rgb + '">' +
      '<span class="dot"></span>' + f.name + '<span class="n">' + f.count + '</span></button>').join('');
  }
  function dexCardHTML(r) {
    const cat = CATS[r.category];
    return '<button type="button" class="dex-card" data-id="' + r.id + '" style="' + catStyle(r.category) + '" aria-label="' +
      esc(r.name) + '，' + cat.name + '。点击查看效果并重播登场特效">' +
      '<span class="dex-icon"><img src="' + iconFor(r) + '" alt="" loading="lazy" draggable="false"></span>' +
      '<span class="dex-name">' + esc(r.name) + '</span>' +
      '<span class="dex-cat">' + TASTE[r.category].icon + cat.name + '</span>' +
      '<span class="dex-desc">' + esc(r.description) + '</span>' +
      '</button>';
  }
  function renderDex() {
    if (!dexFilters.children.length) renderDexFilters();
    $$('.filter-chip', dexFilters).forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-filter') === ui.dexFilter)));
    const list = ui.dexFilter === 'all' ? RELICS : RELICS.filter((r) => r.category === ui.dexFilter);
    dexGrid.innerHTML = list.length ? list.map(dexCardHTML).join('') : '<div class="dex-empty">这个风味暂时没有遗物。</div>';
  }
  function openDex(opts) {
    opts = opts || {};
    if (ui.revealOpen) return;
    sound.ensure();
    sound.uiOpen();
    ui.dexFilter = opts.filter || ui.dexFilter || 'all';
    ui.dexReturnFocus = opts.returnFocus || document.activeElement;
    ui.dexOpen = true;
    renderDex();
    dex.classList.add('is-open');
    dex.setAttribute('aria-hidden', 'false');
    syncInert();
    dexGrid.scrollTop = 0;
    dexClose.focus({ preventScroll: true });
  }
  function closeDex(opts) {
    opts = opts || {};
    if (!ui.dexOpen) return;
    ui.dexOpen = false;
    dex.classList.remove('is-open');
    dex.setAttribute('aria-hidden', 'true');
    syncInert();
    if (opts.restoreFocus !== false) {
      const f = ui.dexReturnFocus;
      if (f && document.contains(f) && !f.disabled && !f.inert) {
        try { f.focus({ preventScroll: true }); } catch (err) { dexBtn.focus(); }
      } else {
        dexBtn.focus({ preventScroll: true });
      }
    }
  }
  /* ---------- 揭晓 ---------- */
  function playRevealFx(relic) {
    if (!relic) return;
    const cat = relic.category;
    // 闪屏重触发
    fxFlash.classList.remove('is-burst');
    void fxFlash.offsetWidth;
    fxFlash.classList.add('is-burst');
    let center = null;
    const rect = lootIcon.getBoundingClientRect();
    if (rect.width > 0) center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    fx.start(cat, center);
    if (state.soundOn) {
      sound.ensure();
      sound.win(cat);
    }
    haptic(HAPTIC[cat] || [20, 30, 40]);
  }

  function openReveal(relic, opts) {
    if (!relic) return;
    opts = opts || {};
    if (spinState.active) return;
    const origin = opts.origin || 'spin';

    // 从图鉴进入：先记住图鉴状态并暂时收起
    const cameFromDex = ui.dexOpen;
    if (cameFromDex) {
      ui.dexScroll = dexGrid.scrollTop;
      ui.dexReturnTile = opts.returnTileId || (document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-id')) || null;
      ui.dexOpen = false;
      dex.classList.remove('is-open');
      dex.setAttribute('aria-hidden', 'true');
    } else {
      ui.revealReturnFocus = document.activeElement;
    }

    ui.revealOpen = true;
    ui.revealOrigin = origin;
    ui.revealFromDex = cameFromDex;
    ui.currentReveal = relic;
    const cat = CATS[relic.category];

    reveal.setAttribute('data-cat', relic.category);
    lootCat.innerHTML = TASTE[relic.category].icon + '<span>' + cat.name + '</span>';
    lootIcon.src = iconFor(relic);
    lootIcon.alt = relic.name + ' 图标';
    lootName.textContent = relic.name;
    lootEn.textContent = relic.en;
    lootDesc.textContent = relic.description;
    lootSource.href = relic.sourceUrl;
    lootSource.textContent = 'dood.gg 原页面';

    lootBadge.className = 'loot-badge';
    if (origin === 'spin') {
      revealKicker.textContent = 'RELIC FOUND';
      lootBadge.textContent = '命运揭晓';
      lootBadge.classList.add('is-flavor');
      lootPrimary.textContent = '收下遗物';
      lootSecondary.textContent = '再抽一次';
    } else {
      revealKicker.textContent = 'RELIC ARCHIVE';
      lootBadge.textContent = '图鉴浏览';
      lootBadge.classList.add('is-archive');
      lootPrimary.textContent = '返回图鉴';
      lootSecondary.textContent = '去转一次';
    }

    lootCard.classList.remove('is-entering');
    revealScroll.scrollTop = 0;
    reveal.classList.add('is-open');
    reveal.setAttribute('aria-hidden', 'false');
    syncInert();
    try { lootCard.focus({ preventScroll: true }); } catch (err) { lootPrimary.focus({ preventScroll: true }); }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!ui.revealOpen) return;
        playRevealFx(relic);
      });
    });
  }

  function closeReveal(action) {
    if (!ui.revealOpen) return;
    const relic = ui.currentReveal;
    const origin = ui.revealOrigin;
    const fromDex = ui.revealFromDex;
    action = action || 'close';
    ui.revealOpen = false;
    ui.currentReveal = null;
    fx.stop();
    reveal.classList.remove('is-open');
    reveal.setAttribute('aria-hidden', 'true');
    lootCard.classList.remove('is-entering');

    if (action === 'secondary') {
      // 不再回到图鉴，直接清场后再转
      ui.dexOpen = false;
      dex.classList.remove('is-open');
      dex.setAttribute('aria-hidden', 'true');
      syncInert();
      setTimeout(() => spin(), 260);
      return;
    }

    if (fromDex) {
      ui.dexOpen = true;
      renderDex();
      dex.classList.add('is-open');
      dex.setAttribute('aria-hidden', 'false');
      syncInert();
      dexGrid.scrollTop = ui.dexScroll || 0;
      const tile = ui.dexReturnTile ? dexGrid.querySelector('.dex-card[data-id="' + ui.dexReturnTile + '"]') : null;
      (tile || dexClose).focus({ preventScroll: true });
      return;
    }

    syncInert();
    if (origin === 'spin' && action === 'primary' && relic) {
      toast('已收下 · ' + relic.name);
    }
    const f = ui.revealReturnFocus;
    if (f && document.contains(f) && !f.disabled && !f.inert) {
      try { f.focus({ preventScroll: true }); } catch (err) { spinBtn.focus({ preventScroll: true }); }
    } else {
      spinBtn.focus({ preventScroll: true });
    }
  }

  function onReplayClick() {
    if (!ui.revealOpen || !ui.currentReveal) return;
    lootCard.classList.remove('is-entering');
    void lootCard.offsetWidth;
    lootCard.classList.add('is-entering');
    setTimeout(() => lootCard.classList.remove('is-entering'), 720);
    playRevealFx(ui.currentReveal);
  }

  /* ---------- 转动 ---------- */
  function setTicker(text, catKey) {
    tickerText.textContent = text;
    if (catKey && TASTE[catKey]) {
      tickerDot.style.background = 'rgb(' + TASTE[catKey].rgb + ')';
      tickerDot.style.boxShadow = '0 0 10px rgba(' + TASTE[catKey].rgb + ',.8)';
    } else {
      tickerDot.style.background = '';
      tickerDot.style.boxShadow = '';
    }
  }

  function setSpinning(on) {
    spinState.active = on;
    wheelStage.classList.toggle('is-spinning', on);
    hubBtn.disabled = on;
    spinBtn.disabled = on;
    hubLabel.textContent = on ? '…' : '转动';
    spinLabel.textContent = on ? '命运转动中' : '开始转动';
    spinBtn.setAttribute('aria-busy', String(on));
    hubBtn.setAttribute('aria-label', on ? '转盘正在转动' : '转动转盘');
    spinBtn.setAttribute('aria-label', on ? '转盘正在转动' : '开始转动转盘');
  }

  function pointerIndex(rotation) {
    const angle = ((-rotation % 360) + 360) % 360;
    return Math.floor(angle / SEG) % N;
  }

  function spin(forceIndex) {
    if (spinState.active) return;
    // 极端情况：如果还开着遮罩，先干净地收起
    if (ui.revealOpen) {
      fx.stop();
      ui.revealOpen = false;
      reveal.classList.remove('is-open');
      reveal.setAttribute('aria-hidden', 'true');
      ui.dexOpen = false;
      dex.classList.remove('is-open');
      dex.setAttribute('aria-hidden', 'true');
      syncInert();
    }
    if (ui.dexOpen) closeDex({ restoreFocus: false });
    if (ui.moodOpen) closeMood({ restoreFocus: false });
    sound.ensure();
    haptic([12]);

    const winner = Number.isInteger(forceIndex) ? ((forceIndex % N) + N) % N : randomIndex();
    const jitter = (Math.random() * 2 - 1) * 0.26;
    const startRot = spinState.rotation;
    const base = -(winner * SEG + SEG / 2 + jitter * SEG);
    const deltaMod = ((base - startRot) % 360 + 360) % 360;
    const turns = REDUCED ? 1 : 6 + Math.floor(Math.random() * 2);
    const total = turns * 360 + deltaMod;
    const duration = REDUCED ? 1100 : 5600 + Math.random() * 500;
    const startTime = performance.now();

    setSpinning(true);
    sound.spinStart();
    spinState.lastTick = 0;
    spinState.lastIndex = -1;

    const ease = (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2);

    function frame(now) {
      if (!spinState.active) return;
      const t = Math.min(1, Math.max(0, (now - startTime) / duration));
      const rot = startRot + total * ease(t);
      spinState.rotation = rot;
      wheelDisc.style.transform = 'rotate(' + rot.toFixed(3) + 'deg)';
      const idx = pointerIndex(rot);
      if (idx !== spinState.lastIndex) {
        spinState.lastIndex = idx;
        const r = RELICS[idx];
        setTicker(r.name, r.category);
        if (t > 0.015 && (now - spinState.lastTick > (t < 0.72 ? 52 : 0))) {
          spinState.lastTick = now;
          sound.tick(1 - t);
        }
      }
      if (t < 1) {
        spinState.raf = requestAnimationFrame(frame);
      } else {
        finishSpin(winner);
      }
    }
    spinState.raf = requestAnimationFrame(frame);
  }

  function finishSpin(winner) {
    const relic = RELICS[winner];
    setSpinning(false);
    spinState.rotation = ((spinState.rotation % 360) + 360) % 360;
    wheelDisc.style.transform = 'rotate(' + spinState.rotation.toFixed(3) + 'deg)';
    setTicker(relic.name, relic.category);
    sound.spinStop();
    const delay = REDUCED ? 120 : 360;
    setTimeout(() => {
      if (!spinState.active && !ui.revealOpen && !ui.dexOpen && !ui.moodOpen) {
        openReveal(relic, { origin: 'spin' });
      }
    }, delay);
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    hubBtn.addEventListener('click', () => spin());
    spinBtn.addEventListener('click', () => spin());
    moodBtn.addEventListener('click', openMood);
    dexBtn.addEventListener('click', () => openDex({ filter: ui.dexFilter }));
    dexClose.addEventListener('click', () => closeDex());
    revealClose.addEventListener('click', () => closeReveal('close'));
    replayBtn.addEventListener('click', onReplayClick);
    lootPrimary.addEventListener('click', () => closeReveal('primary'));
    lootSecondary.addEventListener('click', () => closeReveal('secondary'));

    tasteList.addEventListener('click', onTasteClick);
    legend.addEventListener('click', onTasteClick);

    dexFilters.addEventListener('click', (e) => {
      const chip = e.target.closest('.filter-chip');
      if (!chip) return;
      ui.dexFilter = chip.getAttribute('data-filter') || 'all';
      renderDex();
      dexGrid.scrollTop = 0;
      sound.ensure();
      sound.tick(0.5);
    });
    dexGrid.addEventListener('click', (e) => {
      const tile = e.target.closest('.dex-card');
      if (!tile) return;
      const relic = BY_ID.get(tile.getAttribute('data-id'));
      if (relic) openReveal(relic, { origin: 'dex', returnTileId: relic.id });
    });

    dex.addEventListener('click', (e) => {
      if (e.target === dex) closeDex();
    });
    // 点击揭晓背景不关闭，避免误触；仅按钮 / Escape 关闭

    moodClose.addEventListener('click', () => closeMood());
    mood.addEventListener('click', (e) => {
      if (e.target === mood) closeMood();
    });
    themeGrid.addEventListener('click', (e) => {
      const card = e.target.closest('.theme-card');
      if (!card) return;
      const next = card.getAttribute('data-theme');
      if (next && next !== state.theme) applyTheme(next, { announce: true });
    });
    themeGrid.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const cur = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.theme-card') : null;
      const idx = Math.max(0, themeCards.indexOf(cur));
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      const next = themeCards[(idx + dir + themeCards.length) % themeCards.length];
      if (!next) return;
      next.focus();
      const t = next.getAttribute('data-theme');
      if (t && t !== state.theme) applyTheme(t, { announce: true });
    });
    sfxSwitch.addEventListener('click', toggleSfx);
    musicSwitch.addEventListener('click', toggleMusic);
    volumeRange.addEventListener('input', onVolumeInput);
    volumeRange.addEventListener('change', () => {
      saveState();
      if (state.soundOn) {
        sound.ensure();
        sound.tick(0.55);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (ui.revealOpen) {
          e.preventDefault();
          closeReveal('close');
        } else if (ui.dexOpen) {
          e.preventDefault();
          closeDex();
        } else if (ui.moodOpen) {
          e.preventDefault();
          closeMood();
        }
        return;
      }
      if (e.key === 'Tab') {
        if (ui.revealOpen) trapFocus(e, reveal);
        else if (ui.dexOpen) trapFocus(e, dex);
        else if (ui.moodOpen) trapFocus(e, mood);
      }
    });

    // 第一次任意触摸时顺便唤醒音频上下文（不改变静音设置）
    document.addEventListener('pointerdown', function unlockOnce() {
      if (state.soundOn || state.musicOn) sound.ensure();
      if (state.musicOn) sound.startMusic();
      document.removeEventListener('pointerdown', unlockOnce);
    }, { passive: true });
  }

  /* ---------- 启动 ---------- */
  function init() {
    buildBackgroundStars();
    renderTasteNav();
    buildFrame();
    buildWheel();
    renderDexFilters();
    applyTheme(state.theme, { persist: false });
    if (ambient) {
      try { ambient.start(); } catch (err) { /* 氛围画布失败不影响转盘 */ }
    }
    syncInert();
    bindEvents();
    setTicker('命运在等你转动', null);

    // 调试 / 自动化测试接口（不影响普通使用）
    window.relicWheel = {
      relics: RELICS.map((r) => ({ id: r.id, name: r.name, en: r.en, description: r.description, category: r.category, wheelIndex: r.wheelIndex })),
      spin: function (forceIndex) { spin(forceIndex); },
      getState: function () {
        return {
          spinning: spinState.active,
          rotation: spinState.rotation,
          pointer: pointerIndex(spinState.rotation),
          revealOpen: ui.revealOpen,
          dexOpen: ui.dexOpen,
          moodOpen: ui.moodOpen,
          current: ui.currentReveal ? ui.currentReveal.id : null,
          origin: ui.revealOrigin,
          soundOn: state.soundOn,
          musicOn: state.musicOn,
          volume: state.volume,
          theme: state.theme,
          reduced: REDUCED
        };
      },
      openDex: function (filter) { openDex({ filter: filter || 'all' }); },
      closeDex: function () { closeDex(); },
      openMood: function () { openMood(); },
      closeMood: function () { closeMood(); },
      setTheme: function (theme) { applyTheme(theme, { announce: false }); },
      showRelic: function (idOrName, origin) {
        const r = BY_ID.get(idOrName) || BY_NAME.get(idOrName);
        if (!r) return;
        openReveal(r, { origin: origin === 'spin' ? 'spin' : 'dex' });
      },
      closeReveal: function (action) { closeReveal(action || 'close'); },
      getAudioState: function () {
        return {
          hasContext: !!sound.ctx,
          contextState: sound.ctx ? sound.ctx.state : 'none',
          musicPlaying: !!sound.musicPlaying,
          sfxMuted: !!sound.muted,
          volume: sound.volume
        };
      }
    };

    // PWA：HTTPS 或本机调试地址下注册 Service Worker，首次访问后即可离线打开
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      const registerSW = () => {
        navigator.serviceWorker.register('./sw.js').catch(() => { /* 某些浏览器/隐私模式可能拒绝，静默降级 */ });
      };
      if (document.readyState === 'complete') registerSW();
      else window.addEventListener('load', registerSW, { once: true });
    }
  }

  init();
})();
