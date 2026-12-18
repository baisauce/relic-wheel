// Real-touch interaction QA in normal-motion mode: tap the button, watch the wheel spin, tap the dialogs.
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
const browser = await launchEdge({ port: 9340 });
const cdp = browser.cdp;
try {
  await cdp.setViewport(390, 844, { mobile: true });
  await cdp.goto(url, 900);
  const center = async (sel) => await cdp.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const tap = async (sel) => {
    const p = await center(sel);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, radiusX: 8, radiusY: 8, force: 1, id: 1 }] });
    await sleep(70);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  // 1) Tap the big CTA; check immediate feedback and real spin-to-reveal flow.
  await tap('#spinBtn');
  await cdp.waitFor(`window.relicWheel.getState().spinning === true`, 1500, 30);
  const midState = await cdp.eval(`(() => ({ s: window.relicWheel.getState(), cls: document.getElementById('wheelStage').classList.contains('is-spinning'), hubDisabled: document.getElementById('hubBtn').disabled, spinDisabled: document.getElementById('spinBtn').disabled, label: document.getElementById('spinLabel').textContent, ticker: document.getElementById('tickerText').textContent, transform: document.getElementById('wheelDisc').style.transform, ariaBusy: document.getElementById('spinBtn').getAttribute('aria-busy'), sfx: typeof window.AudioContext !== 'undefined' }))()`);
  check(midState.s.spinning && midState.cls && midState.hubDisabled && midState.spinDisabled && midState.label === '命运转动中' && midState.ariaBusy === 'true', 'tapping 开始转动 starts the spin and disables both spin buttons', midState);
  await sleep(2300);
  const later = await cdp.eval(`({ ticker: document.getElementById('tickerText').textContent, transform: document.getElementById('wheelDisc').style.transform, s: window.relicWheel.getState() })`);
  check(later.ticker !== midState.ticker && later.transform !== midState.transform && later.s.spinning, 'wheel is visibly rotating and ticker cycles through relic names', { before: midState.ticker, after: later.ticker, transform: later.transform });
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-spinning.png'));
  await cdp.waitFor(`window.relicWheel.getState().revealOpen`, 9000, 80);
  const afterSpin = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { s, name: document.getElementById('lootName').textContent, desc: document.getElementById('lootDesc').textContent, badge: document.getElementById('lootBadge').textContent, primary: document.getElementById('lootPrimary').textContent, active: document.activeElement && document.activeElement.id, count: document.getElementById('dexCount').textContent, ticker: document.getElementById('tickerText').textContent }; })()`);
  check(afterSpin.s.collected.length === 1 && afterSpin.s.collected[0] === afterSpin.s.current && afterSpin.s.origin === 'spin' && afterSpin.primary === '收下遗物' && afterSpin.badge === '新收录' && afterSpin.active === 'lootCard' && afterSpin.count === '1/31', 'spin ends on the predicted relic, collects it and opens the reveal dialog', afterSpin);
  await sleep(1450);
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-reveal-after-real-spin.png'));

  // 2) Tap 收下遗物 → closes, toast + recent chip.
  await tap('#lootPrimary');
  await sleep(400);
  const closed = await cdp.eval(`({ s: window.relicWheel.getState(), toast: document.getElementById('toast').textContent, chips: document.querySelectorAll('#recentMobile .recent-chip').length, chipsDesktop: document.querySelectorAll('#recentDesktop .recent-chip').length, recentDesktopDisplay: getComputedStyle(document.getElementById('recentDesktop')).display, recentMobileDisplay: getComputedStyle(document.getElementById('recentMobile')).display, revealHidden: document.getElementById('reveal').getAttribute('aria-hidden'), locked: document.documentElement.classList.contains('is-locked'), inert: document.getElementById('page').inert })`);
  check(!closed.s.revealOpen && closed.s.collected.length === 1 && closed.chips === 1 && closed.toast.includes(afterSpin.name) && closed.revealHidden === 'true' && !closed.locked && closed.inert === false, 'tapping 收下遗物 closes the reveal, shows a toast and restores the page', closed);
  check(closed.recentDesktopDisplay === 'none' && closed.recentMobileDisplay === 'flex', 'recent strip appears only once (below the mobile wheel)', { recentDesktopDisplay: closed.recentDesktopDisplay, recentMobileDisplay: closed.recentMobileDisplay });

  // 3) Tap the hub to spin again; close with the top-right X.
  await tap('#hubBtn');
  await cdp.waitFor(`window.relicWheel.getState().spinning === true`, 1500, 30);
  check(true, 'tapping the wheel hub starts a spin');
  await cdp.waitFor(`window.relicWheel.getState().revealOpen`, 9000, 80);
  const second = await cdp.eval(`({ s: window.relicWheel.getState(), count: document.getElementById('dexCount').textContent, badge: document.getElementById('lootBadge').textContent })`);
  check(second.s.collected.length >= 1 && second.s.revealOpen && second.s.origin === 'spin', 'hub spin reveals a relic', second);
  await sleep(650);
  await tap('#revealClose');
  await sleep(420);
  const afterClose = await cdp.eval(`({ s: window.relicWheel.getState(), hidden: document.getElementById('reveal').getAttribute('aria-hidden'), locked: document.documentElement.classList.contains('is-locked') })`);
  check(!afterClose.s.revealOpen && afterClose.hidden === 'true' && !afterClose.locked, 'tapping the X closes the reveal', afterClose);

  // 4) Tap 图鉴 → bottom sheet; scroll the grid a bit by touch; tap a card → detail → 返回图鉴 → close.
  await tap('#dexBtn');
  await sleep(450);
  const dex1 = await cdp.eval(`({ s: window.relicWheel.getState(), cards: document.querySelectorAll('.dex-card').length, hidden: document.getElementById('dex').getAttribute('aria-hidden') })`);
  check(dex1.s.dexOpen && dex1.cards === 31 && dex1.hidden === 'false', 'tapping 图鉴 opens the 31-card collection', dex1);
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-dex-real-open.png'));
  const gridCenter = await center('#dexGrid');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gridCenter.x, y: gridCenter.y + 120, id: 1 }] });
  for (let i = 1; i <= 6; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: gridCenter.x, y: gridCenter.y + 120 - i * 30, id: 1 }] });
    await sleep(25);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(500);
  const scrollTop = await cdp.eval(`document.getElementById('dexGrid').scrollTop`);
  check(scrollTop > 30, 'dex grid scrolls with a touch swipe', scrollTop);
  // tap a visible card (the 4th card currently visible)
  const cardPoint = await cdp.eval(`(() => { const g = document.getElementById('dexGrid').getBoundingClientRect(); const cards = Array.from(document.querySelectorAll('.dex-card')); const c = cards.find(c => { const r = c.getBoundingClientRect(); return r.top >= g.top + 10 && r.bottom <= g.bottom - 10; }); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, id: c.dataset.id }; })()`);
  check(!!cardPoint, 'a full relic card is visible after scrolling', cardPoint);
  if (cardPoint) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cardPoint.x, y: cardPoint.y, id: 1 }] });
    await sleep(70);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(450);
    const fromDex = await cdp.eval(`({ s: window.relicWheel.getState(), primary: document.getElementById('lootPrimary').textContent, current: document.getElementById('lootName').textContent })`);
    check(fromDex.s.revealOpen && fromDex.s.origin === 'dex' && fromDex.s.current === cardPoint.id && fromDex.primary === '返回图鉴', 'tapping a dex card opens its detail in archive mode', fromDex);
    await sleep(650);
    await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-dex-detail.png'));
    await tap('#lootPrimary');
    await sleep(450);
    const backDex = await cdp.eval(`({ s: window.relicWheel.getState(), gridTop: document.getElementById('dexGrid').scrollTop })`);
    check(backDex.s.dexOpen && !backDex.s.revealOpen && backDex.gridTop > 30, '返回图鉴 goes back to the scrolled grid', backDex);
    await tap('#dexClose');
    await sleep(400);
    check(!(await cdp.eval('window.relicWheel.getState().dexOpen')), 'tapping the dex X closes it');
  }

  // 5) Tap 重播特效 inside a detail view: no errors, canvas should contain drawn pixels.
  await cdp.eval(`window.relicWheel.showRelic('245-strawberry','recent')`);
  await sleep(500);
  const fxPixels = await cdp.eval(`(() => { const c = document.getElementById('fxCanvas'); const ctx = c.getContext('2d'); const d = ctx.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 16) if (d[i] > 8) n++; return { sampledNonEmpty: n, w: c.width, h: c.height }; })()`);
  check(fxPixels.sampledNonEmpty > 50, 'front canvas has visible particles drawn', fxPixels);
  await cdp.eval(`window.relicWheel.closeReveal('close')`);

  check(cdp.exceptions.length === 0, 'no uncaught page exceptions during touch interactions', cdp.exceptions.slice(0, 5));
  check(cdp.logs.filter((x) => x.level === 'error').length === 0, 'no browser log errors during touch interactions', cdp.logs.filter((x) => x.level === 'error').slice(0, 5));
} finally {
  await browser.close();
}
console.log(fail.length ? '\nFAILED (' + fail.length + '): ' + fail.join(' | ') : '\nALL INTERACTION CHECKS PASSED');
process.exitCode = fail.length ? 1 : 0;
