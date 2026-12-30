// Runs after the program is linked and before it is packed. The Windows linker here keeps the symbol table whatever it is told, and that table names this computer's folders.
import { execFileSync } from 'node:child_process'; import { existsSync, statSync } from 'node:fs'; import path from 'node:path';
const f = path.resolve(import.meta.dirname, '../src-tauri/target/release/Smudgel.exe');
if (process.platform === 'win32' && existsSync(f)) { const was = statSync(f).size; execFileSync('strip', ['--strip-all', f], { stdio: 'inherit' }); console.log(`Stripped: ${was} to ${statSync(f).size} bytes.`); }
