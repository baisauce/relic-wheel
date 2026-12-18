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
  return s.val.v === 3 && ['musicOn', 'soundOn', 'theme', 'v', 'volume'].every((k) => k in s.val) && Object.keys(s.val).length === 5 &&
    typeof s.val.volume === 'number' && s.val.volume >= 0 && s.val.volume <= 1 &&
    (s.val.theme === 'gilded' || s.val.theme === 'parchment');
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
          // Decorative layers inside #page are clipped by #page { overflow-x: clip } and do not create scroll;
          // real overflow is still caught by the scrollWidth === viewport check below.
          if (el.closest('.bg-orn, .wheel-halo, .wheel-aura, .wheel-floor, .wheel-orbit, .wheel-frame, .wheel-disc, .wheel-gloss')) continue;
          over.push((el.id || el.className || el.tagName) + ':' + Math.round(r.left) + '-' + Math.round(r.right));
        }
      }
      const tl = document.getElementById('tasteList');
      const lg = document.getElementById('legend');
      return {
        inner: [innerWidth, innerHeight], clientW: vw, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
        wheel: R('#wheelStage'), spin: R('#spinBtn'), legend: R('#legend'), foot: R('.site-foot'), over,
        brand: R('.brand'), actions: R('.top-actions'), moodBtn: R('#moodBtn'), dexBtn: R('#dexBtn'),
        tasteDisplay: getComputedStyle(tl).display, legendDisplay: getComputedStyle(lg).display,
        tasteCount: tl.children.length, legendCount: lg.children.length,
        themeAttr: document.documentElement.getAttribute('data-theme'),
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
    check(m.themeAttr === 'gilded' && m.brand && m.actions && m.brand[0] + m.brand[2] + 4 <= m.actions[0] && m.actions[0] >= 0 && m.actions[0] + m.actions[2] <= cs.w && m.moodBtn && m.dexBtn && m.moodBtn[2] > 40 && m.dexBtn[2] > 40, cs.name + ': topbar brand and the two pills (氛围 / 图鉴) do not overlap', { brand: m.brand, actions: m.actions, moodBtn: m.moodBtn, dexBtn: m.dexBtn });

    // 氛围 panel
    await cdp.eval(`window.relicWheel.openMood()`);
    await sleep(480);
    const mood = await cdp.eval(`(() => {
      const s = document.getElementById('mood').getBoundingClientRect();
      const sh = document.querySelector('.mood-sheet').getBoundingClientRect();
      const body = document.querySelector('.mood-body');
      const cards = Array.from(document.querySelectorAll('.theme-card'));
      return {
        open: window.relicWheel.getState().moodOpen, sheet: [sh.left, sh.top, sh.width, sh.height, sh.bottom, sh.right],
        bodyClient: body.clientHeight, bodyScroll: body.scrollHeight, vh: innerHeight, vw: innerWidth, scrollW: document.documentElement.scrollWidth,
        cards: cards.length, cardRects: cards.map((c) => { const r = c.getBoundingClientRect(); return [r.left, r.right, r.bottom]; }),
        checked: cards.filter((c) => c.getAttribute('aria-checked') === 'true').map((c) => c.getAttribute('data-theme')),
        switches: [document.getElementById('sfxSwitch'), document.getElementById('musicSwitch')].map((b) => b.getAttribute('role') + ':' + b.getAttribute('aria-checked')),
        volume: document.getElementById('volumeRange').value, active: document.activeElement && document.activeElement.id,
        store: ${STORE_PROBE}, oldUi: ${OLD_UI_PROBE}
      };
    })()`);
    console.log('   mood: ' + JSON.stringify({ sheet: mood.sheet.map(Math.round), body: [mood.bodyClient, mood.bodyScroll], cards: mood.cardRects.map((r) => r.map(Math.round)) }));
    check(mood.open && mood.sheet[0] >= -0.5 && mood.sheet[5] <= cs.w + 0.5 && mood.sheet[1] >= -0.5 && mood.sheet[4] <= cs.h + 0.5 && mood.bodyScroll >= mood.bodyClient && mood.scrollW === cs.w, cs.name + ': 氛围 sheet sits inside the viewport and its body can scroll', { sheet: mood.sheet, body: [mood.bodyClient, mood.bodyScroll], vh: mood.vh });
    check(mood.cards === 2 && mood.cardRects.every((r) => r[0] >= 0 && r[1] <= cs.w && r[2] <= cs.h) && mood.checked.length === 1 && mood.checked[0] === 'gilded' && mood.switches[0] === 'switch:true' && mood.switches[1] === 'switch:false' && mood.volume === '65' && mood.active === 'moodClose', cs.name + ': 氛围 shows two theme cards, gilded selected, SFX on, music off, volume 65%, focus on close', { cards: mood.cards, checked: mood.checked, switches: mood.switches, volume: mood.volume, active: mood.active });
    check(mood.oldUi.oldIds === 0 && mood.oldUi.stateEls === 0 && !mood.oldUi.bannedCopy && storeClean(mood.store), cs.name + ': 氛围 panel has no collection UI or stray storage', { oldUi: mood.oldUi, store: mood.store });
    await cdp.eval(`window.relicWheel.closeMood()`);
    await sleep(260);

    // Parchment theme: landing screen remains within viewport; archive sheet also fits and keeps its column count.
    await cdp.eval(`window.relicWheel.setTheme('parchment')`);
    await sleep(180);
    const pm = await cdp.eval(`(() => ({ attr: document.documentElement.getAttribute('data-theme'), bodyBg: getComputedStyle(document.body).backgroundColor, titleBg: getComputedStyle(document.querySelector('.title-big')).backgroundImage, inner: [innerWidth, innerHeight], scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight, store: ${STORE_PROBE} }))()`);
    check(pm.attr === 'parchment' && pm.bodyBg === 'rgb(239, 227, 201)' && pm.titleBg.includes('75, 49, 19') && pm.scrollW === cs.w && pm.scrollH === cs.h && storeClean(pm.store), cs.name + ': 羊皮纸 theme applies the parchment palette and keeps the landing screen at one viewport', pm);
    await cdp.eval(`window.relicWheel.openDex()`);
    await sleep(420);
    const pdex = await cdp.eval(`(() => {
      const sh = document.querySelector('.dex-sheet').getBoundingClientRect();
      const g = document.getElementById('dexGrid');
      return { sheet: [sh.left, sh.top, sh.width, sh.height, sh.bottom, sh.right], cards: document.querySelectorAll('.dex-card').length, cols: getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length, scrollW: document.documentElement.scrollWidth, cardBg: getComputedStyle(document.querySelector('.dex-card')).backgroundImage, footBottom: document.querySelector('.dex-foot').getBoundingClientRect().bottom, vh: innerHeight };
    })()`);
    const expectedColsP = cs.w >= 1180 ? 4 : cs.w >= 560 ? 3 : 2;
    check(pdex.sheet[0] >= -0.5 && pdex.sheet[5] <= cs.w + 0.5 && pdex.sheet[1] >= -0.5 && pdex.sheet[4] <= cs.h + 0.5 && pdex.cards === 31 && pdex.cols === expectedColsP && pdex.scrollW === cs.w && pdex.footBottom <= cs.h + 0.5 && pdex.cardBg.includes('255, 250, 240'), cs.name + ': 羊皮纸 archive sheet fits, keeps 31 cards / ' + expectedColsP + ' column(s) and uses warm paper cards', { sheet: pdex.sheet, cards: pdex.cards, cols: pdex.cols, footBottom: pdex.footBottom });
    await cdp.eval(`window.relicWheel.closeDex()`);
    await sleep(280);
    await cdp.eval(`window.relicWheel.setTheme('gilded')`);
    await sleep(180);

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
