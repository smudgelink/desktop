// The desktop animal on several screens, without a screen: node app/tests/test-screens.mjs
// The real files of the app (native.js, the engine, overlay.js) run in an empty room with a clock of its own. The pointer walks over borders between
// screens of every size, scaling and position, and every picture's place in real pixels is checked. A few seconds for all of them.
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm';
const web = process.env.WEB ? path.resolve(process.env.WEB) : path.resolve(import.meta.dirname, '../web'), rs = fs.readFileSync(path.resolve(import.meta.dirname, '../src-tauri/src/stage/mod.rs'), 'utf8');
const order = [...rs.matchAll(/include_str!\("\.\.\/\.\.\/\.\.\/web\/([^"]+)"\)/g)].map(m => m[1]).filter(f => !f.startsWith('shared/')), at = order.indexOf('engine/ink.js');
const CODE = order.flatMap((f, i) => [new vm.Script(fs.readFileSync(path.join(web, f), 'utf8'), { filename: f }), ...(i === at ? [new vm.Script('__brushes()')] : [])]);
const SIZES = { hd: [1920, 1080, 1], hd125: [1920, 1080, 1.25], hd150: [1920, 1080, 1.5], uhd200: [3840, 2160, 2], wide: [3440, 1440, 1], tall: [1080, 1920, 1], small: [1366, 768, 1] };
const PAIRS = [['hd', 'hd'], ['hd', 'uhd200'], ['uhd200', 'hd'], ['hd150', 'wide'], ['small', 'tall'], ['tall', 'hd125']], SIDES = ['right', 'left', 'below', 'above', 'right, lower', 'left, higher'];
// The first screen has its corner at 0,0, so the second one is often at negative places. [x, y, w, h, taskbar, scaling]
function layout(a, b, side) { const A = SIZES[a], B = SIZES[b], bar = s => Math.round(40 * s[2]), two = side.startsWith('right') ? [A[0], 0] : side.startsWith('left') ? [-B[0], 0] : side === 'below' ? [0, A[1]] : [0, -B[1]]; if (side.includes('lower')) two[1] = Math.round(A[1] * .3); if (side.includes('higher')) two[1] = -Math.round(B[1] * .3); return [[0, 0, A[0], A[1], bar(A), A[2]], [...two, B[0], B[1], bar(B), B[2]]]; }
const inside = (s, x, y) => x >= s[0] && x < s[0] + s[2] && y >= s[1] && y < s[1] + s[3];
const cat = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../accept/pets/ready-cat.smudgel'), 'utf8'));

function desk(screens, set = {}) {
  let now = 0, heard = []; const shown = {}, pics = [];
  const g = { __now: () => now, __log: s => heard.push(s), __colour: () => 1, __begin: (l, w, h) => { shown[l] = { w, h }; }, __draw() {}, __show: (l, x, y) => { shown[l] = { ...shown[l], x, y, on: true }; pics.push({ l, x, y, w: shown[l].w, h: shown[l].h, t: now }); }, __hide: l => { shown[l] = { on: false }; }, __poll() {}, __chirp() {}, __invoke: n => (n === 'get_app_state' ? JSON.stringify(state()) : null) };
  const settings = { sound: false, hideInFullscreen: true, hideWhileTyping: false, resting: false, toy: 'none', ...set }, state = () => ({ settings, hidden: false, isOffscreen: true, offscreen: true, overlayMode: 'fullscreen', activePet: cat, activeFile: cat, pet: cat });
  const box = vm.createContext(g); vm.runInContext('Date.now = () => 1e12 + __now()', box); /* the library that moves things reads this clock */ for (const c of CODE) c.runInContext(box); let list = screens, p = [0, 0, 0], on = screens[0];
  const spot = () => { const s = list.find(q => inside(q, p[0], p[1])); if (s) on = s; return on; };
  return { shown, pics, heard, settings, get screen() { return spot(); }, use: v => { list = v; if (!v.includes(on)) on = v[0]; }, state: () => box.__event('state-changed', JSON.stringify(state())), box, async ready() { for (let i = 0; i < 20; i++) await null; },
    step(x, y, button = 0) { p = [Math.round(x), Math.round(y), button]; const s = spot(); now += 1000 / 60; box.__event('platform-tick', JSON.stringify({ pointerX: p[0], pointerY: p[1], pointerOk: true, buttonDown: !!button, monX: s[0], monY: s[1], monW: s[2], monH: s[3], workX: s[0], workY: s[1], workW: s[2], workH: s[3] - s[4], dpiScale: s[5], screens: list.length, scroll: 0, fullscreenActive: false, likelyTyping: false, reduceMotion: !!set.calm })); box.__pump(); },
    // Where the animal stands, in real pixels: its picture is as wide to the left as to the right of it.
    get cat() { const s = shown[1] || {}; return { x: s.x + s.w / 2, y: s.y + s.h, on: !!s.on, w: s.w }; } };
}
const fails = []; let checks = 0; const ok = (name, v, x = '') => { checks++; if (!v) fails.push(name + '  ' + x); };
const walk = async (d, from, to, secs, button = 0, each = () => {}) => { const n = Math.round(secs * 60); for (let i = 1; i <= n; i++) { const k = i / n; d.step(from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, button); each(i); } };
const mid = (s, fx = .5, fy = .5) => [s[0] + s[2] * fx, s[1] + s[3] * fy];
const reach = s => 330 * s[5]; // how near it comes to a pointer that rests, in real pixels

async function pair(a, b, side) {
  const S = layout(a, b, side), name = `${a} > ${b}, ${side}`, d = desk(S); await d.ready(); const A = mid(S[0]), B = mid(S[1]);
  await walk(d, A, A, 2); ok(name + ': it is there', d.cat.on && inside(S[0], d.cat.x, d.cat.y - 60), JSON.stringify(d.cat));
  for (const [from, to, s] of [[A, B, S[1]], [B, A, S[0]]]) {
    let jump = 0, was = d.cat, old = d.screen, near = 0; await walk(d, from, to, 1.2, 0, () => { const c = d.cat, scale = Math.max(old[5], d.screen[5]); near = Math.max(near, Math.hypot(c.x - was.x, c.y - was.y) / scale); if (d.screen !== old) { jump = Math.hypot(c.x - was.x, c.y - was.y) / scale; old = d.screen; } was = c; });
    await walk(d, to, to, 2); const c = d.cat; ok(name + ': follows over', inside(s, c.x, c.y - 30) && Math.hypot(c.x - to[0], c.y - to[1]) < reach(s), JSON.stringify({ c, to }));
    ok(name + ': no jump at the border', jump < 190, `${Math.round(jump)} points`); ok(name + ': nothing left behind', !d.shown[0]?.on || d.shown[0].w < 4000, JSON.stringify(d.shown[0]));
    worst = Math.max(worst, jump);
  }
  // A click right after the border is a click, not a drag.
  ok(name + ': no errors', !d.heard.length, d.heard[0]);
}
let worst = 0;
async function toys(a, b, side) { // the ball in the hand goes along; let go on the other screen it falls to that floor
  const S = layout(a, b, side), name = `ball, ${a} > ${b}, ${side}`, d = desk(S, { toy: 'ball' }); await d.ready(); const A = mid(S[0]), B = mid(S[1], .5, .4); await walk(d, A, A, 2); d.box.__event('toy-grab', null); await walk(d, A, A, .2, 1); await walk(d, A, B, 1, 1); await walk(d, B, B, .1, 1); const q = d.shown[3]; ok(name + ': stays in the hand', q && Math.hypot(q.x + q.w / 2 - B[0], q.y + q.h / 2 - B[1]) < 40 * S[1][5], JSON.stringify(q)); await walk(d, B, B, 5); const e = d.shown[3]; ok(name + ': lies on that screen', inside(S[1], e.x + e.w / 2, e.y + e.h / 2), JSON.stringify(e)); ok(name + ': no errors', !d.heard.length, d.heard[0]);
  for (const toy of ['firefly', 'thread', 'pot']) { const f = desk(S, { toy }); await f.ready(); await walk(f, A, A, 2); await walk(f, A, B, 1); await walk(f, B, B, 2.5); const z = f.shown[2]; ok(`${toy}, ${a} > ${b}, ${side}: comes along`, z && z.on && inside(S[1], z.x + z.w / 2, z.y + z.h / 2), JSON.stringify(z)); ok(toy + ': no errors', !f.heard.length, f.heard[0]); }
}
async function rests() { // resting, it stays on its own screen while the pointer is elsewhere, and comes along when that screen is unplugged
  const S = layout('hd', 'uhd200', 'right'), d = desk(S); await d.ready(); const A = mid(S[1]), B = mid(S[0]); await walk(d, A, A, 2); d.settings.resting = true; d.state(); await walk(d, A, A, 4); const c = d.cat; await walk(d, A, B, 1); await walk(d, B, B, 3); ok('rests: stays on its screen', inside(S[1], d.cat.x, d.cat.y - 60) && Math.abs(d.cat.x - c.x) < 90, JSON.stringify([c, d.cat])); d.use([S[0]]); await walk(d, B, B, 4); ok('rests: screen taken away, it comes to the one that is left', inside(S[0], d.cat.x, d.cat.y - 60), JSON.stringify(d.cat)); ok('rests: no errors', !d.heard.length, d.heard[0]);
}
async function changes() { // one screen gets another size or scaling while the animal sits low in the corner
  for (const [from, to] of [['uhd200', 'small'], ['hd', 'hd150'], ['hd', 'tall'], ['small', 'uhd200']]) { const one = k => [[0, 0, SIZES[k][0], SIZES[k][1], 40, SIZES[k][2]]], a = one(from), b = one(to), d = desk(a); await d.ready(); const P = mid(a[0], .9, .9), Q = mid(b[0], .4, .9); await walk(d, P, P, 2); d.use(b); await walk(d, Q, Q, 3); ok(`size changes ${from} > ${to}`, inside(b[0], d.cat.x, d.cat.y - 60), JSON.stringify(d.cat)); ok('size: no errors', !d.heard.length, d.heard[0]); }
}
async function calm() { const S = layout('hd', 'hd150', 'left'), d = desk(S, { calm: true }); await d.ready(); await walk(d, mid(S[0]), mid(S[0]), 1); await walk(d, mid(S[0]), mid(S[1]), 1); await walk(d, mid(S[1]), mid(S[1]), 2); ok('less motion: it is on the screen with the pointer', inside(S[1], d.cat.x, d.cat.y - 60), JSON.stringify(d.cat)); }
const t0 = performance.now(); await Promise.all([...PAIRS.flatMap(([a, b]) => SIDES.map(s => pair(a, b, s))), toys('hd', 'uhd200', 'right'), toys('hd150', 'hd', 'left'), toys('hd', 'hd125', 'below'), rests(), changes(), calm()]);
console.log(`${PAIRS.length * SIDES.length} pairs of screens, ${checks} checks, ${fails.length} failed, largest step at a border ${Math.round(worst)} points, ${Math.round((performance.now() - t0) / 1000)} s`); for (const f of fails.slice(0, 40)) console.log('FAIL', f); process.exit(fails.length ? 1 : 0);
