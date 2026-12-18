// Functional QA: uses prefers-reduced-motion so every wheel result can be verified quickly.
// Contract: 尖塔遗赠 — a pure browsable archive; no collection, history or counters are kept.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchEdge, sleep } from './cdp-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2] || 'http://127.0.0.1:8787/';
const fail = [];
function check(cond, msg, extra) {
  if (cond) console.log('PASS ' + msg);
  else { console.log('FAIL ' + msg + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); fail.push(msg); }
}

const BANNED_WORDS = '已抽到|未抽到|最近抽到|重置图鉴|已收入图鉴|新收录|已收录';
const BANNED = new RegExp(BANNED_WORDS);
const STATE_KEYS = ['spinning', 'rotation', 'pointer', 'revealOpen', 'dexOpen', 'moodOpen', 'current', 'origin', 'soundOn', 'musicOn', 'volume', 'theme', 'reduced'];
const PREF_KEYS = ['v', 'soundOn', 'musicOn', 'volume', 'theme'];
const OLD_UI_PROBE = `(() => ({
  bannedCopy: new RegExp(${JSON.stringify(BANNED_WORDS)}).test(document.body.textContent),
  recentEls: document.querySelectorAll('[id*="recent"], [class*="recent"]').length,
  oldIds: ['dexCount', 'dexProgressBar', 'resetBtn', 'recentDesktop', 'recentMobile'].filter((id) => document.getElementById(id)).length,
  stateEls: document.querySelectorAll('.dex-state, .dex-progress').length,
  owned: document.querySelectorAll('#dexGrid .is-owned, .dex-card.is-owned').length,
  lockedCards: document.querySelectorAll('#dexGrid .is-locked, .dex-card.is-locked').length,
  hasResetAll: typeof window.relicWheel.resetAll !== 'undefined'
}))()`;
const STORE_PROBE = `(() => {
  const raw = localStorage.getItem('relic-wheel:v1');
  let val = null;
  try { val = raw === null ? null : JSON.parse(raw); } catch (err) { return { raw, parseError: String(err) }; }
  return { raw, val };
})()`;

function storeClean(s) {
  if (!s || s.parseError) return false;
  if (s.raw === null) return true;
  if (!s.val || typeof s.val !== 'object') return false;
  return s.val.v === 3 &&
    Object.keys(s.val).slice().sort().join(',') === PREF_KEYS.slice().sort().join(',') &&
    typeof s.val.soundOn === 'boolean' && typeof s.val.musicOn === 'boolean' &&
    typeof s.val.volume === 'number' && s.val.volume >= 0 && s.val.volume <= 1 &&
    (s.val.theme === 'gilded' || s.val.theme === 'parchment');
}

const browser = await launchEdge({ port: 9336 });
const { cdp } = browser;
try {
  await cdp.setViewport(390, 844, { mobile: true });
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await cdp.goto(url);
  // Each run uses a fresh temporary profile, but clean explicitly so an old version's stats can never leak in.
  await cdp.eval(`localStorage.removeItem('relic-wheel:v1')`);
  await cdp.reload(500);

  const boot = await cdp.eval(`(() => {
    const brand = document.querySelector('.brand-text strong');
    const brandEn = document.querySelector('.brand-text small');
    const h1 = document.querySelector('h1');
    const s = window.relicWheel.getState();
    return {
      s, title: document.title,
      brand: brand ? brand.textContent.trim() : null,
      brandEn: brandEn ? brandEn.textContent.trim() : null,
      h1text: h1 ? h1.textContent : null,
      n: window.relicWheel.relics.length,
      width: innerWidth,
      scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      moodLabel: document.getElementById('moodBtn').getAttribute('aria-label'),
      themeAttr: document.documentElement.getAttribute('data-theme'),
      stateKeys: Object.keys(s),
      hasResetAll: typeof window.relicWheel.resetAll !== 'undefined',
      oldUi: ${OLD_UI_PROBE},
      store: ${STORE_PROBE}
    };
  })()`);

  check(boot.s.reduced === true, 'reduced-motion emulation is active');
  check(boot.title.includes('尖塔遗赠') && !boot.title.includes('尖塔遗物转盘'), 'document.title carries the new product name 尖塔遗赠', boot.title);
  check(boot.brand === '尖塔遗赠' && boot.brandEn === 'SPIRE BEQUEST', 'header brand is 尖塔遗赠 / SPIRE BEQUEST', { brand: boot.brand, en: boot.brandEn });
  check(boot.h1text.replace(/\s+/g, '') === '今晚的尖塔遗赠', 'h1 reads 今晚的 / 尖塔遗赠', boot.h1text);
  check(boot.n === 31, '31 relics registered', boot.n);
  check(boot.s.spinning === false && boot.s.revealOpen === false && boot.s.dexOpen === false && boot.s.moodOpen === false && boot.s.current === null && boot.s.soundOn === true && boot.s.musicOn === false && Math.abs(boot.s.volume - 0.65) < 1e-9 && boot.s.theme === 'gilded' && boot.themeAttr === 'gilded', 'clean initial state with default gilded theme, SFX on, music off, volume 65%', boot.s);
  check(boot.moodLabel === '打开氛围与主题设置', 'topbar mood button has a descriptive aria-label', boot.moodLabel);
  check(boot.stateKeys.slice().sort().join(',') === STATE_KEYS.slice().sort().join(',') && !('collected' in boot.s) && !('history' in boot.s) && boot.hasResetAll === false, 'getState exposes the new stat-free API (no collected / history / resetAll)', { keys: boot.stateKeys, hasResetAll: boot.hasResetAll });
  check(boot.width === 390 && boot.scroll[0] === 390, 'no horizontal overflow on 390px mobile', boot.scroll);
  check(!boot.oldUi.bannedCopy && boot.oldUi.recentEls === 0 && boot.oldUi.oldIds === 0 && boot.oldUi.stateEls === 0 && boot.oldUi.owned === 0 && boot.oldUi.lockedCards === 0 && boot.oldUi.hasResetAll === false, 'old collection UI, counters and copy are gone from the landing screen', boot.oldUi);
  check(storeClean(boot.store) && boot.store.raw === null, 'localStorage starts empty', boot.store);

  // 0) Migrate a legacy v2 preference object: keep soundOn, add defaults, drop any leftover stats.
  await cdp.eval(`localStorage.setItem('relic-wheel:v1', JSON.stringify({ v: 2, soundOn: false, collected: ['032-bread'], history: ['032-bread'] }))`);
  await cdp.reload(500);
  const migrated = await cdp.eval(`({ s: window.relicWheel.getState(), store: ${STORE_PROBE} })`);
  check(migrated.s.soundOn === false && migrated.s.musicOn === false && Math.abs(migrated.s.volume - 0.65) < 1e-9 && migrated.s.theme === 'gilded' && storeClean(migrated.store) && migrated.store.val && migrated.store.val.soundOn === false && !('collected' in migrated.store.val) && !('history' in migrated.store.val), 'legacy v2 preferences migrate to v3 with defaults and no leftover stats', migrated);
  await cdp.eval(`localStorage.removeItem('relic-wheel:v1')`);
  await cdp.reload(500);

  const manifest = await cdp.eval(`(async () => {
    try { const res = await fetch('./manifest.webmanifest'); const j = await res.json(); return { ok: res.ok, name: j.name, short: j.short_name }; }
    catch (err) { return { error: String(err) }; }
  })()`);
  check(manifest.ok === true && manifest.name === '尖塔遗赠' && manifest.short === '尖塔遗赠', 'web manifest uses the new product name', manifest);

  const relics = await cdp.eval('window.relicWheel.relics');
  const badRelics = relics.filter((r, i) => !(typeof r.id === 'string' && r.id && typeof r.name === 'string' && r.name && typeof r.en === 'string' && r.en && typeof r.description === 'string' && r.description && typeof r.category === 'string' && Number.isInteger(r.wheelIndex) && r.wheelIndex === i));
  check(badRelics.length === 0, 'relics expose id / name / en / description / category / wheelIndex in wheel order', badRelics.slice(0, 2));
  const cats = await cdp.eval(`(() => { const out = {}; for (const r of window.relicWheel.relics) out[r.category] = (out[r.category] || 0) + 1; return out; })()`);
  check(cats.wild === 7 && cats.dark === 9 && cats.snack === 10 && cats.fruit === 5, 'category counts match the curated list (7/9/10/5)', cats);

  // 1) Force every one of the 31 wedges and verify the reveal against the exact relic.
  const labels = { wild: '奇异野味', dark: '黑暗料理', snack: '休闲零食', fruit: '多汁水果' };
  let allSpinsOk = true;
  const spinErrors = [];
  let storeSeenClean = true;
  for (let i = 0; i < relics.length; i++) {
    const exp = relics[i];
    await cdp.eval(`window.relicWheel.spin(${i})`);
    try {
      await cdp.waitFor(`(() => { const s = window.relicWheel.getState(); return s.revealOpen && !s.spinning && s.current === ${JSON.stringify(exp.id)}; })()`, 6000, 50);
    } catch (err) {
      spinErrors.push({ i, stage: 'reveal timeout', err: err.message });
      allSpinsOk = false;
      continue;
    }
    const r = await cdp.eval(`(() => {
      const s = window.relicWheel.getState();
      const icon = document.getElementById('lootIcon');
      return {
        s, name: document.getElementById('lootName').textContent, desc: document.getElementById('lootDesc').textContent,
        en: document.getElementById('lootEn').textContent, cat: document.getElementById('lootCat').textContent.trim(),
        badge: document.getElementById('lootBadge').textContent, primary: document.getElementById('lootPrimary').textContent,
        secondary: document.getElementById('lootSecondary').textContent, kicker: document.getElementById('revealKicker').textContent,
        iconOk: icon.complete && icon.naturalWidth > 0, hidden: document.getElementById('reveal').getAttribute('aria-hidden'),
        inert: document.getElementById('page').inert, ticker: document.getElementById('tickerText').textContent,
        oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE}
      };
    })()`);
    const ok = r.s.pointer === i && r.s.current === exp.id && r.s.origin === 'spin' && r.s.revealOpen && r.name === exp.name && r.desc === exp.description &&
      r.en === exp.en && r.cat === labels[exp.category] && r.iconOk && r.hidden === 'false' && r.inert === true &&
      r.primary === '收下遗物' && r.secondary === '再抽一次' && r.badge === '命运揭晓' && r.kicker === 'RELIC FOUND' &&
      r.ticker === exp.name && !r.oldUi.bannedCopy && r.oldUi.recentEls === 0 && r.oldUi.oldIds === 0 && r.oldUi.stateEls === 0 && storeClean(r.store);
    if (!ok) { allSpinsOk = false; spinErrors.push({ i, exp: { id: exp.id, name: exp.name, category: exp.category }, got: r }); }
    await cdp.eval(`window.relicWheel.closeReveal('close')`);
    await cdp.waitFor(`!window.relicWheel.getState().revealOpen`, 2000, 40);
    const st = await cdp.eval(STORE_PROBE);
    if (!storeClean(st)) { storeSeenClean = false; spinErrors.push({ i, stage: 'dirty storage', st }); }
  }
  check(allSpinsOk, 'all 31 forced spins land on the exact wedge and show the right name / EN / description / category / icon / 命运揭晓 labels', spinErrors.slice(0, 3));
  check(storeSeenClean, 'closing reveals never writes collected / history to localStorage', spinErrors.filter((e) => e.stage === 'dirty storage').slice(0, 3));

  // 2) 收下遗物 only closes + toasts; the same index can be "found" again without any collection state.
  const pick = relics[16];
  await cdp.eval(`window.relicWheel.spin(16)`);
  await cdp.waitFor(`(() => { const s = window.relicWheel.getState(); return s.revealOpen && s.current === ${JSON.stringify(pick.id)}; })()`, 6000, 50);
  await cdp.eval(`document.getElementById('lootPrimary').click()`);
  await sleep(200);
  const taken = await cdp.eval(`(() => {
    const s = window.relicWheel.getState();
    const toast = document.getElementById('toast');
    return {
      s, toast: toast.textContent, toastShown: toast.classList.contains('is-show'), revealHidden: document.getElementById('reveal').getAttribute('aria-hidden'),
      inert: document.getElementById('page').inert, activeId: document.activeElement && document.activeElement.id,
      oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE}
    };
  })()`);
  check(!taken.s.revealOpen && taken.s.current === null && taken.toast === '已收下 · ' + pick.name && taken.toastShown && taken.revealHidden === 'true' && taken.inert === false && !BANNED.test(taken.toast), '收下遗物 closes the reveal and shows exactly 已收下 · <name>', { want: '已收下 · ' + pick.name, got: taken.toast, state: taken.s });
  check(taken.oldUi.recentEls === 0 && taken.oldUi.stateEls === 0 && taken.oldUi.owned === 0 && !taken.oldUi.bannedCopy && storeClean(taken.store), 'after 收下遗物 the page has no recent strip / collection UI and storage has no stats', { oldUi: taken.oldUi, store: taken.store });

  await cdp.eval(`window.relicWheel.spin(16)`);
  await cdp.waitFor(`(() => { const s = window.relicWheel.getState(); return s.revealOpen && s.current === ${JSON.stringify(pick.id)}; })()`, 6000, 50);
  const again = await cdp.eval(`(() => {
    const s = window.relicWheel.getState();
    return { s, badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent, primary: document.getElementById('lootPrimary').textContent, secondary: document.getElementById('lootSecondary').textContent };
  })()`);
  check(again.s.revealOpen && again.s.origin === 'spin' && again.s.current === pick.id && again.badge === '命运揭晓' && again.kicker === 'RELIC FOUND' && again.primary === '收下遗物' && again.secondary === '再抽一次', 'spinning the same index again is still a normal 命运揭晓 reveal (no 再次相遇 / 新收录 state)', again);

  // "再抽一次" is still a plain fresh spin, unrelated to any collection.
  await cdp.eval(`document.getElementById('lootSecondary').click()`);
  await sleep(400);
  const betweenSpins = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { spinning: s.spinning, revealOpen: s.revealOpen, origin: s.origin }; })()`);
  check(betweenSpins.spinning && !betweenSpins.revealOpen, '再抽一次 closes the reveal and starts a fresh spin', betweenSpins);
  let respun = null;
  try {
    await cdp.waitFor(`(() => { const s = window.relicWheel.getState(); return s.revealOpen && s.origin === 'spin' && s.current && !s.spinning; })()`, 6000, 50);
    respun = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { s, badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent, primary: document.getElementById('lootPrimary').textContent, secondary: document.getElementById('lootSecondary').textContent }; })()`);
  } catch (err) { respun = { error: err.message }; }
  check(!!respun && respun.s && respun.s.revealOpen && respun.s.origin === 'spin' && respun.badge === '命运揭晓' && respun.kicker === 'RELIC FOUND' && respun.primary === '收下遗物' && respun.secondary === '再抽一次', '再抽一次 ends with a fresh 命运揭晓 reveal', respun);
  await cdp.eval(`window.relicWheel.closeReveal('close')`);
  await sleep(150);
  await cdp.waitFor(`!window.relicWheel.getState().revealOpen`, 2000, 40);

  // 3) Archive: 31 always-on cards, static filters, no ownership badges.
  await cdp.eval(`window.relicWheel.openDex()`);
  await sleep(350);
  const dexInfo = await cdp.eval(`(() => {
    const cards = Array.from(document.querySelectorAll('.dex-card'));
    return {
      open: window.relicWheel.getState().dexOpen,
      cards: cards.length,
      allVivid: cards.length === 31 && cards.every((c) => { const st = getComputedStyle(c); return !c.disabled && st.opacity === '1' && st.filter === 'none' && st.visibility === 'visible'; }),
      filters: Array.from(document.querySelectorAll('.filter-chip')).map((b) => b.textContent.trim()),
      sub: document.querySelector('.dex-sub').textContent,
      inert: document.getElementById('page').inert, hidden: document.getElementById('dex').getAttribute('aria-hidden'),
      oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE}
    };
  })()`);
  check(dexInfo.open && dexInfo.cards === 31 && dexInfo.inert && dexInfo.hidden === 'false' && dexInfo.oldUi.owned === 0 && dexInfo.oldUi.lockedCards === 0 && dexInfo.oldUi.stateEls === 0, 'dex opens with 31 cards and zero ownership/lock state', { cards: dexInfo.cards, oldUi: dexInfo.oldUi });
  check(dexInfo.allVivid, 'all 31 archive cards are enabled, full-colour buttons', dexInfo.allVivid);
  const filterLabels = dexInfo.filters.map((s) => s.replace(/\s+/g, ''));
  check(JSON.stringify(filterLabels) === JSON.stringify(['全部31', '奇异野味7', '黑暗料理9', '休闲零食10', '多汁水果5']), 'dex filters read 全部31 / 奇异野味7 / 黑暗料理9 / 休闲零食10 / 多汁水果5', dexInfo.filters);
  check(dexInfo.sub.includes('31 件遗物') && dexInfo.sub.includes('4 种风味') && !BANNED.test(dexInfo.sub) && !BANNED.test(await cdp.eval('document.body.textContent')), 'dex subtitle is the static 31-relic description and the page carries no old collection copy', dexInfo.sub);
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-dex-all.png'));

  let filterOk = true;
  const filterDetail = [];
  for (const f of ['wild', 'dark', 'snack', 'fruit', 'all']) {
    await cdp.eval(`document.querySelector('.filter-chip[data-filter="${f}"]').click()`);
    await sleep(90);
    const st = await cdp.eval(`(() => ({
      n: document.querySelectorAll('.dex-card').length,
      pressed: Array.from(document.querySelectorAll('.filter-chip')).filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('data-filter')),
      active: document.querySelector('.filter-chip[data-filter="${f}"]').getAttribute('aria-pressed')
    }))()`);
    const expected = f === 'all' ? 31 : cats[f];
    if (st.n !== expected || st.active !== 'true' || st.pressed.length !== 1 || st.pressed[0] !== f) { filterOk = false; filterDetail.push({ f, n: st.n, expected, pressed: st.pressed }); }
  }
  check(filterOk, 'all five dex filters select the right relics with exclusive aria-pressed', filterDetail);

  // 4) Scroll the grid, open a card as archive detail, then 返回图鉴 restores scroll + focus.
  await sleep(120);
  const picked = await cdp.eval(`(() => {
    const g = document.getElementById('dexGrid');
    g.scrollTop = Math.min(420, Math.max(0, g.scrollHeight - g.clientHeight));
    const gr = g.getBoundingClientRect();
    const cards = Array.from(document.querySelectorAll('.dex-card'));
    const c = cards.find((el) => { const r = el.getBoundingClientRect(); return r.top >= gr.top + 6 && r.bottom <= gr.bottom - 6; });
    if (!c) return { error: 'no fully visible card', scrollTop: g.scrollTop, scrollMax: g.scrollHeight - g.clientHeight };
    const before = g.scrollTop;
    c.click();
    return { id: c.getAttribute('data-id'), name: c.querySelector('.dex-name').textContent, scrollTop: before, scrollMax: g.scrollHeight - g.clientHeight };
  })()`);
  check(!!picked && !picked.error && picked.scrollTop > 0, 'dex grid scrolls before a card is opened', picked);
  const pickedId = picked && picked.id ? picked.id : '';
  const expPicked = relics.find((r) => r.id === pickedId) || {};
  await sleep(240);
  const fromDex = await cdp.eval(`(() => {
    const s = window.relicWheel.getState();
    return {
      s, name: document.getElementById('lootName').textContent, desc: document.getElementById('lootDesc').textContent, en: document.getElementById('lootEn').textContent,
      cat: document.getElementById('lootCat').textContent.trim(), primary: document.getElementById('lootPrimary').textContent, secondary: document.getElementById('lootSecondary').textContent,
      badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent,
      dexHidden: document.getElementById('dex').getAttribute('aria-hidden'), revealHidden: document.getElementById('reveal').getAttribute('aria-hidden'),
      inert: document.getElementById('page').inert, oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE}
    };
  })()`);
  check(fromDex.s.revealOpen && fromDex.s.origin === 'dex' && fromDex.s.current === pickedId && !fromDex.s.dexOpen && fromDex.name === expPicked.name && fromDex.desc === expPicked.description && fromDex.en === expPicked.en && fromDex.cat === labels[expPicked.category] && fromDex.primary === '返回图鉴' && fromDex.secondary === '去转一次' && fromDex.badge === '图鉴浏览' && fromDex.kicker === 'RELIC ARCHIVE' && fromDex.dexHidden === 'true' && fromDex.revealHidden === 'false' && fromDex.inert === true && !fromDex.oldUi.bannedCopy && fromDex.oldUi.recentEls === 0 && fromDex.oldUi.stateEls === 0 && storeClean(fromDex.store), 'tapping a dex card opens archive detail (origin dex, 图鉴浏览, 返回图鉴 / 去转一次)', fromDex);

  await cdp.eval(`document.getElementById('lootPrimary').click()`);
  await sleep(260);
  const returned = await cdp.eval(`(() => {
    const s = window.relicWheel.getState();
    const g = document.getElementById('dexGrid');
    const a = document.activeElement;
    const tile = g.querySelector('.dex-card[data-id="${pickedId}"]');
    return {
      s, cards: g.children.length, scrollTop: g.scrollTop, tileExists: !!tile,
      focusIsTile: !!a && a.classList.contains('dex-card') && a.getAttribute('data-id') === ${JSON.stringify(pickedId)},
      active: a ? (a.id || a.className || a.tagName) : null,
      dexHidden: document.getElementById('dex').getAttribute('aria-hidden'), revealHidden: document.getElementById('reveal').getAttribute('aria-hidden'), inert: document.getElementById('page').inert
    };
  })()`);
  check(returned.s.dexOpen && !returned.s.revealOpen && returned.cards === 31 && returned.tileExists && Math.abs(returned.scrollTop - (picked.scrollTop || 0)) <= 2 && returned.focusIsTile && returned.dexHidden === 'false' && returned.revealHidden === 'true' && returned.inert === true, '返回图鉴 returns to the same grid with scroll position and focus restored to the card', returned);

  await cdp.eval(`document.getElementById('dexClose').click()`);
  await sleep(260);
  const afterDex = await cdp.eval(`(() => { const s = window.relicWheel.getState(); const a = document.activeElement; return { s, dexHidden: document.getElementById('dex').getAttribute('aria-hidden'), inert: document.getElementById('page').inert, active: a ? (a.id || a.className || a.tagName) : null, focusInDex: document.getElementById('dex').contains(a) }; })()`);
  check(!afterDex.s.dexOpen && afterDex.dexHidden === 'true' && afterDex.inert === false && !afterDex.focusInDex, 'closing the dex restores the page and moves focus out of the dialog', afterDex);

  // 5) Keyboard: Escape closes the dex and the reveal.
  const pressEscape = async () => {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  };
  await cdp.eval(`window.relicWheel.openDex()`);
  await sleep(220);
  await pressEscape();
  await sleep(220);
  check(!(await cdp.eval('window.relicWheel.getState().dexOpen')), 'Escape closes the dex');
  await cdp.eval(`window.relicWheel.showRelic(${JSON.stringify(pick.name)}, 'spin')`);
  await sleep(220);
  await pressEscape();
  await sleep(220);
  check(!(await cdp.eval('window.relicWheel.getState().revealOpen')), 'Escape closes the reveal');

  // 6) Reload + theme / mood / SFX / music / volume preferences.
  await cdp.reload(600);
  const reloaded = await cdp.eval(`({ s: window.relicWheel.getState(), store: ${STORE_PROBE} })`);
  check(!reloaded.s.revealOpen && !reloaded.s.dexOpen && !reloaded.s.moodOpen && reloaded.s.current === null && storeClean(reloaded.store), 'reload returns to a clean archive landing state with stat-free storage', reloaded);

  // Open the mood panel from the 氛围 pill (focus it first so we can verify focus restoration).
  await cdp.eval(`document.getElementById('moodBtn').focus(); document.getElementById('moodBtn').click()`);
  await sleep(220);
  const mood = await cdp.eval(`(() => {
    const s = window.relicWheel.getState();
    const m = document.getElementById('mood');
    return {
      s, hidden: m.getAttribute('aria-hidden'), pageInert: document.getElementById('page').inert, moodInert: m.inert,
      active: document.activeElement && document.activeElement.id,
      cards: Array.from(document.querySelectorAll('.theme-card')).map((c) => [c.getAttribute('data-theme'), c.getAttribute('aria-checked')]),
      switches: [document.getElementById('sfxSwitch').getAttribute('aria-checked'), document.getElementById('musicSwitch').getAttribute('aria-checked')],
      volume: document.getElementById('volumeRange').value, out: document.getElementById('volumeOut').textContent,
      columns: getComputedStyle(document.getElementById('themeGrid')).gridTemplateColumns.split(' ').length
    };
  })()`);
  check(mood.s.moodOpen && mood.hidden === 'false' && mood.pageInert === true && mood.moodInert === false && mood.active === 'moodClose' && mood.columns === 2 &&
    mood.cards.length === 2 && mood.cards.some((c) => c[0] === 'gilded' && c[1] === 'true') && mood.cards.some((c) => c[0] === 'parchment' && c[1] === 'false') &&
    mood.switches[0] === 'true' && mood.switches[1] === 'false' && mood.volume === '65' && mood.out === '65%',
    '氛围 panel opens from the topbar with focus on close: two theme cards, gilded selected, SFX on, music off, volume 65%', mood);

  // Switch to parchment; verify immediate theme effect and persistence.
  await cdp.eval(`document.querySelector('.theme-card[data-theme="parchment"]').click()`);
  await sleep(250);
  const parch = await cdp.eval(`({
    s: window.relicWheel.getState(), attr: document.documentElement.getAttribute('data-theme'),
    meta: document.getElementById('themeColorMeta').content, scheme: document.querySelector('meta[name="color-scheme"]').content,
    stored: ${STORE_PROBE}, bodyBg: getComputedStyle(document.body).backgroundColor,
    titleBg: getComputedStyle(document.querySelector('.title-big')).backgroundImage,
    checked: Array.from(document.querySelectorAll('.theme-card')).filter((c) => c.getAttribute('aria-checked') === 'true').map((c) => c.getAttribute('data-theme')),
    flash: document.getElementById('themeFlash').classList.contains('is-pulsing')
  })`);
  check(parch.s.theme === 'parchment' && parch.attr === 'parchment' && parch.meta === '#efe3c9' && parch.scheme === 'light' &&
    parch.stored.val && parch.stored.val.theme === 'parchment' && storeClean(parch.stored) &&
    parch.bodyBg === 'rgb(239, 227, 201)' && parch.titleBg.includes('75, 49, 19') && !parch.titleBg.includes('255, 247, 230') &&
    parch.checked.length === 1 && parch.checked[0] === 'parchment' && parch.flash,
    'switching to 羊皮纸 immediately recolours the page (body + title), updates meta/color-scheme, flashes and persists theme:parchment', parch);

  await cdp.reload(600);
  const parchReload = await cdp.eval(`({ s: window.relicWheel.getState(), attr: document.documentElement.getAttribute('data-theme'), meta: document.getElementById('themeColorMeta').content, scheme: document.querySelector('meta[name="color-scheme"]').content, bodyBg: getComputedStyle(document.body).backgroundColor })`);
  check(parchReload.s.theme === 'parchment' && parchReload.attr === 'parchment' && parchReload.meta === '#efe3c9' && parchReload.scheme === 'light' && parchReload.bodyBg === 'rgb(239, 227, 201)', 'parchment theme persists across reload via the pre-paint bootstrap', parchReload);

  // Open 氛围 again and use the keyboard radio-group arrows to switch back to gilded.
  await cdp.eval(`document.getElementById('moodBtn').focus(); document.getElementById('moodBtn').click()`);
  await sleep(200);
  await cdp.eval(`document.querySelector('.theme-card[data-theme="parchment"]').focus()`);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  await sleep(180);
  const keyTheme = await cdp.eval(`({ s: window.relicWheel.getState(), attr: document.documentElement.getAttribute('data-theme'), focused: document.activeElement && document.activeElement.getAttribute('data-theme'), checked: document.querySelector('.theme-card[aria-checked="true"]').getAttribute('data-theme') })`);
  check(keyTheme.s.theme === 'gilded' && keyTheme.attr === 'gilded' && keyTheme.focused === 'gilded' && keyTheme.checked === 'gilded', 'ArrowLeft on the theme radiogroup switches back to 鎏金星夜 and keeps focus on that card', keyTheme);

  // Music on; SFX off should leave BGM on.
  await cdp.eval(`document.getElementById('musicSwitch').click()`);
  await sleep(300);
  const musicOn = await cdp.eval(`({ s: window.relicWheel.getState(), sfx: document.getElementById('sfxSwitch').getAttribute('aria-checked'), music: document.getElementById('musicSwitch').getAttribute('aria-checked'), store: ${STORE_PROBE}, toast: document.getElementById('toast').textContent, audioSupported: !!(window.AudioContext || window.webkitAudioContext), audio: window.relicWheel.getAudioState() })`);
  check(musicOn.s.musicOn === true && musicOn.music === 'true' && musicOn.sfx === 'true' && musicOn.store.val.musicOn === true && storeClean(musicOn.store) && musicOn.toast.includes('原创合成') && musicOn.audioSupported && musicOn.audio.hasContext && musicOn.audio.musicPlaying && musicOn.audio.contextState === 'running', '氛围配乐 switch starts the original synthetic BGM (AudioContext running, musicPlaying true) and persists musicOn:true', musicOn);

  await cdp.eval(`document.getElementById('sfxSwitch').click()`);
  await sleep(160);
  const sfxOff = await cdp.eval(`({ s: window.relicWheel.getState(), sfx: document.getElementById('sfxSwitch').getAttribute('aria-checked'), music: document.getElementById('musicSwitch').getAttribute('aria-checked'), store: ${STORE_PROBE}, toast: document.getElementById('toast').textContent, audio: window.relicWheel.getAudioState() })`);
  check(sfxOff.s.soundOn === false && sfxOff.s.musicOn === true && sfxOff.sfx === 'false' && sfxOff.music === 'true' && sfxOff.store.val.soundOn === false && sfxOff.store.val.musicOn === true && storeClean(sfxOff.store) && sfxOff.audio.musicPlaying === true && sfxOff.audio.sfxMuted === true, '音效与震动 switch only mutes SFX/haptics and leaves the BGM playing', sfxOff);
  await cdp.eval(`document.getElementById('sfxSwitch').click()`);
  await sleep(160);

  // Volume slider → 35%.
  await cdp.eval(`(() => { const r = document.getElementById('volumeRange'); r.value = '35'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(160);
  const vol = await cdp.eval(`({ s: window.relicWheel.getState(), out: document.getElementById('volumeOut').textContent, track: document.getElementById('volumeRange').style.getPropertyValue('--vol'), store: ${STORE_PROBE} })`);
  check(Math.abs(vol.s.volume - 0.35) < 1e-9 && vol.out === '35%' && vol.track === '35%' && vol.store.val.volume === 0.35 && storeClean(vol.store), 'volume slider updates state, readout and persisted volume (0.35)', vol);

  // Music off, close 氛围 with the X → focus returns to 氛围 pill, storage has exactly the v3 keys.
  await cdp.eval(`document.getElementById('musicSwitch').click()`);
  await sleep(170);
  await cdp.eval(`document.getElementById('moodClose').click()`);
  await sleep(280);
  const moodClosed = await cdp.eval(`({ s: window.relicWheel.getState(), hidden: document.getElementById('mood').getAttribute('aria-hidden'), pageInert: document.getElementById('page').inert, active: document.activeElement && document.activeElement.id, store: ${STORE_PROBE}, audio: window.relicWheel.getAudioState() })`);
  check(!moodClosed.s.moodOpen && moodClosed.hidden === 'true' && moodClosed.pageInert === false && moodClosed.active === 'moodBtn' && storeClean(moodClosed.store) && moodClosed.store.val && moodClosed.store.val.v === 3 && moodClosed.store.val.musicOn === false && moodClosed.store.val.soundOn === true && Math.abs(moodClosed.store.val.volume - 0.35) < 1e-9 && moodClosed.store.val.theme === 'gilded' && moodClosed.audio.musicPlaying === false, 'closing 氛围 stops BGM, restores focus and persists exactly {v:3, soundOn, musicOn, volume, theme}', moodClosed);

  await cdp.reload(600);
  const prefsReload = await cdp.eval(`({ s: window.relicWheel.getState(), store: ${STORE_PROBE}, attr: document.documentElement.getAttribute('data-theme'), active: document.activeElement && document.activeElement.id })`);
  check(prefsReload.s.theme === 'gilded' && prefsReload.attr === 'gilded' && prefsReload.s.musicOn === false && prefsReload.s.soundOn === true && Math.abs(prefsReload.s.volume - 0.35) < 1e-9 && prefsReload.store.val && prefsReload.store.val.volume === 0.35 && storeClean(prefsReload.store), 'theme / SFX / music / volume preferences persist after reload', prefsReload);

  // Escape closes 氛围 and returns focus to its trigger.
  await cdp.eval(`document.getElementById('moodBtn').focus(); document.getElementById('moodBtn').click()`);
  await sleep(200);
  await pressEscape();
  await sleep(220);
  const escMood = await cdp.eval(`({ s: window.relicWheel.getState(), hidden: document.getElementById('mood').getAttribute('aria-hidden'), active: document.activeElement && document.activeElement.id, pageInert: document.getElementById('page').inert })`);
  check(!escMood.s.moodOpen && escMood.hidden === 'true' && escMood.active === 'moodBtn' && escMood.pageInert === false, 'Escape closes 氛围 and restores focus to the 氛围 button', escMood);

  // 7) Service worker + offline reload (network off, HTTP cache disabled).
  const sw = await cdp.eval(`(async () => {
    try {
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('sw timeout')), 10000))]);
      return { active: !!reg.active, scope: reg.scope, controller: !!navigator.serviceWorker.controller };
    } catch (err) { return { error: String(err) }; }
  })()`);
  console.log('SW info before reload:', JSON.stringify(sw));
  check(sw.active === true && !sw.error, 'service worker is active and ready', sw);
  await cdp.reload(900);
  const sw2 = await cdp.eval(`(async () => ({ controller: !!navigator.serviceWorker.controller, caches: await caches.keys() }))()`);
  console.log('SW after reload:', JSON.stringify(sw2));

  // Leave a marker on the current document so a failed navigation can never pass by leaving the old page in place.
  await cdp.eval(`window.__qaOfflineMarker = 'old-document'`);
  const offlineEventsStart = cdp.events.length;
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  let navResult = null;
  try { navResult = await cdp.send('Page.navigate', { url }); }
  catch (err) { console.log('offline navigate note:', err.message); }
  console.log('offline navigate result:', JSON.stringify(navResult));
  let offlineInfo = null;
  try {
    await cdp.waitFor(`document.readyState === 'complete' && !!window.relicWheel`, 10000, 100);
    offlineInfo = await cdp.eval(`(() => {
      const s = window.relicWheel.getState();
      const nav = performance.getEntriesByType('navigation')[0];
      return { title: document.title, hasApp: true, brand: document.querySelector('.brand-text strong').textContent.trim(), s, oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE}, staleMarker: typeof window.__qaOfflineMarker !== 'undefined', navType: nav ? nav.type : null };
    })()`);
  } catch (err) { offlineInfo = { error: err.message }; }
  const offlineResponses = cdp.events.slice(offlineEventsStart).filter((e) => e.method === 'Network.responseReceived' && e.params.type === 'Document');
  const offlineDocServedBySw = offlineResponses.some((e) => e.params.response.fromServiceWorker === true);
  const offlineLoadingFailed = cdp.events.slice(offlineEventsStart).filter((e) => e.method === 'Network.loadingFailed').map((e) => e.params.errorText);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  check(!!offlineInfo && !offlineInfo.error && offlineInfo.hasApp === true && offlineInfo.staleMarker === false && offlineInfo.navType === 'navigate' && offlineDocServedBySw && offlineInfo.title.includes('尖塔遗赠') && offlineInfo.brand === '尖塔遗赠' && offlineInfo.s && !('collected' in offlineInfo.s) && !('history' in offlineInfo.s) && offlineInfo.oldUi.recentEls === 0 && offlineInfo.oldUi.oldIds === 0 && offlineInfo.oldUi.stateEls === 0 && !offlineInfo.oldUi.bannedCopy && storeClean(offlineInfo.store), 'offline reload (network off + HTTP cache disabled) is a fresh document served by the service worker and loads 尖塔遗赠', { offlineInfo, navResult, offlineDocServedBySw, offlineLoadingFailed });

  check(cdp.exceptions.length === 0, 'no uncaught page exceptions', cdp.exceptions.slice(0, 5));
  check(cdp.logs.filter((x) => x.level === 'error').length === 0, 'no browser log errors', cdp.logs.filter((x) => x.level === 'error').slice(0, 5));
} finally {
  await browser.close();
}
console.log(fail.length ? '\nFAILED (' + fail.length + '): ' + fail.join(' | ') : '\nALL FUNCTIONAL CHECKS PASSED');
process.exitCode = fail.length ? 1 : 0;
