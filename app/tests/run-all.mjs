import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SUITES = [
  'test-parity.mjs',
  'test-paint.mjs',
  'test-settings.mjs',
  'test-bad-imports.mjs',
  'test-crash-recovery.mjs',
  'test-migration.mjs',
  'test-pass.mjs',
  'test-remove.mjs',
  'test-installer.mjs',
];

function runOne(file) {
  return new Promise(resolve => {
    const start = Date.now();
    const child = spawn(process.execPath, [path.join(__dirname, file)], {
      stdio: 'pipe',
      env: process.env,
    });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    child.on('exit', code => {
      const ms = Date.now() - start;
      resolve({ file, ok: code === 0, code, ms, out: out.trim() });
    });
  });
}

// Run independent parts side by side, at most three at a time.
const results = [];
const CONCURRENCY = 3;
let idx = 0;

async function worker() {
  while (idx < SUITES.length) {
    const current = SUITES[idx++];
    const res = await runOne(current);
    results.push(res);
    console.log(`[${res.ok ? 'PASS' : 'FAIL'}] ${res.file} (${(res.ms / 1000).toFixed(1)}s)`);
    if (res.out) console.log(res.out.split('\n').map(l => '  ' + l).join('\n'));
  }
}

await Promise.all([worker(), worker(), worker()]);

const failed = results.filter(r => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} suites passed.`);
if (failed.length) {
  console.error('Failed:', failed.map(f => f.file).join(', '));
  process.exit(1);
}
