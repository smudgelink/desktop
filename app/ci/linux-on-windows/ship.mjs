// Hands files to the test machine and takes its results. Loopback only.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; const D = import.meta.dirname;
http.createServer((q, r) => { const n = path.basename(decodeURIComponent(q.url)); if (q.method === 'PUT') { q.pipe(fs.createWriteStream(D + '/out/' + n)).on('finish', () => { r.end('ok'); console.log('got', n); }); return; } const f = D + '/' + n; if (!fs.existsSync(f)) { r.statusCode = 404; r.end(); return; } fs.createReadStream(f).pipe(r); }).listen(9477, '127.0.0.1');
