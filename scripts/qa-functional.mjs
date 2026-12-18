// Functional QA: uses prefers-reduced-motion so every wheel result can be verified quickly.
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

const browser = await launchEdge({ port: 9336 });
const { cdp } = browser;
try {
  await cdp.setViewport(390, 844, { mobile: true });
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await cdp.goto(url);
  const boot = await cdp.eval(`(() => {
    const s = window.relicWheel.getState();
    return { s, reduced: s.reduced, n: window.relicWheel.relics.length, width: innerWidth, scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight], count: document.getElementById('dexCount').textContent, soundLabel: document.getElementById('soundBtn').getAttribute('aria-label') };
  })()`);
  check(boot.reduced === true, 'reduced-motion emulation is active');
  check(boot.n === 31, '31 relics registered', boot.n);
  check(boot.s.collected.length === 0 && !boot.s.revealOpen && !boot.s.dexOpen, 'clean initial state', boot.s);
  check(boot.width === 390 && boot.scroll[0] === 390, 'no horizontal overflow on 390px mobile', boot.scroll);
  check(boot.count === '0/31', 'initial counter 0/31', boot.count);
  const relics = await cdp.eval('window.relicWheel.relics');
  const cats = await cdp.eval(`(() => { const out = {}; for (const r of window.relicWheel.relics) out[r.category] = (out[r.category] || 0) + 1; return out; })()`);
  check(cats.wild === 7 && cats.dark === 9 && cats.snack === 10 && cats.fruit === 5, 'category counts match the curated list', cats);

  // 1) Spin through EVERY index and verify pointer, result identity, texts, icon, counters.
  const labels = { wild: '奇异野味', dark: '黑暗料理', snack: '休闲零食', fruit: '多汁水果' };
  let allSpinsOk = true;
  let spinErrors = [];
  for (let i = 0; i < relics.length; i++) {
    await cdp.eval(`window.relicWheel.spin(${i})`);
    try {
      await cdp.waitFor(`(() => { const s = window.relicWheel.getState(); return s.revealOpen && s.current; })()`, 5000, 60);
    } catch (e) {
      spinErrors.push({ i, stage: 'reveal timeout', err: e.message });
      allSpinsOk = false;
      continue;
    }
    const r = await cdp.eval(`(() => {
      const s = window.relicWheel.getState();
      const icon = document.getElementById('lootIcon');
      return { s, name: document.getElementById('lootName').textContent, desc: document.getElementById('lootDesc').textContent, en: document.getElementById('lootEn').textContent,
        cat: document.getElementById('lootCat').textContent.trim(), badge: document.getElementById('lootBadge').textContent, primary: document.getElementById('lootPrimary').textContent,
        iconOk: icon.complete && icon.naturalWidth > 0, iconSrc: icon.src.slice(0, 30), counter: document.getElementById('dexCount').textContent, hidden: document.getElementById('reveal').getAttribute('aria-hidden'), inert: document.getElementById('page').inert,
        ticker: document.getElementById('tickerText').textContent, origin: s.origin };
    })()`);
    const exp = relics[i];
    const ok = r.s.pointer === i && r.s.current === exp.id && r.name === exp.name && r.desc === exp.description && r.en === exp.en && r.cat === labels[exp.category] && r.iconOk && r.counter === (i + 1) + '/31' && r.hidden === 'false' && r.inert === true && r.primary === '收下遗物' && r.origin === 'spin' && r.badge === '新收录' && r.ticker === exp.name;
    if (!ok) { allSpinsOk = false; spinErrors.push({ i, exp, got: r }); }
    await cdp.eval(`window.relicWheel.closeReveal('close')`);
    await cdp.waitFor(`!window.relicWheel.getState().revealOpen`, 2000, 40);
  }
  check(allSpinsOk, 'all 31 forced spins land on the exact wedge and show name/effect/category/icon', spinErrors.slice(0, 3));
  const afterAll = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { collected: s.collected.length, history: s.history.length, counter: document.getElementById('dexCount').textContent, raw: JSON.parse(localStorage.getItem('relic-wheel:v1')).collected.length }; })()`);
  check(afterAll.collected === 31 && afterAll.counter === '31/31' && afterAll.raw === 31, 'all 31 are stored in the collection + localStorage', afterAll);

  // 2) DEX: grid, ownership, filter counts, screenshot.
  await cdp.eval(`window.relicWheel.openDex()`);
  await sleep(350);
  const dexInfo = await cdp.eval(`(() => ({ open: window.relicWheel.getState().dexOpen, cards: document.querySelectorAll('.dex-card').length, owned: document.querySelectorAll('.dex-card.is-owned').length, filters: Array.from(document.querySelectorAll('.filter-chip')).map(b => b.textContent.trim()), sub: document.getElementById('dexSub').textContent, inert: document.getElementById('page').inert, hidden: document.getElementById('dex').getAttribute('aria-hidden') }))()`);
  check(dexInfo.open && dexInfo.cards === 31 && dexInfo.owned === 31 && dexInfo.inert && dexInfo.hidden === 'false', 'dex opens with 31 owned cards', dexInfo);
  check(dexInfo.sub.includes('31') && dexInfo.sub.includes('31'), 'dex subtitle shows 31/31', dexInfo.sub);
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-dex-all.png'));
  let filterOk = true; const filterDetail = [];
  for (const f of ['wild', 'dark', 'snack', 'fruit', 'all']) {
    await cdp.eval(`document.querySelector('.filter-chip[data-filter="${f}"]').click()`);
    await sleep(90);
    const n = await cdp.eval(`document.querySelectorAll('.dex-card').length`);
    const expected = f === 'all' ? 31 : cats[f];
    const pressed = await cdp.eval(`document.querySelector('.filter-chip[data-filter="${f}"]').getAttribute('aria-pressed')`);
    if (n !== expected || pressed !== 'true') { filterOk = false; filterDetail.push({ f, n, expected, pressed }); }
  }
  check(filterOk, 'all five dex filters select the right relics', filterDetail);

  // 3) Reset (two-step) clears collection, history and storage.
  await cdp.eval(`document.getElementById('resetBtn').click()`);
  const armed = await cdp.eval(`({ text: document.getElementById('resetBtn').textContent, cls: document.getElementById('resetBtn').className })`);
  check(armed.text.includes('确认') && armed.cls.includes('is-confirm'), 'first reset click arms confirmation only', armed);
  await cdp.eval(`document.getElementById('resetBtn').click()`);
  await sleep(150);
  const afterReset = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { collected: s.collected.length, history: s.history.length, counter: document.getElementById('dexCount').textContent, cards: document.querySelectorAll('.dex-card').length, owned: document.querySelectorAll('.dex-card.is-owned').length, btn: document.getElementById('resetBtn').textContent, raw: JSON.parse(localStorage.getItem('relic-wheel:v1')).collected.length, recentEmpty: document.getElementById('recentDesktop').classList.contains('is-empty') }; })()`);
  check(afterReset.collected === 0 && afterReset.history === 0 && afterReset.counter === '0/31' && afterReset.cards === 31 && afterReset.owned === 0 && afterReset.btn === '重置图鉴' && afterReset.raw === 0 && afterReset.recentEmpty, 'second reset click clears collection, history and storage', afterReset);

  // 4) Dex → relic detail → back to dex (with scroll/focus) → close.
  await cdp.eval(`document.querySelector('.filter-chip[data-filter="wild"]').click()`);
  await sleep(100);
  const tileCount = await cdp.eval(`document.querySelectorAll('.dex-card').length`);
  check(tileCount === 7, 'wild filter shows 7 cards after reset', tileCount);
  await cdp.eval(`document.querySelector('.dex-card').click()`);
  await sleep(300);
  const fromDex = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { s, primary: document.getElementById('lootPrimary').textContent, secondary: document.getElementById('lootSecondary').textContent, badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent, dexHidden: document.getElementById('dex').getAttribute('aria-hidden') }; })()`);
  check(fromDex.s.revealOpen && fromDex.s.origin === 'dex' && !fromDex.s.dexOpen && fromDex.primary === '返回图鉴' && fromDex.secondary === '去转一次' && fromDex.badge === '图鉴浏览' && fromDex.dexHidden === 'true', 'tapping a dex card opens archive detail with correct action labels', fromDex);
  await cdp.eval(`document.getElementById('lootPrimary').click()`);
  await sleep(350);
  const returned = await cdp.eval(`(() => ({ s: window.relicWheel.getState(), dexHidden: document.getElementById('dex').getAttribute('aria-hidden'), cards: document.querySelectorAll('.dex-card').length, active: document.activeElement && document.activeElement.className, revealHidden: document.getElementById('reveal').getAttribute('aria-hidden') }))()`);
  check(!returned.s.revealOpen && returned.s.dexOpen && returned.dexHidden === 'false' && returned.cards === 7 && returned.revealHidden === 'true', '返回图鉴 returns to the filtered dex with state intact', returned);
  await cdp.eval(`document.getElementById('dexClose').click()`);
  await sleep(300);
  check(!(await cdp.eval('window.relicWheel.getState().dexOpen')), 'dex closes');

  // 5) Spin once more, collect, click recent-chip, replay, and "再抽一次" flow.
  await cdp.eval(`window.relicWheel.spin(16)`);
  await cdp.waitFor(`window.relicWheel.getState().revealOpen`, 5000, 60);
  const spin16 = await cdp.eval(`({ s: window.relicWheel.getState(), primary: document.getElementById('lootPrimary').textContent })`);
  check(spin16.s.current === relics[16].id && spin16.s.collected.length === 1 && spin16.primary === '收下遗物', 'single spin after reset collects one relic', spin16);
  await cdp.eval(`document.getElementById('lootPrimary').click()`);
  await sleep(250);
  const recentInfo = await cdp.eval(`(() => ({ state: window.relicWheel.getState(), chipsDesktop: document.querySelectorAll('#recentDesktop .recent-chip').length, chipsMobile: document.querySelectorAll('#recentMobile .recent-chip').length, toast: document.getElementById('toast').textContent, recentEmpty: document.getElementById('recentMobile').classList.contains('is-empty') }))()`);
  check(!recentInfo.state.revealOpen && recentInfo.chipsDesktop === 1 && recentInfo.chipsMobile === 1 && !recentInfo.recentEmpty && recentInfo.toast.includes(relics[16].name), '收下遗物 closes, shows toast and adds recent chips', recentInfo);
  await cdp.screenshot(path.join(root, 'preview', '_raw', 'qa-main-one-collected.png'));
  await cdp.eval(`document.querySelector('#recentMobile .recent-chip').click()`);
  await sleep(300);
  const recentReveal = await cdp.eval(`({ s: window.relicWheel.getState(), primary: document.getElementById('lootPrimary').textContent, badge: document.getElementById('lootBadge').textContent })`);
  check(recentReveal.s.revealOpen && recentReveal.s.origin === 'recent' && recentReveal.primary === '知道了' && recentReveal.badge === '已收录', 'recent chip reopens the relic in archive mode', recentReveal);

  // replay button should not throw and should keep modal open
  await cdp.eval(`document.getElementById('replayBtn').click()`);
  await sleep(400);
  check(await cdp.eval(`window.relicWheel.getState().revealOpen`), 'replay button keeps modal open');
  await cdp.eval(`document.getElementById('lootPrimary').click()`);
  await sleep(250);

  // secondary button triggers another spin after closing
  await cdp.eval(`window.relicWheel.showRelic(${JSON.stringify(relics[16].id)}, 'recent')`);
  await sleep(200);
  await cdp.eval(`document.getElementById('lootSecondary').click()`);
  // 随机结果可能与上一件相同；历史记录按遗物去重，所以这里只要求出现新的揭晓。
  const spunAgain = await cdp.waitFor(`(() => { const s = window.relicWheel.getState(); return s.revealOpen && s.origin === 'spin' && s.current; })()`, 6000, 100);
  check(typeof spunAgain === 'string', '再抽一次 closes and performs another spin', spunAgain);
  await cdp.eval(`window.relicWheel.closeReveal('close')`);
  await sleep(200);
  const expectedCounts = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { collected: s.collected.length, chips: Math.min(s.history.length, 5), history: s.history.length }; })()`);
  check(expectedCounts.collected >= 1, 'after the extra spin the collection is consistent', expectedCounts);

  // 6) Persistence across reload + sound toggle persistence.
  await cdp.reload(700);
  const persisted = await cdp.eval(`(() => ({ s: window.relicWheel.getState(), count: document.getElementById('dexCount').textContent, chips: document.querySelectorAll('#recentMobile .recent-chip').length }))()`);
  check(persisted.s.collected.length === expectedCounts.collected && persisted.count === expectedCounts.collected + '/31' && persisted.chips === expectedCounts.chips, 'collection and history persist after reload', persisted);
  await cdp.eval(`document.getElementById('soundBtn').click()`);
  await sleep(100);
  const muted = await cdp.eval(`({ s: window.relicWheel.getState(), pressed: document.getElementById('soundBtn').getAttribute('aria-pressed'), label: document.getElementById('soundBtn').getAttribute('aria-label'), stored: JSON.parse(localStorage.getItem('relic-wheel:v1')).soundOn })`);
  check(muted.s.soundOn === false && muted.pressed === 'true' && muted.stored === false, 'sound button mutes and persists', muted);
  await cdp.reload(600);
  check((await cdp.eval('window.relicWheel.getState().soundOn')) === false, 'muted preference persists after reload');
  await cdp.eval(`document.getElementById('soundBtn').click()`);
  await sleep(100);
  check((await cdp.eval('window.relicWheel.getState().soundOn')) === true, 'sound button unmutes');

  // 7) Keyboard: Escape closes reveal and dex.
  await cdp.eval(`window.relicWheel.openDex()`);
  await sleep(250);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(250);
  check(!(await cdp.eval('window.relicWheel.getState().dexOpen')), 'Escape closes dex');
  await cdp.eval(`window.relicWheel.showRelic(${JSON.stringify(relics[16].id)}, 'recent')`);
  await sleep(250);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(250);
  check(!(await cdp.eval('window.relicWheel.getState().revealOpen')), 'Escape closes reveal');

  // 8) Service worker + offline reload.
  const sw = await cdp.eval(`(async () => { try { const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('sw timeout')), 8000))]); return { active: !!reg.active, scope: reg.scope, controller: !!navigator.serviceWorker.controller }; } catch (e) { return { error: String(e) }; } })()`);
  console.log('SW info after first registration:', JSON.stringify(sw));
  await cdp.reload(900);
  const controller = await cdp.eval(`({ controller: !!navigator.serviceWorker.controller, caches: caches.keys() })`);
  console.log('SW after reload:', JSON.stringify(controller));
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await cdp.goto(url, 800).catch((e) => console.log('offline goto note:', e.message));
  await sleep(700);
  const offline = await cdp.eval(`({ title: document.title, hasApp: !!window.relicWheel, count: document.getElementById('dexCount') && document.getElementById('dexCount').textContent, collected: window.relicWheel ? window.relicWheel.getState().collected.length : -1 })`);
  check(offline.hasApp && offline.collected === expectedCounts.collected, 'offline reload is served by the service worker', offline);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  check(cdp.exceptions.length === 0, 'no uncaught page exceptions', cdp.exceptions.slice(0, 5));
  check(cdp.logs.filter((x) => x.level === 'error').length === 0, 'no browser log errors', cdp.logs.filter((x) => x.level === 'error').slice(0, 5));
} finally {
  await browser.close();
}
console.log(fail.length ? '\nFAILED (' + fail.length + '): ' + fail.join(' | ') : '\nALL FUNCTIONAL CHECKS PASSED');
process.exitCode = fail.length ? 1 : 0;
