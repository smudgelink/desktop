import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const DIST_BIN = path.join(APP_DIR, 'dist', 'windows', 'Smudgel.exe');
const TARGET_BIN = path.join(APP_DIR, 'src-tauri', 'target', 'release', 'Smudgel.exe');
const BIN = fs.existsSync(DIST_BIN) ? DIST_BIN : TARGET_BIN;
const QA_DIR = path.join(APP_DIR, 'qa');

function psJson(script) {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    timeout: 15000,
  });
  return out.trim() ? JSON.parse(out.trim()) : null;
}

function getProcessTreeStats(rootPid) {
  const script = `
$root = ${rootPid}
$procs = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name
$ids = New-Object System.Collections.Generic.HashSet[int]
[void]$ids.Add($root)
$changed = $true
while ($changed) {
  $changed = $false
  foreach ($p in $procs) {
    if ($ids.Contains([int]$p.ParentProcessId) -and -not $ids.Contains([int]$p.ProcessId)) {
      [void]$ids.Add([int]$p.ProcessId)
      $changed = $true
    }
  }
}
$totalWs = 0
$totalCpu = 0.0
$count = 0
foreach ($id in $ids) {
  try {
    $gp = Get-Process -Id $id -ErrorAction Stop
    $totalWs += $gp.WorkingSet64
    $totalCpu += $gp.CPU
    $count++
  } catch {}
}
$perf = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids.Contains([int]$_.IDProcess) }
$privWs = 0
foreach ($pf in $perf) {
  if ($pf.WorkingSetPrivate) { $privWs += [double]$pf.WorkingSetPrivate }
}
[PSCustomObject]@{ count=$count; wsMb=[math]::Round($totalWs / 1MB, 2); privWsMb=[math]::Round($privWs / 1MB, 2); cpuSec=[math]::Round($totalCpu, 4) } | ConvertTo-Json -Compress
`;
  return psJson(script);
}

function writePointerScript(filePath, walkMs) {
  const points = [];
  const stepMs = 40;
  for (let t = 0; t <= walkMs; t += stepMs) {
    const i = t / stepMs;
    const x = Math.round(640 + 360 * Math.sin(i * 0.14));
    const y = Math.round(360 + 150 * Math.cos(i * 0.11));
    points.push([t, x, y]);
  }
  // Final point holds still so the animal goes idle and sleeps.
  points.push([walkMs + 40, 640, 360]);
  fs.writeFileSync(filePath, JSON.stringify(points), 'utf8');
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.floor((p / 100) * s.length));
  return +s[idx].toFixed(2);
}

function killTree(pid) {
  try {
    execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore' });
  } catch {
    // already exited
  }
}

function readFrames(benchOut) {
  if (!fs.existsSync(benchOut)) return null;
  try {
    return JSON.parse(fs.readFileSync(benchOut, 'utf8'));
  } catch {
    return null;
  }
}

async function benchMode(mode) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `smudgel-bench-${mode}-`));
  const benchOut = path.join(tmpDir, 'frames.json');
  const ptrFile = path.join(tmpDir, 'pointer.json');
  // Startup wait ~3000ms + 20000ms walking + 500ms slack = 23500ms of movement, then still.
  writePointerScript(ptrFile, 23500);

  const cpus = os.cpus().length || 1;
  const proc = spawn(
    BIN,
    [
      '--data', tmpDir,
      '--offscreen',
      '--pointer', ptrFile,
      '--overlay-mode', mode,
      '--no-main',
      '--bench-out', benchOut,
    ],
    {
      stdio: 'ignore',
      windowsHide: true,
    },
  );

  try {
    await sleep(3000);

    // Phase 1: 20 s walking
    const walkStart = getProcessTreeStats(proc.pid);
    const tWalk0 = Date.now();
    await sleep(20000);
    const walkEnd = getProcessTreeStats(proc.pid);
    const walkElapsed = (Date.now() - tWalk0) / 1000;
    const walkCpuOneCorePct = Math.max(0, ((walkEnd.cpuSec - walkStart.cpuSec) / walkElapsed) * 100);
    const walkCpuWholePct = walkCpuOneCorePct / cpus;

    const afterWalk = readFrames(benchOut);
    const walkSamples = ((afterWalk && afterWalk.walkingSamples) || []).map(s => s.dt);

    // Phase 2: wait still until runMode === 'dozing' (up to 45 s)
    let enteredDoze = false;
    const dozeDeadline = Date.now() + 45000;
    while (Date.now() < dozeDeadline) {
      const snap = readFrames(benchOut);
      if (snap && snap.runMode === 'dozing') {
        enteredDoze = true;
        break;
      }
      await sleep(500);
    }
    if (!enteredDoze) {
      throw new Error(`Overlay (${mode}) never entered dozing mode within 45 s.`);
    }

    // Wait briefly so timer and baseline flush settle cleanly before measuring asleep window.
    await sleep(1000);
    const sleepBaseData = readFrames(benchOut);
    const baseAsleepTotal = (sleepBaseData && sleepBaseData.asleepTotalFrames) || 0;
    const baseAsleepLen = ((sleepBaseData && sleepBaseData.asleepSamples) || []).length;

    // Phase 3: 20.5 s asleep (target >= 200 drawn frames at 12 fps -> ~246 frames)
    const sleepStart = getProcessTreeStats(proc.pid);
    const tSleep0 = Date.now();
    await sleep(20500);
    const sleepEnd = getProcessTreeStats(proc.pid);
    const sleepElapsed = (Date.now() - tSleep0) / 1000;
    const sleepCpuOneCorePct = Math.max(0, ((sleepEnd.cpuSec - sleepStart.cpuSec) / sleepElapsed) * 100);
    const sleepCpuWholePct = sleepCpuOneCorePct / cpus;

    // Wait up to 5 s for the final periodic flush from overlay.js (flushes every 4 s)
    const flushWaitEnd = Date.now() + 5000;
    let sleepData = readFrames(benchOut);
    while (Date.now() < flushWaitEnd) {
      const cur = readFrames(benchOut);
      if (cur && (cur.asleepTotalFrames || 0) - baseAsleepTotal >= 200) {
        sleepData = cur;
        break;
      }
      if (cur) sleepData = cur;
      await sleep(400);
    }

    const allSleepSamples = (sleepData && sleepData.asleepSamples) || [];
    const windowSleepSamples = allSleepSamples.slice(baseAsleepLen).map(s => s.dt);
    const asleepFramesCounted = Math.max(
      windowSleepSamples.length,
      ((sleepData && sleepData.asleepTotalFrames) || 0) - baseAsleepTotal,
    );

    const stutters = walkSamples.filter(dt => dt > 25).length;

    return {
      mode,
      logicalCores: cpus,
      processCount: sleepEnd.count,
      workingSetMb: walkEnd.wsMb,
      privateWorkingSetMb: walkEnd.privWsMb > 0 ? walkEnd.privWsMb : walkEnd.wsMb,
      privateWorkingSetAsleepMb: sleepEnd.privWsMb > 0 ? sleepEnd.privWsMb : sleepEnd.wsMb,
      walkingDurationSec: +walkElapsed.toFixed(2),
      asleepDurationSec: +sleepElapsed.toFixed(2),
      cpuWalkingPct: +walkCpuWholePct.toFixed(2),
      cpuWalkingOneCorePct: +walkCpuOneCorePct.toFixed(2),
      cpuAsleepPct: +sleepCpuWholePct.toFixed(2),
      cpuAsleepOneCorePct: +sleepCpuOneCorePct.toFixed(2),
      asleepFramesCounted,
      frameDtWalkingMs: {
        samples: walkSamples.length,
        p50: percentile(walkSamples, 50),
        p95: percentile(walkSamples, 95),
        p99: percentile(walkSamples, 99),
        max: percentile(walkSamples, 100),
        stuttersOver25ms: stutters,
      },
      frameDtAsleepMs: {
        samples: windowSleepSamples.length,
        totalSamplesRecorded: allSleepSamples.length,
        p50: percentile(windowSleepSamples, 50),
        p95: percentile(windowSleepSamples, 95),
      },
    };
  } finally {
    killTree(proc.pid);
    await sleep(800);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

fs.mkdirSync(QA_DIR, { recursive: true });
if (!fs.existsSync(BIN)) {
  console.error('Missing binary:', BIN);
  process.exit(1);
}

console.log('Benchmarking fullscreen overlay (offscreen + --pointer)...');
const full = await benchMode('fullscreen');
console.log('fullscreen:', JSON.stringify(full));

console.log('Benchmarking small moving overlay (offscreen + --pointer)...');
const small = await benchMode('small');
console.log('small:', JSON.stringify(small));

const candidates = [small, full].filter(m => m.frameDtWalkingMs.samples >= 20);
let winner = 'fullscreen';
if (candidates.length === 1) {
  winner = candidates[0].mode;
} else if (candidates.length === 2) {
  const score = m => m.cpuAsleepPct * 30 + m.privateWorkingSetAsleepMb * 0.5 + (m.frameDtWalkingMs.stuttersOver25ms > 5 ? 200 : 0);
  winner = score(full) < score(small) ? 'fullscreen' : 'small';
}

const report = {
  measuredAt: new Date().toISOString(),
  cpuUnit: 'whole processor percentage (divided by logicalCores); single-core percentage is also reported as *OneCorePct',
  pointerSource: '--pointer script (20s walking, still until asleep, 20.5s asleep)',
  targets: {
    privateWorkingSetMb: 150,
    cpuWalkingPct: 5,
    cpuAsleepPct: 1,
    minAsleepFrames: 200,
  },
  modes: {
    fullscreen: full,
    small,
  },
  selectedMode: winner,
};

fs.writeFileSync(path.join(QA_DIR, 'metrics.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log('Saved metrics to app/qa/metrics.json. Selected mode:', winner);
