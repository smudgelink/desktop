/* The desktop animal without a web view. This file stands in for the few parts of a page that overlay.js and the engine use,
   and hands every drawing call to src/stage/paint.rs. The engine and overlay.js themselves are the same files as everywhere else. */
(function (root) {
  root.window = root; root.self = root;
  root.console = { log() {}, info() {}, debug() {}, warn: s => __log(String(s)), error: s => __log(String((s && s.stack) || s)) };
  root.performance = { now: __now };
  root.matchMedia = () => ({ matches: false, addEventListener() {} });
  root.addEventListener = () => {};
  root.devicePixelRatio = root.innerWidth = root.innerHeight = 1; // there is no page to measure; each picture has its own size

  /* ---------- time ---------- */
  let ids = 0, frames = [], nextFrame = 0, gap = 1000 / 60;
  const timers = new Map();
  const timer = (fn, ms, again) => { timers.set(++ids, { fn, at: __now() + Math.max(1, ms || 0), every: again ? Math.max(1, ms) : 0 }); return ids; };
  root.setTimeout = (fn, ms) => timer(fn, ms, false);
  root.setInterval = (fn, ms) => timer(fn, ms, true);
  root.clearTimeout = root.clearInterval = id => { timers.delete(id); };
  root.requestAnimationFrame = fn => { frames.push([++ids, fn]); return ids; };
  root.cancelAnimationFrame = id => { frames = frames.filter(f => f[0] !== id); };
  // Runs what is due and answers how many milliseconds until something is due again. -1 means nothing is waiting.
  root.__pump = () => {
    let now = __now();
    for (const [id, t] of [...timers]) if (timers.has(id) && t.at <= now + .5) { if (t.every) t.at = Math.max(t.at + t.every, now + 1); else timers.delete(id); t.fn(); }
    if (frames.length && now + .5 >= nextFrame) { nextFrame = now - nextFrame > gap ? now + gap : nextFrame + gap; const f = frames; frames = []; for (const x of f) x[1](now); }
    now = __now(); let at = frames.length ? nextFrame : Infinity;
    for (const t of timers.values()) at = Math.min(at, t.at);
    return at === Infinity ? -1 : Math.max(0, at - now);
  };

  /* ---------- drawing ---------- */
  const B = new Float64Array(1 << 16), colours = new Map(); let n = 0, layer = 0;
  const flush = () => { if (n) __draw(layer, B, n); n = 0; };
  const room = k => { if (n + k > B.length) flush(); };
  const col = s => { let v = colours.get(s); if (v === undefined) { if (colours.size > 3000) colours.clear(); colours.set(s, v = __colour(String(s))); } return v; };
  const put = (...a) => { room(a.length); for (let i = 0; i < a.length; i++) B[n++] = a[i]; };
  const KEEP = ['fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'lineJoin', 'lineCap'];
  class Brush {
    constructor(canvas) { this.canvas = canvas; this.fillStyle = this.strokeStyle = '#000'; this.lineWidth = 1; this.globalAlpha = 1; this.lineJoin = 'miter'; this.lineCap = 'butt'; this.kept = []; }
    save() { this.kept.push(KEEP.map(k => this[k])); put(0); }
    restore() { const s = this.kept.pop(); if (!s) return; KEEP.forEach((k, i) => { this[k] = s[i]; }); put(1); }
    translate(x, y) { put(2, x, y); } scale(x, y) { put(3, x, y); } rotate(a) { put(4, a); }
    transform(a, b, c, d, e, f) { put(5, a, b, c, d, e, f); } setTransform(a, b, c, d, e, f) { put(6, a, b, c, d, e, f); }
    beginPath() { put(7); } moveTo(x, y) { put(8, x, y); } lineTo(x, y) { put(9, x, y); } closePath() { put(10); }
    arc(x, y, r, a, b) { put(11, x, y, r, r, 0, a, b); } ellipse(x, y, r, q, t, a, b) { put(11, x, y, r, q, t, a, b); }
    fill() { put(12, col(this.fillStyle), this.globalAlpha); } stroke() { put(13, col(this.strokeStyle), this.globalAlpha, this.lineWidth, this.lineJoin === 'round' ? 1 : 0); }
    clearRect(x, y, w, h) { put(14, x, y, w, h); }
    shape(tubes, fill, line, lw, seed, boil, rest) {
      const each = Array.isArray(fill); let k = 8; for (const t of tubes) k += 3 + t.length * 3; room(k);
      B[n++] = 15; B[n++] = this.globalAlpha; B[n++] = lw; B[n++] = seed; B[n++] = boil; B[n++] = rest; B[n++] = each ? 1 : 0; B[n++] = tubes.length;
      for (let i = 0; i < tubes.length; i++) { const t = tubes[i]; B[n++] = col(each ? fill[i] : fill); B[n++] = lw ? col(each ? line[i] : line) : 0; B[n++] = t.length; for (const p of t) { B[n++] = p[0]; B[n++] = p[1]; B[n++] = p[2]; } }
    }
    model(list) { const k = list.length + 1; if (k > B.length) return; room(k); B[n++] = 17; B.set(list, n); n += list.length; } // the soft style, see engine/above.js
    tube(pts, w, c, taper) { room(6 + pts.length * 2); B[n++] = 16; B[n++] = this.globalAlpha; B[n++] = col(c); B[n++] = w; B[n++] = taper; B[n++] = pts.length; for (const p of pts) { B[n++] = p[0]; B[n++] = p[1]; } }
  }
  const sheet = () => { const c = { width: 0, height: 0, clientWidth: 0, clientHeight: 0, style: {} }; const g = new Brush(c); c.getContext = () => g; return c; };
  const live = sheet();
  root.document = { hidden: false, addEventListener() {}, getElementById: () => live, createElement: sheet, documentElement: { style: {} }, body: { style: {} } };
  // Called once, right after ink.js: the two brushes that do nearly all the drawing go straight to Rust.
  root.__brushes = () => {
    Ink.shape = (c, tubes, fill, { line = Ink.INK, lw = 2.5, seed = 1 } = {}) => c.shape(tubes, fill, line, lw, seed, Ink.boil, Ink.rest);
    Ink.line = (c, pts, w = 2, colour = Ink.INK, taper = .3) => c.tube(pts, w, colour, taper);
  };

  /* ---------- the app ---------- */
  const heard = {};
  root.__TAURI__ = {
    core: { invoke: (name, args) => new Promise((ok, no) => { const r = __invoke(name, JSON.stringify(args || {})); r === undefined || r === null ? ok(null) : ok(JSON.parse(r)); }) },
    event: { listen: async (name, fn) => { heard[name] = fn; } },
  };
  root.__event = (name, json) => { if (heard[name]) heard[name]({ payload: json ? JSON.parse(json) : null }); };
  root.SMUDGEL_STAGE = {
    // Puts one picture on the screen. Layer 0 holds the footprints, 1 the animal, 2 the firefly, 3 the paper ball, 4 a friend that visits, 5 its card. The box is in this screen's own points.
    show(to, box, mon, draw) {
      const d = mon.dpi, x = Math.floor(box.x * d), y = Math.floor(box.y * d), up = v => Math.ceil(v / 32) * 32, w = up(box.w * d), h = up(box.h * d);
      if (w < 1 || h < 1 || w > 16000 || h > 16000) return;
      flush(); layer = to; __begin(to, w, h); put(6, d, 0, 0, d, -x, -y); const g = live.getContext(); draw(g); flush(); __show(to, Math.round(mon.x * d) + x, Math.round(mon.y * d) + y);
    },
    hide(to) { __hide(to); },
    pace(fps) { gap = 1000 / fps; },
    // How often the pointer is looked at, in milliseconds. 0: once for every picture. -1: not at all.
    poll(ms) { __poll(ms); },
    chirp(a, b) { __chirp(a, b); },
  };
})(globalThis);
