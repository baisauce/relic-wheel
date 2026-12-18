// Generate curated README / delivery screenshots from the real app (Edge + CDP).
// Contract: 尖塔遗赠 — the page is a clean, stat-free archive; no collected/history state is injected.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchEdge, sleep } from './cdp-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2] || 'http://127.0.0.1:8787/';
const raw = path.join(root, 'preview', '_raw');
fs.mkdirSync(raw, { recursive: true });
const snap = (name) => path.join(raw, name);
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

const browser = await launchEdge({ port: 9341 });
const cdp = browser.cdp;
try {
  await cdp.setViewport(390, 844, { mobile: true, deviceScaleFactor: 2 });
  await cdp.goto(url, 600);
  await cdp.eval(`localStorage.removeItem('relic-wheel:v1')`);
  await cdp.reload(800);
  const theme = await cdp.eval(`(() => ({
    title: document.title, brand: document.querySelector('.brand-text strong').textContent.trim(),
    h1parts: Array.from(document.querySelectorAll('h1 .title-small, h1 .title-big')).map((e) => e.textContent.trim()),
    stored: localStorage.getItem('relic-wheel:v1')
  }))()`);
  console.log('mobile theme:', JSON.stringify({ title: theme.title, brand: theme.brand, h1: theme.h1parts.join(' / '), stored: theme.stored }));
  expect(theme.title.includes('尖塔遗赠') && theme.brand === '尖塔遗赠' && theme.h1parts.join(' / ') === '今晚的 / 尖塔遗赠' && theme.stored === null, 'The page is not the clean 尖塔遗赠 build: ' + JSON.stringify(theme));
  await cdp.screenshot(snap('main-mobile.png'));

  await cdp.eval(`window.relicWheel.openDex()`);
  await sleep(500);
  const dexInfo = await cdp.eval(`(() => {
    const cards = Array.from(document.querySelectorAll('.dex-card'));
    return {
      cards: cards.length, sub: document.querySelector('.dex-sub').textContent,
      stateBadges: document.querySelectorAll('#dexGrid .dex-state, #dexGrid .is-owned, #dexGrid .is-locked, .dex-card.is-owned, .dex-card.is-locked').length,
      allVivid: cards.every((c) => { const st = getComputedStyle(c); return st.opacity === '1' && st.filter === 'none'; })
    };
  })()`);
  console.log('dex:', JSON.stringify(dexInfo));
  expect(dexInfo.cards === 31 && dexInfo.stateBadges === 0 && dexInfo.allVivid && dexInfo.sub.includes('31 件遗物'), 'Unexpected dex state for preview: ' + JSON.stringify(dexInfo));
  await cdp.screenshot(snap('dex-mobile.png'));
  await cdp.eval(`window.relicWheel.closeDex()`);
  await sleep(350);

  const reveals = [['wild', '大蘑菇', 1350], ['dark', '王室猛毒', 1450], ['snack', '美味饼干', 1300], ['fruit', '火龙果', 1400]];
  for (const [cat, name, wait] of reveals) {
    await cdp.eval(`window.relicWheel.showRelic(${JSON.stringify(name)}, 'spin')`);
    await sleep(wait);
    const info = await cdp.eval(`(() => ({
      name: document.getElementById('lootName').textContent, badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent,
      primary: document.getElementById('lootPrimary').textContent, secondary: document.getElementById('lootSecondary').textContent,
      desc: document.getElementById('lootDesc').textContent, scroll: [document.getElementById('revealScroll').scrollHeight, document.getElementById('revealScroll').clientHeight]
    }))()`);
    console.log('reveal ' + cat + ':', JSON.stringify({ name: info.name, badge: info.badge, primary: info.primary, scroll: info.scroll }));
    expect(info.name === name && info.badge === '命运揭晓' && info.kicker === 'RELIC FOUND' && info.primary === '收下遗物' && info.secondary === '再抽一次', 'Unexpected reveal for ' + cat + ': ' + JSON.stringify(info));
    await cdp.screenshot(snap('reveal-' + cat + '-mobile.png'));
    await cdp.eval(`window.relicWheel.closeReveal('close')`);
    await sleep(420);
  }

  // Desktop
  await cdp.setViewport(1440, 900, { mobile: false, deviceScaleFactor: 1 });
  await cdp.goto(url, 900);
  const dtheme = await cdp.eval(`({ title: document.title, brand: document.querySelector('.brand-text strong').textContent.trim(), stored: localStorage.getItem('relic-wheel:v1') })`);
  console.log('desktop theme:', JSON.stringify(dtheme));
  await cdp.screenshot(snap('main-desktop.png'));
  await cdp.eval(`window.relicWheel.openDex()`);
  await sleep(500);
  const desktopCards = await cdp.eval(`document.querySelectorAll('.dex-card').length`);
  expect(desktopCards === 31, 'Desktop dex should show 31 cards, got ' + desktopCards);
  await cdp.screenshot(snap('dex-desktop.png'));
  await cdp.eval(`window.relicWheel.closeDex()`);
  await sleep(350);
  await cdp.eval(`window.relicWheel.showRelic('大蘑菇','spin')`);
  await sleep(1350);
  const dinfo = await cdp.eval(`(() => ({ name: document.getElementById('lootName').textContent, badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent, primary: document.getElementById('lootPrimary').textContent }))()`);
  console.log('reveal desktop:', JSON.stringify(dinfo));
  expect(dinfo.name === '大蘑菇' && dinfo.badge === '命运揭晓' && dinfo.kicker === 'RELIC FOUND' && dinfo.primary === '收下遗物', 'Unexpected desktop reveal: ' + JSON.stringify(dinfo));
  await cdp.screenshot(snap('reveal-wild-desktop.png'));
  await cdp.eval(`window.relicWheel.closeReveal('close')`);
  await sleep(300);

  console.log('screenshots:', raw);
  console.log('exceptions:', JSON.stringify(cdp.exceptions.slice(0, 3)));
  console.log('errors:', JSON.stringify(cdp.logs.filter((x) => x.level === 'error').slice(0, 3)));
} finally {
  await browser.close();
}
