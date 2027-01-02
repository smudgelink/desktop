// Builds the app with this computer's folders (and so its user name) left out of the program file, then proves it.
//   npm run build                      the normal build for this system
//   node scripts/build.mjs --flags     only print the flags, for a cross build (--cflags: those for C code)
import { spawnSync } from 'node:child_process'; import { readFileSync, existsSync } from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const here = path.resolve(import.meta.dirname, '..'), root = path.resolve(here, '..'), home = os.homedir(), SEP = '\x1f';
// Later rules win, so the widest folder comes first.
// Both slash styles: a cross build hands the compiler C:/ paths.
const flags = [[home, 'home'], [path.join(home, '.cargo'), 'cargo'], [root, 'smudgel']].flatMap(([from, to]) => [...new Set([from, from.replaceAll('\\', '/')])].map((f) => `--remap-path-prefix=${f}=${to}`));
// C code writes its own path into its error texts. What the linker leaves behind, strip.mjs removes.
const cflags = [[home, 'home'], [root, 'smudgel']].flatMap(([from, to]) => [from, from.replaceAll('\\', '/')].map((f) => `-ffile-prefix-map=${f}=${to}`)).join(' ');
if (process.argv[2] === '--cflags') { process.stdout.write(cflags); process.exit(0); }
if (process.argv[2] === '--flags') { process.stdout.write(flags.join(SEP)); process.exit(0); }
if (process.argv[2] !== '--check') {
  const r = spawnSync('npx tauri build', { cwd: here, stdio: 'inherit', shell: true, env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join(SEP), CFLAGS: cflags, CFLAGS_x86_64_pc_windows_gnu: '-std=c11 ' + cflags } }); if (r.status) process.exit(r.status);
}
const files = process.argv[2] === '--check' ? process.argv.slice(3) : ['Smudgel.exe', 'Smudgel'].map((f) => path.join(here, 'src-tauri/target/release', f)).filter(existsSync), who = path.basename(home).toLowerCase();
for (const f of files) { const n = readFileSync(f).toString('latin1').toLowerCase().split(who).length - 1; console.log(n ? 'FAIL' : 'ok  ', f, `user name found ${n} times`); if (n) process.exitCode = 1; }
