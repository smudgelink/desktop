/* Things you can do for it: three pieces of salmon, a nap on a pillow or in a cardboard box, a moment in the garden, and a laptop that means you should take a break.
   Each is drawn inside the animal's own picture, beside or around it, so it works for every animal, on the page and on every desktop.
   Distances are in the animal's surroundings: the ground is 0, up is negative, and 0 across is where it stood when it began. */
(function (root) {
  const { clamp, lerp, smooth, hash, damp, INK, PAPER, TAU } = Ink, { kit } = Pets, { line, dot } = kit, shape = (c, t, f, o = {}) => kit.shape(c, t, f, { lw: 2, keep: 1, ...o });
  const KINDS = ['salmon', 'pillow', 'box', 'garden', 'laptop'], BEDS = ['pillow', 'box'], EARTH = '#8f623d', CARD = '#d8a866', CARD2 = '#b98548', FISH = '#ff8d66', T = () => gsap.timeline({ defaults: { overwrite: 'auto' } });
  const wide = p => p.k.wide * p.u, mouth = p => wide(p) * .8 + 20;
  const poly = (c, pts, fill, lw = 2.6) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fillStyle = fill; c.fill(); c.lineWidth = lw; c.lineJoin = 'round'; c.strokeStyle = INK; c.stroke(); };

  const nap = bed => (p, q) => { p.bed = bed; return T().to(q, { crouch: .5, duration: .25 }).to(q, { crouch: 0, loaf: 1, sleep: 1, duration: .8, ease: 'power2.inOut' }).to(q, { dream: 1, duration: .6, ease: 'back.out(1.6)' }, '+=.7').to(q, { dream: 1, duration: 11 }).to(q, { dream: 0, sleep: 0, duration: .5 }).to(q, { loaf: 0, flat: -.14, act: .6, duration: .4, ease: 'power2.out' }).to(q, { flat: 0, act: 0, duration: .4 }); };
  const ACTS = {
    // It walks from piece to piece, takes four bites of each and licks its nose.
    salmon: (p, q, e) => {
      const t = T().to(q, { side: .8, duration: .2 }).to(q, { side: .8, duration: .45 });
      e.eaten.forEach((_, i) => { t.to(q, { ox: e.d * i * 34 / p.u, duration: i ? .32 : .01, ease: 'sine.inOut' }).to(q, { crouch: .55, tilt: .3, side: 0, duration: .16 }); for (let b = 1; b <= 4; b++) t.to(q, { act: .9, tilt: .36, duration: .1 }).to(e.eaten, { [i]: b / 4, duration: .05 }).to(q, { act: 0, tilt: .24, duration: .12 }); t.to(q, { crouch: 0, tilt: 0, duration: .14 }); });
      return t.to(q, { sit: 1, blep: 1, duration: .3, ease: 'back.out(2)' }).to(e, { love: 1, duration: 1.7, ease: 'none' }, '<').to(q, { blep: 0, duration: .15 }).to(q, { ox: 0, sit: 0, duration: .5, ease: 'sine.inOut' });
    },
    pillow: nap('pillow'), box: nap('box'),
    // Dig, turn round, a paper screen for privacy, turn back, cover it up. Something grows there afterwards.
    garden: (p, q, e) => { const d = e.d, scratch = { paw: 1, lean: 1, tilt: .2, duration: .11, repeat: 9, yoyo: true };
      return T().to(q, { crouch: .5, duration: .2 }).to(q, scratch).to(e, { dig: 1, duration: 1.2, ease: 'none' }, '<').to(q, { paw: 0, lean: 0, crouch: 0, tilt: 0, duration: .15 })
        .add(() => { e.d = -d; }).to(q, { ox: d * 10 / p.u, duration: .4 }).to(e, { screen: 1, duration: .35, ease: 'back.out(1.5)' }).to(q, { sit: .7, stare: 1, duration: .3 }, '<').to(q, { lean: 1, duration: .07, repeat: 9, yoyo: true }).to(q, { stare: 1, duration: .5 }).to(e, { done: 1, duration: .1 }).to(q, { stare: 0, side: 1, duration: .2 }).to(q, { side: 0, duration: .2 }, '+=.5').to(e, { screen: 0, duration: .25 }).to(q, { sit: 0, lean: 0, duration: .2 }, '<')
        .add(() => { e.d = d; }).to(q, { ox: 0, duration: .4 }).to(q, { ...scratch, repeat: 11 }).to(e, { fill: 1, duration: 1.35, ease: 'none' }, '<').to(q, { paw: 0, lean: 0, tilt: 0, duration: .15 }).to(q, { z: 24, duration: .16, ease: 'power2.out', yoyo: true, repeat: 1 }).add(() => p.kick(6)).to(e, { grow: 1, duration: .9, ease: 'back.out(1.5)' }).to(q, { sit: 1, duration: .3 }, '<').to(q, { sit: 1, duration: 1.1 }).to(q, { sit: 0, duration: .25 }); },
    // It works as long as you did, shuts the lid and looks at you. It goes on for about a minute, or until you click it.
    laptop: (p, q, e) => { const t = T().to(q, { sit: 1, duration: .35 }).to(e, { lid: 1, duration: .4, ease: 'back.out(1.3)' }, '<');
      for (let i = 0; i < 6; i++) t.to(q, { paw: .5, lean: .5, tilt: .12, duration: .09, repeat: 15, yoyo: true }).to(q, { paw: 0, lean: 0, tilt: 0, duration: .15 }).to(e, { lid: 0, duration: .3, ease: 'power2.in' }).add(() => { p.kick(2); e.say = true; }).to(q, { stare: 1, duration: .2 }).to(q, { tilt: .24, duration: .5, repeat: 5, yoyo: true, ease: 'sine.inOut' }).to(q, { stare: 0, tilt: 0, duration: .3 }, '+=1.4').add(() => { if (i < 5) e.say = false; }).to(e, { lid: i < 5 ? 1 : 0, duration: .4 });
      return t; },
  };

  // Answers false when it cannot: unknown, or in the hand. end(taken) is called once, with true when the visitor clicked it.
  function give(p, kind, end = null) {
    if (!ACTS[kind] || p.held || p.kind === undefined) return false; const d = p.x > p.w.W - (wide(p) + 150) * p.S ? -1 : p.x < (wide(p) + 150) * p.S ? 1 : p.dir, e = { k: kind, d, x: p.x, y: p.y, t: 0, in: 0, end, eaten: [0, 0, 0], love: 0, dig: 0, done: 0, fill: 0, screen: 0, grow: 0, lid: 0, say: false, taken: false };
    if (p.w.reduce) { p.alert(); p.treat = e; e.in = 1; e.say = true; e.lid = .6; p.q.sit = kind === 'laptop' ? 1 : 0; if (kind === 'pillow' || kind === 'box') { p.bed = kind; p.q.loaf = p.q.sleep = p.q.dream = 1; } setTimeout(() => { if (p.treat !== e) return; stop(p); p.gone = null; Object.assign(p.q, { loaf: 0, sleep: 0, dream: 0, sit: 1 }); }, kind === 'laptop' ? 60000 : 8000); return true; }
    const t = p.play((a, q) => ACTS[kind](a, q, e)); p.mode = p.mode && p.mode.k === 'focus' ? p.mode : null; p.treat = e; t.eventCallback('onComplete', () => { p.tl = null; stop(p); }); return true;
  }
  function stop(p) { const e = p.treat; if (!e) return; p.treat = null; p.gone = e; if (e.end) { const f = e.end; e.end = null; f(e.taken); } }

  function step(p, dt) {
    const e = p.treat; if (e) { e.t += dt; e.in = damp(e.in, 1, 9, dt); } if (p.gone) { p.gone.in = damp(p.gone.in, 0, 5, dt); p.gone.t += dt; if (p.gone.in < .03) p.gone = null; }
    // While the lid is shut it thinks of tea: the break, without a word. Every other time it is your name, if you gave one.
    if (e && e.k === 'laptop') { if (e.say && !e.said) e.turn = (e.turn || 0) + 1; e.said = e.say; if (e.say && !p.muse && p.w.call && e.turn % 2) p.muse = { t: 0, k: 0, life: 9, paint: c => written(c, p.w.call) }; else if (e.say && !p.muse) p.muse = { t: 0, k: 0, life: 9, paint: (c, t) => { c.save(); c.translate(-13, 1); c.scale(.8, .8); Antics.THINGS.tea(c, t); c.restore(); c.save(); c.translate(14, 0); c.scale(.72, .72); Antics.THINGS.clock(c, t); c.restore(); } }; else if (!e.say && p.muse) p.muse.out = true; }
  }

  // Your name as rows of short strokes [row, from, to], made by the settings page: this file also runs where there are no letters.
  function written(c, n) { const k = Math.min(1, 62 / n.w, 22 / n.h); c.save(); c.scale(k, k); c.translate(-n.w / 2, -n.h / 2); c.beginPath(); for (let i = 0; i + 2 < n.d.length; i += 3) { const y = n.d[i], a = n.d[i + 1], b = n.d[i + 2]; c.moveTo(a, y); c.lineTo(b, y); c.lineTo(b, y + 1.06); c.lineTo(a, y + 1.06); c.closePath(); } c.fillStyle = INK; c.fill(); c.restore(); }

  const slice = (c, x, y, eaten, d, a) => { if (eaten > .97) return; const l = 25 * (1 - eaten), x0 = x + d * (12.5 - l / 2); c.save(); c.translate(x0, y); c.rotate(a); shape(c, [[[-l / 2 + 4, 0, 5.6], [l / 2 - 4, 0, 5.6]]], FISH, { seed: 4 }); for (let i = -1; i < 2; i++) if (Math.abs(i * 7) < l / 2 - 2) line(c, [[i * 7 - 1.5, -4], [i * 7 + 1.5, 0], [i * 7 - 1.5, 4]], 1.7, '#ffe1d2', .6); c.restore(); };
  const crumbs = (c, x, t, d, col, n = 7, from = 0) => { for (let i = 0; i < n; i++) { const u = (t * 2.1 + hash(i * 2.3)) % 1, a = .5 + hash(i) * .9, far = 26 + hash(i + 9) * 26; dot(c, x - d * (from + Math.cos(a) * far * u), -4 - Math.sin(a) * far * 1.5 * u * (1 - u) * 2, 2.5 * (1 - u * .6), col); } };
  const shown = p => p.treat || p.gone;
  function under(p, c) {
    const e = shown(p); if (!e) return; const was = c.globalAlpha; c.globalAlpha = was * clamp(e.in * 1.2); c.save(); c.translate(-p.aside() / p.S, 0);
    if (e.k === 'garden') { const X = e.home * (wide(p) + 16), hole = clamp(e.dig * 1.4) * (1 - clamp(e.fill * 1.5)); if (hole > .02) { c.save(); c.translate(X, 1); c.scale(1, .3); dot(c, 0, 0, 19 * hole, '#4a3222'); c.restore(); } }
    c.restore(); c.globalAlpha = was;
  }
  function over(p, c) {
    const e = shown(p); if (!e) return; const was = c.globalAlpha, t = e.t; c.globalAlpha = was * clamp(e.in * 1.2); c.save(); c.translate(-p.aside() / p.S, 0);
    if (e.k === 'salmon') {
      e.eaten.forEach((v, i) => { const u = clamp((t - .06 - i * .13) / .34), y = -6 - (1 - u * u) * 170 - Math.sin(Math.PI * clamp((t - .4 - i * .13) / .2)) * 7; if (u > 0) slice(c, e.d * (mouth(p) + i * 34), p.w.reduce ? -6 : y, v, e.d, (1 - u) * 2 + (i - 1) * .1); if (v > 0 && v < 1) crumbs(c, e.d * (mouth(p) + i * 34), t, e.d, FISH, 4, 8); });
      if (e.love > 0 && e.love < 1) for (let i = 0; i < 4; i++) { const u = clamp(e.love * 1.7 - i * .2); if (u <= 0 || u >= 1) continue; c.save(); c.translate(e.d * 68 + Math.sin(u * 6 + i * 2) * 7 + (i - 1.5) * 13, -p.k.high * p.u - 4 - u * 34); c.globalAlpha = was * Math.sin(Math.PI * u); c.scale(.62, .62); Antics.THINGS.heart(c, t); c.restore(); }
    } else if (e.k === 'garden') {
      const X = e.home * (wide(p) + 16), digs = e.dig > 0 && e.dig < 1, fills = e.fill > 0 && e.fill < 1;
      if (digs) crumbs(c, X, t, e.home, EARTH, 9); if (e.done && e.fill < .8) { const k = clamp(e.done); [[0, -3, 6.4], [1, -9, 4.8], [0, -14, 2.8]].forEach(([a, b, r], i) => shape(c, [[[X + a - r * .4, b * k, r * .8], [X + a + r * .4, b * k, r * .8]]], '#7a4b2a', { lw: 1.7, seed: i })); }
      const heap = e.fill > 0 ? clamp(e.fill * 1.2) : 0, side = digs || e.dig === 1 ? clamp(e.dig) * (1 - heap) : 0; if (side > .05) shape(c, [[[X + e.home * 24, 1 - 4 * side, 7 * side], [X + e.home * 33, 1 - 2 * side, 5 * side]]], EARTH, { seed: 2 });
      if (heap > .05) { shape(c, [[[X - 15 * heap, -1, 5 * heap], [X, -7 * heap, 10 * heap], [X + 15 * heap, -1, 5 * heap]]], EARTH, { seed: 3 }); if (fills) crumbs(c, X + e.home * 20, t, -e.home, EARTH, 9); }
      if (e.grow > .02) { const g = e.grow, y = -15; line(c, [[X, y], [X + Math.sin(t * 2) * 1.5, y - 13 * g]], 2.6, '#4fae5c', .9); [-1, 1].forEach(s => shape(c, [[[X, y - 12 * g, 1.6], [X + s * 8 * g, y - 17 * g, 3.6 * g]]], '#7fcb78', { lw: 1.6, seed: 5 + s })); }
      if (e.screen > .02) { const W = wide(p) * .98, H = (p.k.high * p.u * .52 + 6) * e.screen, O = p.aside() / p.S; [-1, 0, 1].forEach(i => poly(c, [[O + (i - .5) * W * .78, 4 + (i % 2 ? 2 : 0)], [O + (i - .5) * W * .78, -H], [O + (i + .5) * W * .78, -H - (i % 2 ? 3 : -2)], [O + (i + .5) * W * .78, 4]], i % 2 ? '#eee6d6' : PAPER)); line(c, [[O - 7, -H * .5], [O, -H * .62], [O + 7, -H * .5]], 1.8, INK, .5); }
    } else if (e.k === 'laptop') {
      const X = e.d * (mouth(p) + 2), d = e.d, a = lerp(.06, 1.95, clamp(e.lid)), L = 31; poly(c, [[X - d * 15, 1], [X + d * 17, 1], [X + d * 17, -4], [X - d * 15, -4]], '#d3cec6', 2.4);
      const hx = X + d * 16, hy = -5, ex = hx - d * Math.cos(a) * L, ey = hy - Math.sin(a) * L, nx = d * Math.sin(a) * 3.4, ny = -Math.cos(a) * 3.4; poly(c, [[hx, hy], [ex, ey], [ex + nx, ey + ny], [hx + nx, hy + ny]], '#d3cec6', 2.4); if (e.lid > .5) line(c, [[lerp(hx, ex, .14), lerp(hy, ey, .14)], [lerp(hx, ex, .88), lerp(hy, ey, .88)]], 3, '#8ecdf7', .9);
      if (p.q.paw > .1) for (let i = 0; i < 2; i++) dot(c, X - d * (8 - i * 11), -7 - Math.max(0, Math.sin(t * 30 + i * 3)) * 5, 1.6);
    }
    c.restore(); c.globalAlpha = was;
  }

  // What it sleeps on, in place of the straw. Canvas units; front is the half that hides its feet.
  function bed(p, c, s, front) {
    const k = smooth(p.q.sleep); if (k < .04 || !BEDS.includes(p.bed)) return false; c.save(); c.translate(p.x + p.aside(), p.y + p.sink); c.scale(s * lerp(.6, 1, k), s * k); half(c, p.bed, p.k.wide * 1.12, front); c.restore(); return true;
  }
  // The same bed with nobody in it, while it waits for its animal (toys.js).
  function empty(c, kind, wide) { half(c, kind, wide * 1.12, false); half(c, kind, wide * 1.12, true); }
  function half(c, kind, W, front) {
    kit.plain(() => {
      if (kind === 'pillow') { if (!front) { shape(c, [[[-W - 4, -4, 9], [-W * .5, 0, 13], [W * .5, 0, 13], [W + 4, -4, 9]]], '#f3b9c6', { lw: 2.4, seed: 6 }); [-1, 1].forEach(a => shape(c, [[[a * (W + 7), -12, 3], [a * (W + 11), -17, 1.8]]], '#f3b9c6', { seed: 7 })); } else { line(c, [[-W * .86, 4], [0, 8.5], [W * .86, 4]], 6.5, '#e79bad', .5); line(c, [[-W * .9, 8], [0, 12.6], [W * .9, 8]], 2, INK, .4); } }
      else if (!front) { poly(c, [[-W - 2, 4], [-W - 2, -30], [W + 2, -30], [W + 2, 4]], CARD2); poly(c, [[-W - 2, -30], [-W - 19, -39], [-W - 19, -34], [-W - 2, -21]], CARD); poly(c, [[W + 2, -30], [W + 19, -39], [W + 19, -34], [W + 2, -21]], CARD); }
      else { poly(c, [[-W - 5, 9], [-W - 3, -15], [W + 3, -15], [W + 5, 9]], CARD); poly(c, [[-W - 3, -15], [-W + 5, -5], [W - 5, -5], [W + 3, -15]], '#e6bd80', 2.2); line(c, [[-10, 3], [-4, -1], [0, 4], [4, -1], [10, 3]], 1.8, INK, .6); }
    });
  }

  const A = root.Antics, u0 = A.under, o0 = A.over, s0 = A.step; A.under = (p, c) => { u0(p, c); under(p, c); }; A.over = (p, c) => { o0(p, c); over(p, c); }; A.step = (p, dt) => { step(p, dt); s0(p, dt); if (p.q.sleep > .03) p.a.z += p.q.sleep * ({ box: 13, pillow: 5 }[p.bed] || 0); }; // it lies on top of it
  root.Treats = { KINDS, give: (p, k, end) => { const r = give(p, k, end); if (r) p.treat.home = p.treat.d; return r; }, stop, bed, empty, BEDS };
  Object.assign(Pets.Pet.prototype, { give(k, end) { return root.Treats.give(this, k, end); } });
})(globalThis);
