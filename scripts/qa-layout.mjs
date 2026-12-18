// Layout QA across phone / tablet / desktop viewports (normal motion).
// Contract: 尖塔遗赠 — no counters / recent strip / ownership state; the archive is always full-colour.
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

const BANNED_WORDS = '已抽到|未抽到|最近抽到|重置图鉴|已收入图鉴|新收录|已收录';
const BANNED = new RegExp(BANNED_WORDS);
// NOTE: html.is-locked is the legitimate scroll lock while a dialog is open,
// so ownership/lock assertions are scoped to the archive grid / cards.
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
function storeClean(s) {
  if (!s || s.parseError) return false;
  if (s.raw === null) return true;
  if (!s.val || typeof s.val !== 'object') return false;
  return s.val.v === 2 && Object.keys(s.val).every((k) => k === 'v' || k === 'soundOn');
}

const browser = await launchEdge({ port: 9338 });
const cdp = browser.cdp;
try {
  // Fresh temporary profile, but make the clean start explicit before measuring anything.
  await cdp.setViewport(390, 844, { mobile: true, deviceScaleFactor: 2 });
  await cdp.goto(url, 500);
  await cdp.eval(`localStorage.removeItem('relic-wheel:v1')`);
  await cdp.reload(500);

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
      const tl = document.getElementById('tasteList');
      const lg = document.getElementById('legend');
      return {
        inner: [innerWidth, innerHeight], clientW: vw, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
        wheel: R('#wheelStage'), spin: R('#spinBtn'), legend: R('#legend'), foot: R('.site-foot'), over,
        tasteDisplay: getComputedStyle(tl).display, legendDisplay: getComputedStyle(lg).display,
        tasteCount: tl.children.length, legendCount: lg.children.length,
        oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE}
      };
    })()`);
    console.log('\n== ' + cs.name + ' == ' + JSON.stringify({ inner: m.inner, scroll: [m.scrollW, m.scrollH], wheel: m.wheel, spin: m.spin, foot: m.foot, taste: m.tasteDisplay, legend: m.legendDisplay, over: m.over.length }));
    check(m.inner[0] === cs.w && m.clientW === cs.w && m.scrollW === cs.w && m.over.length === 0, cs.name + ': no horizontal overflow / scaling', { inner: m.inner, scrollW: m.scrollW, over: m.over });
    check(m.scrollH === m.inner[1], cs.name + ': main screen fits the viewport height', { scrollH: m.scrollH, inner: m.inner });
    check(m.wheel[0] >= 0 && m.wheel[1] >= 0 && m.wheel[0] + m.wheel[2] <= cs.w && m.spin[1] >= 0 && m.spin[4] <= cs.h && m.foot[1] >= 0 && m.foot[4] <= cs.h, cs.name + ': wheel, CTA and footer stay inside the viewport', { wheel: m.wheel, spin: m.spin, foot: m.foot });
    const desktop = cs.w >= 980;
    check(desktop ? m.tasteDisplay === 'flex' && m.legendDisplay === 'none' : m.tasteDisplay === 'none' && m.legendDisplay === 'flex', cs.name + ': correct flavour navigation for the layout', { taste: m.tasteDisplay, legend: m.legendDisplay });
    check(m.tasteCount === 4 && m.legendCount === 4, cs.name + ': four flavour shortcuts are present in both navigations', { tasteCount: m.tasteCount, legendCount: m.legendCount });
    check(m.oldUi.recentEls === 0 && m.oldUi.oldIds === 0 && m.oldUi.stateEls === 0 && m.oldUi.owned === 0 && m.oldUi.lockedCards === 0 && !m.oldUi.bannedCopy && storeClean(m.store), cs.name + ': no counters, recent strip, reset or collection copy on the main screen', { oldUi: m.oldUi, store: m.store });

    // Dex
    await cdp.eval(`window.relicWheel.openDex()`);
    await sleep(420);
    const dex = await cdp.eval(`(() => {
      const g = document.getElementById('dexGrid');
      const gr = g.getBoundingClientRect();
      const s = document.querySelector('.dex-sheet').getBoundingClientRect();
      const f = document.querySelector('.dex-foot').getBoundingClientRect();
      const cards = Array.from(document.querySelectorAll('.dex-card'));
      return {
        sheet: [s.left, s.top, s.width, s.height, s.bottom, s.right], grid: [gr.top, gr.bottom],
        gridH: g.clientHeight, gridScrollH: g.scrollHeight,
        cols: getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length,
        cards: cards.length, footBottom: f.bottom, vh: innerHeight, vw: innerWidth, scrollW: document.documentElement.scrollWidth,
        cardsEnabled: cards.length === 31 && cards.every((c) => !c.disabled),
        cardsVivid: cards.length === 31 && cards.every((c) => { const st = getComputedStyle(c); return st.opacity === '1' && st.filter === 'none' && st.visibility === 'visible'; }),
        filters: Array.from(document.querySelectorAll('.filter-chip')).map((b) => b.textContent.trim()),
        sub: document.querySelector('.dex-sub').textContent,
        oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE}
      };
    })()`);
    const expectedCols = cs.w >= 1180 ? 4 : cs.w >= 560 ? 3 : 2;
    console.log('   dex: ' + JSON.stringify({ cards: dex.cards, cols: dex.cols, sheet: dex.sheet.map(Math.round), gridH: dex.gridH, gridScrollH: dex.gridScrollH, filters: dex.filters }));
    check(dex.cards === 31 && dex.cols === expectedCols, cs.name + ': dex shows 31 cards in ' + expectedCols + ' column(s)', { cards: dex.cards, cols: dex.cols, expectedCols });
    check(dex.sheet[0] >= -0.5 && dex.sheet[5] <= cs.w + 0.5 && dex.sheet[1] >= -0.5 && dex.sheet[4] <= cs.h + 0.5 && dex.gridH > 100 && dex.gridScrollH > dex.gridH && dex.footBottom <= cs.h + 0.5 && dex.scrollW === cs.w, cs.name + ': dex sheet is inside the screen and the grid scrolls', { sheet: dex.sheet, gridH: dex.gridH, gridScrollH: dex.gridScrollH, footBottom: dex.footBottom });
    check(dex.cardsEnabled && dex.cardsVivid && dex.oldUi.owned === 0 && dex.oldUi.lockedCards === 0 && dex.oldUi.stateEls === 0 && dex.oldUi.recentEls === 0 && !dex.oldUi.bannedCopy && storeClean(dex.store), cs.name + ': all 31 archive cards are always-on full-colour buttons with no ownership / lock badges', { cardsEnabled: dex.cardsEnabled, cardsVivid: dex.cardsVivid, oldUi: dex.oldUi });
    const flt = dex.filters.map((x) => x.replace(/\s+/g, ''));
    check(JSON.stringify(flt) === JSON.stringify(['全部31', '奇异野味7', '黑暗料理9', '休闲零食10', '多汁水果5']) && dex.sub.includes('31 件遗物') && !BANNED.test(dex.sub), cs.name + ': dex filters keep 31/7/9/10/5 and the static subtitle', { filters: dex.filters, sub: dex.sub });
    await cdp.eval(`window.relicWheel.closeDex()`);
    await sleep(300);

    // Reveal — use the longest description at every width to stress the layout.
    // showRelic defaults to archive mode, which should read 图鉴浏览.
    await cdp.eval(`window.relicWheel.showRelic('异鸟宝宝')`);
    await sleep(1300);
    const rev = await cdp.eval(`(() => {
      const l = document.getElementById('lootCard').getBoundingClientRect();
      const sc = document.getElementById('revealScroll');
      const p = document.getElementById('lootPrimary').getBoundingClientRect();
      const s = document.getElementById('lootSecondary').getBoundingClientRect();
      return {
        loot: [l.left, l.top, l.width, l.height, l.bottom, l.right], scroll: [sc.scrollHeight, sc.clientHeight, sc.scrollTop],
        primary: [p.left, p.top, p.right, p.bottom], secondary: [s.left, s.top, s.right, s.bottom],
        vh: innerHeight, vw: innerWidth, scrollW: document.documentElement.scrollWidth,
        name: document.getElementById('lootName').textContent, badge: document.getElementById('lootBadge').textContent, kicker: document.getElementById('revealKicker').textContent,
        primaryText: document.getElementById('lootPrimary').textContent, secondaryText: document.getElementById('lootSecondary').textContent,
        descLen: document.getElementById('lootDesc').textContent.length,
        oldUi: ${OLD_UI_PROBE}, store: ${STORE_PROBE}
      };
    })()`);
    check(rev.loot[0] >= -0.5 && rev.loot[5] <= cs.w + 0.5 && rev.scrollW === cs.w, cs.name + ': longest reveal stays inside the horizontal viewport', { loot: rev.loot, scrollW: rev.scrollW });
    check(rev.scroll[0] === rev.scroll[1] && rev.scroll[2] === 0 && rev.primary[1] >= -0.5 && rev.primary[3] <= cs.h + 0.5 && rev.secondary[1] >= -0.5 && rev.secondary[3] <= cs.h + 0.5 && rev.primary[0] >= 0 && rev.primary[2] <= cs.w && rev.secondary[0] >= 0 && rev.secondary[2] <= cs.w && rev.primary[1] === rev.secondary[1], cs.name + ': longest reveal fits without scrolling and both action buttons are fully visible', { scroll: rev.scroll, primary: rev.primary, secondary: rev.secondary, vh: rev.vh });
    check(rev.name === '异鸟宝宝' && rev.descLen >= 50 && rev.badge === '图鉴浏览' && rev.kicker === 'RELIC ARCHIVE' && rev.primaryText === '返回图鉴' && rev.secondaryText === '去转一次', cs.name + ': default reveal is archive mode (图鉴浏览 / 返回图鉴 / 去转一次) for the longest description', { name: rev.name, descLen: rev.descLen, badge: rev.badge, kicker: rev.kicker, primary: rev.primaryText, secondary: rev.secondaryText });
    check(rev.oldUi.recentEls === 0 && rev.oldUi.oldIds === 0 && rev.oldUi.stateEls === 0 && rev.oldUi.owned === 0 && rev.oldUi.lockedCards === 0 && !rev.oldUi.bannedCopy && storeClean(rev.store), cs.name + ': reveal has no counters, recent strip or collection copy', { oldUi: rev.oldUi, store: rev.store });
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
