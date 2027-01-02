/* A friend comes by. It stops and thinks of something it would like; your animal plays tag with it, catches it, and brings it to your pointer.
   There it shows its card: you can stroke it, give it one of three things, or let it go. Nobody is ever hurt: a catch is a tap, and both hop.
   The same file runs on the page and on the desktop. The host makes the animals, moves and draws them; this file says where they go and what they do. */
(function (root) {
  const { clamp, damp, line, dot, INK, PAPER, TAU } = Ink, GIVE_UP = 4.5, TAPS = 3, SIZE = { w: 268, h: 176 }, B = 44;
  let v = null; // names end in a way that gets the right Korean ending (see josa in shell.js) and use only letters in GLYPH
  const NAMES = ['Mochi', 'Bean', 'Poppy', 'Tofu', 'Olive', 'Cookie', 'Nori', 'Plum', 'Inky', 'Momo', 'Kiwi', 'Dodo', 'Mango', 'Coco', 'Yuzu', 'Dusty'], pick = a => a[Math.floor(Math.random() * a.length)];
  const half = p => p.k.wide * p.S * p.u, tall = p => p.k.high * p.S * p.u, tell = (k, x) => v && v.on && v.on(k, x);

  /* pet: yours. guest: the friend, made by the host in a world of its own. face: a second one for the portrait, where the host has no portrait of its own.
     ground: nobody leaves the floor (the yard). here: it is already standing there. patience: seconds without a touch before it goes home; leave it out and it stays. */
  function begin({ pet, guest, face = null, W, floor, ground = false, here = false, patience = Infinity, size = SIZE, on = null }) {
    if (v || !pet || !guest) return null; const likes = Antics.likes(guest), all = Object.keys(Antics.THINGS).filter(k => k !== 'heart' && k !== 'pointer'), wish = pick(likes), rest = all.filter(k => k !== wish).sort(() => Math.random() - .5), love = likes.find(k => k !== wish) || rest[2];
    const S = pet.S, right = pet.x < W.W / 2, edge = half(guest) + 20; v = { p: guest, face, name: pick(NAMES), love, wish, offers: [wish, rest[0], rest[1]].sort(() => Math.random() - .5), phase: 'in', t: 0, seat: 0, taps: 0, it: 'pet', rest: 0, way: 0, turn: 0, card: 0, hover: null, pops: [], item: null, strokes: 0, given: false, ground, size, patience, left: patience, on, pace: guest.pace, meet: null, spot: 0, calm: !!W.reduce };
    if (v.calm) { v.meet = spotFor(pet.x, pet.y, W, floor, pet, pet.x > W.W / 2 ? 1 : -1); guest.still = true; guest.dir = Math.sign(pet.x - v.meet.gx) || 1; guest.place(v.meet.gx, v.meet.y); guest.q.sit = 1; guest.f = guest.dir; v.phase = 'present'; v.card = 1; guest.muse = { t: 0, k: 1, life: Infinity, paint: wishes }; tell('card'); return v; }
    if (!here) { guest.place(right ? W.W + edge : -edge, floor); guest.dir = right ? -1 : 1; } v.spot = here ? guest.x : clamp(pet.x + (right ? 1 : -1) * (300 * S + half(pet)), edge + 10, W.W - edge - 10); return v;
  }
  const wishes = (c, t) => { c.save(); c.translate(0, -1); c.scale(1.12, 1.12); Antics.THINGS[v && v.given ? 'heart' : v ? v.wish : 'heart'](c, t); c.restore(); };
  const think = p => { if (!p.muse || p.muse.out) p.muse = p.muse && p.muse.paint === wishes ? p.muse : { t: 0, k: 0, life: Infinity, paint: wishes }; };

  // Where the three of them meet: the friend beside the pointer, your animal behind it, the card on the other side.
  function spotFor(px, py, W, floor, pet, want = 0) {
    const g = v.p, S = pet.S, a = half(g) + 24 * S, b = a + half(g) + half(pet) + 14 * S, pair = b + half(pet) + 12, fits = s => (s > 0 ? px + pair < W.W : px - pair > 0), card = s => (s > 0 ? px - v.size.w - 30 > 0 : px + v.size.w + 30 < W.W), near = want || Math.sign(g.x - px) || 1;
    const side = [near, -near].find(s => fits(s) && card(s)) || [near, -near].find(fits) || (px > W.W / 2 ? -1 : 1), x = side > 0 ? Math.min(px, W.W - pair) : Math.max(px, pair), room = Math.max(6, g.reach().down);
    return { x, side, y: v.ground ? floor : clamp(py + 34 * S, Math.min(Math.max(tall(g), tall(pet)) + 84 * S, floor), Math.min(floor, W.H - room)), gx: x + side * a, px: x + side * b };
  }
  function seat(p) { if (p.still || p.tl || p.held || p.dizzy || p.q.sit > .1 || p.go > .15) return; gsap.to(p.q, { sit: 1, duration: .35, ease: 'back.out(1.6)' }); }
  // Always back down to 0: a second hop may begin while the first is in the air.
  const hop = (p, n = 1, z = 17) => { if (p.still) return; if (p.hops) p.hops.kill(); p.kick(-6); const t = p.hops = gsap.timeline(); for (let i = 0; i < n; i++) t.to(p.q, { z, duration: .13, ease: 'power2.out' }).to(p.q, { z: 0, duration: .13, ease: 'power2.in' }).add(() => p.kick(6)); };
  const pop = (x, y, n = 1) => { for (let i = 0; i < n; i++) v.pops.push({ x: x + (i - (n - 1) / 2) * 15, y, t: -i * .12 }); };
  const to = k => { v.phase = k; v.t = 0; };

  function step(dt, W, pet, floor) {
    if (!v) return; const g = v.p; if (v.calm || W.reduce) { if (!W.reduce || !pet) end(); return; }
    v.t += dt; g.lead = 0; g.level = false; v.card = damp(v.card, v.phase === 'present' ? 1 : 0, v.phase === 'present' ? 9 : 16, dt); v.pops = v.pops.filter(h => (h.t += dt) < 1.1);
    if (!pet && v.phase !== 'bye') free();
    if (v.phase === 'in') {
      g.tx = v.spot; g.ty = floor; if (Math.abs(g.x - v.spot) < 30 * g.S || v.t > 6) { g.facing = Math.sign(pet.x - g.x) || 1; think(g); v.rest += dt; if (v.rest > 1.7) { g.facing = 0; if (g.muse) g.muse.out = true; v.rest = .15; g.kick(-5); tell('tag'); to('tag'); } }
    } else if (v.phase === 'tag') tag(dt, W, pet, floor);
    else if (v.phase === 'bring') {
      // It follows your pointer, so the meeting is wherever you are by then.
      const px = W.has ? W.px : W.W * .5, py = W.has ? W.py : floor, m = v.meet = spotFor(px, py, W, floor, pet, v.meet ? v.meet.side : 0); g.pace = v.pace * 1.15; g.tx = m.gx; g.ty = m.y; g.lead = 0;
      const near = Math.hypot(g.x - m.gx, g.y - m.y) < 34 * g.S && Math.hypot(pet.x - m.px, pet.y - m.y) < 60 * pet.S; if ((near && Math.hypot(W.vx, W.vy) < 60) || v.t > 8) { g.pace = v.pace; pet.kick(-5); hop(g); v.left = v.patience; to('present'); tell('card'); }
    } else if (v.phase === 'present') {
      const m = v.meet; g.tx = m.gx; g.ty = m.y; if (v.ground) m.y = floor; pet.facing = Math.hypot(pet.vx, pet.vy) < 20 ? Math.sign(g.x - pet.x) || 1 : 0;
      if (v.t > .35) { seat(pet); if (Math.abs(g.x - m.gx) < 20) seat(g); } think(g);
      if (v.item) { const i = v.item; i.t += dt; if (i.t > .5 && !i.met) { i.met = true; taste(i); } if (i.t > 1.5) v.item = null; }
      if ((v.left -= dt) < 0) free();
    } else if (v.phase === 'bye') {
      const out = v.exit < 0 ? -half(g) - 90 : W.W + half(g) + 90; if (pet && v.t > .9) pet.facing = 0; if (v.t > .35) { g.tx = out; g.ty = floor; } if ((v.t > .5 && (v.exit < 0 ? g.x < -half(g) - 40 : g.x > W.W + half(g) + 40)) || v.t > 9) end();
    }
  }
  // Tag: one runs, the other taps it, then it is the other way round. The third tap is the catch. Who is too slow is waited for, so a snail catches a horse.
  function tag(dt, W, pet, floor) {
    const g = v.p, mine = v.it === 'pet', hunter = mine ? pet : g, runner = mine ? g : pet, edge = half(runner) + 34; if ((v.rest -= dt) > 0) { v.goal = { g: g.x, p: pet.x }; g.tx = g.x; g.ty = floor; return; }
    const tired = v.t > GIVE_UP; if ((v.turn -= dt) < 0) { v.way = Math.sign(runner.x - hunter.x) || 1; if ((v.way > 0 && runner.x > W.W - edge - 60) || (v.way < 0 && runner.x < edge + 60)) { v.way *= -1; v.turn = 1.1; } }
    const run = tired ? hunter.x : clamp(runner.x + v.way * 320, edge, W.W - edge), hunt = clamp(runner.x + Math.sign(runner.x - hunter.x) * 90, 30, W.W - 30); v.goal = mine ? { g: run, p: hunt } : { g: hunt, p: run };
    g.pace = v.pace * (mine ? (tired ? 1 : .8) : 1.3); g.tx = v.goal.g; g.ty = floor;
    if (Math.abs(runner.x - hunter.x) < (half(runner) + half(hunter)) * .8 + 6 && Math.abs(runner.y - hunter.y) < 70 * pet.S || v.t > GIVE_UP * 2.4) {
      v.taps++; pop((runner.x + hunter.x) / 2, Math.min(runner.y, hunter.y) - Math.max(tall(runner), tall(hunter)) * .8); hop(runner); hunter.kick(5); if (!hunter.tl) gsap.to(hunter.q, { paw: 1, duration: .1, yoyo: true, repeat: 1 }); tell('tap', v.taps); g.pace = v.pace;
      if (v.taps >= TAPS) { hop(g, 2); v.meet = null; tell('caught'); to('bring'); } else { v.it = mine ? 'guest' : 'pet'; v.rest = .55; v.turn = 0; to('tag'); }
    }
  }
  // Where your own animal should be, or null when it is free to do as it likes.
  function lure(pet, floor) {
    if (!v || v.calm) return null; if (v.phase === 'in') return v.t > .8 ? [pet.x, floor] : null; if (v.phase === 'tag') return v.goal ? [v.goal.p, floor] : [pet.x, floor]; if (v.phase === 'bring' || v.phase === 'present') return v.meet ? [v.meet.px, v.meet.y] : null; return v.t < .9 && v.meet ? [v.meet.px, v.meet.y] : null;
  }

  /* ---------- what you can do. Each answers true when it did something. ---------- */
  const open = () => !!v && v.phase === 'present';
  function stroke() {
    if (!open()) return false; const g = v.p; v.left = v.patience; v.strokes++; if (v.calm) return true; pop(g.x, g.y - tall(g) - 6, 2); g.slow = true; g.bt = 0; g.bd = 1.3;
    gsap.timeline().to(g.q, { crouch: .35, tilt: .24, duration: .18, ease: 'power2.out' }).to(g.q, { tilt: -.18, duration: .26, ease: 'sine.inOut' }).to(g.q, { tilt: .14, duration: .24, ease: 'sine.inOut' }).to(g.q, { tilt: 0, crouch: 0, duration: .22 }); return true;
  }
  function give(k) { if (!open() || v.given || (v.item && !v.item.met) || !v.offers.includes(k)) return false; v.left = v.patience; if (v.calm) { taste({ k }); return true; } v.item = { k, t: 0, met: false, x: v.meet.x, y: v.meet.y - 60 }; return true; }
  function taste(i) {
    const g = v.p, yes = i.k === v.wish; if (yes) v.given = true; i.yes = yes; tell(yes ? 'liked' : 'passed', i.k); if (v.calm) return;
    if (yes) { pop(g.x, g.y - tall(g) - 6, 3); hop(g, 2, 15); } else gsap.timeline().to(g.q, { crouch: .25, tilt: .2, duration: .16 }).to(g.q, { side: .9, duration: .14 }).to(g.q, { side: -.9, duration: .2, repeat: 1, yoyo: true }).to(g.q, { side: 0, tilt: 0, crouch: 0, duration: .2 });
  }
  function free() {
    if (!v || v.phase === 'bye') return false; const g = v.p; if (v.calm) { end(); return true; } const was = v.phase; v.item = null; v.exit = v.meet ? -v.meet.side : g.x < g.w.W / 2 ? -1 : 1; if (was !== 'present') v.meet = null; g.alert(); g.facing = 0; g.pace = v.pace * 1.25; if (g.muse) g.muse.out = true; hop(g); tell('bye'); to('bye'); return true;
  }
  function end() { if (!v) return; const was = v; v.p.pace = v.pace; tell('gone'); if (v === was) v = null; }

  /* ---------- pictures ---------- */
  function draw(c) {
    if (!v) return; for (const h of v.pops) { if (h.t < 0) continue; const u = h.t / 1.1; c.save(); c.globalAlpha *= clamp(Math.sin(Math.PI * Math.min(1, u * .9 + .1)) * 1.5); c.translate(h.x + Math.sin(h.t * 6) * 3, h.y - u * 30); c.scale(.72, .72); Antics.THINGS.heart(c, h.t); c.restore(); }
    const i = v.item; if (i) { const g = v.p, u = clamp(i.t / .5), m = [g.x - Math.sign(g.x - v.meet.x) * half(g) * .8, g.y - tall(g) * .4], e = u * u * (3 - 2 * u), x = i.x + (m[0] - i.x) * e, y = i.y + (m[1] - i.y) * e - Math.sin(Math.PI * u) * 34, s = i.met ? (i.yes ? clamp(1 - (i.t - .5) / .5) : 1) : .6 + .4 * u; if (s > .03) { c.save(); if (i.met && !i.yes) c.globalAlpha *= clamp((1.5 - i.t) * 2.4); c.translate(x, i.met && !i.yes ? g.y - 9 - Math.max(0, g.y - 9 - y) * clamp(1 - (i.t - .5) * 5) : y); c.scale(s * 1.15, s * 1.15); Antics.THINGS[i.k](c, i.t); c.restore(); } }
  }
  // The part of the screen the friend and everything round it needs.
  function box() { const g = v.p, s = g.S * g.u, r = g.reach(), w = Math.max(120, g.k.wide * 3.4 * s + 100, r.side + 12) + Math.abs(g.aside()), up = Math.max(170, g.k.high * 1.9 * s + 120); let l = g.x - w, t = g.y - (g.z + g.q.z) * s - up, R = g.x + w, b = g.y + Math.max(36 * s, r.down) + 24; for (const h of v.pops) { l = Math.min(l, h.x - 20); R = Math.max(R, h.x + 20); t = Math.min(t, h.y - 50); b = Math.max(b, h.y + 20); } if (v.item) { l = Math.min(l, v.item.x - 30); R = Math.max(R, v.item.x + 30); t = Math.min(t, v.item.y - 70); } return { x: l, y: t, w: R - l, h: b - t }; }

  /* The card as a drawing, for the desktop, where there is no page to write on. The name is written with strokes; the rest is pictures, so there is nothing to translate. */
  const GLYPH = { // points on a grid 4 wide and 6 high, strokes apart by a space
    A: '06 20 46|14 34', B: '00 06 36 45 44 33 03|33 42 41 30 00', C: '41 30 10 01 05 16 36 45', D: '00 06 26 44 42 20 00', E: '40 00 06 46|03 33', F: '40 00 06|03 33', G: '41 30 10 01 05 16 36 45 43 23', I: '20 26', K: '00 06|40 03 46', L: '00 06 46', M: '06 00 23 40 46', N: '06 00 46 40', O: '10 01 05 16 36 45 41 30 10', P: '06 00 30 41 42 33 03', R: '06 00 30 41 42 33 03|23 46', S: '41 30 10 01 12 33 45 36 16 05', T: '00 40|20 26', U: '00 05 16 36 45 40', V: '00 26 40', W: '00 16 23 36 40', Y: '00 23 40|23 26', Z: '00 40 06 46', H: '00 06|40 46|03 43',
  };
  function write(c, s, x, y, h) { const k = h / 6; for (const ch of s.toUpperCase()) { for (const st of (GLYPH[ch] || '').split('|')) if (st) line(c, st.split(' ').map(q => [x + q[0] * k, y + q[1] * k]), Math.max(2, h * .17), INK, .12); x += (ch === 'I' ? 4.6 : 5.6) * k; } return x; }
  const round = (c, x, y, w, h, r, fill, lw, ink = INK) => { c.beginPath(); [[x + w - r, y + r, -1], [x + w - r, y + h - r, 0], [x + r, y + h - r, 1], [x + r, y + r, 2]].forEach(([a, b, q], j) => { for (let i = 0; i <= 5; i++) { const u = (q + i / 5) * TAU / 4, X = a + Math.cos(u) * r, Y = b + Math.sin(u) * r; if (i || j) c.lineTo(X, Y); else c.moveTo(X, Y); } }); c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (lw) { c.lineWidth = lw; c.lineJoin = 'round'; c.strokeStyle = ink; c.stroke(); } };
  const ICON = {
    stroke: c => { dot(c, 0, 4, 7.5, INK, 6.6); [[-6.6, 1, -8.4, -5], [-2.6, -2, -3.2, -10], [1.8, -2, 2.2, -10.5], [6, 0, 7.4, -7]].forEach(([a, b, x, y]) => line(c, [[a, b], [x, y]], 4, INK, .9)); },
    free: c => { round(c, -11, -11, 12, 22, 2, PAPER, 2.2); dot(c, -2.6, 1, 1.4); line(c, [[3, 0], [13, 0]], 2.6, INK, .9); line(c, [[9, -4.6], [13.6, 0], [9, 4.6]], 2.6, INK, .9); },
  };
  const keys = () => ['stroke', ...v.offers, 'free'], slot = i => [12 + i * (B + 6), SIZE.h - B - 12];
  function cardAt(W) { const m = v.meet, x = m.side > 0 ? m.x - SIZE.w - 26 : m.x + 26, beside = x > 6 && x + SIZE.w < W.W - 6, high = Math.max(tall(v.p), 50) + 92 * v.p.S; return { x: clamp(beside ? x : m.x + m.side * 60 - SIZE.w / 2, 8, Math.max(8, W.W - SIZE.w - 8)), y: clamp(beside ? m.y - SIZE.h + 6 : m.y - high - SIZE.h, 8, W.H - SIZE.h - 8), ...SIZE }; }
  const shown = () => !!v && !!v.meet && v.card > .02;
  function over(x, y, W) { if (!open()) return null; const q = cardAt(W), a = x - q.x, b = y - q.y; if (a < 0 || b < 0 || a > q.w || b > q.h) return null; const i = keys().findIndex((_, n) => { const [sx, sy] = slot(n); return a >= sx - 3 && a <= sx + B + 3 && b >= sy - 3 && b <= sy + B + 3; }); return i < 0 ? 'card' : keys()[i]; }
  const press = k => (k === 'stroke' ? stroke() : k === 'free' ? free() : k && k !== 'card' ? give(k) : false);
  function drawCard(c, W) {
    const q = cardAt(W), g = v.p, spot = g.w.spot || '#ffcb3d', t = g.t, k = v.card; c.save(); c.globalAlpha *= clamp(k * 1.3); c.translate(q.x, q.y + (1 - k) * 12);
    round(c, 2, 2, q.w - 4, q.h - 4, 14, PAPER, 2.6); round(c, q.w / 2 - 17, 9, 34, 6, 3, INK, 0);
    round(c, 12, 24, 86, 82, 9, spot, 2.2); if (v.face) { const f = v.face; f.S = Math.min(56 / f.k.high, 70 / (2 * f.k.wide)) / f.u * (f.above ? .78 : 1); f.x = f.tx = 55; f.y = f.ty = f.above ? 97 - half(f) * .42 : 97; /* the soft model stands on a deeper floor */ f.dir = f.f = 1; f.t = t; f.blink = g.blink; f.draw(c); }
    write(c, v.name, 112, 27, Math.min(17, 126 / (v.name.length * .94))); line(c, [[110, 53], [254, 52]], 1.6, INK, .4);
    const put = (n, x, y, s) => { c.save(); c.translate(x, y); c.scale(s, s); Antics.THINGS[n](c, t); c.restore(); };
    put('heart', 122, 80, .72); put(v.love, 149, 80, .92); line(c, [[174, 64], [174, 96]], 1.6, INK, .4);
    dot(c, 190, 94, 2.2); dot(c, 196, 87, 3.2); c.beginPath(); c.ellipse(226, 79, 27, 20, 0, 0, TAU); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 2; c.strokeStyle = INK; c.stroke(); put(v.given ? 'heart' : v.wish, 226, 79, .96);
    keys().forEach((n, i) => { const [x, y] = slot(i), off = v.given && v.offers.includes(n), on = v.hover === n && !off; const was = c.globalAlpha; if (off) c.globalAlpha = was * .35; round(c, x, y, B, B, 9, on ? spot : '#fff', on ? 3.2 : 2); c.save(); c.translate(x + B / 2, y + B / 2); if (ICON[n]) ICON[n](c); else { c.scale(1.12, 1.12); Antics.THINGS[n](c, t); } c.restore(); c.globalAlpha = was; });
    c.restore();
  }
  // The pointer went to another screen and everybody comes along. X and Y turn an old place into one on the new screen.
  function cross(X, Y, W, floor) { if (!v) return; const g = v.p, e = half(g) + 12; v.pops = []; v.item = null; v.spot = clamp(X(v.spot), e, W.W - e); g.place(clamp(X(g.x), -e, W.W + e), v.phase === 'in' || v.phase === 'tag' ? floor : clamp(Y(g.y), 90, floor)); if (v.goal) v.goal = { g: X(v.goal.g), p: X(v.goal.p) }; if (v.meet) v.meet = spotFor(clamp(X(v.meet.x), 20, W.W - 20), clamp(Y(v.meet.y), 90, floor) - 34 * g.S, W, floor, g, v.meet.side); }

  root.Guests = { begin, step, lure, stroke, give, free, end, draw, box, drawCard, cardAt, shown, over, press, cross, NAMES, GLYPH, open, get now() { return v; }, busy: () => !!v, mine: () => !!v && v.phase !== 'bye' };
})(globalThis);
