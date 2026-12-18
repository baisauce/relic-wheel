// Generate curated README / delivery screenshots from the real app (Edge + CDP).
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchEdge, sleep } from './cdp-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2] || 'http://127.0.0.1:8787/';
const raw = path.join(root, 'preview', '_raw');
fs.mkdirSync(raw, { recursive: true });
const snap = (name) => path.join(raw, name);
const data = JSON.parse(fs.readFileSync(path.join(root, 'src', 'relics.json'), 'utf8'));
const idOf = (name) => data.relics.find((r) => r.name === name).id;
const collected = ['带骨肉', '娇嫩蕨草', '招财异鱼', '芳香蘑菇', '恶魔之舌', '蜥蜴尾巴', '腌制活雾', '面包', '烫嘴可可', '吃不完的糖', '月亮糕点', '草莓', '梨子'].map(idOf);
const history = ['芳香蘑菇', '恶魔之舌', '草莓', '烫嘴可可', '招财异鱼'].map(idOf);
const store = JSON.stringify({ v: 1, soundOn: true, collected, history });

const browser = await launchEdge({ port: 9341 });
const cdp = browser.cdp;
try {
  await cdp.setViewport(390, 844, { mobile: true, deviceScaleFactor: 2 });
  await cdp.goto(url, 500);
  await cdp.eval(`localStorage.setItem('relic-wheel:v1', ${JSON.stringify(store)})`);
  await cdp.goto(url, 900);
  const state = await cdp.eval(`(() => { const s = window.relicWheel.getState(); return { collected: s.collected.length, history: s.history.length, recentDesktop: getComputedStyle(document.getElementById('recentDesktop')).display, recentMobile: getComputedStyle(document.getElementById('recentMobile')).display, scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight], inner: [innerWidth, innerHeight], recentTop: Math.round(document.getElementById('recentMobile').getBoundingClientRect().top), chips: document.querySelectorAll('#recentMobile .recent-chip').length }; })()`);
  console.log('mobile setup:', JSON.stringify(state));
  await cdp.screenshot(snap('main-mobile.png'));

  await cdp.eval(`window.relicWheel.openDex()`);
  await sleep(500);
  await cdp.screenshot(snap('dex-mobile.png'));
  await cdp.eval(`window.relicWheel.closeDex()`);
  await sleep(350);

  const reveals = [['wild', '大蘑菇', 1350], ['dark', '王室猛毒', 1450], ['snack', '美味饼干', 1300], ['fruit', '火龙果', 1400]];
  for (const [cat, name, wait] of reveals) {
    await cdp.eval(`window.relicWheel.showRelic(${JSON.stringify(name)}, 'spin')`);
    await sleep(wait);
    const info = await cdp.eval(`({ name: document.getElementById('lootName').textContent, badge: document.getElementById('lootBadge').textContent, desc: document.getElementById('lootDesc').textContent, scroll: [document.getElementById('revealScroll').scrollHeight, document.getElementById('revealScroll').clientHeight] })`);
    console.log(cat, JSON.stringify(info));
    await cdp.screenshot(snap('reveal-' + cat + '-mobile.png'));
    await cdp.eval(`window.relicWheel.closeReveal('close')`);
    await sleep(420);
  }

  // Desktop
  await cdp.setViewport(1440, 900, { mobile: false, deviceScaleFactor: 1 });
  await cdp.goto(url, 900);
  const dstate = await cdp.eval(`({ s: window.relicWheel.getState(), scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight], inner: [innerWidth, innerHeight] })`);
  console.log('desktop setup:', JSON.stringify({ collected: dstate.s.collected.length, scroll: dstate.scroll, inner: dstate.inner }));
  await cdp.screenshot(snap('main-desktop.png'));
  await cdp.eval(`window.relicWheel.openDex()`);
  await sleep(500);
  await cdp.screenshot(snap('dex-desktop.png'));
  await cdp.eval(`window.relicWheel.closeDex()`);
  await sleep(350);
  await cdp.eval(`window.relicWheel.showRelic('大蘑菇','spin')`);
  await sleep(1350);
  await cdp.screenshot(snap('reveal-wild-desktop.png'));
  await cdp.eval(`window.relicWheel.closeReveal('close')`);
  await sleep(300);

  console.log('exceptions:', JSON.stringify(cdp.exceptions.slice(0, 3)));
  console.log('errors:', JSON.stringify(cdp.logs.filter((x) => x.level === 'error').slice(0, 3)));
} finally {
  await browser.close();
}
