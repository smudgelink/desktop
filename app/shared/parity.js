/* Same input, same steps, in Node and inside the app: the walked path of one pet file. Written by the studio; the app must not change it.
   Parity.run(text) -> [[x, y], ...] one point every 10 steps of 1/60 s, along a fixed pointer path. */
(function (root) {
  function run(text) {
    const r = PetFile.read(text); if (r.error) return { error: r.error }; const b = r.file.body, W = { W: 1440, H: 900, px: 200, py: 450, vx: 0, vy: 0, has: true, sv: 0, spot: '#ffcb3d', reduce: false, marks: [], print() {}, scratch() {}, web() {}, doodle() {} };
    const real = Math.random; let s = 7; Math.random = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    try {
      const p = new Pets.Pet(b.animal, W, 1), t = q => q.map(v => v / 10), f = b.fixes; p.dress(PetFile.look(b), true, b.tune);
      if (b.animal === 'yours') { p.rig = Drawn.analyse(PetFile.unpack(b.strokes), f && { legs: f.legs && f.legs.map(t), eyes: f.eyes && f.eyes.map(t), tail: f.tail && t(f.tail) }); p.gait = b.gait; }
      p.place(200, 450); const out = [], dt = 1 / 60; let lag = 0, n = 0;
      for (let i = 0; i < 360; i++) {
        const u = i * dt, x = i < 80 ? 200 + 900 * u : 1400 - 260 * Math.min(1, (u - 4 / 3) / 1.5), y = 450 + (i > 170 ? 160 * Math.sin((u - 170 / 60) * 1.7) : 0); W.vx = (x - W.px) / dt; W.vy = (y - W.py) / dt; W.px = x; W.py = y;
        [p.tx, p.ty] = Pets.heel(p, W); p.lead = p.keen; p.update(dt); if (i > 50 && i < 80) { lag += Math.hypot(p.x - p.tx, p.y - p.ty); n++; } if (i % 10 === 9) out.push([+p.x.toFixed(3), +p.y.toFixed(3)]);
      }
      return { path: out, lag: +(lag / n).toFixed(2) };
    } finally { Math.random = real; }
  }
  root.Parity = { run };
})(globalThis);
