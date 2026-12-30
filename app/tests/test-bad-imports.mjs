import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const BIN = path.join(APP_DIR, 'dist', 'windows', 'Smudgel.exe');
const FALLBACK_BIN = path.join(APP_DIR, 'src-tauri', 'target', 'release', 'Smudgel.exe');
const BAD_DIR = path.join(APP_DIR, 'accept', 'bad');
const REF_PATH = path.join(APP_DIR, 'accept', 'reference.json');
const GOOD_CAT = path.join(APP_DIR, 'accept', 'pets', 'ready-cat.smudgel');

const exe = fs.existsSync(BIN) ? BIN : FALLBACK_BIN;
if (!fs.existsSync(exe)) throw new Error('Smudgel.exe not found: ' + exe);

const ref = JSON.parse(fs.readFileSync(REF_PATH, 'utf8'));
const expectedBad = ref.bad || {};
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smudgel-bad-'));

function runImport(dataDir, filePath) {
  execFileSync(exe, ['--data', dataDir, '--import', filePath], { timeout: 20000, stdio: 'pipe' });
  const outPath = path.join(dataDir, 'last-import.json');
  if (!fs.existsSync(outPath)) throw new Error('Missing last-import.json after importing ' + filePath);
  return JSON.parse(fs.readFileSync(outPath, 'utf8'));
}

try {
  // 1. Every file in accept/bad must be refused with the exact listed reason
  const badKeys = Object.keys(expectedBad);
  for (const key of badKeys) {
    const filePath = path.join(BAD_DIR, `${key}.smudgel`);
    const res = runImport(tmpDir, filePath);
    if (res.ok !== false) {
      throw new Error(`${key}.smudgel was accepted unexpectedly`);
    }
    if (res.error !== expectedBad[key]) {
      throw new Error(`${key}.smudgel error mismatch: got "${res.error}", expected "${expectedBad[key]}"`);
    }
  }

  // 2. Valid import
  const goodRes = runImport(tmpDir, GOOD_CAT);
  if (!goodRes.ok || !goodRes.id) {
    throw new Error('Good cat import failed: ' + JSON.stringify(goodRes));
  }

  // 3. Same animal, same content -> no duplicate
  const sameRes = runImport(tmpDir, GOOD_CAT);
  if (!sameRes.ok || sameRes.status !== 'same' || sameRes.id !== goodRes.id) {
    throw new Error('Same-content import unexpected: ' + JSON.stringify(sameRes));
  }
  const petFiles = fs.readdirSync(path.join(tmpDir, 'pets')).filter(f => f.endsWith('.smudgel'));
  if (petFiles.length !== 1) {
    throw new Error(`Expected 1 pet file after duplicate import, got ${petFiles.length}`);
  }

  // 4. Same id, different content -> conflict
  const catObj = JSON.parse(fs.readFileSync(GOOD_CAT, 'utf8'));
  catObj.body.name = 'Mop';
  const conflictFile = path.join(tmpDir, 'conflict.smudgel');
  fs.writeFileSync(conflictFile, JSON.stringify(catObj), 'utf8');
  const conflictRes = runImport(tmpDir, conflictFile);
  if (conflictRes.ok !== false || conflictRes.error !== 'conflict' || conflictRes.status !== 'conflict') {
    throw new Error('Expected conflict status, got: ' + JSON.stringify(conflictRes));
  }

  // 5. Unknown well-formed look field preserved
  const unknownObj = JSON.parse(fs.readFileSync(GOOD_CAT, 'utf8'));
  unknownObj.id = 'unk_test_id_0123456789';
  unknownObj.body.look.wear = [{ item: 'future_hat', color: 'blue' }];
  const unknownFile = path.join(tmpDir, 'unknown.smudgel');
  fs.writeFileSync(unknownFile, JSON.stringify(unknownObj), 'utf8');
  const unkRes = runImport(tmpDir, unknownFile);
  if (!unkRes.ok) throw new Error('Unknown look item refused: ' + JSON.stringify(unkRes));
  const savedUnk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'pets', `${unkRes.id}.smudgel`), 'utf8'));
  if (savedUnk.body.look.wear?.[0]?.item !== 'future_hat') {
    throw new Error('Unknown look field was not preserved');
  }

  // 6. 200-pet limit enforced
  const limitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smudgel-limit-'));
  try {
    fs.mkdirSync(path.join(limitDir, 'pets'), { recursive: true });
    for (let i = 0; i < 200; i++) {
      const id = ('lim' + String(i).padStart(4, '0')).padEnd(22, 'x');
      const o = JSON.parse(fs.readFileSync(GOOD_CAT, 'utf8'));
      o.id = id;
      o.body.name = 'P' + i;
      fs.writeFileSync(path.join(limitDir, 'pets', `${id}.smudgel`), JSON.stringify(o), 'utf8');
    }
    const extraObj = JSON.parse(fs.readFileSync(GOOD_CAT, 'utf8'));
    extraObj.id = 'extra_pet_over_limit__';
    const extraFile = path.join(limitDir, 'extra.smudgel');
    fs.writeFileSync(extraFile, JSON.stringify(extraObj), 'utf8');
    const limRes = runImport(limitDir, extraFile);
    if (limRes.ok !== false || limRes.error !== 'limit') {
      throw new Error('Expected limit error at 201st pet, got: ' + JSON.stringify(limRes));
    }
  } finally {
    fs.rmSync(limitDir, { recursive: true, force: true });
  }

  console.log(`Refused all ${badKeys.length} bad fixtures with exact reason codes; passed duplicate, conflict, unknown-field, and 200-pet limit checks.`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
