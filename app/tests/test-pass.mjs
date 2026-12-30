import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const SYNC = path.join(APP_DIR, 'scripts', 'sync-assets.mjs');
const WEB_DIR = path.join(APP_DIR, 'web');
const DIST_BIN = path.join(APP_DIR, 'dist', 'windows', 'Smudgel.exe');
const TARGET_BIN = path.join(APP_DIR, 'src-tauri', 'target', 'release', 'Smudgel.exe');
const BIN = fs.existsSync(DIST_BIN) ? DIST_BIN : TARGET_BIN;
const DRAWN_SAMPLE = path.join(APP_DIR, 'accept', 'pets', 'drawn-0.smudgel');

function runSync(envExtra = {}) {
  try {
    const out = execFileSync(process.execPath, [SYNC], {
      cwd: APP_DIR,
      env: { ...process.env, ...envExtra },
      stdio: 'pipe',
      encoding: 'utf8',
    });
    return { ok: true, out };
  } catch (e) {
    return { ok: false, err: String(e.stderr || e.stdout || e.message) };
  }
}

function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function killTree(pid) {
  try {
    execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore' });
  } catch {
    // already exited
  }
}

function expectRefused(args, label) {
  let failed = false;
  try {
    execFileSync(BIN, args, { stdio: 'pipe', timeout: 8000 });
  } catch {
    failed = true;
  }
  if (!failed) {
    throw new Error(`Expected ${label} without --data to be refused with non-zero exit code.`);
  }
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smudgel-pass-'));

try {
  // 1. State OFF (default app/config.json): word "pass" must appear nowhere in web/ bundle files.
  const offRes = runSync();
  if (!offRes.ok) throw new Error('Default config (off) sync failed: ' + offRes.err);

  const checkFiles = [
    path.join(WEB_DIR, 'config.generated.js'),
    path.join(WEB_DIR, 'index.html'),
    path.join(WEB_DIR, 'head.js'),
    path.join(WEB_DIR, 'app.js'),
    path.join(WEB_DIR, 'overlay.js'),
    path.join(WEB_DIR, 'lang', 'en.json'),
    path.join(WEB_DIR, 'lang', 'zh.json'),
    path.join(WEB_DIR, 'lang', 'ko.json'),
    path.join(WEB_DIR, 'lang', 'ja.json'),
  ];
  for (const fp of checkFiles) {
    const text = fs.readFileSync(fp, 'utf8');
    if (/\bpass\b/i.test(text)) {
      throw new Error(`Found forbidden word "pass" while disabled in ${path.basename(fp)}`);
    }
  }
  const genOff = JSON.parse(fs.readFileSync(path.join(WEB_DIR, 'config.generated.js'), 'utf8').replace(/^window\.SMUDGEL_CONFIG = /, '').replace(/;\s*$/, ''));
  if (genOff.ownDrawingGate) throw new Error('Gate should be omitted when disabled');

  // 2. State ON without price -> sync must fail
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const rawPub = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  const pubB64 = rawPub.toString('base64');

  const noPriceCfg = path.join(tmpDir, 'no-price.json');
  fs.writeFileSync(noPriceCfg, JSON.stringify({
    name: 'Smudgel',
    appId: 'app.smudgel.desktop',
    fileEnding: 'smudgel',
    studioUrl: '',
    versionUrl: '',
    ownDrawingPass: { enabled: true, priceUsd: null, receiptPublicKey: pubB64 },
  }));
  if (runSync({ SMUDGEL_CONFIG: noPriceCfg }).ok) {
    throw new Error('Expected build sync to fail when enabled without priceUsd');
  }

  // 3. State ON without public key -> sync must fail
  const noKeyCfg = path.join(tmpDir, 'no-key.json');
  fs.writeFileSync(noKeyCfg, JSON.stringify({
    name: 'Smudgel',
    appId: 'app.smudgel.desktop',
    fileEnding: 'smudgel',
    studioUrl: '',
    versionUrl: '',
    ownDrawingPass: { enabled: true, priceUsd: 4.99, receiptPublicKey: '' },
  }));
  if (runSync({ SMUDGEL_CONFIG: noKeyCfg }).ok) {
    throw new Error('Expected build sync to fail when enabled without receiptPublicKey');
  }

  // 4. State ON with valid throwaway Ed25519 key + price -> sync succeeds and includes price/lang strings
  const onCfg = path.join(tmpDir, 'on.json');
  const onCfgObj = {
    name: 'Smudgel',
    appId: 'app.smudgel.desktop',
    fileEnding: 'smudgel',
    studioUrl: '',
    versionUrl: '',
    ownDrawingPass: { enabled: true, priceUsd: 4.99, receiptPublicKey: pubB64 },
  };
  fs.writeFileSync(onCfg, JSON.stringify(onCfgObj), 'utf8');
  const onRes = runSync({ SMUDGEL_CONFIG: onCfg });
  if (!onRes.ok) throw new Error('Expected enabled config sync to succeed: ' + onRes.err);

  const genOn = JSON.parse(fs.readFileSync(path.join(WEB_DIR, 'config.generated.js'), 'utf8').replace(/^window\.SMUDGEL_CONFIG = /, '').replace(/;\s*$/, ''));
  if (!genOn.ownDrawingGate?.enabled || genOn.ownDrawingGate?.priceUsd !== 4.99) {
    throw new Error('Enabled config missing priceUsd in config.generated.js');
  }
  const enOn = JSON.parse(fs.readFileSync(path.join(WEB_DIR, 'lang', 'en.json'), 'utf8'));
  if (!enOn['gate.title'] || !enOn['gate.price']) {
    throw new Error('Enabled config missing receipt language strings');
  }

  // 5. Verify canonical Ed25519 receipt signing and tamper rejection
  const receiptPayload = { product: 'own-drawing', issued: '2026-12-29' };
  const msg = Buffer.from(canon(receiptPayload), 'utf8');
  const sig = crypto.sign(null, msg, privateKey);
  const okVerify = crypto.verify(null, msg, publicKey, sig);
  if (!okVerify) throw new Error('Ed25519 signature failed self-verification');

  const tamperedMsg = Buffer.from(canon({ product: 'own-drawing', issued: '2027-01-01' }), 'utf8');
  const badVerify = crypto.verify(null, tamperedMsg, publicKey, sig);
  if (badVerify) throw new Error('Tampered receipt was wrongly verified');

  // 6. Test-only flag refusal without --data
  const ptrFile = path.join(tmpDir, 'ptr.json');
  fs.writeFileSync(ptrFile, JSON.stringify([[0, 640, 360], [1000, 640, 360]]), 'utf8');
  expectRefused(['--offscreen'], '--offscreen');
  expectRefused(['--pointer', ptrFile], '--pointer');

  // 7. Live Rust-side own-drawing gate test with main window closed (--no-main)
  const drawnObj = JSON.parse(fs.readFileSync(DRAWN_SAMPLE, 'utf8'));
  drawnObj.id = 'gate_drawn_00000000001';
  const drawnFile = path.join(tmpDir, 'drawn.smudgel');
  fs.writeFileSync(drawnFile, JSON.stringify(drawnObj), 'utf8');

  // 7a. Without receipt: after shortened limit (2500ms), reverts activePetId to lastAllowedPetId ("ready:dog")
  const gateNoRcpt = path.join(tmpDir, 'gate-no-rcpt');
  fs.mkdirSync(gateNoRcpt, { recursive: true });
  execFileSync(BIN, ['--data', gateNoRcpt, '--import', drawnFile], { stdio: 'pipe' });
  fs.writeFileSync(path.join(gateNoRcpt, 'settings.json'), JSON.stringify({
    startWithComputer: false,
    autostartAsked: true,
    sound: false,
    hotkey: 'Ctrl+Alt+H',
    hideInFullscreen: true,
    hideWhileTyping: false,
    showInScreenshots: false,
    language: 'en',
    activePetId: drawnObj.id,
    lastAllowedPetId: 'ready:dog',
    firstRunDone: true,
  }, null, 2), 'utf8');

  const pA = spawn(BIN, [
    '--data', gateNoRcpt,
    '--offscreen',
    '--no-main',
    '--pointer', ptrFile,
    '--test-config', onCfg,
    '--visit-limit-ms', '2500',
  ], { stdio: 'ignore', windowsHide: true });
  try {
    await sleep(4500);
  } finally {
    killTree(pA.pid);
    await sleep(500);
  }
  const sAfterA = JSON.parse(fs.readFileSync(path.join(gateNoRcpt, 'settings.json'), 'utf8'));
  if (sAfterA.activePetId !== 'ready:dog') {
    throw new Error(`Expected Rust gate to revert to lastAllowedPetId "ready:dog" with window closed, got "${sAfterA.activePetId}"`);
  }

  // 7b. With valid signed Ed25519 receipt: stays on own drawing past shortened limit
  const gateWithRcpt = path.join(tmpDir, 'gate-with-rcpt');
  fs.mkdirSync(gateWithRcpt, { recursive: true });
  execFileSync(BIN, ['--data', gateWithRcpt, '--import', drawnFile], { stdio: 'pipe' });
  fs.writeFileSync(path.join(gateWithRcpt, 'receipt.json'), JSON.stringify({
    ...receiptPayload,
    sig: sig.toString('base64'),
  }), 'utf8');
  fs.writeFileSync(path.join(gateWithRcpt, 'settings.json'), JSON.stringify({
    startWithComputer: false,
    autostartAsked: true,
    sound: false,
    hotkey: 'Ctrl+Alt+H',
    hideInFullscreen: true,
    hideWhileTyping: false,
    showInScreenshots: false,
    language: 'en',
    activePetId: drawnObj.id,
    lastAllowedPetId: 'ready:dog',
    firstRunDone: true,
  }, null, 2), 'utf8');

  const pB = spawn(BIN, [
    '--data', gateWithRcpt,
    '--offscreen',
    '--no-main',
    '--pointer', ptrFile,
    '--test-config', onCfg,
    '--visit-limit-ms', '2500',
  ], { stdio: 'ignore', windowsHide: true });
  try {
    await sleep(4500);
  } finally {
    killTree(pB.pid);
    await sleep(500);
  }
  const sAfterB = JSON.parse(fs.readFileSync(path.join(gateWithRcpt, 'settings.json'), 'utf8'));
  if (sAfterB.activePetId !== drawnObj.id) {
    throw new Error(`Expected valid receipt to keep own drawing "${drawnObj.id}", got "${sAfterB.activePetId}"`);
  }

  console.log('Verified both states (off: zero "pass" strings; on: rejects missing price/key, emits config price, Ed25519 receipt verifies and rejects tampering), --offscreen/--pointer refusal without --data, and Rust-side visit gate with window closed (reverts to ready:dog without receipt, keeps drawing with valid receipt).');
} finally {
  // Always restore default app/config.json generated files
  runSync();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
