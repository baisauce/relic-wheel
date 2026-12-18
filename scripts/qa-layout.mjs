// Layout QA across phone / tablet / desktop viewports (normal motion).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchEdge, sleep } from './cdp-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2] || 'http://127.0.0.1:8787/';
const cases = [
  { name: '320x568', w: 320, h: 568, mobile: true, dpr: 2 },
  { name: '360x740', w: 360, h: 740, mobile: true, dpr: 2 },
  { name: '390x844', w: 390, h: 844, mobile: true, dpr: 2 },
  { name: '412x915', w: 412, h: 915, mobile: true, dpr: 2 },
  { name: '768x1024', w: 768, h: 1024, mobile: true, dpr: 2 },
  { name: '1440x900', w: 1440, h: 900, mobile: false, dpr: 1 },
  { name: '1920x1080', w: 1920, h: 1080, mobile: false, dpr: 1 }
];
const fail = [];
function check(cond, msg, extra) {
  if (cond) console.log('PASS ' + msg);
  else { console.log('FAIL ' + msg + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); fail.push(msg); }
}
const browser = await launchEdge({ port: 9338 });
const cdp = browser.cdp;
try {
  for (const cs of cases) {
    await cdp.setViewport(cs.w, cs.h, { mobile: cs.mobile, deviceScaleFactor: cs.dpr });
    await cdp.goto(url, 600);
    const m = await cdp.eval(`(() => {
      const R = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), Math.round(r.bottom)]; };
      const vw = document.documentElement.clientWidth;
      const over = [];
      for (const el of document.querySelectorAll('#page *')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > vw + 0.8 || r.left < -0.8)) {
          if (el.classList.contains('wheel-aura') || el.closest('.bg-orn')) continue; // clipped decorative layers
          over.push((el.id || el.className || el.tagName) + ':' + Math.round(r.left) + '-' + Math.round(r.right));
        }
      }
      return { inner: [innerWidth, innerHeight], clientW: vw, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
        wheel: R('#wheelStage'), spin: R('#spinBtn'), legend: R('#legend'), foot: R('.site-foot'), over,
        tasteDisplay: getComputedStyle(document.getElementById('tasteList')).display, legendDisplay: getComputedStyle(document.getElementById('legend')).display,
        recentDesktopDisplay: getComputedStyle(document.getElementById('recentDesktop')).display, recentMobileDisplay: getComputedStyle(document.getElementById('recentMobile')).display };
    })()`);
    console.log('\n== ' + cs.name + ' == ' + JSON.stringify(m));
    check(m.inner[0] === cs.w && m.clientW === cs.w && m.scrollW === cs.w && m.over.length === 0, cs.name + ': no horizontal overflow / scaling', { inner: m.inner, scrollW: m.scrollW, over: m.over });
    check(m.scrollH === m.inner[1], cs.name + ': main screen fits the viewport height', { scrollH: m.scrollH, inner: m.inner });
    check(m.wheel[0] >= 0 && m.wheel[0] + m.wheel[2] <= cs.w && m.spin[4] <= cs.h && m.foot[4] <= cs.h, cs.name + ': wheel, CTA and footer stay inside the viewport');
    const desktop = cs.w >= 980;
    check(desktop ? m.tasteDisplay === 'flex' && m.legendDisplay === 'none' : m.tasteDisplay === 'none' && m.legendDisplay === 'flex', cs.name + ': correct flavour navigation for layout');
    check(m.recentDesktopDisplay === 'none' && m.recentMobileDisplay === 'none', cs.name + ': no stray recent strip while history is empty');

    // dex
    await cdp.eval(`window.relicWheel.openDex()`);
    await sleep(420);
    const dex = await cdp.eval(`(() => { const g = document.getElementById('dexGrid'); const r = g.getBoundingClientRect(); const s = document.querySelector('.dex-sheet').getBoundingClientRect(); const f = document.querySelector('.dex-foot').getBoundingClientRect(); return { sheet: [Math.round(s.left), Math.round(s.top), Math.round(s.width), Math.round(s.height)], grid: [Math.round(r.top), Math.round(r.bottom)], gridH: g.clientHeight, gridScrollH: g.scrollHeight, cols: getComputedStyle(g).gridTemplateColumns.split(' ').length, cards: g.children.length, footBottom: Math.round(f.bottom), vh: innerHeight, vw: innerWidth, scrollW: document.documentElement.scrollWidth }; })()`);
    const expectedCols = cs.w >= 1180 ? 4 : cs.w >= 560 ? 3 : 2;
    check(dex.cards === 31 && dex.cols === expectedCols, cs.name + ': dex shows 31 cards in ' + expectedCols + ' column(s)', dex);
    check(dex.sheet[0] >= 0 && dex.sheet[0] + dex.sheet[2] <= cs.w && dex.gridH > 100 && dex.gridScrollH > dex.gridH && dex.footBottom <= cs.h, cs.name + ': dex sheet is inside the screen and the grid scrolls', dex);
    await cdp.eval(`window.relicWheel.closeDex()`);
    await sleep(300);

    // reveal — use the longest description at the smallest widths to stress the layout
    await cdp.eval(`window.relicWheel.showRelic('异鸟宝宝','recent')`);
    await sleep(1300);
    const rev = await cdp.eval(`(() => { const l = document.getElementById('lootCard').getBoundingClientRect(); const sc = document.getElementById('revealScroll'); const p = document.getElementById('lootPrimary').getBoundingClientRect(); const s = document.getElementById('lootSecondary').getBoundingClientRect(); return { loot: [Math.round(l.left), Math.round(l.top), Math.round(l.width), Math.round(l.height), Math.round(l.bottom)], scroll: [sc.scrollHeight, sc.clientHeight, sc.scrollTop], primary: [Math.round(p.top), Math.round(p.bottom)], secondary: [Math.round(s.top), Math.round(s.bottom)], vh: innerHeight, vw: innerWidth, scrollW: document.documentElement.scrollWidth }; })()`);
    check(rev.loot[0] >= 0 && rev.loot[0] + rev.loot[2] <= cs.w && rev.scrollW === cs.w, cs.name + ': reveal dialog stays inside the horizontal viewport', rev);
    check(rev.scroll[0] === rev.scroll[1] && rev.primary[1] <= cs.h && rev.secondary[1] <= cs.h && rev.primary[1] === rev.secondary[1], cs.name + ': longest reveal fits and both action buttons are visible without scrolling', rev);
    await cdp.eval(`window.relicWheel.closeReveal('close')`);
    await sleep(250);
  }
  check(cdp.exceptions.length === 0, 'no uncaught page exceptions during layout pass', cdp.exceptions.slice(0, 5));
  check(cdp.logs.filter((x) => x.level === 'error').length === 0, 'no browser log errors during layout pass', cdp.logs.filter((x) => x.level === 'error').slice(0, 5));
} finally {
  await browser.close();
}
console.log(fail.length ? '\nFAILED (' + fail.length + '): ' + fail.join(' | ') : '\nALL LAYOUT CHECKS PASSED');
process.exitCode = fail.length ? 1 : 0;
