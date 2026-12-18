// Real-touch interaction QA in normal-motion mode: tap the button, watch the wheel spin, browse the archive.
// Contract: 尖塔遗赠 — receiving a relic only closes the reveal with a toast; nothing is collected or counted.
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
const STATE_KEYS = ['spinning', 'rotation', 'pointer', 'revealOpen', 'dexOpen', 'moodOpen', 'current', 'origin', 'soundOn', 'musicOn', 'volume', 'theme', 'reduced'];
const PREF_KEYS = ['v', 'soundOn', 'musicOn', 'volume', 'theme'];
const OLD_UI_PROBE = `(() => ({
  bannedCopy: new RegExp(${JSON.stringify(BANNED_WORDS)}).test(document.body.textContent),
  recentEls: document.querySelectorAll('[id*="recent"], [class*="recent"]').length,
  oldIds: ['dexCount', 'dexProgressBar', 'resetBtn', 'recentDesktop', 'recentMobile'].filter((id) => document.getElementById(id)).length,
  stateEls: document.querySelectorAll('.dex-state, .dex-progress').length,
  owned: document.querySelectorAll('#dexGrid .is-owned, .dex-card.is-owned').length,
  lockedCards: document.querySelectorAll('#dexGrid .is-locked, .dex-card.is-locked').length
}))()`;
const STORE_PROBE = `(() => {
  const raw = localStorage.getItem('relic-wheel:v1');
  let val = null;
  try { val = raw === null ? null : JSON.parse(raw); } catch (err) { return { raw, parseError: String(err) }; }
  return { raw, val };
})()`;
const SAMPLE_CANVAS = `(() => {
  const c = document.getElementById('fxCanvas');
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 16) if (d[i] > 8) n++;
  return { sampledNonEmpty: n, w: c.width, h: c.height };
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

const browser = await launchEdge({ port: 9340 });
const cdp = browser.cdp;
try {
  await cdp.setViewport(390, 844, { mobile: true });
  await cdp.goto(url, 900);
  await cdp.eval(`localStorage.removeItem('relic-wheel:v1')`);
  await cdp.reload(700);
  const center = async (sel) => await cdp.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const tap = async (sel) => {
    const p = await center(sel);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, radiusX: 8, radiusY: 8, force: 1, id: 1 }] });
    await sleep(70);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  // 1) Tap the big CTA; check immediate feedback and the real spin-to-reveal flow.
  await tap('#spinBtn');
  await cdp.waitFor(`window.relicWheel.getState().spinning === true`, 1500, 30);
  const midState = await cdp.eval(`(() => ({ s: window.relicWheel.getState(), cls: document.getElementById('wheelStage').classList.contains('is-spinning'), hubDisabled: document.getElementById('hubBtn').disabled, spinDisabled: document.getElementById('spinBtn').disabled, label: document.getElementById('spinLabel').textContent, ticker: document.getElementById('tickerText').textContent, transform: document.getElementById('wheelDisc').style.transform, ariaBusy: document.getElementById('spinBtn').getAttribute('aria-busy') }))()`);
  check(midState.s.spinning && midState.cls && midState.hubDisabled && midState.spinDisabled && midState.label === '命运转动中' && midState.ariaBusy === 'true' && !midState.s.revealOpen, 'tapping 开始转动 starts the spin, disables both spin buttons and marks the CTA busy', midState);
  await sleep(2300);
  const later = await cdp.eval(`({ ticker: document.getElementById('tickerText').textContent, transform: document.getElementById('wheelDisc').style.transform, s: window.relicWheel.getState() })`);
  check(later.ticker !== midState.ticker && later.transform !== midState.transform && later.s.spinning, 'wheel is visibly rotating and the ticker cycles through relic names', { before: { ticker: midState.ticker, transform: midState.transform }, after: { ticker: later.ticker, transform: later.transform } });
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-spinning.png'));
  await cdp.waitFor(`window.relicWheel.getState().revealOpen`, 9000, 80);
  let focusInLoot = true;
  try { await cdp.waitFor(`(() => { const c = document.getElementById('lootCard'); return !!document.activeElement && c.contains(document.activeElement); })()`, 1500, 30); }
  catch (err) { focusInLoot = false; }
  const afterSpin = await cdp.eval(`(() => {
    const s = window.relicWheel.getState();
    const p = window.relicWheel.relics[s.pointer];
    const a = document.activeElement;
    return {
      s, pointerId: p ? p.id : null, name: document.getElementById('lootName').textContent, desc: document.getElementById('lootDesc').textContent,
      badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent,
      primary: document.getElementById('lootPrimary').textContent, secondary: document.getElementById('lootSecondary').textContent,
      ticker: document.getElementById('tickerText').textContent, activeInLoot: !!a && document.getElementById('lootCard').contains(a),
      activeId: a ? (a.id || a.className || a.tagName) : null, oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE}
    };
  })()`);
  check(afterSpin.s.revealOpen && !afterSpin.s.spinning && afterSpin.s.origin === 'spin' && afterSpin.s.current === afterSpin.pointerId && afterSpin.name === afterSpin.ticker && afterSpin.primary === '收下遗物' && afterSpin.secondary === '再抽一次' && afterSpin.badge === '命运揭晓' && afterSpin.kicker === 'RELIC FOUND' && afterSpin.activeInLoot && focusInLoot && afterSpin.oldUi.recentEls === 0 && afterSpin.oldUi.oldIds === 0 && afterSpin.oldUi.stateEls === 0 && !afterSpin.oldUi.bannedCopy && storeClean(afterSpin.store), 'real spin ends on the pointed relic and opens a 命运揭晓 reveal with focus inside the loot card', afterSpin);
  await sleep(1450);
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-reveal-after-real-spin.png'));

  // 2) Tap 收下遗物 → closes, toast only; no recent strip / collection / stats.
  await tap('#lootPrimary');
  await sleep(420);
  const closed = await cdp.eval(`(() => {
    const s = window.relicWheel.getState();
    return { s, toast: document.getElementById('toast').textContent, toastShown: document.getElementById('toast').classList.contains('is-show'), revealHidden: document.getElementById('reveal').getAttribute('aria-hidden'), locked: document.documentElement.classList.contains('is-locked'), inert: document.getElementById('page').inert, oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE} };
  })()`);
  check(!closed.s.revealOpen && closed.s.current === null && closed.toast === '已收下 · ' + afterSpin.name && closed.toastShown && closed.revealHidden === 'true' && !closed.locked && closed.inert === false, 'tapping 收下遗物 closes the reveal and shows the toast 已收下 · <name>', { want: '已收下 · ' + afterSpin.name, got: closed.toast, state: closed.s });
  check(closed.oldUi.recentEls === 0 && closed.oldUi.oldIds === 0 && closed.oldUi.stateEls === 0 && !closed.oldUi.bannedCopy && storeClean(closed.store), 'after 收下遗物 there is no recent strip / collection UI and localStorage has no collected or history', { oldUi: closed.oldUi, store: closed.store });

  // 3) Tap the hub to spin again; close with the top-right X.
  await tap('#hubBtn');
  await cdp.waitFor(`window.relicWheel.getState().spinning === true`, 1500, 30);
  check(true, 'tapping the wheel hub starts a spin');
  await cdp.waitFor(`window.relicWheel.getState().revealOpen`, 9000, 80);
  const second = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { s, badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent, primary: document.getElementById('lootPrimary').textContent, name: document.getElementById('lootName').textContent }; })()`);
  check(second.s.revealOpen && second.s.origin === 'spin' && second.badge === '命运揭晓' && second.kicker === 'RELIC FOUND' && second.primary === '收下遗物' && !!second.name, 'hub spin reveals another relic in normal 命运揭晓 mode', second);
  await sleep(650);
  await tap('#revealClose');
  await sleep(420);
  const afterClose = await cdp.eval(`({ s: window.relicWheel.getState(), hidden: document.getElementById('reveal').getAttribute('aria-hidden'), locked: document.documentElement.classList.contains('is-locked'), inert: document.getElementById('page').inert })`);
  check(!afterClose.s.revealOpen && afterClose.hidden === 'true' && !afterClose.locked && afterClose.inert === false, 'tapping the X closes the reveal and restores the page', afterClose);

  // 4) Tap 图鉴 → bottom sheet; scroll by touch; tap a visible card → archive detail → 返回图鉴 → close.
  await tap('#dexBtn');
  await sleep(450);
  const dex1 = await cdp.eval(`(() => {
    const g = document.getElementById('dexGrid');
    return { s: window.relicWheel.getState(), cards: document.querySelectorAll('.dex-card').length, hidden: document.getElementById('dex').getAttribute('aria-hidden'), oldUi: ${OLD_UI_PROBE}, sub: document.querySelector('.dex-sub').textContent, filters: Array.from(document.querySelectorAll('.filter-chip')).map((b) => b.textContent.trim()) };
  })()`);
  check(dex1.s.dexOpen && dex1.cards === 31 && dex1.hidden === 'false' && dex1.oldUi.owned === 0 && dex1.oldUi.lockedCards === 0 && dex1.oldUi.stateEls === 0 && dex1.oldUi.recentEls === 0 && !dex1.oldUi.bannedCopy, 'tapping 图鉴 opens the 31-card stat-free archive', dex1);
  const filterLabels = dex1.filters.map((s) => s.replace(/\s+/g, ''));
  check(JSON.stringify(filterLabels) === JSON.stringify(['全部31', '奇异野味7', '黑暗料理9', '休闲零食10', '多汁水果5']) && dex1.sub.includes('31 件遗物'), 'archive filters keep 31/7/9/10/5 and the static 31-relic subtitle', { filters: dex1.filters, sub: dex1.sub });
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-dex-real-open.png'));

  const grid = await cdp.eval(`(() => { const r = document.getElementById('dexGrid').getBoundingClientRect(); return { x: r.left + r.width / 2, y0: r.top + r.height * 0.72, y1: r.top + r.height * 0.36, top: r.top, bottom: r.bottom }; })()`);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: grid.x, y: grid.y0, radiusX: 8, radiusY: 8, force: 1, id: 1 }] });
  for (let i = 1; i <= 6; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: grid.x, y: grid.y0 + (grid.y1 - grid.y0) * i / 6, id: 1 }] });
    await sleep(35);
  }
  await sleep(180);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(650);
  const scrollTop = await cdp.eval(`document.getElementById('dexGrid').scrollTop`);
  check(scrollTop > 30, 'dex grid scrolls with a touch swipe', { scrollTop, grid });

  const cardPoint = await cdp.eval(`(() => {
    const g = document.getElementById('dexGrid');
    const gr = g.getBoundingClientRect();
    const cards = Array.from(document.querySelectorAll('.dex-card'));
    const c = cards.find((el) => { const r = el.getBoundingClientRect(); return r.top >= gr.top + 8 && r.bottom <= gr.bottom - 8; });
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, id: c.getAttribute('data-id'), name: c.querySelector('.dex-name').textContent, gridTop: g.scrollTop };
  })()`);
  check(!!cardPoint, 'a full relic card is visible after scrolling', cardPoint);
  if (cardPoint) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cardPoint.x, y: cardPoint.y, radiusX: 8, radiusY: 8, force: 1, id: 1 }] });
    await sleep(70);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(500);
    const fromDex = await cdp.eval(`(() => {
      const s = window.relicWheel.getState();
      return { s, name: document.getElementById('lootName').textContent, primary: document.getElementById('lootPrimary').textContent, secondary: document.getElementById('lootSecondary').textContent, badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent, oldUi: ${OLD_UI_PROBE} };
    })()`);
    check(fromDex.s.revealOpen && fromDex.s.origin === 'dex' && fromDex.s.current === cardPoint.id && !fromDex.s.dexOpen && fromDex.name === cardPoint.name && fromDex.primary === '返回图鉴' && fromDex.secondary === '去转一次' && fromDex.badge === '图鉴浏览' && fromDex.kicker === 'RELIC ARCHIVE' && fromDex.oldUi.stateEls === 0 && fromDex.oldUi.owned === 0 && fromDex.oldUi.lockedCards === 0, 'tapping a dex card opens its archive detail (图鉴浏览 / 返回图鉴)', fromDex);
    await sleep(650);
    await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-dex-detail.png'));
    await tap('#lootPrimary');
    await sleep(450);
    const backDex = await cdp.eval(`(() => {
      const s = window.relicWheel.getState();
      const g = document.getElementById('dexGrid');
      const a = document.activeElement;
      return { s, gridTop: g.scrollTop, cards: g.children.length, tileExists: !!g.querySelector('.dex-card[data-id="${cardPoint.id}"]'), focusIsTile: !!a && a.classList.contains('dex-card') && a.getAttribute('data-id') === ${JSON.stringify(cardPoint.id)}, active: a ? (a.id || a.className || a.tagName) : null, dexHidden: document.getElementById('dex').getAttribute('aria-hidden') };
    })()`);
    check(backDex.s.dexOpen && !backDex.s.revealOpen && backDex.cards === 31 && backDex.tileExists && Math.abs(backDex.gridTop - cardPoint.gridTop) <= 2 && backDex.focusIsTile && backDex.dexHidden === 'false', '返回图鉴 goes back to the scrolled grid with focus on the tapped card', backDex);
    await tap('#dexClose');
    await sleep(400);
    const dexClosed = await cdp.eval(`({ dexOpen: window.relicWheel.getState().dexOpen, locked: document.documentElement.classList.contains('is-locked'), inert: document.getElementById('page').inert, hidden: document.getElementById('dex').getAttribute('aria-hidden') })`);
    check(!dexClosed.dexOpen && !dexClosed.locked && dexClosed.inert === false && dexClosed.hidden === 'true', 'tapping the dex X closes it and unlocks the page', dexClosed);
  }

  // 5) Archive detail + 重播特效: the modal stays open, the card replays, and the front canvas still draws pixels.
  await cdp.eval(`window.relicWheel.showRelic('245-strawberry', 'dex')`);
  await sleep(700);
  const fx1 = await cdp.eval(SAMPLE_CANVAS);
  const archive1 = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { s, badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent, primary: document.getElementById('lootPrimary').textContent, secondary: document.getElementById('lootSecondary').textContent, name: document.getElementById('lootName').textContent }; })()`);
  check(fx1.sampledNonEmpty > 50 && archive1.s.revealOpen && archive1.s.origin === 'dex' && archive1.name === '草莓' && archive1.badge === '图鉴浏览' && archive1.kicker === 'RELIC ARCHIVE' && archive1.primary === '返回图鉴' && archive1.secondary === '去转一次', 'archive detail draws visible entrance particles on the front canvas', { fx1, archive1 });
  await tap('#replayBtn');
  await sleep(140);
  const replaying = await cdp.eval(`({ revealOpen: window.relicWheel.getState().revealOpen, entering: document.getElementById('lootCard').classList.contains('is-entering') })`);
  check(replaying.revealOpen && replaying.entering, 'tapping 重播特效 replays the card entrance and keeps the modal open', replaying);
  await sleep(620);
  const fx2 = await cdp.eval(SAMPLE_CANVAS);
  check(fx2.sampledNonEmpty > 50 && (await cdp.eval('window.relicWheel.getState().revealOpen')), 'replayed entrance keeps drawing particles on the front canvas', fx2);
  await cdp.eval(`window.relicWheel.closeReveal('close')`);
  await sleep(250);

  // 6) 氛围面板 with real touch: open, switch theme, toggle SFX/music, drag volume, close.
  await tap('#moodBtn');
  await sleep(520);
  const moodOpen = await cdp.eval(`(() => {
    const s = window.relicWheel.getState();
    const m = document.getElementById('mood');
    return { s, hidden: m.getAttribute('aria-hidden'), pageInert: document.getElementById('page').inert, moodInert: m.inert, active: document.activeElement && document.activeElement.id, attr: document.documentElement.getAttribute('data-theme'), switches: [document.getElementById('sfxSwitch').getAttribute('aria-checked'), document.getElementById('musicSwitch').getAttribute('aria-checked')] };
  })()`);
  check(moodOpen.s.moodOpen && moodOpen.hidden === 'false' && moodOpen.pageInert === true && moodOpen.moodInert === false && moodOpen.active === 'moodClose' && moodOpen.attr === 'gilded' && moodOpen.switches[0] === 'true' && moodOpen.switches[1] === 'false', 'tapping 氛围 opens the settings sheet with focus on close and default gilded / SFX-on / music-off', moodOpen);
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-mood-open.png'));

  await tap('.theme-card[data-theme="parchment"]');
  await sleep(720);
  const themed = await cdp.eval(`({ s: window.relicWheel.getState(), attr: document.documentElement.getAttribute('data-theme'), meta: document.getElementById('themeColorMeta').content, bodyBg: getComputedStyle(document.body).backgroundColor, store: ${STORE_PROBE}, checked: document.querySelector('.theme-card[aria-checked="true"]').getAttribute('data-theme') })`);
  check(themed.s.theme === 'parchment' && themed.attr === 'parchment' && themed.meta === '#efe3c9' && themed.bodyBg === 'rgb(239, 227, 201)' && themed.checked === 'parchment' && themed.store.val && themed.store.val.theme === 'parchment' && storeClean(themed.store), 'tapping 羊皮纸 recolours the page and persists theme:parchment', themed);
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-mood-parchment.png'));

  await tap('#musicSwitch');
  await sleep(340);
  const musicOn = await cdp.eval(`({ s: window.relicWheel.getState(), music: document.getElementById('musicSwitch').getAttribute('aria-checked'), sfx: document.getElementById('sfxSwitch').getAttribute('aria-checked'), toast: document.getElementById('toast').textContent, store: ${STORE_PROBE} })`);
  check(musicOn.s.musicOn === true && musicOn.music === 'true' && musicOn.sfx === 'true' && musicOn.toast.includes('原创合成') && musicOn.store.val && musicOn.store.val.musicOn === true && storeClean(musicOn.store), 'tapping 氛围配乐 starts the original synthetic BGM, keeps SFX on and persists musicOn:true', musicOn);

  await tap('#sfxSwitch');
  await sleep(220);
  const sfxOff = await cdp.eval(`({ s: window.relicWheel.getState(), sfx: document.getElementById('sfxSwitch').getAttribute('aria-checked'), music: document.getElementById('musicSwitch').getAttribute('aria-checked'), store: ${STORE_PROBE} })`);
  check(sfxOff.s.soundOn === false && sfxOff.s.musicOn === true && sfxOff.sfx === 'false' && sfxOff.music === 'true' && sfxOff.store.val.soundOn === false && sfxOff.store.val.musicOn === true, 'tapping 音效与震动 turns SFX off without stopping the BGM', sfxOff);
  await tap('#sfxSwitch');
  await sleep(220);

  const range = await cdp.eval(`(() => { const r = document.getElementById('volumeRange').getBoundingClientRect(); return { left: r.left, width: r.width, y: r.top + r.height / 2, fromX: r.left + r.width * 0.65, toX: r.left + r.width * 0.3 }; })()`);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: range.fromX, y: range.y, radiusX: 10, radiusY: 10, force: 1, id: 1 }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: range.fromX + (range.toX - range.fromX) * i / 8, y: range.y, id: 1 }] });
    await sleep(24);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(280);
  const vol = await cdp.eval(`({ s: window.relicWheel.getState(), val: document.getElementById('volumeRange').value, out: document.getElementById('volumeOut').textContent, store: ${STORE_PROBE} })`);
  const dragged = Math.abs(vol.s.volume - Number(vol.val) / 100) < 0.011 && vol.out === vol.val + '%' && vol.store.val && Math.abs(vol.store.val.volume - vol.s.volume) < 0.0001;
  check(vol.s.volume > 0.18 && vol.s.volume < 0.45 && dragged && storeClean(vol.store), 'touch-dragging the volume slider changes volume, percentage readout and persisted volume', { range, vol });

  await tap('#musicSwitch');
  await sleep(250);
  await tap('#moodClose');
  await sleep(480);
  const moodClosed = await cdp.eval(`({ s: window.relicWheel.getState(), hidden: document.getElementById('mood').getAttribute('aria-hidden'), active: document.activeElement && document.activeElement.id, pageInert: document.getElementById('page').inert, store: ${STORE_PROBE} })`);
  check(!moodClosed.s.moodOpen && moodClosed.hidden === 'true' && moodClosed.active === 'moodBtn' && moodClosed.pageInert === false && storeClean(moodClosed.store) && moodClosed.store.val && moodClosed.store.val.theme === 'parchment' && moodClosed.store.val.soundOn === true && moodClosed.store.val.musicOn === false && Math.abs(moodClosed.store.val.volume - vol.s.volume) < 0.0001, 'tapping the 氛围 X closes it, restores focus and persists the full v3 prefs object', moodClosed);

  // Switch back to gilded with touch so the final state is the default visual theme.
  await tap('#moodBtn');
  await sleep(420);
  await tap('.theme-card[data-theme="gilded"]');
  await sleep(360);
  await tap('#moodClose');
  await sleep(360);
  const backGilded = await cdp.eval(`({ s: window.relicWheel.getState(), attr: document.documentElement.getAttribute('data-theme'), store: ${STORE_PROBE}, pageInert: document.getElementById('page').inert })`);
  check(backGilded.s.theme === 'gilded' && backGilded.attr === 'gilded' && backGilded.pageInert === false && storeClean(backGilded.store) && backGilded.store.val.theme === 'gilded', 'tapping 鎏金星夜 switches back to the default theme', backGilded);

  const final = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { s, keys: Object.keys(s), resetAll: typeof window.relicWheel.resetAll, oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE}, revealOpen: s.revealOpen, dexOpen: s.dexOpen }; })()`);
  check(final.keys.slice().sort().join(',') === STATE_KEYS.slice().sort().join(',') && !('collected' in final.s) && !('history' in final.s) && final.resetAll === 'undefined' && final.oldUi.recentEls === 0 && final.oldUi.oldIds === 0 && final.oldUi.stateEls === 0 && !final.oldUi.bannedCopy && storeClean(final.store) && !final.revealOpen && !final.dexOpen && !final.s.moodOpen, 'final state: stat-free API, full v3 prefs storage and no old collection UI / copy', final);
  check(cdp.exceptions.length === 0, 'no uncaught page exceptions during touch interactions', cdp.exceptions.slice(0, 5));
  check(cdp.logs.filter((x) => x.level === 'error').length === 0, 'no browser log errors during touch interactions', cdp.logs.filter((x) => x.level === 'error').slice(0, 5));
} finally {
  await browser.close();
}
console.log(fail.length ? '\nFAILED (' + fail.length + '): ' + fail.join(' | ') : '\nALL INTERACTION CHECKS PASSED');
process.exitCode = fail.length ? 1 : 0;
