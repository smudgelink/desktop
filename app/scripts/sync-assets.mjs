import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(APP_DIR, '..');
const WEB_DIR = path.join(APP_DIR, 'web');

const ENGINE_FILES = [
  'antics.js',
  'treats.js',
  'drawn.js',
  'above.js',
  'ink.js',
  'kinds.js',
  'gait.js',
  'look.js',
  'made.js',
  'petfile.js',
  'pets.js',
  'toys.js',
  'guests.js',
  'trace.js',
];

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyExact(src, dst) {
  ensureDir(path.dirname(dst));
  const data = fs.readFileSync(src);
  fs.writeFileSync(dst, data);
  return data;
}

function validatePublicKey(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  if (/^[0-9a-fA-F]{64}$/.test(s)) {
    return Buffer.from(s, 'hex').toString('base64');
  }
  try {
    const buf = Buffer.from(s, 'base64');
    if (buf.length === 32) {
      return buf.toString('base64');
    }
  } catch {
    return null;
  }
  return null;
}

function loadConfig() {
  const cfgPath = process.env.SMUDGEL_CONFIG
    ? path.resolve(process.env.SMUDGEL_CONFIG)
    : path.join(APP_DIR, 'config.json');
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const odp = raw.ownDrawingPass || {};
  const enabled = odp.enabled === true;

  let normalizedPass;
  if (enabled) {
    const price = odp.priceUsd;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
      console.error('CONFIG ERROR: ownDrawingPass.enabled is true, but priceUsd is missing or invalid.');
      process.exit(1);
    }
    const pubB64 = validatePublicKey(odp.receiptPublicKey);
    if (!pubB64) {
      console.error('CONFIG ERROR: ownDrawingPass.enabled is true, but receiptPublicKey is missing or not a 32-byte Ed25519 key.');
      process.exit(1);
    }
    normalizedPass = {
      enabled: true,
      priceUsd: price,
      receiptPublicKey: pubB64,
    };
  } else {
    normalizedPass = { enabled: false };
  }

  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Smudgel',
    appId: typeof raw.appId === 'string' && raw.appId.trim() ? raw.appId.trim() : 'app.smudgel.desktop',
    fileEnding: typeof raw.fileEnding === 'string' && raw.fileEnding.trim() ? raw.fileEnding.trim() : 'smudgel',
    studioUrl: typeof raw.studioUrl === 'string' ? raw.studioUrl.trim() : '',
    versionUrl: typeof raw.versionUrl === 'string' ? raw.versionUrl.trim() : '',
    ownDrawingPass: normalizedPass,
  };
}

function parseWordsFile(filePath, includePass) {
  const out = { en: {}, zh: {}, ko: {}, ja: {} };
  const text = fs.readFileSync(filePath, 'utf8');
  let inPassSection = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      if (line.toLowerCase().includes('gate-only')) inPassSection = true;
      continue;
    }
    if (inPassSection && !includePass) continue;
    const cols = rawLine.split('|').map(c => c.trim());
    if (cols.length < 5) continue;
    const [key, en, zh, ko, ja] = cols;
    if (!key) continue;
    if (!includePass && key.startsWith('gate.')) continue;
    out.en[key] = en;
    out.zh[key] = zh;
    out.ko[key] = ko;
    out.ja[key] = ja;
  }
  return out;
}

const cfg = loadConfig();
const passEnabled = cfg.ownDrawingPass.enabled === true;

// 1. Copy engine files byte for byte and verify SHA-256 against accept/reference.json
const ref = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'accept', 'reference.json'), 'utf8'));
const refEngine = ref.engine || {};
for (const name of ENGINE_FILES) {
  const src = path.join(ROOT_DIR, 'engine', name);
  const dst = path.join(WEB_DIR, 'engine', name);
  const buf = copyExact(src, dst);
  const actual = sha256(buf);
  const expected = refEngine[name];
  if (!expected || actual !== expected) {
    console.error(`HASH MISMATCH for engine/${name}: expected ${expected}, got ${actual}`);
    process.exit(1);
  }
}

// 2. Copy vendor, fonts, mark.svg, and shared parity.js byte for byte
copyExact(path.join(ROOT_DIR, 'site', 'vendor', 'gsap.min.js'), path.join(WEB_DIR, 'vendor', 'gsap.min.js'));
copyExact(path.join(ROOT_DIR, 'site', 'vendor', 'shantell.woff2'), path.join(WEB_DIR, 'fonts', 'shantell.woff2'));
copyExact(path.join(ROOT_DIR, 'site', 'vendor', 'atkinson.woff2'), path.join(WEB_DIR, 'fonts', 'atkinson.woff2'));
copyExact(path.join(ROOT_DIR, 'site', 'fonts', 'kuaile.woff2'), path.join(WEB_DIR, 'fonts', 'kuaile.woff2'));
copyExact(path.join(ROOT_DIR, 'site', 'fonts', 'jua.woff2'), path.join(WEB_DIR, 'fonts', 'jua.woff2'));
copyExact(path.join(ROOT_DIR, 'site', 'fonts', 'yusei.woff2'), path.join(WEB_DIR, 'fonts', 'yusei.woff2'));
copyExact(path.join(ROOT_DIR, 'site', 'mark.svg'), path.join(WEB_DIR, 'mark.svg'));
copyExact(path.join(APP_DIR, 'shared', 'parity.js'), path.join(WEB_DIR, 'shared', 'parity.js'));

// 3. Build language JSON files from config/words.txt + app/i18n/app-words.txt
const sharedWords = parseWordsFile(path.join(ROOT_DIR, 'config', 'words.txt'), false);
const appWords = parseWordsFile(path.join(APP_DIR, 'i18n', 'app-words.txt'), passEnabled);
ensureDir(path.join(WEB_DIR, 'lang'));
for (const lang of ['en', 'zh', 'ko', 'ja']) {
  const merged = { ...sharedWords[lang], ...appWords[lang] };
  fs.writeFileSync(path.join(WEB_DIR, 'lang', `${lang}.json`), JSON.stringify(merged), 'utf8');
}

// 4. Write build-time config for web and Rust (omit pass/url words when switched off)
const webCfg = {
  name: cfg.name,
  appId: cfg.appId,
  fileEnding: cfg.fileEnding,
  studioUrl: cfg.studioUrl,
  versionUrl: cfg.versionUrl,
};
if (passEnabled) {
  webCfg.ownDrawingGate = {
    enabled: true,
    priceUsd: cfg.ownDrawingPass.priceUsd,
  };
}
fs.writeFileSync(
  path.join(WEB_DIR, 'config.generated.js'),
  `window.SMUDGEL_CONFIG = ${JSON.stringify(webCfg)};\n`,
  'utf8',
);

const rustCfgDir = path.join(APP_DIR, 'src-tauri', 'src');
ensureDir(rustCfgDir);
fs.writeFileSync(
  path.join(rustCfgDir, 'generated_config.json'),
  JSON.stringify(cfg, null, 2) + '\n',
  'utf8',
);

console.log(`Synced ${ENGINE_FILES.length} engine files (all hashes verified), fonts, gsap, mark.svg, parity.js, 4 langs, config (gate=${passEnabled ? 'on' : 'off'}).`);
