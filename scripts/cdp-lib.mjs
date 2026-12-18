// Minimal Chrome DevTools Protocol helper for headless Edge QA (Node 22+, no npm deps).
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launchEdge({ port = 9333, profileDir, headless = true } = {}) {
  profileDir = profileDir || path.join(os.tmpdir(), 'relic-wheel-edge-' + Date.now());
  fs.mkdirSync(profileDir, { recursive: true });
  const args = [
    '--remote-debugging-port=' + port,
    '--remote-allow-origins=*',
    '--user-data-dir=' + profileDir,
    '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions',
    '--hide-scrollbars', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
    '--window-size=1440,900',
    ...(headless ? ['--headless=new'] : []),
    'about:blank'
  ];
  const child = spawn(EDGE, args, { stdio: 'ignore', windowsHide: true });
  let version = null;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) { version = await r.json(); break; }
    } catch (e) { /* not ready */ }
    await sleep(250);
  }
  if (!version) {
    try { child.kill(); } catch (e) {}
    throw new Error('Edge did not expose CDP on port ' + port);
  }
  let targets = [];
  for (let i = 0; i < 30; i++) {
    targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    if (targets.some((t) => t.type === 'page')) break;
    await sleep(200);
  }
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('No page target');
  const cdp = await connect(page.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  return {
    child, cdp, port, profileDir, version,
    async close() {
      try { cdp.close(); } catch (e) {}
      try {
        if (process.platform === 'win32') {
          execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
        } else child.kill('SIGKILL');
      } catch (e) {}
      await sleep(600);
      try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (e) {}
    }
  };
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('WS open timeout')), 10000);
    ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
    ws.addEventListener('error', (e) => { clearTimeout(t); reject(new Error('WS error')); }, { once: true });
  });
  const cdp = new CDP(ws);
  return cdp;
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.events = [];
    this.console = [];
    this.exceptions = [];
    this.logs = [];
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message + ' ' + JSON.stringify(msg.error.data || '')));
          else p.resolve(msg.result);
        }
        return;
      }
      this.events.push(msg);
      if (msg.method === 'Runtime.consoleAPICalled') {
        this.console.push({ type: msg.params.type, args: (msg.params.args || []).map((a) => a.value !== undefined ? a.value : (a.description || a.type)) });
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails || {};
        this.exceptions.push((d.exception && (d.exception.description || d.exception.value)) || d.text || 'exception');
      }
      if (msg.method === 'Log.entryAdded') {
        const e = msg.params.entry;
        this.logs.push({ level: e.level, text: e.text, url: e.url });
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.consoleErrors = this.consoleErrors || [];
      }
    });
    ws.addEventListener('close', () => {
      for (const p of this.pending.values()) p.reject(new Error('CDP socket closed'));
      this.pending.clear();
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error('CDP timeout: ' + method));
        }
      }, 30000);
    });
  }
  async eval(expression, awaitPromise = true) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise, userGesture: true });
    if (r.exceptionDetails) {
      throw new Error('Eval exception: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    }
    return r.result ? r.result.value : undefined;
  }
  async waitFor(expression, timeout = 15000, interval = 120) {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeout) {
      try {
        last = await this.eval(expression);
        if (last) return last;
      } catch (e) { last = 'ERR ' + e.message; }
      await sleep(interval);
    }
    throw new Error('waitFor timeout: ' + expression + ' last=' + JSON.stringify(last));
  }
  async setViewport(width, height, { mobile = true, deviceScaleFactor = 2 } = {}) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile, screenWidth: width, screenHeight: height });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
    if (mobile) {
      await this.send('Emulation.setUserAgentOverride', {
        userAgent: 'Mozilla/5.0 (Linux; Android 16; HONOR MAA-AN00) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv8l'
      });
    } else {
      await this.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', platform: 'Win32' });
    }
  }
  async goto(url, waitMs = 900) {
    await this.send('Page.navigate', { url });
    await this.waitFor("document.readyState === 'complete'", 15000);
    await sleep(waitMs);
  }
  async reload(waitMs = 900) {
    await this.send('Page.reload', { ignoreCache: true });
    await this.waitFor("document.readyState === 'complete'", 15000);
    await sleep(waitMs);
  }
  async screenshot(file, { fullPage = false } = {}) {
    let params = { format: 'png', fromSurface: true, captureBeyondViewport: false };
    if (fullPage) {
      const m = await this.send('Page.getLayoutMetrics');
      const cs = m.cssContentSize || m.contentSize;
      params = { format: 'png', fromSurface: true, captureBeyondViewport: true, clip: { x: 0, y: 0, width: cs.width, height: cs.height, scale: 1 } };
    }
    const r = await this.send('Page.captureScreenshot', params);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }
  close() { try { this.ws.close(); } catch (e) {} }
}
