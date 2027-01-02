import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(APP_DIR, '..');
const ICONS_DIR = path.join(APP_DIR, 'src-tauri', 'icons');
const MARK_SVG = path.join(ROOT_DIR, 'site', 'mark.svg');

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

function findEdge() {
  for (const p of EDGE_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Microsoft Edge not found for SVG icon rasterization.');
}

function renderSvgToPng(edge, svgContent, size, outPath, tmpDir, withPaperBg = true) {
  const htmlPath = path.join(tmpDir, `icon-${size}.html`);
  const bg = withPaperBg
    ? 'background:#ffcb3d;border-radius:18%;'
    : 'background:transparent;';
  const pad = withPaperBg ? Math.round(size * 0.1) : Math.round(size * 0.04);
  const inner = size - pad * 2;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;background:transparent;}
.box{width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;${bg}}
.box svg{width:${inner}px;height:${inner}px;display:block;}
</style></head><body><div class="box">${svgContent}</div></body></html>`;
  fs.writeFileSync(htmlPath, html, 'utf8');

  const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/');
  execFileSync(edge, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--default-background-color=00000000',
    `--window-size=${size},${size}`,
    '--force-device-scale-factor=1',
    '--hide-scrollbars',
    `--screenshot=${outPath}`,
    fileUrl,
  ], { stdio: 'ignore' });

  if (!fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
    throw new Error(`Failed to render ${outPath}`);
  }
  return fs.readFileSync(outPath);
}

function buildIco(entries) {
  // entries: [{ size, pngBuf }]
  const count = entries.length;
  const header = Buffer.alloc(6 + count * 16);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(count, 4);

  let offset = header.length;
  for (let i = 0; i < count; i++) {
    const { size, buf } = entries[i];
    const base = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, base);
    header.writeUInt8(size >= 256 ? 0 : size, base + 1);
    header.writeUInt8(0, base + 2);
    header.writeUInt8(0, base + 3);
    header.writeUInt16LE(1, base + 4);
    header.writeUInt16LE(32, base + 6);
    header.writeUInt32LE(buf.length, base + 8);
    header.writeUInt32LE(offset, base + 12);
    offset += buf.length;
  }

  return Buffer.concat([header, ...entries.map(e => e.buf)]);
}

function buildIcns(pngs) {
  // Modern PNG-in-ICNS chunks: icp4(16), icp5(32), icp6(64), ic07(128), ic08(256), ic09(512)
  const typeMap = [
    ['icp5', pngs[32]],
    ['icp6', pngs[64]],
    ['ic07', pngs[128]],
    ['ic08', pngs[256]],
    ['ic09', pngs[512]],
  ];
  const chunks = [];
  let total = 8;
  for (const [tag, buf] of typeMap) {
    if (!buf) continue;
    const h = Buffer.alloc(8);
    h.write(tag, 0, 4, 'ascii');
    h.writeUInt32BE(buf.length + 8, 4);
    chunks.push(h, buf);
    total += buf.length + 8;
  }
  const head = Buffer.alloc(8);
  head.write('icns', 0, 4, 'ascii');
  head.writeUInt32BE(total, 4);
  return Buffer.concat([head, ...chunks]);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });
const svg = fs.readFileSync(MARK_SVG, 'utf8');
const edge = findEdge();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smudgel-icons-'));

try {
  const sizes = [16, 32, 48, 64, 128, 256, 512];
  const pngs = {};
  for (const s of sizes) {
    pngs[s] = renderSvgToPng(edge, svg, s, path.join(tmpDir, `app-${s}.png`), tmpDir, true);
  }
  const trayPng = renderSvgToPng(edge, svg, 32, path.join(tmpDir, 'tray-32.png'), tmpDir, true);

  fs.writeFileSync(path.join(ICONS_DIR, '32x32.png'), pngs[32]);
  fs.writeFileSync(path.join(ICONS_DIR, '128x128.png'), pngs[128]);
  fs.writeFileSync(path.join(ICONS_DIR, '128x128@2x.png'), pngs[256]);
  fs.writeFileSync(path.join(ICONS_DIR, 'icon.png'), pngs[512]);
  fs.writeFileSync(path.join(ICONS_DIR, 'tray.png'), trayPng);

  const icoBuf = buildIco([
    { size: 16, buf: pngs[16] },
    { size: 32, buf: pngs[32] },
    { size: 48, buf: pngs[48] },
    { size: 64, buf: pngs[64] },
    { size: 128, buf: pngs[128] },
    { size: 256, buf: pngs[256] },
  ]);
  fs.writeFileSync(path.join(ICONS_DIR, 'icon.ico'), icoBuf);

  const icnsBuf = buildIcns(pngs);
  fs.writeFileSync(path.join(ICONS_DIR, 'icon.icns'), icnsBuf);

  console.log(`Generated icons from site/mark.svg in ${ICONS_DIR} (ico=${icoBuf.length}B, icns=${icnsBuf.length}B).`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
