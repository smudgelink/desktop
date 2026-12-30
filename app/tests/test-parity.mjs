import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const BIN = path.join(APP_DIR, 'dist', 'windows', 'Smudgel.exe');
const FALLBACK_BIN = path.join(APP_DIR, 'src-tauri', 'target', 'release', 'Smudgel.exe');
const PETS_DIR = path.join(APP_DIR, 'accept', 'pets');
const REF_PATH = path.join(APP_DIR, 'accept', 'reference.json');

const exe = fs.existsSync(BIN) ? BIN : FALLBACK_BIN;
if (!fs.existsSync(exe)) throw new Error('Smudgel.exe not found: ' + exe);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smudgel-parity-'));
const outFile = path.join(tmpDir, 'out.json');

try {
  execFileSync(exe, ['--selftest', PETS_DIR, outFile], { timeout: 60000, stdio: 'pipe' });
  if (!fs.existsSync(outFile)) throw new Error('selftest did not write ' + outFile);

  const actual = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  const ref = JSON.parse(fs.readFileSync(REF_PATH, 'utf8'));
  const expectedPets = ref.pets || {};
  const names = Object.keys(expectedPets);
  if (names.length === 0) throw new Error('reference.json has no pets');

  let maxErr = 0;
  let maxLagPct = 0;
  const failures = [];

  for (const name of names) {
    const exp = expectedPets[name];
    const got = actual[name];
    if (!got || got.error) {
      failures.push(`${name}: missing or error (${got?.error})`);
      continue;
    }
    if (!Array.isArray(got.path) || got.path.length !== exp.path.length) {
      failures.push(`${name}: path length mismatch (${got.path?.length} vs ${exp.path.length})`);
      continue;
    }
    let petMaxErr = 0;
    for (let i = 0; i < exp.path.length; i++) {
      const dx = got.path[i][0] - exp.path[i][0];
      const dy = got.path[i][1] - exp.path[i][1];
      const d = Math.hypot(dx, dy);
      if (d > petMaxErr) petMaxErr = d;
      if (d > maxErr) maxErr = d;
    }
    if (petMaxErr > 1.0) {
      failures.push(`${name}: max point error ${petMaxErr.toFixed(4)} px (> 1.0 px)`);
    }
    const lagDiffPct = exp.lag > 0 ? Math.abs(got.lag - exp.lag) / exp.lag * 100 : 0;
    if (lagDiffPct > maxLagPct) maxLagPct = lagDiffPct;
    if (lagDiffPct > 10) {
      failures.push(`${name}: lag diff ${lagDiffPct.toFixed(2)}% (${got.lag} vs ${exp.lag})`);
    }
  }

  if (failures.length) {
    throw new Error('Parity failures:\n' + failures.join('\n'));
  }

  console.log(`Checked ${names.length} pets. Max point error: ${maxErr.toFixed(4)} px (limit 1.0 px). Max lag diff: ${maxLagPct.toFixed(2)}% (limit 10%).`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
