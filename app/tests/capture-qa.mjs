import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const QA_DIR = path.join(APP_DIR, 'qa');
const DIST_BIN = path.join(APP_DIR, 'dist', 'windows', 'Smudgel.exe');
const TARGET_BIN = path.join(APP_DIR, 'src-tauri', 'target', 'release', 'Smudgel.exe');
const BIN = fs.existsSync(DIST_BIN) ? DIST_BIN : TARGET_BIN;
const ACCEPT_PETS = path.join(APP_DIR, 'accept', 'pets');

if (!fs.existsSync(BIN)) {
  throw new Error('Smudgel.exe not found: ' + BIN);
}

fs.mkdirSync(QA_DIR, { recursive: true });

// Remove stale screenshots from the earlier round.
for (const old of ['main-desktop.png', 'main-390.png', 'desktop-overlay.png']) {
  const p = path.join(QA_DIR, old);
  if (fs.existsSync(p)) fs.rmSync(p, { force: true });
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function killTree(pid) {
  try {
    execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore' });
  } catch {
    // already exited
  }
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.openPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  async connect() {
    await this.openPromise;
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error('CDP eval error: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result ? res.result.value : undefined;
  }
  async screenshot(outPath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPath, Buffer.from(res.data, 'base64'));
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function waitForTarget(port, matchFn, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json`);
      if (res.ok) {
        const list = await res.json();
        const hit = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl && matchFn(t));
        if (hit) return hit;
      }
    } catch {
      // not listening yet
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for WebView2 target on port ${port}`);
}

async function waitForCondition(client, expr, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ok = await client.eval(expr);
      if (ok) return true;
    } catch {
      // retry while loading
    }
    await sleep(200);
  }
  return false;
}

function writeStillPointer(filePath, x = 640, y = 360) {
  fs.writeFileSync(filePath, JSON.stringify([[0, x, y], [1000, x, y]]), 'utf8');
}

function seedPets(dataDir) {
  const tmp = path.join(dataDir, '_seed');
  fs.mkdirSync(tmp, { recursive: true });

  // 1. Dressed dog with tall hat
  const dog = JSON.parse(fs.readFileSync(path.join(ACCEPT_PETS, 'ready-dog.smudgel'), 'utf8'));
  dog.id = 'qa_hat_dog_00000000001';
  dog.body.name = 'Tophat';
  dog.body.look = { coat: 'ginger', wear: [{ item: 'hat', color: 'red' }] };
  const dogFile = path.join(tmp, 'dog.smudgel');
  fs.writeFileSync(dogFile, JSON.stringify(dog), 'utf8');
  execFileSync(BIN, ['--data', dataDir, '--import', dogFile], { stdio: 'pipe' });

  // 2. Own drawing (drawn-0.smudgel)
  const drawn = JSON.parse(fs.readFileSync(path.join(ACCEPT_PETS, 'drawn-0.smudgel'), 'utf8'));
  drawn.id = 'qa_drawn_0000000000002';
  drawn.body.name = 'Doodle';
  const drawnFile = path.join(tmp, 'drawn.smudgel');
  fs.writeFileSync(drawnFile, JSON.stringify(drawn), 'utf8');
  execFileSync(BIN, ['--data', dataDir, '--import', drawnFile], { stdio: 'pipe' });

  // 3. Sleepy frog
  const frog = JSON.parse(fs.readFileSync(path.join(ACCEPT_PETS, 'ready-frog.smudgel'), 'utf8'));
  frog.id = 'qa_frog_00000000000003';
  frog.body.name = 'Moss';
  frog.body.look = { mood: 'sleepy' };
  const frogFile = path.join(tmp, 'frog.smudgel');
  fs.writeFileSync(frogFile, JSON.stringify(frog), 'utf8');
  execFileSync(BIN, ['--data', dataDir, '--import', frogFile], { stdio: 'pipe' });

  fs.rmSync(tmp, { recursive: true, force: true });
  return { drawnId: drawn.id, hatDogId: dog.id };
}

function writeSettings(dataDir, patch) {
  const base = {
    startWithComputer: false,
    autostartAsked: true,
    sound: false,
    hotkey: 'Ctrl+Alt+H',
    hideInFullscreen: true,
    hideWhileTyping: false,
    showInScreenshots: false,
    language: 'en',
    activePetId: 'ready:cat',
    lastAllowedPetId: 'ready:cat',
    firstRunDone: true,
    ...patch,
  };
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify(base, null, 2), 'utf8');
}

async function setViewport(client, width, height) {
  await client.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 500,
  });
  await client.eval(`window.dispatchEvent(new Event('resize')); if (window.AppHead) window.AppHead.snap();`);
  await sleep(350);
}

async function checkLayout(client, label) {
  const info = await client.eval(`(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    const sw = document.documentElement.scrollWidth;
    const iw = window.innerWidth;
    const signEl = document.getElementById('sign-status');
    const signHidden = !signEl || signEl.hidden || !signEl.textContent.trim();
    const clipped = [];
    for (const c of document.querySelectorAll('.shelf canvas')) {
      if (!c.width || !c.height || !c.offsetParent) continue;
      const g = c.getContext('2d');
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const rowHas = y => {
        for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 20) return true;
        return false;
      };
      const colHas = x => {
        for (let y = 0; y < c.height; y++) if (d[(y * c.width + x) * 4 + 3] > 20) return true;
        return false;
      };
      const btn = c.closest('button');
      const name = btn ? btn.textContent.trim() : '?';
      if (rowHas(0) || colHas(0) || colHas(c.width - 1)) {
        clipped.push({ name, top: rowHas(0), left: colHas(0), right: colHas(c.width - 1), w: c.width, h: c.height });
      }
    }
    return { overflow, sw, iw, signHidden, clipped };
  })()`);
  console.log(`[check] ${label}:`, JSON.stringify(info));
  return info;
}

async function launchOffscreen(dataDir, extraArgs, port) {
  const proc = spawn(BIN, ['--data', dataDir, '--offscreen', ...extraArgs], {
    stdio: 'ignore',
    windowsHide: true,
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    },
  });
  return proc;
}

async function runMainCaptures() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smudgel-qa-main-'));
  const ptrFile = path.join(dataDir, 'ptr.json');
  writeStillPointer(ptrFile);
  const { drawnId } = seedPets(dataDir);
  writeSettings(dataDir, { activePetId: 'ready:cat', firstRunDone: true, autostartAsked: true });

  const port = await getFreePort();
  const proc = await launchOffscreen(dataDir, ['--pointer', ptrFile], port);
  let client;
  try {
    const target = await waitForTarget(port, t => /index\.html/.test(t.url) || t.title === 'Smudgel');
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await waitForCondition(client, `document.querySelectorAll('#ready-shelf canvas').length === 8 && document.querySelectorAll('#user-shelf canvas').length >= 3`);
    await client.eval(`document.fonts && document.fonts.ready`);
    await sleep(600);

    // 1. animals-940.png
    await setViewport(client, 940, 820);
    await sleep(300);
    await checkLayout(client, 'animals-940');
    await client.screenshot(path.join(QA_DIR, 'animals-940.png'));

    // 2. animals-390.png
    await setViewport(client, 390, 800);
    await sleep(300);
    await checkLayout(client, 'animals-390');
    await client.screenshot(path.join(QA_DIR, 'animals-390.png'));

    // 3. settings-390.png
    await client.eval(`document.querySelector('.pages a[data-p="settings"]').click();`);
    await sleep(500);
    await checkLayout(client, 'settings-390');
    await client.screenshot(path.join(QA_DIR, 'settings-390.png'));

    // 4. settings-940.png
    await setViewport(client, 940, 820);
    await sleep(400);
    await checkLayout(client, 'settings-940');
    await client.screenshot(path.join(QA_DIR, 'settings-940.png'));

    // 5. own-drawing-940.png (switch back to Animals and click Doodle)
    await client.eval(`document.querySelector('.pages a[data-p="animals"]').click();`);
    await sleep(400);
    await client.eval(`(() => {
      const btn = [...document.querySelectorAll('#user-shelf button')].find(b => b.textContent.trim() === 'Doodle');
      if (btn) btn.click();
    })()`);
    await sleep(700);
    await client.eval(`if (window.AppHead) window.AppHead.snap();`);
    await sleep(250);
    await checkLayout(client, 'own-drawing-940');
    await client.screenshot(path.join(QA_DIR, 'own-drawing-940.png'));

    // 6. chinese-940.png (switch back to cat & click Chinese sign)
    await client.eval(`document.querySelector('#ready-shelf button').click();`);
    await sleep(400);
    await client.eval(`document.querySelector('#signs .sign[data-lang="zh"]').click();`);
    await sleep(900);
    await client.eval(`if (window.AppHead) window.AppHead.snap();`);
    await sleep(300);
    await checkLayout(client, 'chinese-940');
    await client.screenshot(path.join(QA_DIR, 'chinese-940.png'));

    void drawnId;
  } finally {
    if (client) client.close();
    killTree(proc.pid);
    await sleep(700);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function runFirstRunCapture() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smudgel-qa-first-'));
  const ptrFile = path.join(dataDir, 'ptr.json');
  writeStillPointer(ptrFile);
  writeSettings(dataDir, { activePetId: 'ready:cat', firstRunDone: false, autostartAsked: false });

  const port = await getFreePort();
  const proc = await launchOffscreen(dataDir, ['--pointer', ptrFile], port);
  let client;
  try {
    const target = await waitForTarget(port, t => /index\.html/.test(t.url) || t.title === 'Smudgel');
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await waitForCondition(client, `!document.getElementById('first-run').hidden && document.querySelectorAll('#ready-shelf canvas').length === 8`);
    await client.eval(`document.fonts && document.fonts.ready`);
    await setViewport(client, 940, 820);
    await sleep(450);
    await checkLayout(client, 'first-run-940');
    await client.screenshot(path.join(QA_DIR, 'first-run-940.png'));
  } finally {
    if (client) client.close();
    killTree(proc.pid);
    await sleep(700);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function runOverlayCapture() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smudgel-qa-ov-'));
  const ptrFile = path.join(dataDir, 'ptr.json');
  // Walk gently near center so the cat stands clearly inside the overlay canvas.
  const pts = [];
  for (let t = 0; t <= 2000; t += 50) {
    const u = t / 2000;
    pts.push([t, Math.round(560 + 80 * u), Math.round(420)]);
  }
  pts.push([2100, 640, 420]);
  fs.writeFileSync(ptrFile, JSON.stringify(pts), 'utf8');
  writeSettings(dataDir, { activePetId: 'ready:cat', firstRunDone: true, autostartAsked: true });

  const port = await getFreePort();
  const proc = await launchOffscreen(dataDir, ['--no-main', '--pointer', ptrFile], port);
  let client;
  try {
    const target = await waitForTarget(port, t => /overlay\.html/.test(t.url));
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await waitForCondition(client, `document.getElementById('live') && document.getElementById('live').width > 0`);
    await sleep(2600);
    await client.eval(`document.documentElement.style.background = '#efeae0'; document.body.style.background = '#efeae0';`);
    await sleep(300);
    await client.screenshot(path.join(QA_DIR, 'overlay-offscreen.png'));
    console.log('[check] overlay-offscreen captured.');
  } finally {
    if (client) client.close();
    killTree(proc.pid);
    await sleep(700);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

await runMainCaptures();
await runFirstRunCapture();
await runOverlayCapture();
console.log('Captured all 8 off-screen QA screenshots in app/qa/.');
