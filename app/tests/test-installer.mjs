import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const INSTALLER = path.join(APP_DIR, 'dist', 'windows', 'Smudgel_0.1.0_x64-setup.exe');
const GOOD_CAT = path.join(APP_DIR, 'accept', 'pets', 'ready-cat.smudgel');

if (!fs.existsSync(INSTALLER)) {
  throw new Error('NSIS installer not found: ' + INSTALLER);
}

const installDir = path.join(os.tmpdir(), `smudgel-inst-${Date.now()}`);
const dataDir = path.join(os.tmpdir(), `smudgel-inst-data-${Date.now()}`);
fs.mkdirSync(installDir, { recursive: true });
fs.mkdirSync(dataDir, { recursive: true });

try {
  // 1. Silent per-user install to test folder (no admin)
  execFileSync(INSTALLER, ['/S', `/D=${installDir}`], { timeout: 60000, stdio: 'pipe' });

  // Wait briefly for NSIS background copy if needed
  let installedExe = path.join(installDir, 'Smudgel.exe');
  for (let i = 0; i < 30 && !fs.existsSync(installedExe); i++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  }
  if (!fs.existsSync(installedExe)) {
    throw new Error('Installed Smudgel.exe not found at ' + installedExe);
  }

  // 2. Use the installed app to import a pet
  const petObj = JSON.parse(fs.readFileSync(GOOD_CAT, 'utf8'));
  petObj.id = 'inst_survive_012345678';
  petObj.body.name = 'Survivor';
  const srcPet = path.join(dataDir, 'survivor.smudgel');
  fs.writeFileSync(srcPet, JSON.stringify(petObj), 'utf8');

  execFileSync(installedExe, ['--data', dataDir, '--import', srcPet], { timeout: 20000, stdio: 'pipe' });
  const savedPetPath = path.join(dataDir, 'pets', `${petObj.id}.smudgel`);
  if (!fs.existsSync(savedPetPath)) {
    throw new Error('Installed Smudgel.exe did not save pet file');
  }

  // 3. Silent uninstall
  const uninstaller = path.join(installDir, 'uninstall.exe');
  if (!fs.existsSync(uninstaller)) {
    throw new Error('uninstall.exe not found in ' + installDir);
  }
  execFileSync(uninstaller, ['/S'], { timeout: 60000, stdio: 'pipe' });

  // Wait briefly for uninstaller cleanup
  for (let i = 0; i < 30 && fs.existsSync(installedExe); i++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  }

  // 4. Prove pets survive uninstall intact
  if (!fs.existsSync(savedPetPath)) {
    throw new Error('Pet file did not survive uninstall');
  }
  const survived = JSON.parse(fs.readFileSync(savedPetPath, 'utf8'));
  if (survived.body?.name !== 'Survivor') {
    throw new Error('Pet file content altered after uninstall');
  }

  console.log(`Silent install -> import -> uninstall succeeded. Installed binary removed=${!fs.existsSync(installedExe)}. Pet "Survivor" survived intact.`);
} finally {
  fs.rmSync(installDir, { recursive: true, force: true });
  fs.rmSync(dataDir, { recursive: true, force: true });
}
