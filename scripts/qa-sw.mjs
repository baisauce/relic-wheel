import { launchEdge, sleep } from './cdp-lib.mjs';
const url = process.argv[2] || 'http://127.0.0.1:8787/';
const b = await launchEdge({ port: 9337 });
const c = b.cdp;
const info = async (label) => {
  const x = await c.eval(`(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    let keys = [];
    try { keys = await caches.keys(); } catch (e) { keys = ['ERR ' + e]; }
    let entries = {};
    for (const k of keys) { try { const cc = await caches.open(k); entries[k] = (await cc.keys()).map(r => new URL(r.url).pathname); } catch (e) { entries[k] = String(e); } }
    return { controller: navigator.serviceWorker.controller ? navigator.serviceWorker.controller.state : null, reg: reg ? { scope: reg.scope, installing: !!reg.installing, waiting: !!reg.waiting, active: reg.active ? reg.active.state : null } : null, keys, entries };
  })()`);
  console.log(label, JSON.stringify(x));
  return x;
};
try {
  await c.setViewport(390, 844, { mobile: true });
  await c.goto(url, 300);
  await sleep(2500);
  await info('after 2.5s');
  await c.reload(1500);
  await info('after reload');
  await c.send('Network.setCacheDisabled', { cacheDisabled: true });
  await c.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await c.send('Page.navigate', { url }).catch((e) => console.log('nav err', e.message));
  await sleep(1800);
  const r = await c.eval(`({ title: document.title, hasApp: !!window.relicWheel, url: location.href, htmlLen: document.documentElement.outerHTML.length })`).catch((e) => ({ evalErr: e.message }));
  console.log('offline network-disabled result:', JSON.stringify(r));
  console.log('logs:', JSON.stringify(c.logs.filter((x) => /worker|service|sw/i.test(x.text) || x.level === 'error').slice(0, 10)));
  console.log('exceptions:', JSON.stringify(c.exceptions));
} finally { await b.close(); }
