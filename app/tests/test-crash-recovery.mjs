import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const BIN = path.join(APP_DIR, 'dist', 'windows', 'Smudgel.exe');
const FALLBACK_BIN = path.join(APP_DIR, 'src-tauri', 'target', 'release', 'Smudgel.exe');
const GOOD_CAT = path.join(APP_DIR, 'accept', 'pets', 'ready-cat.smudgel');

const exe = fs.existsSync(BIN) ? BIN : FALLBACK_BIN;
if (!fs.existsSync(exe)) throw new Error('Smudgel.exe not found: ' + exe);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smudgel-crash-'));

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

try {
  // Seed 5 pets that must never be lost during forced quits.
  const seeded = [];
  for (let i = 0; i < 5; i++) {
    const o = JSON.parse(fs.readFileSync(GOOD_CAT, 'utf8'));
    o.id = `seed_pet_${i}`.padEnd(22, 'a');
    o.body.name = `Seed${i}`;
    const p = path.join(tmpDir, `seed-${i}.smudgel`);
    fs.writeFileSync(p, JSON.stringify(o), 'utf8');
    execFileSync(exe, ['--data', tmpDir, '--import', p], { stdio: 'pipe', timeout: 15000 });
    seeded.push(o.id);
  }

  // Perform 10 forced kills during active import/save cycles.
  let kills = 0;
  for (let i = 0; i < 10; i++) {
    const o = JSON.parse(fs.readFileSync(GOOD_CAT, 'utf8'));
    o.id = `crash_pet_${i}`.padEnd(22, 'b');
    o.body.name = `Crash${i}`;
    const p = path.join(tmpDir, `crash-${i}.smudgel`);
    fs.writeFileSync(p, JSON.stringify(o), 'utf8');

    const child = spawn(exe, ['--data', tmpDir, '--import', p], { stdio: 'ignore' });
    const gone = new Promise(res => child.on('exit', res)); // listen first: an import can end before the kill
    await sleep(5 + (i % 4) * 5);
    if (child.exitCode === null) {
      child.kill('SIGKILL');
      kills++;
    }
    await gone;
  }
  if (!kills) throw new Error('No import was still running when it was killed, so nothing was tested');

  // Verify every seeded pet survived intact and every .smudgel file in pets/ parses as valid JSON.
  const petsDir = path.join(tmpDir, 'pets');
  const files = fs.readdirSync(petsDir).filter(f => f.endsWith('.smudgel'));
  for (const sid of seeded) {
    const sp = path.join(petsDir, `${sid}.smudgel`);
    if (!fs.existsSync(sp)) throw new Error(`Seeded pet lost after forced quits: ${sid}`);
    const parsed = JSON.parse(fs.readFileSync(sp, 'utf8'));
    if (parsed.kind !== 'pet' || parsed.v !== 1 || parsed.id !== sid) {
      throw new Error(`Seeded pet corrupted: ${sid}`);
    }
  }

  let validCount = 0;
  for (const f of files) {
    const raw = fs.readFileSync(path.join(petsDir, f), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed.kind !== 'pet' || !parsed.body) throw new Error(`Corrupt saved file: ${f}`);
    validCount++;
  }

  // Corrupt library.json and confirm a subsequent launch/import rebuilds it with 0 pets lost.
  fs.writeFileSync(path.join(tmpDir, 'library.json'), '{CORRUPT JSON!!!', 'utf8');
  const checkPet = JSON.parse(fs.readFileSync(GOOD_CAT, 'utf8'));
  checkPet.id = 'after_corrupt_idx_0001';
  checkPet.body.name = 'AfterCorrupt';
  const cp = path.join(tmpDir, 'after.smudgel');
  fs.writeFileSync(cp, JSON.stringify(checkPet), 'utf8');
  execFileSync(exe, ['--data', tmpDir, '--import', cp], { stdio: 'pipe', timeout: 15000 });

  const rebuiltIdx = JSON.parse(fs.readFileSync(path.join(tmpDir, 'library.json'), 'utf8'));
  for (const sid of seeded) {
    if (!rebuiltIdx.petIds.includes(sid)) {
      throw new Error(`Seeded pet missing after library.json rebuild: ${sid}`);
    }
  }

  console.log(`Survived 10 forced-quit cycles (${kills} killed mid-run). All ${seeded.length} seeded pets intact, ${validCount} valid pet files, corrupt library.json rebuilt cleanly.`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
