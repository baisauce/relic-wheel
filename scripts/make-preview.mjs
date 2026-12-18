// Generate curated README / delivery screenshots from the real app (Edge + CDP).
// Contract: 尖塔遗赠 v1.1.0 — dual themes, original synthetic BGM, ambient canvas, stat-free archive.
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
  await cdp.reload(900);
  const theme = await cdp.eval(`(() => ({
    title: document.title, brand: document.querySelector('.brand-text strong').textContent.trim(),
    h1parts: Array.from(document.querySelectorAll('h1 .title-small, h1 .title-big')).map((e) => e.textContent.trim()),
    stored: localStorage.getItem('relic-wheel:v1'), themeAttr: document.documentElement.getAttribute('data-theme'),
    state: window.relicWheel.getState(),
    topbar: (() => { const b = document.querySelector('.brand').getBoundingClientRect(), a = document.querySelector('.top-actions').getBoundingClientRect(); return { brandRight: Math.round(b.right), actionsLeft: Math.round(a.left), actionsRight: Math.round(a.right) }; })(),
    scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight, innerWidth, innerHeight]
  }))()`);
  console.log('mobile theme:', JSON.stringify({ title: theme.title, brand: theme.brand, h1: theme.h1parts.join(' / '), theme: theme.themeAttr, stored: theme.stored }));
  expect(theme.title.includes('尖塔遗赠') && theme.brand === '尖塔遗赠' && theme.h1parts.join(' / ') === '今晚的 / 尖塔遗赠' && theme.stored === null && theme.themeAttr === 'gilded', 'The page is not the clean gilded 尖塔遗赠 build: ' + JSON.stringify(theme));
  expect(theme.state.musicOn === false && theme.state.soundOn === true && Math.abs(theme.state.volume - 0.65) < 1e-9 && theme.topbar.brandRight + 4 <= theme.topbar.actionsLeft && theme.topbar.actionsRight <= 390 && theme.scroll[0] === 390 && theme.scroll[1] === 844, 'Mobile default layout / prefs mismatch: ' + JSON.stringify({ state: theme.state, topbar: theme.topbar, scroll: theme.scroll }));
  await sleep(500);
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
  await sleep(380);

  // Mood panel (gilded) then switch to parchment and wait for the toast to disappear before the clean shot.
  await cdp.eval(`window.relicWheel.openMood()`);
  await sleep(550);
  const moodInfo = await cdp.eval(`({ open: window.relicWheel.getState().moodOpen, active: document.activeElement && document.activeElement.id, cards: document.querySelectorAll('.theme-card').length })`);
  console.log('mood:', JSON.stringify(moodInfo));
  expect(moodInfo.open && moodInfo.active === 'moodClose' && moodInfo.cards === 2, 'Mood panel did not open cleanly: ' + JSON.stringify(moodInfo));
  await cdp.screenshot(snap('mood-mobile.png'));

  await cdp.eval(`document.querySelector('.theme-card[data-theme="parchment"]').click()`);
  await sleep(350);
  const parchState = await cdp.eval(`({ theme: window.relicWheel.getState().theme, attr: document.documentElement.getAttribute('data-theme'), bodyBg: getComputedStyle(document.body).backgroundColor })`);
  console.log('parchment:', JSON.stringify(parchState));
  expect(parchState.theme === 'parchment' && parchState.attr === 'parchment' && parchState.bodyBg === 'rgb(239, 227, 201)', 'Parchment theme did not apply: ' + JSON.stringify(parchState));
  await cdp.waitFor(`!document.getElementById('toast').classList.contains('is-show')`, 3500, 100);
  await sleep(250);
  await cdp.eval(`window.relicWheel.closeMood()`);
  await sleep(550);
  await cdp.screenshot(snap('theme-parchment-mobile.png'));

  // Back to gilded (silent, no toast) for the reveal series.
  await cdp.eval(`window.relicWheel.setTheme('gilded')`);
  await sleep(650);

  const reveals = [['wild', '大蘑菇', 1350], ['dark', '王室猛毒', 1450], ['snack', '美味饼干', 1300], ['fruit', '火龙果', 1400]];
  for (const [cat, name, wait] of reveals) {
    await cdp.eval(`window.relicWheel.showRelic(${JSON.stringify(name)}, 'spin')`);
    await sleep(wait);
    const info = await cdp.eval(`(() => ({
      name: document.getElementById('lootName').textContent, badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent,
      primary: document.getElementById('lootPrimary').textContent, secondary: document.getElementById('lootSecondary').textContent,
      desc: document.getElementById('lootDesc').textContent, scroll: [document.getElementById('revealScroll').scrollHeight, document.getElementById('revealScroll').clientHeight],
      brackets: document.querySelectorAll('.fx-brackets i').length, orbit: getComputedStyle(document.querySelector('.orbit-spin')).animationName
    }))()`);
    console.log('reveal ' + cat + ':', JSON.stringify({ name: info.name, badge: info.badge, primary: info.primary, scroll: info.scroll, brackets: info.brackets }));
    expect(info.name === name && info.badge === '命运揭晓' && info.kicker === 'RELIC FOUND' && info.primary === '收下遗物' && info.secondary === '再抽一次', 'Unexpected reveal for ' + cat + ': ' + JSON.stringify(info));
    await cdp.screenshot(snap('reveal-' + cat + '-mobile.png'));
    await cdp.eval(`window.relicWheel.closeReveal('close')`);
    await sleep(420);
  }

  // Desktop (gilded)
  await cdp.setViewport(1440, 900, { mobile: false, deviceScaleFactor: 1 });
  await cdp.goto(url, 950);
  const dtheme = await cdp.eval(`({ title: document.title, brand: document.querySelector('.brand-text strong').textContent.trim(), attr: document.documentElement.getAttribute('data-theme'), state: window.relicWheel.getState(), scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight, innerWidth, innerHeight] })`);
  console.log('desktop theme:', JSON.stringify({ title: dtheme.title, brand: dtheme.brand, theme: dtheme.attr, scroll: dtheme.scroll }));
  expect(dtheme.title.includes('尖塔遗赠') && dtheme.brand === '尖塔遗赠' && dtheme.attr === 'gilded' && dtheme.scroll[0] === 1440 && dtheme.scroll[1] === 900, 'Unexpected desktop state: ' + JSON.stringify(dtheme));
  await sleep(500);
  await cdp.screenshot(snap('main-desktop.png'));
  await cdp.eval(`window.relicWheel.openDex()`);
  await sleep(500);
  const desktopCards = await cdp.eval(`document.querySelectorAll('.dex-card').length`);
  expect(desktopCards === 31, 'Desktop dex should show 31 cards, got ' + desktopCards);
  await cdp.screenshot(snap('dex-desktop.png'));
  await cdp.eval(`window.relicWheel.closeDex()`);
  await sleep(380);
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
