/* The animals. Each species owns its locomotion, its body and its habits.
   Units: local, ground at y = 0, up is negative. `f` is facing (-1..1): body x is multiplied
   by it while radii are not, so turning round looks like turning, not like a flipped sticker. */
(function (root) {
  const { TAU, clamp, lerp, smooth, hash, damp, INK, PAPER, knee } = Ink, Gait = root.Gait;
  const WASH = '#d3cec6', NOSE = '#8f8880', BILL = '#ffab3d', MILK = '#efe7da';
  const LEAF = '#a9e6bd', LEAF2 = '#7fcb9b', FUR = '#c49a72', FUR2 = '#a57c58';

  /* A look recolours the inks each species already uses. `skin` is only set while a dressed animal is being drawn. */
  let skin = null;
  /* Single parts. Drawing code says which part it is painting: on('head') for what follows, or tag('legs', tubes) inside one shape.
     A part with a colour of its own replaces the coat there and nowhere else. `pick` paints every part in a flat code colour instead,
     so what the visitor tapped is found with the same drawing code that made the picture. */
  let cur = 'body', own = null, pick = false; const { PARTS } = Looks, CODE = [...PARTS, 'wear'].map((_, i) => `rgb(${20 + i * 24},${250 - i * 24},${i % 2 ? 0 : 200})`), code = () => CODE[cur === 'wear' ? PARTS.length : PARTS.indexOf(cur)];
  const shade = h => Looks.mix(h, Looks.dark(h) ? PAPER : INK, .16), ownOf = part => (skin && !pick && skin.own && skin.own[part]) || null;
  function on(part) { cur = part; if (!skin) { own = null; return; } own = ownOf(part); skin.dark = own ? !skin.inky && Looks.dark(own) : skin.dark0; skin.light = own ? skin.inky && !Looks.dark(own) : skin.light0; }
  const tag = (part, tubes) => { (Array.isArray(tubes[0][0]) ? tubes : [tubes]).forEach(t => { t.part = part; }); return tubes; };
  const COAT = { cat: INK, spider: INK, dog: PAPER, rabbit: PAPER, duck: PAPER, mouse: WASH, frog: LEAF, capybara: FUR };
  const SHADE = { dog: WASH, rabbit: WASH, duck: WASH, frog: LEAF2, capybara: FUR2 };
  function makeSkin(kind, l) {
    const C = Looks.COLORS, coat = C[l.coat], marks = C[l.marks], inky = COAT[kind] === INK, map = {};
    if (coat) { map[COAT[kind]] = coat; if (SHADE[kind]) map[SHADE[kind]] = Looks.mix(coat, Looks.dark(coat) ? PAPER : INK, .16); }
    if (kind === 'dog') { if (marks || coat) map[INK] = marks || Looks.mix(coat, INK, .62); } else if (marks && SHADE[kind]) map[SHADE[kind]] = marks;
    const dark = !!coat && !inky && Looks.dark(coat), light = !!coat && inky && !Looks.dark(coat);
    const mine = {}; for (const p in l.parts || {}) if (C[l.parts[p]]) mine[p] = C[l.parts[p]]; const made = kind === 'made';
    return { map, dark, light, dark0: dark, light0: light, inky, own: Object.keys(mine).length ? mine : null, base: made ? coat : COAT[kind], deep: made ? coat && Looks.mix(coat, Looks.dark(coat) ? PAPER : INK, .15) : SHADE[kind], accent: marks, line: C[l.line_color], lw: l.line in Looks.LINES ? Looks.LINES[l.line] : 1 };
  }
  /* Turning. Every animal is drawn once, from the side, out of round pieces: a middle and a radius. A ball looks the same from everywhere, so moving only the
     middles shows the same drawing from any direction. V holds the view while one animal is painted: co, si which way it goes on the screen, sp, cp how far the
     camera is raised, m which flank is near, pe how far the face has come round. Without V, or with the camera down, every piece stays where the side view puts it.
     A piece can carry a distance from the middle line, toward the near side: s on the tube, or a fourth number on a point. */
  let V = null; const SIDE = .19, lat = (t, s) => { t.s = s; return t; }, back = () => !!V && Math.cos(V.pe) < .05;
  function warp(p, s = 0) {
    const x = p[0], y = p[1]; if (V.mode === 'flat') return [x, y, p[2], 1, 1]; if (V.mode === 'head') return [V.m * x, y, p[2], 1, 1];
    if (V.mode === 'face') { const u = clamp(x / V.W, -1, 1), a0 = Math.asin(u), a = V.m * (a0 - V.az) + V.pe, c = Math.cos(a); return [V.W * Math.sin(a) + V.m * (x - u * V.W) * Math.max(0, c), y + 3.2 * V.cam, p[2], c, clamp(c / Math.max(.34, Math.cos(a0)), .3, 1)]; }
    const l = ((p[3] || 0) + s + V.s) * V.m; return [x * V.co - l * V.si, y * V.cp + (x * V.si + l * V.co) * V.sp, p[2], 1, 1];
  }
  const unseen = () => V.pass && (V.pass === 1) !== (V.mode === 'head' || V.mode === 'face');
  // A tube in this view, or null when it is round the back of the head.
  function turned(t) { const o = t.map(p => warp(p, t.s)); if (V.mode === 'face') { if (o.every(p => p[3] < .1)) return null; o.forEach(p => { p[2] *= Math.sqrt(p[4]); }); } const n = o.map(p => [p[0], p[1], p[2]]); n.part = t.part; return n; }
  // The head begins and ends here; what is on the face goes between sur(1) and sur(0). f inside the head is how much of the side it shows.
  function enter(c, x, y, rot, f) { c.save(); if (!V) { c.translate(x, y); c.rotate(rot); return f; } const w = warp([x, y]); c.translate(w[0], w[1]); c.rotate(rot * .6); V.mode = 'head'; return V.round ? 0 : Math.abs(V.co); }
  function leave(c, f) { c.restore(); if (V) V.mode = V.base; return f; }
  const sur = k => { if (V && V.mode !== 'flat') V.mode = k ? 'face' : 'head'; };
  // A point of a flapping wing. Folded it lies as it does from the side; spread it reaches out from the flank and beats up and down.
  function spread(x, y, dx, dy, a, g, fl, r, s, flank) { const k = fl * V.cam, far = Math.hypot(dx, dy) * g * 1.25, b = a * .8 + .15, co = Math.cos(a), si = Math.sin(a); return [x + lerp((dx * co - dy * si) * g, dx * .45, k), y + lerp((dx * si + dy * co) * g, -Math.sin(-b) * far - 4, k), r, s * (flank + far * Math.cos(b) * k)]; }
  const beside = (s, fn) => { if (!V) return fn(); const was = V.s; V.s = s || 0; fn(); V.s = was; };
  const tint = col => (skin && skin.map[col]) || col, ON = () => (skin && skin.dark ? MILK : INK);
  const shape = (c, tubes, fill, o = {}) => {
    if (V) {
      if (unseen()) return; const was = V, T = V.mode === 'body' && Math.abs(V.si * V.sp) > .16 ? tubes.filter(t => t.part === 'tail') : [];
      // The tail is in front of the body going away and behind it coming closer, so it gets an outline of its own there.
      const sets = T.length && T.length < tubes.length ? (V.si < 0 ? [tubes.filter(t => t.part !== 'tail'), T] : [T, tubes.filter(t => t.part !== 'tail')]) : [tubes];
      const done = sets.map(a => a.map(turned).filter(Boolean)); V = null; try { done.forEach(a => a.length && shape(c, a, fill, o)); } finally { V = was; } return;
    }
    if (pick) { const was = cur, k = tubes.map(t => { if (t.part) cur = t.part; const v = code(); cur = was; return v; }); return Ink.shape(c, tubes, k, { ...o, line: k }); }
    if (!skin) return Ink.shape(c, tubes, fill, o);
    if (skin.own || skin.glow) return parted(c, tubes, fill, o);
    const lw = (o.lw === undefined ? 2.5 : o.lw) * skin.lw, line = skin.line || (skin.light ? INK : skin.dark ? skin.rim || skin.spot : o.line || INK);
    Ink.shape(c, tubes, tint(fill), { ...o, lw, line });
  };
  // The same shape when some part has its own colour: each piece keeps one outline with its neighbours but takes its own fill.
  function parted(c, tubes, fill, o) {
    const was = cur, lw = (o.lw === undefined ? 2.5 : o.lw) * skin.lw, F = [], L = [];
    for (const t of tubes) { on(t.part || was); let k = tint(fill); if (own && !o.keep && !(o.lw === 0 && fill !== skin.base && fill !== skin.deep)) k = o.tone ? Looks.mix(own, PAPER, .45) : fill === skin.deep ? shade(own) : own;
      if (skin.glow === cur) k = Looks.mix(k, Looks.dark(k) ? PAPER : INK, skin.glowk * .5); F.push(k); L.push(skin.line || (skin.light ? INK : skin.dark ? skin.rim || skin.spot : o.line || INK)); }
    on(was); Ink.shape(c, tubes, F, { ...o, lw, line: L });
  }
  const soft = col => (pick ? code() : col === WASH || col === FUR2 ? (own && !skin.accent ? shade(own) : tint(col)) : col); // eyes and noses keep their own ink
  const line = (c, pts, w, col = INK, taper) => { if (V) { if (unseen()) return; pts = pts.map(p => warp(p, pts.s)); if (V.mode === 'face' && pts.reduce((n, p) => n + p[3], 0) < .1 * pts.length) return; } Ink.line(c, pts, w, soft(col), taper); };
  const dot = (c, x, y, r, col = INK, ry) => { if (V) { if (unseen()) return; const p = warp([x, y, r]); if (p[3] < .1) return; x = p[0]; y = p[1]; if (p[4] < 1) { ry = ry === undefined ? r : ry; r *= p[4]; } } Ink.dot(c, x, y, r, soft(col), ry); };
  const wave = (t, s = 1) => Math.sin(t * s);

  // Poses added on top of a species' own: every habit in antics.js is made of these, and getting up puts them all back.
  const LOOSE = { roll: 0, flat: 0, ox: 0, near: 0, stare: 0, side: 0, blep: 0, stack: 0, lamp: 0, bar: 0, lid: 0, gape: 0, itch: 0 };

  class Pet {
    constructor(kind, world, S) {
      Object.assign(this, { kind, w: world, S, x: 0, y: 0, vx: 0, vy: 0, z: 0, f: 1, dir: 1, side: 1, phase: hash(kind.length) , go: 0, speed: 0,
        t: hash(kind.charCodeAt(0)) * 9, sq: 0, sqv: 0, ear: 0, earv: 0, air: 0, wind: 0, lx: 0, ly: 0, blink: 0, nextBlink: .8 + hash(kind.charCodeAt(0) + kind.length * 7) * 5, bt: 9, bd: 1,
        ax: 0, yaw: 0, cam: 0, bow: 0, still: false, timer: 0, hop: null, chain: null, feet: null, pop: 1, tl: null, asleep: false });
      this.odd = hash(kind.length * 3.7 + kind.charCodeAt(0)) * 40; this.bn = 0; this.bl = 2.5; this.bk = .8; this.br = 0; this.bu = hash(this.odd) * .9; this.sigh = 0;
      this.k = SPECIES[kind]; this.made = kind === 'made' ? Kinds.made('butterfly') : null;
      this.u = this.k.size;
      this.q = { sit: 0, loaf: 0, sleep: 0, crouch: 0, paw: 0, tilt: 0, rot: 0, z: 0, act: 0, flap: 0, tongue: 0, spin: 0, dream: 0, lean: 0, ...LOOSE };
      this.a = { x: 0, z: 0, rot: 0, roll: 0, flat: 0, sx: 0, sy: 0, tilt: 0, lid: 0, act: 0, flap: 0, paw: 0 }; this.mode = null; this.mk = 0;
      this.tx = this.ty = 0;
      this.look = null; this.skin = null; this.glow = null; this.glowk = 0; this.lid = 0; this.pace = 1; this.gap = 1; this.rush = 1; this.keen = .9; this.lead = 0; this.sink = 0; this.hold = 0; this.pull = null; this.dizzy = this.woozy = this.reel = 0;
      this.lean = this.leanv = this.bank = this.bankv = this.yawv = this.puls = this.calmed = this.top = this.bx = this.by = 0;
      if (this.k.init) this.k.init(this);
    }
    // look: words from look.js. tune: whole numbers that fine-tune them. Shelf and sticker animals pass sized = false.
    dress(l, sized = true, tune = null) {
      if (this.made && l && l.made) { if (JSON.stringify(l.made) !== JSON.stringify(this.made)) { this.hop = null; this.z = 0; } this.made = l.made; this.k = root.Pets.species(l.made); const coat = l.coat || l.made.coat; l = { ...l, coat, marks: l.marks || (l.made.marks === coat ? l.made.coat : l.made.marks) }; } // a coat in the marks' own colour swaps the two
      const m = l && Looks.MOODS[l.mood], n = { size: 100, outline: 50, follow: 35, nerve: 60, ...tune }; this.look = l;
      this.skin = l || n.outline !== 50 ? makeSkin(this.kind, l || {}) : null; if (this.skin) this.skin.lw *= n.outline < 50 ? n.outline / 50 : 1 + (n.outline - 50) / 42;
      this.u = this.k.size * (sized ? clamp((l && Looks.SIZES[l.size] || 1) * n.size / 100, .45, 2.2) : 1);
      this.pace = m ? m.v : 1; this.rush = m ? m.idle : 1; this.lid = m ? m.lid : 0; this.chain = this.feet = null;
      this.gap = (m ? m.gap : 1) * (n.nerve < 60 ? lerp(2.4, 1, n.nerve / 60) : lerp(1, .6, (n.nerve - 60) / 40)) * lerp(.86, 1.26, n.follow / 100);
      this.keen = clamp(1.2 - n.follow / 100, .2, 1); // how closely it matches the pointer's own speed
    }
    /* Which way it faces, and how high the camera stands. Nobody sets this: on the move it turns to where it goes and is seen from a little above,
       standing still it comes back to its side, where its habits are drawn. Your own drawing was made from one side and keeps that side; a crab walks sideways. */
    face(dt) {
      if (this.above) { this.heading(dt); return; } this.cam = 0; this.yaw = this.dir > 0 ? 0 : Math.PI; } // ink is always seen from the side
    // Seen from above it turns to where it goes, the short way round. At rest it half faces you, so you can see what it is up to, and its head follows the pointer.
    heading(dt) {
      const v = Math.hypot(this.vx, this.vy), goes = !this.still && !this.held && !this.treat && !this.asleep && v > 24 * this.S && this.go > .08, side = this.k.turns === false, ry = this.vy / Above.SE, rest = side ? Math.PI / 2 : this.dir > 0 ? .62 : Math.PI - .62;
      const free = !this.still && !this.held && !this.treat && !this.asleep && this.go > .08, far = Math.hypot(this.tx - this.x, this.ty - this.y) > 40 * this.S; if (goes) this.aim = Math.atan2(ry, this.vx); else if (!(free && far)) this.aim = undefined; // between two hops it keeps looking ahead
      let want = goes ? this.aim : this.aim ?? rest; if (this.aim !== undefined && side) { want += Math.PI / 2; if (Math.sin(want) < 0) want += Math.PI; }
      if (this.turned === undefined) { this.turned = true; this.yaw = rest; } const by = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)), stiff = goes ? 230 : this.still ? 90 : 46; this.yawv += (by * stiff - this.yawv * 2 * Math.sqrt(stiff) * .78) * dt; this.yaw += this.yawv * dt; this.cam = 0; // a turn has weight: it starts soft and runs a little past
    }
    /* The weight of the body, one sum for both styles and every animal or thing. It leans into a start and back against a stop, runs a little past and settles;
       it gathers itself before it sets off, stretches along a run, is pressed together by a stop, and gives with each step. Feet stay where they are: draw() shears, it does not turn.
       Nothing here moves its place, so it follows the pointer exactly as closely as before. */
    weigh(dt, ovx, ovy) {
      const S = this.S, calm = this.k.calm ? .55 : 1, v = Math.hypot(this.vx, this.vy) / S, loose = this.held || this.treat || this.asleep || this.w.reduce, k = loose ? 0 : calm / Math.max(dt, .004) / S / 4200;
      let ax = (this.vx - ovx) * k, ay = (this.vy - ovy) * k, fore, side = 0;
      if (this.above) { ay /= root.Above.SE; const co = Math.cos(this.yaw), si = Math.sin(this.yaw); fore = ax * co + ay * si; side = ay * co - ax * si; } else fore = ax * this.dir;
      const run = smooth(v, 140, 620) * this.go * calm * (loose ? 0 : 1), hop = this.hop ? .35 : 1, soft = a => a / (1 + Math.abs(a)); // soft: a flick is not ten times a step
      this.leanv += ((soft(fore) * .3 * hop + (this.k.turns === false ? 0 : .1 * run * hop) - this.lean) * 190 - this.leanv * 13) * dt; this.lean = clamp(this.lean + this.leanv * dt, -.3, .3);
      this.bankv += ((soft(side) * .34 * hop - this.bank) * 170 - this.bankv * 13) * dt; this.bank = clamp(this.bank + this.bankv * dt, -.34, .34);
      if (loose) { this.calmed = this.top = 0; return; }
      this.top = Math.max(v, this.top * Math.exp(-2.5 * dt));
      if (v < 14) { if (this.top > 90 && !this.hop && this.calmed === 0) { this.kick(-2.6 * Math.min(1, this.top / 620) * calm); this.top = 0; } this.calmed += dt; } // a stop
      else if (v > 30) { if (this.calmed > .22 && !this.hop && !this.tl) { this.kick(3.2 * calm); this.leanv -= 2.4 * calm; } this.calmed = 0; } // setting off: down and back first, then away
      if (this.was !== this.dir) { if (this.was && !this.above && v > 60) this.kick(-1.7 * calm); this.was = this.dir; }
      const along = v > 1 ? (Math.abs(this.vx) - Math.abs(this.vy)) / (v * S) : 0; this.puls = damp(this.puls, this.hop || this.lift > .3 ? 0 : .075 * smooth(v, 260, 1100) * along * calm, 9, dt);
    }
    // How much wider and taller than itself it is right now: springs, steps and breath together.
    press() {
      if (this.w.reduce) return [1, 1]; const step = this.hop || this.up || this.lift > .3 || this.hv > .3 ? 0 : .024 * this.go * (1 - smooth(this.speed, 260, 620)) * Math.cos(this.phase * TAU * 2), rest = (this.kind === 'yours' && !this.above ? 0 : .014) * this.br * (1 - this.go) * (1 - this.air);
      const fly = this.hop || this.up ? clamp(Math.abs(this.vz || 0) / 2600, 0, .09) : 0, w = this.puls + step - fly + (this.gear ? this.gear.long * this.go : 0); return [1 + w - rest * .35, 1 - w * .9 + rest];
    }
    get above() { return !!(root.Above && this.look && this.look.view === 'above'); }
    faceInk(dt) {
      const go = !this.still && !this.asleep && !this.held && !this.tl && !this.mode && this.air < .3 && this.kind !== 'yours' && this.k.turns !== false, fast = Math.hypot(this.vx, this.vy) > 26 * this.S && (this.k.turns !== 'front' || Math.hypot(this.tx - this.x, this.ty - this.y) > 46 * this.S || Math.hypot(this.w.vx || 0, this.w.vy || 0) > 60); // a butterfly is never quite still
      this.up3 = go && (this.up3 ? this.go > .12 && (fast || this.k.turns !== 'front') : this.go > .34 && fast);
      const rest = this.k.turns === 'front' ? Math.PI / 2 : this.dir > 0 ? 0 : Math.PI;
      if (!this.up3 && this.cam < .004) { this.cam = 0; this.yaw = rest; this.bow = 0; return; }
      if (this.cam === 0 && this.k.turns !== 'front') this.yaw = (this.vy < 0 ? -1 : 1) * Math.acos(clamp(this.f, -1, 1)); // takes over in the middle of a turn
      const want = this.up3 ? (fast ? this.aim = Math.atan2(this.vy, this.vx) : this.aim ?? rest) : rest; let by = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
      if (Math.abs(by) > 2.5) by = (Math.cos(this.yaw) > 0 ? 1 : -1) * Math.abs(by); // straight back: round by the front, so the face stays in sight
      this.bow = damp(this.bow, clamp(by, -1, 1), 12, dt); this.yaw += by * (1 - Math.exp(-(this.up3 ? 11 : 9) * dt));
      const left = Math.abs(Math.sin(this.yaw - rest)); this.cam = damp(this.cam, this.up3 ? 1 : left > .25 ? .5 : 0, this.up3 ? 7 : 8, dt); if (!this.up3 && left < .06 && this.cam < .05) this.cam = 0;
    }
    // The view for one picture, or null from the side.
    view() {
      if (!(this.cam > 0)) return null; const a = this.yaw, co = Math.cos(a), si = Math.sin(a), tip = this.cam * .7, round = this.k.turns === 'round', front = this.k.turns === 'front'; if (Math.abs(co) > .12) this.flank = Math.sign(co); const m = round ? 1 : this.flank || 1;
      const h = a + this.bow * .45, psi = Math.atan2(Math.cos(h), Math.sin(h)), n = Math.abs(psi) / (Math.PI / 2), side = SIDE + this.cam * .36, pe = Math.sign(psi) * (n <= 1 ? side * Math.pow(n, 1.3) : side + (Math.PI - side) * Math.pow(n - 1, 1.35)) + (front ? SIDE * (1 - this.cam) * this.f : 0);
      return { co, si, sp: Math.sin(tip), cp: Math.cos(tip), m, pe, az: round ? 0 : SIDE * Math.abs(co), cam: this.cam, W: this.k.skull || 19, s: 0, t: this.t, round, base: round ? 'flat' : 'body', mode: round ? 'flat' : 'body', pass: 0 };
    }
    // Where a point of the side drawing is on the canvas, whichever way it faces.
    spot(x, y) { if (!this.above) x -= this.lean * y * this.dir * this.f; if (this.above) { const v = Above.see(this, x, 0, -y); return this.at(v[0], v[1]); } const v = this.view(); if (!v || v.round) return this.at(x * this.f, y); return this.at(x * v.co, y * v.cp + x * v.si * v.sp); }
    place(x, y) { this.x = this.tx = x; this.y = this.ty = y; this.vx = this.vy = this.bx = this.by = 0; this.hop = this.chain = this.feet = null; }
    kick(v) { this.sqv += v; }
    flash(part) { this.glow = part; this.glowk = 1; } // shows which part was tapped
    // Interrupts whatever it was doing and eases every pose back to standing.
    alert() {
      if (this.dizzy || this.woozy) return; // it sits it out; wake() and play() are the ways out of it
      if (this.treat) root.Treats.stop(this);
      if (this.tl) { this.tl.kill(); this.tl = null; } this.facing = 0;
      const was = this.q.sleep > .4; this.q.roll = Math.atan2(Math.sin(this.q.roll), Math.cos(this.q.roll)); this.asleep = false; this.leap = this.fly = null;
      gsap.to(this.q, { sit: 0, loaf: 0, sleep: 0, crouch: 0, paw: 0, tilt: 0, act: 0, flap: 0, tongue: 0, dream: 0, lean: 0, z: 0, rot: 0, ...LOOSE, duration: this.w.reduce ? 0 : .28, ease: 'power2.out', overwrite: true });
      this.q.spin = 0;
      if (was) this.kick(5);
    }
    play(fn, arg) { this.dizzy = this.woozy = 0; this.alert(); this.tl = fn(this, this.q, arg); this.tl.eventCallback('onComplete', () => { this.tl = null; }); return this.tl; }
    // While it has something in hand, only a click or a grab on the animal itself counts: people go on working beside it.
    touches(x, y) { const s = this.S * this.u; return Math.abs(x - this.x - this.aside()) < this.k.wide * s + 22 && y < this.y + 20 && y > this.y - this.k.high * s - 22; }
    click(x, y) { if (this.treat) { if (!this.touches(x, y)) return; this.treat.taken = true; } if (this.dizzy) { root.Antics.wake(this); return; } if (this.sore) this.sore = Math.max(0, this.sore - .5); this.play(this.k.click, { x, y }); }
    // One drag reaction and one shake reaction per species; `held` ends when the pointer lets go.
    grab() { if (this.held || (this.treat && !this.touches(this.w.px, this.w.py))) return; this.play(this.k.drag || SPECIES.cat.drag); this.held = true; if (root.Antics) root.Antics.rough(this, .8); }
    release() { if (!this.held) return; this.held = false; this.alert(); this.kick(6); this.sulk = true; }
    shake() { if (this.treat || this.dizzy) return; this.held = false; if (root.Antics) root.Antics.rough(this, 1); this.sulk = true; this.play(this.k.shake || SPECIES.dog.shake); }
    // Idle moves start from the pose it is already in: getting up only to lie down again looks like a machine.
    fidget(i) {
      if (this.dizzy || this.woozy) return;
      const a = this.k.idle; if (this.tl) this.tl.kill(); this.facing = 0; if (this.asleep) this.alert(); this.leap = this.fly = null; const q = this.q; q.spin = 0; q.roll = Math.atan2(Math.sin(q.roll), Math.cos(q.roll));
      gsap.to(q, { sleep: 0, dream: 0, crouch: 0, paw: 0, tilt: 0, act: 0, flap: 0, tongue: 0, lean: 0, z: 0, rot: 0, ...LOOSE, duration: this.w.reduce ? 0 : .28, ease: 'power2.out', overwrite: true });
      this.tl = a[i % a.length](this, q); this.tl.eventCallback('onComplete', () => { this.tl = null; });
    }
    // Something small it does without changing its pose: a look, a slow blink, an ear, a sigh. Never the same one twice running.
    mull(n) {
      const h = hash(n * 7.3 + this.odd), k = this.did = ((this.did || 0) + 1 + Math.floor(h * 3)) % 4;
      if (k === 0) gsap.timeline().to(this.q, { tilt: h > .5 ? .2 : -.2, duration: .5, ease: 'sine.inOut' }).to(this.q, { tilt: 0, duration: .7, ease: 'sine.inOut' }, '+=' + (.7 + h * 1.6).toFixed(2));
      else if (k === 1) { this.slow = true; this.bt = 0; this.bd = 1.6; this.nextBlink = 4 + h * 3; } else if (k === 2) this.earv += h > .5 ? 7 : -7; else this.sigh = 1;
    }
    // Seconds until the next small thing. Uneven on purpose.
    lull(n) { return 3.5 + hash(n * 3.9 + this.odd) * 8.5; }
    /* One breath at a time. Each has its own length and depth, breathing in is quicker than breathing out, and the pause before the next is never the same length twice.
       br runs from about -1 (out) to 1 (in); asleep it is slower and deeper. */
    breathe(dt) {
      this.bu += dt / this.bl;
      if (this.bu >= 1 || this.sigh) { const n = this.bn = this.bn % 9973 + 1, a = hash(n * 2.7 + this.odd), b = hash(n * 5.3 + this.odd), e = hash(n * 9.1 + this.odd * 1.7), s = this.sigh || b > .93; this.sigh = 0; this.bu = 0; const air = (this.k.breath || 2.7) * lerp(.6, 1.5, a) * lerp(1, 1.4, this.q.sleep) * (s ? 1.4 : 1); this.bl = air + (this.k.breath || 2.7) * 1.2 * e * e; this.be = air / this.bl; this.bk = lerp(.6, 1.05, b) * (s ? 1.5 : 1) * lerp(1, 1.4, this.q.sleep); }
      const u = Math.min(1, this.bu / (this.be || 1)); this.br = this.bk * (u < .36 ? smooth(u / .36) : 1 - smooth(u, .42, .86)) * 2 - 1;
    }
    sleep() {
      if (this.w.muse && root.Treats) this.bed = ['nest', 'pillow', 'box'][this.naps = ((this.naps ?? 2) + 1) % 3]; // never twice the same bed running
      this.asleep = true; this.dizzy = this.woozy = 0; if (this.tl) this.tl.kill(); this.tl = null;
      gsap.to(this.q, { sit: 0, paw: 0, act: 0, tilt: 0, ...LOOSE, loaf: 1, sleep: 1, duration: this.w.reduce ? 0 : .9, ease: 'power2.inOut', overwrite: true });
      gsap.to(this.q, { dream: 1, duration: this.w.reduce ? 0 : .7, delay: this.w.reduce ? 0 : 1.6, ease: 'back.out(1.6)' });
    }
    update(dt) {
      // The squash, ear and tail springs swing wildly on long steps (the app takes five a second while the animal sleeps), so a long step is taken in short ones.
      if (dt > .04) { const n = Math.ceil(dt / .034); for (let i = 0; i < n; i++) this.update(dt / n); return; }
      const w = this.w, q = this.q; this.t += dt;
      const ox = this.x, oy = this.y, ovx = this.vx, ovy = this.vy;
      this.hold = damp(this.hold, this.held ? 1 : 0, 10, dt); this.sink = damp(this.sink, this.sag || 0, 16, dt);
      this.wind = damp(this.wind, clamp((w.sv || 0) / 1500, -1, 1), 9, dt);
      this.air = Math.abs(this.wind);
      if (this.treat) { this.tx = this.treat.x; this.ty = this.treat.y; this.lead = 0; } // what it was given keeps it in its place
      // Dizzy it follows nobody: its goal is where it is. Afterwards the goal moves away from it slowly, so every kind of mover picks up speed slowly. The page's own goal is put back below.
      const goal = this.dizzy || this.woozy ? [this.tx, this.ty, this.lead] : null; if (goal) { const k = this.dizzy ? 0 : Math.pow(1 - this.woozy, 2); this.tx = lerp(this.x, this.tx, k); this.ty = lerp(this.y, this.ty, k); this.lead *= k; if (this.dizzy && !this.hop) { this.vx = damp(this.vx, 0, 9, dt); this.vy = damp(this.vy, 0, 9, dt); } }
      if (!this.still) this.k.move(this, dt);
      const run = (q.ox - (this.ox || 0)) * this.S * this.u, dx = this.x - ox + run, dy = this.y - oy, d = Math.hypot(dx, dy) + (this.carried || 0); this.ox = q.ox; this.carried = 0; // carried: how far a page moved it by hand
      this.speed = damp(this.speed, d / Math.max(dt, .001) / this.S, 14, dt);
      this.go = damp(this.go, smooth(this.speed, 8, 70), 12, dt); root.Gait.run(this, d, dt);
      if (!this.still) {
        const sp = Math.abs(this.vx);
        if (this.treat) this.dir = this.treat.d; else if (this.facing) this.dir = this.facing; else if (Math.abs(run) / dt > 60 * this.S && !q.roll) this.dir = Math.sign(run); else if (sp > 26 * this.S) this.dir = Math.sign(this.vx);
        else if (w.has && !this.asleep && Math.abs(w.px - this.x) > 16) this.dir = Math.sign(w.px - this.x);
      }
      this.f = damp(this.f, this.dir, 13, dt);
      // secondary motion: squash spring and ear/tail lag
      this.sqv += (-this.sq * 260 - this.sqv * 15) * dt; this.sq = clamp(this.sq + this.sqv * dt, -.4, .4);
      this.ax = damp(this.ax, (this.vx - ovx) / Math.max(dt, .004) / this.S, 10, dt);
      const pull = clamp(-this.vx / this.S / 520 * this.dir - this.ax * this.dir / 9000, -1.2, 1.2) - this.wind * 1.3 - (this.vz || 0) * .0016;
      this.earv += ((pull - this.ear) * 150 - this.earv * 11) * dt; this.ear += this.earv * dt;
      const ex = w.has ? w.px - this.x : 60 * this.dir, ey = w.has ? w.py - (this.y - 55 * this.S * this.u) : 0, ed = Math.hypot(ex, ey) || 1;
      this.lx = damp(this.lx, ex / ed * smooth(ed, 6, 60), 9, dt); this.ly = damp(this.ly, ey / ed * smooth(ed, 6, 60), 9, dt);
      // quick blinks, and now and then a slow, trusting one when it is standing still
      if (this.glowk) this.glowk = Math.max(0, this.glowk - dt * 1.9);
      this.nextBlink -= dt; this.bt += dt;
      if (this.nextBlink < 0) { this.slow = this.go < .2 && hash(this.t * 3) < (this.k.calm ? .8 : .35); this.bt = 0; this.bd = this.slow ? 1.4 : .2; this.nextBlink = this.bd + 1.6 + hash(this.t) * 3.6; }
      this.breathe(dt);
      const bu = this.bt / this.bd;
      this.blink = Math.max(bu >= 1 ? 0 : this.slow ? smooth(Math.min(bu, 1 - bu) / .36) : Math.sin(Math.PI * bu), q.sleep, this.lid);
      if (root.Antics) root.Antics.step(this, dt);
      this.face(dt); this.weigh(dt, ovx, ovy); if (this.k.tick) this.k.tick(this, dt);
      if (goal) [this.tx, this.ty, this.lead] = goal;
    }
    draw(c) {
      const q0 = this.q, a = this.a, A = pick ? null : root.Antics, q = a.tilt || a.act || a.flap || a.paw ? { ...q0, tilt: q0.tilt + a.tilt, act: Math.max(q0.act, a.act), flap: Math.max(q0.flap, a.flap), paw: Math.max(q0.paw, a.paw) } : q0, s = this.S * this.u * this.pop, z = (this.z + q.z + a.z) * s, side = this.aside();
      skin = this.skin; if (this.glowk && !skin) skin = makeSkin(this.kind, {}); if (skin) { skin.spot = this.w.spot; skin.rim = this.w.rim; skin.glow = this.glowk ? this.glow : null; skin.glowk = this.glowk; } on('body');
      if (this.k.under) this.k.under(this, c);
      Ink.rest = 1 - clamp(this.go * 1.4);
      if (!pick) { this.shadow(c, s, z); bedding(this, c, s, 0); }
      if (A) { c.save(); c.translate(this.x + side, this.y + this.sink - Math.max(0, z - a.z * s) * (this.mode || this.last ? 1 : 0)); c.scale(this.S, this.S); kit.plain(() => A.under(this, c)); c.restore(); }
      c.save(); c.translate(this.x + side, this.y - z + this.sink);
      const above = this.above; c.rotate((above ? 0 : (q.rot + a.rot + root.Gait.tip(this)) * this.dir) + (this.tip || 0)); // the model bends in space by itself
      const roll = above ? 0 : q.roll + a.roll; if (roll) { const m = this.k.high * .42 * s, lie = Math.abs(Math.sin(roll)) * (this.k.wide * .72 - this.k.high * .42) * s; c.translate(0, -m - Math.max(0, lie) + Math.max(0, -lie)); c.rotate(roll * (q.roll ? this.dir : 1)); c.translate(0, m); }
      if (this.hold > .02 && this.w.has) { // holding on: the body leans and stretches toward what is being dragged
        const a = Math.atan2(this.w.py - this.y + 40 * s, this.w.px - this.x), k = this.hold * .2; c.rotate(Math.cos(a) * .1 * this.hold); c.transform(1 + Math.abs(Math.cos(a)) * k, 0, Math.cos(a) * -k, 1, 0, 0);
      }
      const st = this.air * .1 * (this.k.calm ? .2 : 1);
      const fl = q.flat + a.flat, n1 = 1 + q.near, [gx, gy] = this.press(); if (!above && this.lean) c.transform(1, 0, -this.lean * this.dir * (1 - clamp(Math.abs(roll))), 1, 0, 0);
      c.scale(s * n1 * gx * (1 + this.sq - st * .6 + fl * .5 + a.sx), s * n1 * gy * (1 - this.sq + st - fl * .55 + a.sy));
      const v = above ? null : this.view();
      if (above) { root.Above.draw(this, c, q); const h = this.face3; if (A && h) { c.save(); c.translate(h.head[0], h.head[1]); const R = h.R, blep = q0.blep; q0.blep = 0; kit.plain(() => A.head(c, this, { x: 0, y: 0, d: R * .5, r: R * .3, top: -R * .95, w: R * .8, neck: R })); q0.blep = blep; c.restore(); } }
      else if (!v) this.k.draw(this, c, Math.cos(q.spin) * this.f, q, this.t);
      else { // going away the head is behind the body, so it is painted first
        const lx = this.lx; this.lx *= v.m; V = v; try { for (const pass of v.si * v.sp < -.14 && !v.round && this.k.turns !== 'front' ? [1, 2] : [0]) { v.pass = pass; v.mode = v.base; c.save(); this.k.draw(this, c, 1, q, this.t); c.restore(); on('body'); } } finally { V = null; this.lx = lx; }
      }
      c.restore(); on('head');
      if (this.k.over && !pick) this.k.over(this, c);
      if (!pick) bedding(this, c, s, 1);
      if (A) { c.save(); c.translate(this.x + side, this.y + this.sink); c.scale(this.S, this.S); kit.plain(() => A.over(this, c)); c.restore(); }
      skin = null; on('body');
      if (q.dream > .02 && !pick) dream(this, c); else if (this.muse && this.muse.k > .02 && !pick) dream(this, c, this.muse);
      Ink.rest = 0;
    }
    // How far a habit or a dance has taken it from its place, in canvas units.
    aside() { return (this.q.ox + this.a.x) * this.S * this.u * this.pop; }
    /* Brushed shadow. It lies under the feet, not under the middle of the drawing: it shrinks, thins and fades as they leave the ground,
       spreads for a moment on landing, and gives way to bedding when the animal sleeps. */
    shadow(c, s, z) {
      const g = clamp(1 - z / (150 * s)), wind = clamp(1 - this.air / .7), nap = 1 - this.q.sleep * .75, a = .42 * Math.pow(g, 1.4) * wind * nap; if (a < .012) return;
      const b = this.above && root.Above.base(this);
      if (b) { // a solid thing covers the ground it stands on, long or broad, turned the way it points
        const co = Math.cos(this.yaw), si = Math.sin(this.yaw), E = root.Above.SE, m = [b[2] * co, -b[3] * si, b[2] * si * E, b[3] * co * E], A = m[0] ** 2 + m[1] ** 2, B = m[2] ** 2 + m[3] ** 2, C = m[0] * m[2] + m[1] * m[3], h = Math.hypot((A - B) / 2, C), n = s * (.8 + .2 * g), x = this.x + this.aside() + (b[0] * co - b[1] * si + 3) * s, y = this.y + this.sink + ((b[0] * si + b[1] * co) * E + 3) * s;
        for (let i = 0; i < 9; i++) { const k = (1.16 - i * .06) * n; c.globalAlpha = a * .1; c.fillStyle = Ink.INK; c.beginPath(); c.ellipse(x, y, Math.sqrt((A + B) / 2 + h) * k, Math.sqrt(Math.max(1, (A + B) / 2 - h)) * k, Math.atan2(2 * C, A - B) / 2, 0, TAU); c.fill(); } c.globalAlpha = 1; return;
      }
      if (this.above) { const w = this.k.wide * s * (.8 + .2 * g), x = this.x + this.aside(), co = Math.abs(Math.cos(this.yaw)); for (let i = 0; i < 9; i++) { const k = 1.1 - i * .09; c.globalAlpha = a * .1; c.fillStyle = Ink.INK; c.beginPath(); c.ellipse(x + 3 * s, this.y + this.sink + 2 * s, w * k * lerp(.74, 1.02, co), w * k * lerp(.72, .5, co) * root.Above.SE / .783, 0, 0, TAU); c.fill(); } c.globalAlpha = 1; return; }
      const wide = this.k.wide * s * g * (1 + clamp(this.sq, -.12, .3) * 1.7) * (this.k.under || this.feet ? 1 : lerp(1, .86, this.q.sit)), x = this.x + this.aside() + this.footing() * s, v = this.cam ? Math.abs(Math.sin(this.yaw)) * this.cam : 0, n = v > .25 && !this.k.turns ? 7 : 4, deep = lerp(2.6, 6.2, v); // seen from above a long animal throws a long shadow
      for (let i = 0; i < n; i++) { const y = this.y + this.sink + (2 + (n > 4 ? (i - 3) * deep : i * 2.6)) * s, half = wide * (n > 4 ? lerp(1, .56, v) * (1 - Math.abs(i - 3) * .16) : 1 - i * .2), off = (hash(i + Ink.boil) - .5) * 5 * s; line(c, [[x - half + off, y], [x + off, y + 1.2 * s], [x + half * .9 + off, y]], 2 * s * (.35 + .65 * g), `rgba(23,19,15,${a.toFixed(3)})`, .1); }
    }
    /* How much room the shadow needs under the feet and to each side, in canvas units, whichever way the animal turns. A picture that leaves less cuts it off.
       Give a scale to ask before one is set. */
    reach(S = this.S) {
      const s = S * this.u, w = this.k.wide, b = this.above && root.Above.base(this); let down = 14, side = w * 1.3 + 6;
      if (b) { const E = root.Above.SE; down = side = 0; for (let i = 0; i < 24; i++) { const a = i / 24 * TAU, co = Math.cos(a), si = Math.sin(a); side = Math.max(side, Math.abs(b[0] * co - b[1] * si + 3) + Math.hypot(b[2] * co, b[3] * si) * 1.16); down = Math.max(down, ((b[0] * si + b[1] * co) * E + 3) + Math.hypot(b[2] * si, b[3] * co) * E * 1.16); } }
      else if (this.above) { side = w * 1.122 + 3; down = w * .792 * root.Above.SE / .783 + 2; }
      return { down: down * s + 1, side: side * s + 1 };
    }
    // How far the middle of the feet is from the middle of the animal, in its own units.
    footing() { if (this.feet) return clamp(this.feet.reduce((n, a) => n + a.x, 0) / this.feet.length - this.x, -30 * this.S, 30 * this.S) / (this.S * this.u * this.pop); return (this.k.foot || 0) * (this.cam ? Math.cos(this.yaw) : this.f) * (1 - this.q.sit * .5) * (1 - this.q.sleep); }
    get accent() { return this.skin && (this.skin.accent || (this.look && this.look.page && this.k.spot)); }
    // canvas position of a local point
    at(x, y) { const s = this.S * this.u * this.pop; return [this.x + this.aside() + x * s, this.y + this.sink - (this.z + this.q.z + this.a.z) * s + y * s]; }
  }

  /* ---------- locomotion ---------- */
  /* How far behind it runs while the pointer moves, in px: close at a stroll, and the faster the pointer, the further it drops back. Over TOP px/s it cannot match the pointer at all.
     The distance has inertia of its own: it opens over a tenth of a second and closes a little slower, so a stop ends in an easy run up and not in a jump. In a zigzag it is a fifth as long. */
  const BRAKE = .03, DRAG = .1, TOP = 3000;
  function trail(p, dt, ux, uy, zig) {
    const v = Math.hypot(ux, uy), t = p.dizzy || !p.lead ? 0 : DRAG * clamp((v - 250) / 1300) * (1 - .8 * zig), r = v * t > Math.hypot(p.bx, p.by) ? 12 : 9;
    if (p.dizzy) p.bx = p.by = 0; p.bx = damp(p.bx, ux * t, r, dt); p.by = damp(p.by, uy * t, r, dt);
  }
  function steer(p, dt, { max, k, acc }) {
    // While the pointer moves, the animal matches its speed and only then corrects the distance. That is what keeps it close.
    const wv = Math.hypot(p.w.vx || 0, p.level ? 0 : p.w.vy || 0), fast = clamp((wv - 900) / 1200), zig = p.lead ? clamp((p.w.zig || 0) * 2) : 0, L = p.lead && lerp(p.lead, 1, Math.max(fast, zig)), cap = Math.min(1, TOP / (wv || 1)), ux = (p.w.vx || 0) * L * cap, uy = p.level ? 0 : (p.w.vy || 0) * L * cap;
    // It keeps a braking distance behind, as long as the pointer moves: a stop then ends on its place instead of past it.
    trail(p, dt, ux, uy, zig); const dx = p.tx - ux * BRAKE - p.bx - p.x, dy = p.ty - uy * BRAKE - p.by - p.y, d = Math.hypot(dx, dy);
    // Haste comes at once with the pointer and fades over about half a second, so the last steps to its place are still brisk ones.
    const u = p.haste = Math.max(L ? Math.min(1, Math.hypot(ux, uy) / 500) : 0, damp(p.haste || 0, 0, 2.2, dt)), // also when the page has already given it a place to rest: cut off at once it slid past that place and crept back
       near = 1 - clamp(wv / 60);
    const v = d < 3 ? 0 : Math.min((max || 300 * u) * p.S * (1 + u * 1.4), d * lerp(k, Math.max(7.5, k * 1.8) + 5 * fast + 4 * near + 6 * zig, u)) * p.pace * (1 - .35 * (p.limp || 0)), m = Math.min(1, p.pace) * (1 - .3 * (p.limp || 0)),
      // Past its place it brakes at once instead of sliding on, and a very quick flick is answered sooner.
      past = (L || u > .05) && p.vx * dx + p.vy * dy < 0 ? lerp(60, 32, fast) : 0, a = 1 - Math.exp(-Math.max(past, lerp(acc, Math.max(acc, 18 + 27 * fast) + 14 * near + 20 * zig, u)) * dt);
    p.vx += ((d ? dx / d * v : 0) + ux * m - p.vx) * a; p.vy += ((d ? dy / d * v : 0) + uy * m - p.vy) * a;
    p.x += p.vx * dt; p.y += p.vy * dt;
    return d;
  }
  // Pointer speed, smoothed. A mouse reports less often than a fast screen draws, so one still picture means nothing; about 18 ms of silence is a stop, and a jump in speed is a start.
  function pace(W, vx, vy, dt) {
    const was = Math.hypot(W.vx, W.vy), now = Math.hypot(vx, vy); W.quiet = now < was * .3 ? (W.quiet || 0) + dt : 0;
    const k = was > 120 && W.quiet > .018 ? 90 : now > 500 && now > was * 2.2 ? 60 : 32 + 28 * (W.zig || 0);
    // zig: 0 on a straight path, at a start and at a stop; up to 1 when the last quarter second went back and forth. Only then does it drop its braking distance and turn more sharply.
    W.mx = damp(W.mx || 0, vx, 4, dt); W.my = damp(W.my || 0, vy, 4, dt); W.ms = damp(W.ms || 0, now, 4, dt); W.zig = W.ms > 80 ? clamp(1 - Math.hypot(W.mx, W.my) / W.ms) : 0;
    W.vx = damp(W.vx, vx, k, dt); W.vy = damp(W.vy, vy, k, dt);
  }
  // Ballistic hops: crouch, leave the ground, land, wait. Never slides.
  function hopper(p, dt, o) {
    const q = p.q, L0 = Math.min(1, p.lead * 1.18), sx = (p.w.vx || 0) * L0, sy = p.level ? 0 : (p.w.vy || 0) * L0, u0 = Math.min(1, Math.hypot(sx, sy) / 700); trail(p, dt, sx, sy, clamp((p.w.zig || 0) * 2)); p.vz = 0;
    o = { ...o, load: o.load * (1 - .7 * u0), wait: o.wait * (1 - u0), dur: lerp(o.dur, Math.min(o.dur, .22), u0), far: lerp(o.far, Math.max(o.far, 700), u0), near: o.near * (1 - .5 * u0) }; // in a hurry: shorter, quicker, longer hops
    if (p.hop) {
      const h = p.hop; h.t += dt;
      if (h.t < o.load) { p.pre = smooth(h.t / o.load); return; }
      p.pre = 0;
      const u = clamp((h.t - o.load) / h.dur);
      // It steers in the air toward where the pointer will be on landing, so a flick that starts or stops in mid-hop is still answered. No faster than top, and the last moment is committed.
      const left = Math.max((1 - u) * h.dur, .035), top = lerp(1500, 4200, u0) * p.S, a = 1 - Math.exp(-45 * dt);
      if (u < .85) { const X = p.tx + sx * left - p.bx, Y = p.ty + sy * left - p.by, D = Math.hypot(X - h.x, Y - h.y), k = Math.min(1, Math.max(o.far * p.S, h.L) / (D || 1)); h.X = h.x + (X - h.x) * k; h.Y = h.y + (Y - h.y) * k; }
      let wx = (h.X - p.x) / left, wy = (h.Y - p.y) / left; const wd = Math.hypot(wx, wy); if (wd > top) { wx *= top / wd; wy *= top / wd; }
      h.vx += (wx - h.vx) * a; h.vy += (wy - h.vy) * a; p.vx = h.vx; p.vy = h.vy; p.x += p.vx * dt; p.y += p.vy * dt; p.z = h.h * 4 * u * (1 - u); p.vz = h.h * 4 * (1 - 2 * u) / h.dur; p.up = Math.sin(Math.PI * u); p.u01 = u;
      if (u >= 1) { p.hop = null; if (p.gear) p.gear.side *= -1; p.landed = p.t; p.z = p.up = 0; p.vx *= .1; p.vy *= .1; p.timer = o.wait / p.pace * (.7 + .6 * hash(p.t)); p.kick(o.land); if (p.w.print) p.w.print(p); }
      return;
    }
    p.vx = damp(p.vx, 0, 20, dt); p.vy = damp(p.vy, 0, 20, dt); p.up = 0; p.pre = damp(p.pre || 0, 0, 12, dt);
    p.timer -= dt * (1 + 9 * u0); // a hurry cuts the wait short
    const eta = o.load + o.dur, dx = p.tx + sx * eta - p.bx - p.x, dy = p.ty + sy * eta - p.by - p.y, d = Math.hypot(dx, dy); // aim for where the pointer will be on landing
    if (p.timer < 0 && d > o.near * p.S) {
      const L = Math.min(d, o.far * p.S), r = L / (o.far * p.S);
      p.dir = Math.abs(dx) > 8 ? Math.sign(dx) : p.dir;
      const dur = o.dur / Math.sqrt(p.pace) * (.65 + .35 * r); p.hop = { t: 0, x: p.x, y: p.y, X: p.x + dx / d * L, Y: p.y + dy / d * L, L, vx: dx / d * L / dur, vy: dy / d * L / dur, dur, h: o.high * (.4 + .6 * r) * root.Gait.of(p).high };
    }
  }

  /* ---------- shared anatomy ---------- */
  function limb(p, f, j, ft, o, side) {
    const k = knee(j, ft, o.l1, o.l2, o.bend), sx = side * 8 * (1 - Math.abs(f));
    return lat([[j[0] * f + sx, j[1], o.r * (o.top || 1)], [k[0] * f + sx, k[1], o.r * .78], [ft[0] * f + sx, ft[1] - o.r * .7, o.r * .68], [(ft[0] + 3.6) * f + sx, ft[1] - o.r * .66, o.r * .84]], side * (o.apart || 9.5));
  }
  function tail(f, x, y, ang, curl, seg, n, r0, r1) {
    const y0 = y, o = [V ? [x * f, y, r0, 0] : [x * f, y, r0]]; let a = ang;
    for (let i = 1; i <= n; i++) { a += curl(i); x += Math.cos(a) * seg; y += Math.sin(a) * seg; o.push([x * f, y, lerp(r0, r1, i / n)]); if (V) { o[i].push(Math.sin(V.t * 5.2 - i * .55) * i * 1.5 * V.cam); o[i][1] = y0 + (y - y0) * (1 + .45 * V.cam * Math.max(0, -V.si)); } } // swings from side to side
    return o;
  }
  function eye(c, p, x, y, r, { slit = 0, lid = 0, white = PAPER, rim = 0 } = {}) {
    const how = mien(p), b = Math.max(p.blink, lid, how === 'squint' ? .6 : 0);
    if (p.blink > .55 || how === 'shut') { line(c, [[x - r, y], [x, y + r * .55], [x + r, y]], Math.max(1.5, r * .42), white === PAPER && !rim ? PAPER : INK); return; }
    if (rim) dot(c, x, y, r + rim, INK, (r + rim) * (1 - b * .7));
    dot(c, x, y, r, iris(p) || white, r * (1 - b * .8));
    const pr = r * (slit ? .34 : .56), m = r - pr * .9;
    dot(c, x + p.lx * m, y + p.ly * m * (1 - b), pr, INK, (slit ? r * .82 : pr) * (1 - b * .7));
  }
  /* An expression that stays: 'squint' is a narrow, knowing slit under a heavy lid, 'wide' has small pupils, 'shut' is asleep on its feet. Answers true when it has drawn the eye. */
  const mien = p => (p.look && p.look.eyes) || '';
  // The colour of the iris, when somebody asked for one. A cat's pupil then stands upright.
  const iris = p => { const l = p.look || {}; return Looks.COLORS[l.eye_color || Looks.gaze(l, p.kind)]; };
  function gem(c, p, x, y, r, lid) {
    const how = mien(p), b = Math.max(p.blink, lid), o = 1 - b * .7, pr = r * (how === 'wide' || p.q.stare > .5 ? .34 : .5), cat = p.kind === 'cat', X = x + p.lx * r * .3, Y = y + p.ly * r * .3 * o;
    dot(c, x, y, r + 1.3, INK, r * o + 1.3); dot(c, x, y, r, iris(p), r * o); dot(c, X, Y, cat ? pr * .72 : pr, INK, Math.min(cat ? pr * 1.5 : pr * 1.1, r * o)); if (b < .3) dot(c, X - pr * .34, Y - pr * .6, pr * .34, PAPER);
  }
  function slit(c, p, x, y, r, lid, white) {
    const s = Math.sign(x) || 1, h = r * .36; dot(c, x, y + r * .12, r, white, h); dot(c, x + p.lx * r * .4, y + r * .12, r * .42, INK, h);
    line(c, [[x - r * 1.15, y - r * (.12 + s * .16)], [x, y - r * .3], [x + r * 1.15, y - r * (.12 - s * .16)]], Math.max(2, r * .42), lid, .5); line(c, [[x - r * .8, y + r * .5], [x, y + r * .62], [x + r * .8, y + r * .5]], Math.max(1.2, r * .2), lid, .4); }
  // Big round eyes for the ready animals: `orb` (white, small pupil) on dark fur, `bead` (glossy ink) on light fur.
  const onCoat = col => (skin && skin.light && col === PAPER ? INK : col);
  const shut = (c, x, y, r, col) => line(c, [[x - r * .9, y - r * .1], [x, y + r * .5], [x + r * .9, y - r * .1]], Math.max(1.7, r * .36), col, .45);
  function orb(c, p, x, y, r, { rim = 0, col = PAPER, lid = 0 } = {}) {
    const how = mien(p), b = Math.max(p.blink, lid); if (b > .4 || how === 'shut') { shut(c, x, y, r, onCoat(col)); return; }
    if (how === 'squint') { const l = onCoat(col); slit(c, p, x, y, r, l, iris(p) || (l === INK ? PAPER : l)); return; }
    if (iris(p)) { gem(c, p, x, y, how === 'wide' ? r * 1.16 : r, lid); return; }
    if (skin && skin.light) rim = rim || 1.3;
    const o = 1 - b * .7, pr = r * (how === 'wide' ? .27 : lerp(.47, .34, clamp(p.q.stare))), m = r * .36; if (how === 'wide') r *= 1.16;
    if (rim) dot(c, x, y, r + rim, INK, r * o + rim);
    dot(c, x, y, r, PAPER, r * o);
    const X = x + p.lx * m, Y = y + p.ly * m * o; dot(c, X, Y, pr, INK, Math.min(pr * 1.18, r * o));
    if (b < .3) dot(c, X - pr * .3, Y - pr * .5, pr * .3, PAPER);
  }
  function bead(c, p, x, y, r, lid = 0) {
    if (skin && skin.dark) { orb(c, p, x, y, r + 1.4, { lid, col: MILK }); return; } // ink eyes would vanish on a dark coat
    const how = mien(p), b = Math.max(p.blink, lid); if (b > .4 || how === 'shut') { shut(c, x, y, r, INK); return; }
    if (how === 'squint') { slit(c, p, x, y, r * 1.15, INK, iris(p) || PAPER); return; } if (iris(p)) { gem(c, p, x, y, r * (how === 'wide' ? 1.3 : 1.15), lid); return; } if (how === 'wide' || p.q.stare > .5) { dot(c, x, y, r * 1.25, INK); dot(c, x, y, r * 1.25 - 1.5, PAPER); dot(c, x + p.lx * r * .3, y + p.ly * r * .3, r * .5, INK); return; }
    const o = 1 - b * .7, X = x + p.lx * 1.3, Y = y + p.ly * 1.1; dot(c, X, Y, r, INK, r * o);
    if (b < .5) { dot(c, X + r * (p.lx * .22 - .2), Y + r * (p.ly * .2 - .34), r * .36, PAPER); dot(c, X + r * .34, Y + r * .4, r * .15, PAPER); }
  }
  // Tiny smile under a tiny nose.
  const smile = (c, x, y, w = 3.4, col = INK, lw = 1.5) => { if (skin && skin.dark && col === INK) { col = MILK; dot(c, x, y - 2, 2.4, NOSE, 1.7); } col = onCoat(col); smiles(c, x, y, w, col, lw); };
  const smiles = (c, x, y, w, col, lw) => [-1, 1].forEach(s => line(c, [[x, y], [x + s * w * .55, y + w * .5], [x + s * w, y + w * .1]], lw, col, .5));
  const blush = (c, x, y, d, col, r = 3.2) => [-1, 1].forEach(s => dot(c, x + s * d, y, r, col, r * .6));
  const hatch = (c, f, x, y, n, len, gap, col = INK, w = 1.3) => { for (let i = 0; i < n; i++) line(c, [[(x + i * gap) * f, y + (i % 2) * 1.5], [(x + i * gap - 3) * f, y + len * (.7 + .5 * hash(i + n))]], w, col, .15); };

  /* Things to wear, drawn in head space. h: face centre x, eye line y, eye spread d, eye size r, crown top, half width w, neck. */
  function wear(c, p, f, h) {
    dress(c, p, f, h); if (!pick && root.Antics) kit.plain(() => root.Antics.head(c, p, h));
  }
  function dress(c, p, f, h) {
    const l = p.look; if (!l) return; const was = skin, part = cur, ink = k => (pick ? code() : k), col = Looks.COLORS[l.wear_color] || '#dc3b34', t = p.t, wind = p.wind; if (l.wear) cur = 'wear'; skin = null;
    sur(1); if (l.mood === 'grumpy') { const b = was && (was.dark || (COAT[p.kind] === INK && !was.light)) ? MILK : INK; [-1, 1].forEach(k => line(c, [[h.x + k * (h.d + h.r + 1), h.y - h.r - 4], [h.x + k * (h.d - h.r * .7), h.y - h.r + 1.5]], 3.4, b, .5)); }
    // Red cheeks belong to the face, not to what it wears, so tapping them finds the head.
    if (l.cheeks && !pick) [-1, 1].forEach(k => { const x = h.x + k * (h.d + h.r * .35), y = h.y + h.r + .5; if (l.cheeks === 'blush') dot(c, x + k * 2, y + 2, 3.8, '#f0808a', 2.6); else for (let i = 0; i < 3; i++) line(c, [[x + k * (i * 3.1 + 1), y], [x + k * (i * 3.1 - .6), y + 4.6]], 1.9, '#e0555a', .7); }); sur(0);
    const top = h.top, w = h.w, n = h.neck - p.q.sleep * 5;
    if (l.wear === 'scarf') {
      const s = f >= 0 ? -1 : 1, sway = Math.sin(t * 2.6) * 1.5 - p.ear * 5;
      shape(c, [[[s * w * .6, n + 1, 4.4], [s * (w * .75) + s * Math.abs(sway) * .5, n + 11 - wind * 8, 4.8], [s * (w * .7) + s * (3 + Math.abs(sway)), n + 21 - wind * 24, 5.4]]], col, { lw: 2, seed: 11 });
      shape(c, [[[-w, n - 2, 4.6], [0, n + 3, 5.4], [w, n - 2, 4.6]]], col, { lw: 2, seed: 12 });
    } else if (l.wear === 'collar') {
      line(c, [[-w, n - 2], [0, n + 2.5], [w, n - 2]], 8.4, INK, .85); line(c, [[-w, n - 2], [0, n + 2.5], [w, n - 2]], 5, col, .85);
      if (!back()) { shape(c, [[[h.x * .5, n + 7, 4.4]]], '#e0ab2f', { lw: 1.8, seed: 13 }); dot(c, h.x * .5, n + 8.4, 1.2); }
    } else if (l.wear === 'bow') {
      const x = h.x * .4 + (p.kind === 'frog' ? 0 : 9) * (f >= 0 ? -1 : 1), y = top + 1;
      [-1, 1].forEach(k => shape(c, [[[x, y, 2.6], [x + k * 7, y - 3.4, 4.8], [x + k * 9.5, y + 2, 4.4]]], col, { lw: 1.9, seed: 14 + k })); shape(c, [[[x, y, 3.6]]], col, { lw: 1.9, seed: 16 });
    } else if (l.wear === 'hat') {
      const lift = -Math.abs(wind) * 7, y = top + 2 + lift;
      shape(c, [[[-7, y - 5, 7], [7, y - 5, 7]], [[-5.5, y - 14, 6.4], [6, y - 14, 6.4]]], col, { lw: 2, seed: 17 });
      line(c, [[-13, y - 4], [0, y - 2.4], [13, y - 4]], 4.4, INK, .8); shape(c, [[[-19, y + 1.4, 2.6], [0, y + 2.6, 3.4], [19, y + 1.4, 2.6]]], col, { lw: 2, seed: 18 });
    } else if (l.wear === 'crown') {
      const y = top + 2 - Math.abs(wind) * 6, pts = [[-13, y], [-15, y - 15], [-7, y - 8], [0, y - 18], [7, y - 8], [15, y - 15], [13, y]], gold = l.wear_color ? col : '#ffd84a';
      if (V && unseen()) { skin = was; cur = part; return; } c.beginPath(); pts.forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b))); c.closePath(); c.lineJoin = 'round'; c.lineWidth = 5; c.strokeStyle = ink(INK); c.stroke(); c.fillStyle = ink(gold); c.fill(); [[-15, -15], [0, -18], [15, -15]].forEach(([a, b]) => { dot(c, a, y + b, 3.4); dot(c, a, y + b, 1.9, gold); });
    } else if (l.wear === 'glasses') {
      const g = l.wear_color ? col : INK, R = h.r + 3.2, ring = (a, wd, k) => { let x = h.x + a * h.d, y = h.y, n = 1; if (V) { if (unseen()) return; sur(1); const p = warp([x, y]); sur(0); if (p[3] < .2) return; [x, y] = p; n = p[4]; } c.beginPath(); c.ellipse(x, y, R * n, R, 0, 0, TAU); c.lineWidth = wd; c.strokeStyle = ink(k); c.stroke(); };
      if (h.d < R) h = { ...h, d: R };
      [-1, 1].forEach(a => ring(a, 5, was && was.light ? INK : PAPER)); [-1, 1].forEach(a => ring(a, 2.8, g)); sur(1); line(c, [[h.x - h.d + R, h.y - 1], [h.x, h.y - 2.4], [h.x + h.d - R, h.y - 1]], 3, g, .9); sur(0);
    } else if (l.wear === 'flower') {
      const x = h.x * .4 + (p.kind === 'frog' ? 0 : 10) * (f >= 0 ? -1 : 1), y = top + 2; for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + .3; dot(c, x + Math.cos(a) * 5.6, y + Math.sin(a) * 5.6, 5.4); }
      for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + .3; dot(c, x + Math.cos(a) * 5.6, y + Math.sin(a) * 5.6, 3.9, col); } dot(c, x, y, 3.2, l.wear_color === 'yellow' ? '#ff8a2b' : '#ffd84a');
    }
    skin = was; cur = part;
  }

  // Calico: loose patches laid on the coat without an outline of their own. Answers the two colours, or null for every other cat.
  const calico = p => (!pick && p.look && p.look.pattern === 'calico' && Looks.COLORS[p.look.marks] ? [Looks.COLORS[p.look.marks], Looks.COLORS[p.look.marks2] || Looks.COLORS[p.look.marks]] : null);
  const tuxedo = p => (!pick && p.look && p.look.pattern === 'tuxedo' && Looks.COLORS[p.look.marks]) || null;
  const patch = (c, tubes, col) => { if (V) { if (unseen()) return; tubes = tubes.map(turned).filter(Boolean); } Ink.shape(c, tubes, col, { lw: 0 }); };

  // A nest of short straws. The back row lies under the animal, the front row in front of it, so it looks tucked in.
  function bedding(p, c, s, front) {
    const k = p.q.sleep; if (k < .04 || root.Treats && root.Treats.bed(p, c, s, front)) return; const w = p.k.wide * s * 1.16, y = p.y + p.sink + 3 * s, n = front ? 11 : 15, up = smooth(k);
    for (let i = 0; i < n; i++) { const u = i / (n - 1) * 2 - 1; if (front && p.above && Math.abs(u) < .55) continue; // never across a sleeping face
      const h = hash(i * 3 + front * 40), x = p.x + u * w * up + (h - .5) * 5 * s, l = (front ? 9 + h * 6 : 13 + h * 8) * s * up, lean = u * 1.05 + (h - .5) * .7, r = (front ? 3.4 : -1) * s * (1 - u * u * .7);
      line(c, [[x - Math.sin(lean) * l * .5, y + r], [x, y + r - l * .16], [x + Math.sin(lean) * l, y + r - Math.cos(lean) * l * (front ? .42 : .66)]], (front ? 2.7 : 2.4) * s, i % 3 ? INK : p.w.rim || '#8c6a3c', .35); }
  }

  // One bubble for both: what it dreams of asleep, and what crosses its mind while it stands about (antics.js decides what).
  function dream(p, c, m = null) {
    const k = m ? m.k : p.q.dream, s = p.S, side = p.x > p.w.W - 130 * s ? -1 : 1, h = p.k.high * p.u;
    const X = p.x + side * 62 * s, Y = p.y - (h + 34 + Math.sin(p.t * 1.1) * 3) * s;
    c.save();
    [[.3, 3], [.62, 5]].forEach(([u, r]) => { dot(c, lerp(p.x + side * 26 * s, X, u), lerp(p.y - h * .8 * s, Y, u), (r + 1.8) * s * k, INK); dot(c, lerp(p.x + side * 26 * s, X, u), lerp(p.y - h * .8 * s, Y, u), r * s * k, PAPER); });
    c.translate(X, Y); c.scale(s * k, s * k);
    shape(c, [[[-15, 2, 13], [0, -3, 17], [16, 2, 13]]], PAPER, { lw: 2.1, seed: 4 });
    const own = m ? m.paint : root.Antics && root.Antics.dreamt(p); own ? own(c, p.t) : p.k.dream(c, p.t); c.restore();
  }

  // four-legged frame shared by cat, dog and capybara; each passes its own proportions and timing
  function frame(p, o, q) {
    const s = q.sit, l = q.loaf, cr = q.crouch;
    const mix = (a, b, d) => lerp(lerp(a, b, s), d, l);
    return {
      hip: [mix(o.hip[0], o.hip[0] * .6, o.hip[0] * .92), mix(o.hip[1], -o.rh - 1, -o.rh) + cr * 4],
      ch: [mix(o.ch[0], o.ch[0] * .62, o.ch[0] * .92), mix(o.ch[1], o.ch[1] - 7, -o.rc) + cr * 13],
    };
  }
  function legs(p, f, o, F, q) {
    const fold = q.loaf, out = [];
    for (let i = 0; i < 4; i++) {
      const hind = i % 2 === 0, side = i < 2 ? 1 : -1, J = hind ? F.hip : F.ch;
      const ft = root.Gait.foot(p, i, hind);
      const far = side < 0 ? 6 : 0;
      let x = (hind ? o.hip[0] - 1 : o.ch[0] + 1) + ft[0] + far, y = ft[1] - (side < 0 ? 2 : 0);
      if (hind) x = lerp(x, 2 + far, q.sit); else x = lerp(x, F.ch[0] + 5 + far, q.sit);
      x = lerp(x, J[0] + (hind ? 9 : lerp(19, 24, q.sleep)) + far * .6, fold); // lying down the paws come out in front
      if (p.air > .05 && !p.k.calm) { x += (hind ? -9 : 9) * p.air; y += p.wind * 7; }
      if (!hind && side > 0 && q.paw) { const give = p.kind === 'dog'; x = lerp(x, F.ch[0] + (give ? 25 : 19), q.paw); y = lerp(y, F.ch[1] + (give ? 12 : -9) + Math.sin(p.t * (give ? 7 : 15)) * 4, q.paw); } // a dog gives a paw, the others wash
      if (hind && side > 0 && q.itch) { x = lerp(x, F.ch[0] + 9 + Math.sin(p.t * 42) * 3, q.itch); y = lerp(y, F.ch[1] - 9 + Math.cos(p.t * 42) * 4, q.itch); } // the hind foot behind the ear
      out.push(limb(p, f, [J[0] + far * .5, J[1] + 4], [x, y], { l1: o.leg, l2: o.leg, bend: hind ? 1 : -.7, r: o.lr, top: hind ? 1.4 : 1.15 }, side));
    }
    return out; // near hind, near fore, far hind, far fore
  }

  // Paws that would melt into the body or the chin get an outline of their own, drawn last. Two short lines are the toes.
  function paws(c, p, f, L, q, fill, o = {}) {
    const show = Math.max(q.loaf, q.sit, q.paw, q.itch); if (show < .05 || V) return;
    (o.hind ? [L[0]] : [L[1]]).forEach(l => { const a = l[2], b = l[3], r = b[2], up = !o.hind && q.paw > .05; if (q.paw > .05 && !o.hind) { shape(c, [tag('legs', L[1].slice(1))], fill, o); } else shape(c, [tag('legs', [a, b])], fill, { lw: 2, ...o }); if (!pick && !up) [.1, .75].forEach(k => line(c, [[b[0] + r * k * f, b[1] - r * .1], [b[0] + r * (k + .1) * f, b[1] + r * .62]], 1.2, o.toe || INK, .5)); });
  }

  /* ---------- species ---------- */
  const T = () => gsap.timeline({ defaults: { overwrite: 'auto' } });
  const SPECIES = {
    /* CAT: long low slink, tail does the talking, gathers itself and pounces on clicks */
    cat: {
      name: 'Black cat', article: 'A', spot: '#ffcb3d', size: 1, breath: 2.9, stride: 62, wide: 34, high: 82, print: 'paw',
      try: ['It digs its claws in and leaves scratches down the page.', 'It drops low, then pounces on the exact spot.', 'It washes a paw, loafs, then finds a ledge to sleep on.'],
      move(p, dt) {
        if (p.leap) { const l = p.leap; p.vx = (l.X - l.x) / .42; p.x = lerp(l.x, l.X, l.u); p.y = lerp(l.y, l.Y, l.u); return; }
        steer(p, dt, { max: 640, k: 3.4, acc: 5.5 });
        if (p.air > .35 && p.w.scratch) p.w.scratch(p, dt);
      },
      click(p, q, a) {
        const l = { x: p.x, y: p.y, X: a.x - p.dir * 24 * p.S, Y: a.y + 16 * p.S, u: 0 };
        if (Math.hypot(l.X - l.x, l.Y - l.y) > 260 * p.S || p.still) { l.X = l.x + p.dir * 50 * p.S * !p.still; l.Y = l.y; }
        return T().to(q, { crouch: 1, duration: .16, ease: 'power2.out' }).to(q, { tilt: .12, duration: .05, repeat: 3, yoyo: true })
          .add(() => { l.x = p.x; l.y = p.y; if (!p.still) p.leap = l; p.kick(-4); })
          .to(q, { crouch: 0, duration: .1 }).to(l, { u: 1, duration: .42, ease: 'power1.inOut' }, '<')
          .to(q, { z: 38, duration: .21, ease: 'power2.out', yoyo: true, repeat: 1 }, '<')
          .add(() => { p.leap = null; p.kick(5); }).to(q, { crouch: .5, duration: .1, yoyo: true, repeat: 1 });
      },
      idle: [
        (p, q) => T().to(q, { sit: 1, duration: .45, ease: 'power2.inOut' }).to(q, { paw: 1, tilt: .32, duration: .3 }).to(q, { tilt: .12, duration: .24, repeat: 7, yoyo: true, ease: 'sine.inOut' }).to(q, { paw: 0, tilt: 0, duration: .35 }).to(q, { sit: 1, duration: 2 }),
        (p, q) => T().to(q, { loaf: 1, sit: 0, duration: .8, ease: 'power2.inOut' }).to(q, { tilt: -.18, duration: .5, yoyo: true, repeat: 1, repeatDelay: 1 }).to(q, { loaf: 1, duration: 2 }),
      ],
      dream: c => { line(c, [[-12, 0], [-3, -7], [9, 0], [-3, 7], [-12, 0]], 2); line(c, [[9, 0], [16, -6], [16, 6], [9, 0]], 2); dot(c, -7, -1, 1.4); },
      draw(p, c, f, q, t) {
        const sp = p.w.spot, O = { line: p.w.rim || sp, lw: 1.6 }, s = q.sit, l = q.loaf, cr = q.crouch, mix = (a, b, d) => lerp(lerp(a, b, s), d, l);
        const o = { hip: [-16, -29], ch: [12, -30], leg: 14.5, lr: 5.5 };
        const g = Gait.pose(p), run = g.fast, br = p.br * .6, slink = g.nod, bow = -g.reach * .5; // gathered, the back is round; stretched, it is hollow
        const F = { hip: [mix(-16, -8, -13) - g.reach, mix(-29, -19.5, -15) + cr * 4 - g.up + g.rock], ch: [mix(12, 5, 10) + g.reach, mix(-30, -35, -15) + cr * 12 - g.up - g.rock] };
        const L = legs(p, f, o, F, q), rh = mix(13.4, 19.5, 15.5) + br, rc = mix(13.4, 12.6, 14); // round hips, a narrow waist, a deep chest
        const tux = tuxedo(p), socks = ls => { if (tux) patch(c, ls.map(l => [l[2], l[3]].map(([x, y, r]) => [x, y, r - .8])), tux); };
        shape(c, tag('legs', [L[2], L[3]]), INK, { ...O, seed: 2 }); socks([L[2], L[3]]);
        // tail: a question mark when up, a curl along the ground when sitting or lying
        const low = Math.max(s, l), T1 = tail(f, F.hip[0] - lerp(9, 11, low), lerp(F.hip[1] - 3, -6.5, low), lerp(4.2 - p.go * .1 - run * .95, 2.75, low) + p.wind * .9 * (1 - low),
          i => .12 * Math.sin(t * (s ? 2.2 : 1.9) - i * .8) * (1 - low * .5) + lerp(i > 4 ? .34 : -.04, i > 2 ? .5 : .1, low) - p.ear * .05 * (1 - low), 7.4, 8, 5.2, 1.7);
        tag('legs', [L[0], L[1]]); shape(c, [tag('tail', T1), [[F.hip[0] * f, F.hip[1], rh], [(F.hip[0] + F.ch[0]) / 2 * f, (F.hip[1] + F.ch[1]) / 2 + slink - bow - 1.5 * (1 - Math.max(s, l)), mix(11.2, 15.5, 14.5) + br], [F.ch[0] * f, F.ch[1] + slink, rc]], L[0], L[1],
          [[F.ch[0] * f, F.ch[1] - 2, 11], [(F.ch[0] + lerp(8, 2, s)) * f, F.ch[1] - 11 + q.sleep * 9, 11]]], INK, { ...O, seed: 1 });
        socks([L[0], L[1]]); const cal = calico(p); if (cal) { patch(c, [T1.slice(4)], cal[1]); patch(c, [[[F.hip[0] * f, F.hip[1] - 5, 8.4], [(F.hip[0] + 5) * f, F.hip[1] - 4, 7]]], cal[0]); patch(c, [[[(F.hip[0] * .4 + F.ch[0] * .6) * f, (F.hip[1] + F.ch[1]) / 2 + slink - bow - 5.5, 6.4]]], cal[1]); }
        const hx = (F.ch[0] + mix(13, 3, 12) + cr * 5 + run * 4) * f, hy = lerp(F.ch[1] - mix(20, 23, 20), -17, q.sleep) + slink * .3 + cr * 2 + run * 4;
        const f0 = f; f = enter(c, hx, hy, (q.tilt + p.lx * .05) * p.dir, f); on('head');
        const er = clamp(p.ear, -.8, .8) * 5 + run * 3, ear = (k, m) => [[k * 9.5, -5, 11.5], [k * 13.5 - er * .2, -15, 7.2], [k * 17 - er * .5, -26 + Math.abs(er) * m, 2]];
        shape(c, [tag('ears', ear(-1, 1)), tag('ears', ear(1, .8)), [[-3.5, -1.5, 17.5], [3.5, -1.5, 17.5]], [[-9.5, 4.5, 12.8], [9.5, 4.5, 12.8]]], INK, { ...O, seed: 3 });
        if (ownOf('head') === ownOf('body') && !pick && !(V && V.pass)) shape(c, [[[-f * 5, 5, 12.5], V ? [(F.ch[0] - hx) * f, (F.ch[1] - 2 - hy) * V.cp + (F.ch[0] - hx) * V.si * V.sp, 11.5] : [F.ch[0] * f - hx, F.ch[1] - 2 - hy, 11.5]]], INK, { lw: 0 }); // head melts into the chest
        if (tux && !back()) { patch(c, [[[F.ch[0] * f - hx + f * 3, F.ch[1] + 3 - hy, 7], [F.ch[0] * f - hx + f * 6, F.ch[1] - 9 - hy, 5]]], tux); sur(1); patch(c, [[[f * 2 + p.lx * .8 - 4.6, 11 + p.ly * .8, 5.6], [f * 2 + p.lx * .8 + 4.6, 11 + p.ly * .8, 5.6]], [[f * 2 + p.lx * .8, 5 + p.ly * .8, 3], [f * 2 + p.lx * .8, 9 + p.ly * .8, 5]]], tux); sur(0); }
        // One ear and the brow under it in the first colour, the other ear in the second.
        if (cal) [-1, 1].forEach((k, i) => { const e = ear(k, k < 0 ? 1 : .8).map(([x, y, r], j) => [x, y, r * (j ? .78 : i ? .5 : .74)]); patch(c, i ? [e] : [e, [[-8, -7, 7.6], [-10.5, 0, 6.4]]], cal[i]); });
        if (!back()) [-1, 1].forEach(k => line(c, [[k * 13.4, -13], [k * 16 - er * .4, -21 + Math.abs(er) * .8]], 4.4, p.accent || sp, .4));
        const fx = f * 2 + p.lx * .8, fy = p.ly * .8;
        sur(1); orb(c, p, fx - 9.4, fy + 1, 7); orb(c, p, fx + 9.4, fy + 1, 7);
        dot(c, fx, fy + 8.6, 2.3, NOSE, 1.6); smiles(c, fx, fy + 10.6, 4.2, tux ? '#1b1511' : onCoat(MILK), 1.5);
        [-1, 1].forEach(k => [0, 1].forEach(i => line(c, [[fx * .4 + k * 20, 7 + i * 3], [fx * .4 + k * 28, 6 + i * 5 + Math.sin(t * 3 + i) * .5 - p.wind * 4]], 1.1, INK, .3))); sur(0);
        wear(c, p, f, { x: fx, y: fy + 1, d: 9.4, r: 7, top: -17, w: 14, neck: 18 });
        f = leave(c, f0); on('body');
        const toe = tux ? '#1b1511' : p.accent || sp, foot = tux || INK; paws(c, p, f0, L, q, foot, { ...O, seed: 6, hind: 1, toe }); paws(c, p, f0, L, q, foot, { ...O, seed: 5, toe }); // the washing paw passes in front of the cheek
      },
    },

    /* DOG: bouncy diagonal trot, overshoots, comes back, everything loose flaps */
    dog: {
      name: 'Dog', article: 'A', spot: '#74bdf5', size: 1.02, breath: 2.3, stride: 64, wide: 36, high: 86, print: 'paw',
      try: ['Its ears and tongue fly up in the wind.', 'It bounces on the spot and barks without a sound.', 'It sits, tilts its head, then chases its own tail.'],
      move(p, dt) { steer(p, dt, { max: 860, k: 4.6, acc: 2.7 }); },
      click: (p, q) => T().to(q, { crouch: .8, duration: .09 }).to(q, { crouch: 0, duration: .06 }).to(q, { z: 26, act: 1, duration: .15, ease: 'power2.out', yoyo: true, repeat: 3 }, '<').add(() => p.kick(4)).to(q, { tilt: .2, duration: .15, yoyo: true, repeat: 1 }),
      idle: [
        (p, q) => T().to(q, { sit: 1, duration: .35, ease: 'power2.out' }).to(q, { tilt: .36, duration: .3, ease: 'back.out(2)' }, '+=.5').to(q, { tilt: -.36, duration: .4, ease: 'back.out(2)' }, '+=.9').to(q, { tilt: 0, duration: .3 }, '+=.8').to(q, { sit: 1, duration: 1 }),
        (p, q) => T().to(q, { crouch: .5, sit: 0, loaf: 0, duration: .3 }).to(q, { spin: TAU * 4, duration: 2.3, ease: 'power1.inOut' }).set(q, { spin: 0 }).to(q, { crouch: 0, sit: 1, tilt: .2, duration: .4, ease: 'back.out(2)' }).to(q, { sit: 1, duration: 1.5 }),
      ],
      dream: c => { shape(c, [[[-9, 0, 2.4], [9, 0, 2.4]], [[-10, -3, 3.4], [-10, 3, 3.4]], [[10, -3, 3.4], [10, 3, 3.4]]], PAPER, { lw: 1.8 }); },
      draw(p, c, f, q, t) {
        const o = { hip: [-16, -30], ch: [12.5, -31], rh: 14.4, rc: 15.4, leg: 14.5, lr: 6.2 };
        const F = frame(p, o, q), g = Gait.pose(p), bounce = -g.up;
        F.hip[0] -= g.reach; F.ch[0] += g.reach; F.hip[1] += bounce + g.rock; F.ch[1] += bounce * 1.15 - g.rock;
        const L = legs(p, f, o, F, q), sp = p.w.spot, happy = p.still ? .5 : 1;
        const wag = Math.sin(t * (9 + 9 * happy)) * (.5 + .2 * p.go) * (1 - q.sleep);
        shape(c, tag('legs', [L[2], L[3]]), WASH, { seed: 2 });
        const T1 = tail(f, F.hip[0] - 11, F.hip[1] - 6, -2.2 + wag + p.wind * .8 + q.sleep * -.8, i => .2, 5.4, 5, 5, 1.9);
        tag('legs', [L[0], L[1]]); shape(c, [tag('tail', T1), [[F.hip[0] * f, F.hip[1], o.rh], [(F.hip[0] + F.ch[0]) / 2 * f, (F.hip[1] + F.ch[1]) / 2 - .5 + g.reach * .5, lerp(13, 14.6, Math.max(q.sit, q.loaf)) + p.br * .6], [F.ch[0] * f, F.ch[1], o.rc]], L[0], L[1], [[(F.ch[0] + 2) * f, F.ch[1] - 4, 12], [(F.ch[0] + 8) * f, F.ch[1] - 13 + q.sleep * 10, 12]]], PAPER, { seed: 1 });
        shape(c, [[[(F.hip[0] - 2) * f, F.hip[1] - 6, 7.5], [(F.hip[0] + 8) * f, F.hip[1] - 6, 7]]], INK, { lw: 0 });
        const hx = (F.ch[0] + lerp(12, 8, q.sit) + g.fast * 4) * f, hy = lerp(F.ch[1] - 21, -18.5, q.sleep) - bounce * .35 + g.nod * .6 + g.fast * 4;
        const f0 = f; f = enter(c, hx, hy, q.tilt * p.dir, f); on('head');
        const e = p.ear * .9, ear = k => { // floppy ears swing from the skull
          const a = 1.25 - clamp(e, -1.6, .6) * (k === Math.sign(f || 1) ? .8 : 1), r = 18, bx = k * 16, by = -10;
          return [[bx, by, 5.4], [bx + k * Math.cos(a - .5) * r * .5, by + Math.sin(a) * r * .5, 7.4], [bx + k * Math.cos(a) * r * .8, by + Math.sin(a) * r, 6.8]]; };
        const near = f >= 0 ? -1 : 1, open = clamp(p.go * .8 + q.act + p.air), fx = f * 4 + p.lx * .7, mx = fx + f * 2;
        shape(c, tag('ears', [ear(-near)]), INK, { lw: 1.2, line: sp, seed: 5 });
        shape(c, [[[-4, -2, 18], [4, -2, 18]], [[-8, 4, 14], [8, 4, 14]]], PAPER, { seed: 3 });
        sur(1); dot(c, fx + near * 8.8, -2.6, 8, WASH, 9); sur(0);
        shape(c, tag('ears', [ear(near)]), INK, { lw: 1.2, line: sp, seed: 6 });
        sur(1); if (open > .1) shape(c, [[[mx, 11, 3.4], [mx - f * 5 * p.go, 12 + 7 * open - p.wind * 12, 3.6]]], '#ff8fa6', { lw: 1.6, seed: 8, keep: 1 });
        bead(c, p, fx - 8.8, -2, 5.1); bead(c, p, fx + 8.8, -2, 5.1);
        dot(c, mx, 5, 3.2, INK, 2.3); dot(c, mx - .8, 4.3, .8, PAPER); smile(c, mx, 7.6, 4.6, INK, 1.7);
        sur(0); wear(c, p, f, { x: fx, y: -2, d: 8.8, r: 5.1, top: -19, w: 14, neck: 19 });
        if (q.act > .3) [-.5, 0, .5].forEach(a => line(c, [[f * (32 + 2 * q.act), 6 + a * 14], [f * (41 + 5 * q.act), 6 + a * 26]], 2.4));
        leave(c); paws(c, p, f0, L, q, PAPER, { seed: 11, hind: 1 }); paws(c, p, f0, L, q, PAPER, { seed: 12 });
      },
    },

    /* MOUSE: sprints and freezes, never a steady speed; the tail is a real rope */
    mouse: {
      name: 'Mouse', article: 'A', spot: '#f9a3c3', size: .72, breath: 1.2, stride: 30, wide: 32, high: 66, print: 'dot',
      try: ['It grabs the page and its back end swings loose.', 'It jumps, then plays dead still.', 'It sits up and nibbles a crumb, checking on you between bites.'],
      move(p, dt) {
        p.timer -= dt; const d = Math.hypot(p.tx - p.x, p.ty - p.y);
        if (p.timer < 0) { p.dash = !p.dash || d < 20 || (p.lead && Math.hypot(p.w.vx || 0, p.w.vy || 0) > 260); p.timer = p.dash ? .22 + hash(p.t) * .3 : .1 + hash(p.t * 2) * .24; if (!p.dash) p.sniff = 1; }
        if (p.freeze > 0) { p.freeze -= dt; p.vx *= .7; p.vy *= .7; return; }
        steer(p, dt, p.dash ? { max: 980, k: 6, acc: 16 } : { max: 0, k: 0, acc: 22 });
      },
      tick(p, dt) { // rope tail in canvas space
        const s = p.S * p.u, b = p.spot(lerp(-28, -14, p.q.sit), lerp(-16, -9, p.q.sit)), n = 11, L = 6.4 * s;
        if (!p.chain) p.chain = Array.from({ length: n }, (_, i) => ({ x: b[0] - p.f * i * L, y: b[1] + Math.min(i, 2) * 2, ox: b[0] - p.f * i * L, oy: b[1] }));
        const C = p.chain; C[0].x = b[0]; C[0].y = b[1];
        for (let i = 1; i < n; i++) { const m = C[i], vx = (m.x - m.ox) * .84, vy = (m.y - m.oy) * .84; m.ox = m.x; m.oy = m.y; m.x += vx + Math.sin(p.t * 2.4 - i * .6) * .16 * s; m.y += vy + (p.air > .1 ? -p.wind * 3 * s : (p.y - 3 * s - m.y) * .12) - (i > 7 ? .5 * s : 0); }
        for (let r = 0; r < 4; r++) for (let i = 1; i < n; i++) { const a = C[i - 1], m = C[i], dx = m.x - a.x, dy = m.y - a.y, d = Math.hypot(dx, dy) || .01, e = (d - L) / d; m.x -= dx * e; m.y -= dy * e; }
        p.tip = damp(p.tip || 0, p.wind * 1.0 * p.dir * -1, 10, dt);
      },
      under(p, c) { if (p.chain && !p.above) { // the soft model has a tail of its own
          const s = p.S * p.u; shape(c, [tag('tail', p.chain.map((m, i) => [m.x, m.y, lerp(2.9, 1.1, i / 10) * s]))], p.accent || p.w.spot, { lw: 1.6 * s }); } },
      click: (p, q) => T().add(() => { p.freeze = 1.1; p.kick(-5); }).to(q, { z: 42, duration: .13, ease: 'power2.out' }).to(q, { z: 0, duration: .16, ease: 'power2.in' }).add(() => p.kick(7)).to(q, { loaf: .6, duration: .08 }).to(q, { loaf: .6, duration: .7 }).to(q, { loaf: 0, duration: .15 }),
      idle: [
        (p, q) => T().to(q, { sit: 1, act: 1, duration: .28, ease: 'back.out(1.6)' }).to(q, { paw: 1, duration: 1.3 }).to(q, { paw: 0, tilt: -.2, duration: .12 }, '+=.1').to(q, { tilt: 0, paw: 1, duration: .15 }, '+=.6').to(q, { act: 0, duration: 1.6 }).to(q, { sit: 0, duration: .25 }),
        (p, q) => T().to(q, { sit: 1, duration: .2 }).to(q, { tilt: .3, duration: .12, repeat: 9, yoyo: true }).to(q, { sit: 1, duration: .8 }).to(q, { sit: 0, duration: .2 }),
      ],
      dream: c => { line(c, [[-12, 6], [12, 6], [12, -1], [-12, 6]], 2); line(c, [[-12, 6], [2, -8], [12, -1]], 2); dot(c, 4, 3, 1.8); dot(c, -2, 1, 1.2); },
      draw(p, c, f, q, t) {
        const s = q.sit, l = q.loaf, sp = p.accent || p.w.spot, g = Gait.pose(p), jit = g.rock + Math.sin(p.phase * TAU) * .8 * p.go, bite = q.paw * Math.sin(t * 26) * 1.1;
        const hip = [lerp(-12, -5, s) - g.reach, -21.5 + l * 3 + jit - g.up], ch = [lerp(8, 1, s) + g.reach, lerp(-19.5, -33, s) + l * 3 - jit - g.up], hd = [lerp(18, 5, s) + g.reach + g.fast * 3, lerp(-30, -51, s) + l * 9 + bite - jit - g.up + g.fast * 5];
        const pw = i => Gait.foot(p, i, i % 2 === 0);
        [2, 3].forEach(i => { const m = pw(i), x = (i % 2 ? lerp(14, 9, s) : -8) + m[0]; shape(c, [lat(tag('legs', [[(x - 2) * f, m[1] - 4 - (i % 2) * s * 27, 3.6], [(x + 4) * f, m[1] - 3.2 - (i % 2) * s * 27, 3.4]]), -9)], sp, { lw: 2, seed: i }); });
        const paw = i => { const m = pw(i), x = (i ? lerp(15, 13, s) : -12) + m[0], y = m[1] - (i ? s * (30 - bite) : 0); if (!i && s < .5 && Math.abs(m[0]) < 5) shape(c, [lat([[(x - 4) * f, lerp(-15, -12, l), 7.4], [(x - 1) * f, y - 6, 4]], 9)], WASH, { lw: 0 }); shape(c, [lat(tag('legs', [[(x - 2) * f, y - 4, 3.6], [(x + 5) * f, y - 3.2, 3.4]]), 9)], sp, { lw: 2, seed: i + 4 }); };
        const under = V && Math.abs(V.si) > .35; if (under) { paw(0); paw(1); }
        shape(c, [[[hip[0] * f, hip[1], 16.8 + p.br * .5], [(hip[0] + ch[0]) / 2 * f, (hip[1] + ch[1]) / 2 + g.reach * .5, 15], [ch[0] * f, ch[1], 13]]], WASH, { seed: 1 });
        if (!V || V.co * V.m > .6 && V.si > -.3) shape(c, [[[lerp(-2, .5, s) * f, lerp(-10, -19, s) + l * 2, lerp(6.4, 9.6, s)]]], PAPER, { lw: 0 });
        if (!under) paw(0);
        const f0 = f; f = enter(c, hd[0] * f, hd[1], q.tilt * p.dir + p.ly * .1 * p.dir * f, f); on('head');
        const er = clamp(p.ear, -1, 1) * 5, E = (k, r) => [[k * 13 - f * 3 - er * p.dir * .6, -13 + Math.abs(er) * .5, r]], far = f >= 0 ? 1 : -1;
        [[far, 10.4], [-far, 11.4]].forEach(([k, r], i) => { const [[x, y]] = E(k, r); on('ears'); shape(c, [E(k, r)], WASH, { seed: 7 + i }); if (!back()) dot(c, x, y, r * .62, sp); }); on('head');
        const fx = f * 4 + p.lx * .7, sn = Math.sin(t * 22) * .6 * (1 - p.go);
        shape(c, [[[-3, 0, 14], [3, 0, 14]], [[f * 5, 4, 10], [f * 9, 5, 8.4]]], WASH, { seed: 3 });
        sur(1); blush(c, fx, 6, 11, sp, 2.8);
        bead(c, p, fx - 7.4, 0, 4.9); bead(c, p, fx + 7.4, 0, 4.9);
        const nx = fx + f * 2; dot(c, nx, 5.6 + sn, 2.3, INK, 1.8); smile(c, nx, 7.6 + sn, 3, INK, 1.4);
        [-1, 1].forEach(k => [0, 1].forEach(i => line(c, [[fx + k * 13, 7 + i * 2], [fx + k * 21, 6 + i * 5 + sn * 2]], 1, INK, .2))); sur(0);
        wear(c, p, f, { x: fx, y: 0, d: 7.4, r: 4.9, top: -13, w: 11, neck: 14 });
        f = leave(c, f0); on('body');
        if (q.act > .05) shape(c, [[[14 * f, -37 + bite, 4.6 * q.act], [18 * f, -36 + bite, 3.6 * q.act]]], PAPER, { lw: 1.8, keep: 1 });
        if (!under) paw(1);
      },
    },

    /* RABBIT: only ever hops; ears arrive a beat after the rest */
    rabbit: {
      name: 'Rabbit', article: 'A', spot: '#c3aef7', size: .92, breath: 1.6, stride: 80, wide: 32, high: 96, print: 'long',
      try: ['Its ears stream straight up, or flatten if you go back.', 'It leaps, kicks and twists in mid-air.', 'It drops one ear, sits up tall, then flops asleep on a ledge.'],
      move(p, dt) { if (p.freeze > 0) { p.freeze -= dt; return; } hopper(p, dt, { load: .05, dur: .3, high: 34, far: 135, near: 16, wait: .07, land: 3.6 }); },
      click: (p, q) => T().add(() => { p.freeze = .75; }).to(q, { crouch: 1, duration: .1 }).to(q, { crouch: 0, duration: .05 }).to(q, { z: 66, duration: .27, ease: 'power2.out' }, '<').to(q, { rot: -.55, act: 1, duration: .16 }, '<.05').to(q, { rot: .5, duration: .2 }).to(q, { z: 0, rot: 0, act: 0, duration: .22, ease: 'power2.in' }, '<.06').add(() => p.kick(7)),
      idle: [
        (p, q) => T().to(q, { tilt: 1, duration: .5, ease: 'bounce.out' }).to(q, { tilt: 1, duration: 1.4 }).to(q, { tilt: 0, duration: .3, ease: 'back.out(3)' }),
        (p, q) => T().to(q, { sit: 1, duration: .35, ease: 'back.out(1.8)' }).to(q, { paw: 1, duration: 1.6 }).to(q, { paw: 0, duration: .2 }).to(q, { sit: 0, duration: .3 }, '+=.8'),
      ],
      dream: c => { shape(c, [[[9, -3, 4.6], [0, 1, 3.6], [-12, 5, .8]]], PAPER, { lw: 1.9 }); [-6, 0, 6].forEach(a => line(c, [[12, -4], [17, -9 + a]], 1.8)); },
      draw(p, c, f, q, t) {
        const up = p.up || 0, s = q.sit, l = q.loaf, u = p.u01 || 0, pre = (p.pre || 0) + q.crouch, sp = p.accent || p.w.spot, far = Gait.of(p).reach, kick = Math.max(up * Math.min(1.25, .45 + far * .6), q.act);
        const hip = [lerp(-13, -6, s) - up * 3 * far, -22 + pre * 3 + l * 2], ch = [lerp(9, 2, s) + up * 9 * far - pre * 3, lerp(-23, -37, s) - up * 5 + pre * 4 + l * 6];
        const hf = [lerp(-4, -36, kick), lerp(-3, 1 - u * 6, kick)], ff = [lerp(17, 17 + 15 * far, up) - pre * 2, lerp(0, -14 + u * 16, up)];
        const footL = (dx, k) => lat([[(hip[0] + dx) * f, hip[1] + 8, 8], [(hf[0] - 11 + dx) * f, hf[1] - 2, 5], [(hf[0] + 7 + dx - kick * 4) * f, hf[1] - 1 + kick * 5, 4]], dx ? -9 : 9);
        const fy = lerp(ff[1], ch[1] - 2 + Math.sin(t * 16) * 3, q.paw), fx = lerp(ff[0], ch[0] + 14, q.paw);
        const arm = dx => lat([[(ch[0] + 3 + dx) * f, ch[1] + 5, 5.4], [(fx + dx) * f, lerp(fy, ch[1] + 16, s * (1 - q.paw)) - 3, 3.8]], dx ? -7 : 7);
        shape(c, tag('legs', [footL(7), arm(6)]), WASH, { seed: 2 });
        const puff = () => shape(c, tag('tail', [[[(hip[0] - 19) * f, hip[1] + 3, 8.5]]]), PAPER, { seed: 9 }), away = V && V.si * V.sp < -.16; if (!away) puff();
        shape(c, [[[hip[0] * f, hip[1], 18.6 + p.br * .45], [(hip[0] + ch[0]) / 2 * f, (hip[1] + ch[1]) / 2, 16], [ch[0] * f, ch[1], 13.6]], ...tag('legs', [arm(0), footL(0)])], PAPER, { seed: 1 }); if (away) puff();
        if (!V || Math.abs(V.co) > .7) line(c, [[(hip[0] + 9) * f, hip[1] - 12], [(hip[0] + 16) * f, hip[1]], [(hip[0] + 9) * f, hip[1] + 11]], 1.7); if (kick < .1 && !V) shape(c, [tag('legs', footL(0).slice(1))], PAPER, { seed: 13, lw: 2 });
        const hx = (ch[0] + lerp(9, 6, s)) * f, hy = ch[1] - 18 + l * 6;
        const f0 = f; f = enter(c, hx, hy, p.ly * .08 * f, f); on('head');
        const e = clamp(p.ear, -1.5, 1.5), E = (s2, flop) => {
          let a = -Math.PI / 2 + s2 * .2 + f * e * .75 - f * .1 - l * f * 1.15; const bx = s2 * 7.5 - f, r = [11, 11, 8], o = [[bx, -10, 5]];
          let x = bx, y = -10; for (let i = 0; i < 3; i++) { a += f * e * .3 + s2 * flop * (i ? 1.35 : .3) + (p.wind > 0 ? 0 : p.wind * -.25 * s2); x += Math.cos(a) * r[i]; y += Math.sin(a) * r[i]; o.push([x, y, [6.8, 6.8, 4.4][i]]); } return o; };
        const A = E(f >= 0 ? 1 : -1, 0), B = E(f >= 0 ? -1 : 1, q.tilt);
        on('ears'); shape(c, [A], WASH, { seed: 4 }); shape(c, [B], PAPER, { seed: 5 }); if (!back()) line(c, B.slice(0, 3), 6, sp, .5); on('head');
        shape(c, [[[-4, -1, 15.4], [4, -1, 15.4]], [[-7, 4, 12.4], [8, 4, 12.4]]], PAPER, { seed: 3 });
        const n = Math.sin(t * 12) * .5, gx = f * 4 + p.lx * .7;
        sur(1); blush(c, gx, 6.6, 12.4, sp);
        bead(c, p, gx - 8, 0, 5); bead(c, p, gx + 8, 0, 5);
        dot(c, gx, 5.4 + n, 2.2, INK, 1.6); smile(c, gx, 7.2 + n, 3.2, INK, 1.5); sur(0);
        wear(c, p, f, { x: gx, y: 0, d: 8, r: 5, top: -15, w: 12, neck: 17 });
        leave(c);
      },
    },

    /* FROG: waits, then crosses the room in one leap; answers clicks with its tongue */
    frog: {
      name: 'Frog', article: 'A', spot: '#63cf92', size: 1.05, breath: 1.9, stride: 90, wide: 38, high: 56, print: 'splash',
      try: ['It lets go and sails, all four legs out.', 'Its tongue hits the spot you clicked.', 'It blows up its throat, then catches a passing fly.'],
      move(p, dt) { if (p.freeze > 0) { p.freeze -= dt; return; } hopper(p, dt, { load: .16, dur: .46, high: 92, far: 300, near: 40, wait: .34, land: 6 }); },
      click(p, q, a) { p.lick = { x: a.x, y: a.y }; return T().add(() => { p.freeze = .5; p.kick(3); }).to(q, { tongue: 1, duration: .09, ease: 'power3.out' }, .06).to(q, { tongue: 0, duration: .2, ease: 'power2.in' }, '+=.05').add(() => p.kick(5)); },
      idle: [
        (p, q) => T().to(q, { act: 1, duration: .5, ease: 'sine.inOut', yoyo: true, repeat: 5 }),
        (p, q) => { p.fly = { u: 0 }; return T().to(p.fly, { u: 1, duration: 2.4, ease: 'none', onUpdate() { const g = p.fly; if (!g) return; const s = p.S, a = g.u * 9; p.lick = { x: p.x + p.dir * (120 - 60 * g.u + Math.sin(a) * 22) * s, y: p.y - (86 + Math.cos(a * 1.4) * 18) * s }; } }).to(q, { tongue: 1, duration: .08 }).add(() => { p.fly = null; }).to(q, { tongue: 0, duration: .2 }).to(q, { act: .4, duration: .2, yoyo: true, repeat: 1 }).to(q, { act: 0, duration: 1 }); },
      ],
      dream: (c, t) => { dot(c, 0, 1, 3.6); const w = Math.sin(t * 30) * 2; line(c, [[0, 0], [-8, -7 + w], [-3, -1]], 2); line(c, [[0, 0], [8, -7 + w], [3, -1]], 2); },
      draw(p, c, f, q, t) {
        const up = Math.max(p.up || 0, p.air * .9), pre = p.pre || 0, u = p.u01 || .5, l = q.loaf;
        c.rotate(up * lerp(-.45, .4, u) * (p.hop ? 1 : .2) * p.dir * (V ? Math.abs(V.co) : 1));
        const b = pre * 5 + l * 3, hip = [-12, -17 + b], ch = [6 + up * 7, -19 + b - up * 4];
        const thigh = d => lat(up > .02
          ? [[(hip[0] + d) * f, hip[1] + 3, 9], [lerp(-2 + d, -32 + d, up) * f, lerp(-12 + b, -10, up), 6.8], [lerp(-8 + d, -48, up) * f, lerp(-4, 0, up), 4.8], [lerp(4 + d, -60, up) * f, lerp(-3, 6 + d, up), 4.4]]
          : [[(hip[0] - 2 + d) * f, hip[1] + 5, 10.4], [(-9 + d) * f, -9 + b * .5, 7], [(-6 + d) * f, -4.2, 4.6], [(4 + d) * f, -3.4, 4.2]], d ? -15 : 15);
        const arm = d => lat([[(ch[0] + 5 + d) * f, ch[1] + 5, 5.4], [lerp(13 + d, 30 + d, up) * f, lerp(-8 + b * .5, -20, up), 4.4], [lerp(14 + d, 40 + d, up) * f, lerp(-3.6, -16, up), 3.8], [lerp(19 + d, 46 + d, up) * f, lerp(-3, -13, up), 3.8]], d ? -12 : 12);
        shape(c, tag('legs', [thigh(6), arm(7)]), LEAF2, { seed: 2 });
        shape(c, [[[hip[0] * f, hip[1], 16], [-2 * f, -19 + b, 17.5 + p.br * .45], [ch[0] * f, ch[1], 16.5]]], LEAF, { seed: 1 });
        shape(c, tag('legs', [arm(0), thigh(0)]), LEAF, { seed: 3 });
        if (q.act > .03) shape(c, [[[(ch[0] + 8) * f, ch[1] - 1 + q.act * 2, 7 + 9 * q.act]]], PAPER, { seed: 6, keep: 1 });
        const f0 = f; f = enter(c, (ch[0] + 5) * f, ch[1] - 15 + l * 3, 0, f); on('head');
        const gx = f * 3 + p.lx * .7;
        shape(c, [[[-10, -12, 9]], [[10, -12, 9]], [[-8, 1, 13.4], [8, 1, 13.4]]], LEAF, { seed: 7 });
        sur(1); blush(c, gx, 4, 15, '#ff9fb0', 3.2);
        orb(c, p, f - 10, -12.6, 7, { rim: 1.3, col: INK }); orb(c, p, f + 10, -12.6, 7, { rim: 1.3, col: INK });
        [-1.6, 1.6].forEach(k => dot(c, gx + k, 1, .9));
        line(c, [[gx - 8.5, 4], [gx - 4, 7.4], [gx, 8.2 + q.tongue * 2], [gx + 4, 7.4], [gx + 8.5, 4]], 1.9, ON(), .5); sur(0);
        wear(c, p, f, { x: f, y: -12.6, d: 10, r: 7, top: -18, w: 15, neck: 15 });
        leave(c);
      },
      over(p, c) {
        const s = p.S * p.u;
        if (p.fly && p.lick) { const w = Math.sin(p.t * 60) * 3; dot(c, p.lick.x, p.lick.y, 3 * p.S); line(c, [[p.lick.x - 7, p.lick.y - 5 + w], [p.lick.x, p.lick.y], [p.lick.x + 7, p.lick.y - 5 + w]], 1.8); }
        if (p.q.tongue > .02 && p.lick) { const a = p.spot(14, -27), k = p.q.tongue, x = lerp(a[0], p.lick.x, k), y = lerp(a[1], p.lick.y, k); shape(c, [[[a[0], a[1], 3 * s], [(a[0] + x) / 2, (a[1] + y) / 2 + 9 * s * (1 - k), 2.6 * s], [x, y, 5.4 * s]]], '#ff8fa6', { lw: 1.9 * s, keep: 1 }); }
      },
    },

    /* DUCK: rolls from foot to foot with a steady head; takes off when you get too far away */
    duck: {
      name: 'Duck', article: 'A', spot: '#55cdd3', size: 1, breath: 2.5, stride: 34, wide: 28, high: 80, print: 'web3',
      try: ['It takes off and flaps until the page settles.', 'It flaps up and quacks without a sound.', 'It shakes its tail, combs its back, then tucks its head in.'],
      move(p, dt) {
        const d = Math.hypot(p.tx - p.x, p.ty - p.y); const vp = p.lead ? Math.hypot(p.w.vx || 0, p.w.vy || 0) : 0; if (d > 380 * p.S || vp > 520) p.fl = true; if (d < 90 * p.S && vp < 200) p.fl = false;
        const fly = p.fl || p.air > .3; p.lift = damp(p.lift || 0, fly ? 1 : 0, fly ? 6 : 4, dt); p.z = p.lift * 46;
        steer(p, dt, fly ? { max: 760, k: 2.6, acc: 3 } : { max: 250, k: 3, acc: 7 });
      },
      click: (p, q) => T().to(q, { crouch: 1, duration: .08 }).to(q, { crouch: 0, flap: 1, act: 1, duration: .08 }).to(q, { z: 36, duration: .28, ease: 'power2.out' }, '<').to(q, { z: 0, duration: .34, ease: 'power1.in' }).to(q, { flap: 0, act: 0, duration: .15 }).add(() => p.kick(5), '<'),
      idle: [
        (p, q) => T().to(q, { sit: .25, duration: .2 }).to(q, { lean: 1, duration: .07, repeat: 11, yoyo: true }).to(q, { lean: 0, sit: 0, duration: .2 }).to(q, { tilt: .5, duration: .3, yoyo: true, repeat: 1, repeatDelay: .8 }),
        (p, q) => T().to(q, { act: 0, paw: 1, duration: .5, ease: 'power2.inOut' }).to(q, { tilt: .25, duration: .13, repeat: 9, yoyo: true }).to(q, { paw: 0, tilt: 0, duration: .5, ease: 'power2.inOut' }),
      ],
      dream: c => { shape(c, [[[-7, 3, 6], [6, 3, 6]], [[-7, -4, 5], [7, -4, 5]]], PAPER, { lw: 1.9 }); [-5, 1, 6].forEach(x => line(c, [[x, -4], [x - 2, 3]], 1.5)); },
      draw(p, c, f, q, t) {
        const G = Gait.of(p), B = Gait.pose(p), roll = Math.sin(p.phase * TAU) * .13 * G.sway * p.go * (1 - (p.lift || 0)) + G.tip * p.go * (1 - (p.lift || 0)) * f, L = p.lift || 0, l = Math.max(q.loaf, q.sit), sp = p.w.spot;
        const lg = i => { const m = Gait.foot(p, i, false, 1 - L), x = 1 + m[0] + (i ? 5 : -4) - L * 10, y = m[1] - L * 5, j = [1 + i * 3, -16 + l * 9]; return lat([[j[0] * f, j[1], 4.4], [(x - 1) * f, (j[1] + y) / 2 - 1, 3.2], [x * f, y - 3.6, 3], [(x + 5) * f, y - 3, 3.4], [(x + 9) * f, y - 2.6 + L * 4, 4]], i ? -7 : 7); };
        shape(c, tag('legs', [lg(1)]), BILL, { lw: 2.1, seed: 2 }); shape(c, tag('legs', [lg(0)]), BILL, { lw: 2.1, seed: 3 });
        c.save(); c.translate(0, 1 + l * 9 + q.crouch * 4 - B.up); c.rotate(roll);
        const wg = q.lean * 5, k = q.sleep, hb = Math.sin(p.phase * TAU * 2) * G.nod * p.go * (1 - L); // head lags, then catches up
        const pr = Math.max(q.paw, k), hx = lerp(13 + hb + L * 9, -6, pr), hy = lerp(-55 + L * 9, -44, pr) + p.ly * 1.5 - p.br * (.25 + .2 * k);
        const rump = pick || ownOf('tail') || skin && skin.glow === 'tail' ? [tag('tail', [[(-31 - q.lean * 2) * f, -41 + wg, 3.4], [-26 * f, -37.6 + wg * .75, 6.4], [-22.5 * f, -34.6 + wg * .6, 9]])] : []; // the tail end of the body, only when it needs a colour of its own
        shape(c, [[[(-31 - q.lean * 2) * f, -41 + wg, 3.6], [-18 * f, -31 + wg * .4, 13], [-1 * f, -28, 18.5 + p.br * .5], [9 * f, -31, 15]], ...rump, [[9 * f, -34, 12], [lerp(12, 8, pr) * f, -44, 11], [hx * f, hy, 11]]], PAPER, { seed: 1 });
        const fl = clamp(L + q.flap + G.wing * p.go * (1 - L)), a = fl > .05 ? Math.sin(G.beat * 1.2) * 1.15 * fl * (L > .3 ? G.amp : 1) - .5 * fl : 0, wing = s => { // wing
          const W = [[1, -31], [-10, -27], [-22, -31]].map(([x, y], i) => { const dx = x - 1, dy = y + 31, co = Math.cos(a), si = Math.sin(a), g = 1 + fl * .5; if (V) return spread(1, -31, dx, dy, a, g, fl, [7, 9, 4][i], s, 11); return [(1 + (dx * co - dy * si) * g) * f, -31 + (dx * si + dy * co) * g, [7, 9, 4][i]]; });
          on('wings'); shape(c, tag('wings', [W]), WASH, { seed: 6 }); line(c, [[lerp(W[1][0], W[2][0], .2), lerp(W[1][1], W[2][1], .2) + 4, V ? 0 : 0, ...(V ? [W[1][3]] : [])], [lerp(W[1][0], W[2][0], .8), lerp(W[1][1], W[2][1], .8) + 2, 0, ...(V ? [W[2][3]] : [])]], 1.6); on('body'); };
        const first = V && V.si > .3; if (V && Math.abs(V.si) > .3) wing(-1); if (first) wing(1);
        const f0 = f; f = enter(c, hx * f, hy, q.tilt * f, f); on('head'); const bf = pr > .5 ? -f : f, quack = q.act * (Math.sin(t * 40) > 0 ? 1 : .3), gx = bf * 3 + p.lx * .7;
        [-.5, .1, .6].forEach(a => line(c, [[a * 3, -13], [a * 9 - f * 2 - p.ear * 4, -21 + Math.abs(a) * 3]], 2.4, INK, .5));
        shape(c, [[[-3, 0, 15], [3, 0, 15]]], PAPER, { seed: 4 });
        sur(1); blush(c, gx, 5.4, 11.4, '#ff9fb0', 2.6);
        shape(c, [[[gx, 7.6 + quack * 3, 2.4], [gx + bf * 3, 8 + quack * 5, 2.2]]].map(v => tag('beak', v)), BILL, { lw: 1.7 }); shape(c, [[[gx - bf * 2, 5.8, 2.8], [gx + bf * 4, 6 - quack, 2.8]]].map(v => tag('beak', v)), BILL, { lw: 1.7 });
        bead(c, p, gx - 8, -3.2, 4.8); bead(c, p, gx + 8, -3.2, 4.8);
        sur(0); wear(c, p, bf, { x: gx, y: -3.2, d: 8, r: 4.8, top: -14, w: 10.5, neck: 16 });
        if (q.act > .4) [-.5, .3].forEach(a => line(c, [[bf * 25, 3 + a * 16], [bf * 35, 3 + a * 30]], 2.4));
        f = leave(c, f0); on('body'); if (!first) wing(1);
        c.restore();
      },
    },

    /* CAPYBARA: will not be hurried; keeps a mandarin balanced through everything */
    capybara: {
      name: 'Capybara', article: 'A', spot: '#eeb27c', size: 1.02, breath: 4.1, stride: 62, wide: 46, high: 84, print: 'toes', calm: true, skull: 23,
      try: ['It barely notices. The mandarin does.', 'It shuts its eyes. The mandarin jumps.', 'It sits, chews, then dozes off on a ledge.'],
      init(p) { p.fr = { a: 0, v: 0 }; },
      move(p, dt) { const d = Math.hypot(p.tx - p.x, p.ty - p.y); steer(p, dt, { max: d > 420 * p.S ? 330 : 175, k: 1.7, acc: 1.9 }); },
      tick(p, dt) { const m = p.fr; m.v += (-m.a * 60 - m.v * 4.5 - p.ax * p.dir * .012 + p.wind * 20 + Math.cos(p.phase * TAU * 2) * p.go * 5) * dt; m.a = clamp(m.a + m.v * dt, -.55, .55); },
      click: (p, q) => T().to(q, { act: 1, duration: .12 }).to(q, { flap: 1, duration: .22, ease: 'power2.out' }, '<').to(q, { flap: 0, duration: .26, ease: 'power2.in' }).add(() => { p.fr.v = 5; p.kick(1.6); }).to(q, { act: 1, duration: .5 }).to(q, { act: 0, duration: .3 }),
      idle: [
        (p, q) => T().to(q, { sit: .8, duration: 1, ease: 'power1.inOut' }).to(q, { paw: 0, lean: 1, duration: .25, repeat: 9, yoyo: true, ease: 'sine.inOut' }).to(q, { sit: .8, lean: 0, duration: 1.5 }),
        (p, q) => T().to(q, { loaf: 1, sit: 0, duration: 1.2, ease: 'power1.inOut' }).to(q, { act: .8, lean: 1, duration: .3, repeat: 7, yoyo: true }).to(q, { loaf: 1, duration: 2 }),
      ],
      dream: c => { [-9, 0, 9].forEach((x, i) => line(c, [[x, -8], [x + 4, -3], [x - 2, 1]], 1.9)); line(c, [[-15, 6], [-7, 4], [0, 6], [7, 4], [15, 6]], 2); },
      draw(p, c, f, q, t) {
        const o = { hip: [-17, -34], ch: [14, -35], rh: 20, rc: 19.4, leg: 14.5, lr: 7 };
        q = { ...q, paw: 0 }; const F = frame(p, o, q), g = Gait.pose(p), sway = Math.sin(p.phase * TAU * 2) * .7 * p.go * (1 - g.fast); F.hip[0] -= g.reach; F.ch[0] += g.reach; F.hip[1] += sway + g.rock - g.up; F.ch[1] -= sway + g.rock + g.up;
        const L = legs(p, f, o, F, q), chew = q.lean * 1.6, br = p.br * .8, f1 = f, mine = () => { on('body'); paws(c, p, f1, L, q, FUR, { seed: 14, hind: 1 }); paws(c, p, f1, L, q, FUR, { seed: 15 }); };
        tag('legs', [L[0], L[1]]); shape(c, tag('legs', [L[2], L[3]]), FUR2, { seed: 2 });
        shape(c, [[[F.hip[0] * f, F.hip[1], o.rh + br * .5], [(F.hip[0] + F.ch[0]) / 2 * f, (F.hip[1] + F.ch[1]) / 2 + g.reach * .5, 20.4 + br], [F.ch[0] * f, F.ch[1], o.rc]], L[0], L[1]], FUR, { seed: 1, lw: 2.6 });
        for (let r = 0; r < 2; r++) hatch(c, f, F.hip[0] - 9 + r * 5, F.hip[1] - 8 + r * 11, 4 - r, 4.5, 8, FUR2, 1.8);
        const hx = (F.ch[0] + lerp(14, 9, q.sit)) * f, hy = F.ch[1] - 18 + q.sleep * 12 - sway + g.nod * .6 - p.br * (.25 + .2 * q.sleep);
        f = enter(c, hx, hy, (q.tilt + p.ly * .05) * f, f); on('head');
        [-1, 1].forEach((k, i) => { const w = Math.max(0, Math.sin(t * 1.3 + i)) > .97 ? 2 : 0; shape(c, tag('ears', [[[k * 15 - f, -13 + w, 5.6]]]), FUR2, { seed: 6 + i }); });
        shape(c, [[[-6, 0, 17], [6, 0, 17]], [[-7, 6, 13.4], [f * 4 + 8, 6 + chew * .3, 13.4]]], FUR, { seed: 3, lw: 2.6 });
        const gx = f * 5 + p.lx * .7;
        sur(1); blush(c, gx, 6, 14.5, '#f08f7c', 3.4);
        dot(c, gx, 6 + chew * .3, 7, FUR2, 5); [-2, 2].forEach(k => dot(c, gx + k, 4 + chew * .3, 1.1)); smile(c, gx, 6.6 + chew, 3.4, INK, 1.6);
        bead(c, p, gx - 10, -2, 4.9, q.act); bead(c, p, gx + 10, -2, 4.9, q.act);
        sur(0); wear(c, p, f, { x: gx, y: -2, d: 10, r: 4.9, top: -17, w: 18, neck: 19 });
        if (p.look && ['hat', 'crown', 'bow', 'flower'].includes(p.look.wear)) { leave(c); mine(); return; } // no room left for the mandarin
        const a = p.fr.a; c.translate(Math.sin(a) * 12, -16 - q.flap * 34); c.rotate(a * 1.6 + q.flap * 3);
        if (pick) { leave(c); mine(); return; } shape(c, [[[0, -7, 8]]], '#ff8a2b', { seed: 9, lw: 2.2, keep: 1 }); line(c, [[0, -14], [1, -18]], 2); shape(c, [[[2, -17, 1.4], [6, -19, 2.6], [10, -18, .8]]], INK, { lw: 0, keep: 1 });
        leave(c); mine();
      },
    },

    /* SPIDER: eight feet that really stay where they are put; hangs by a thread when the page moves */
    spider: {
      name: 'Spider', article: 'A', spot: '#b9c4d6', size: .86, breath: 3.4, stride: 40, wide: 30, high: 52, print: '', turns: 'round', skull: 23,
      try: ['It drops a line and hangs on until you stop.', 'It leaves a little web exactly there.', 'It taps its feet, then spins a web to wait in.'],
      move(p, dt) { steer(p, dt, { max: 560, k: 3.6, acc: 6 }); },
      tick(p, dt) {
        const s = p.S * p.u, home = i => { const sd = i < 4 ? -1 : 1, k = i % 4; return [p.x + sd * ([21, 31, 33, 23][k]) * s, p.y + [-9, -3, 4, 10][k] * s]; };
        if (!p.feet) p.feet = Array.from({ length: 8 }, (_, i) => { const h = home(i); return { x: h[0], y: h[1], u: 1 }; });
        const moving = p.feet.filter(a => a.u < 1).length;
        p.hang = damp(p.hang || 0, smooth(p.air, .06, .32), 9, dt); p.z = p.hang * 20 + Math.sin(p.t * 5) * p.hang * 4;
        p.feet.forEach((a, i) => {
          // A step leads the way the body goes, but never by more than a short reach.
          const H = home(i), v = Math.hypot(p.vx, p.vy) * .1, g = v > 15 * s ? 1.5 * s / v : .1, h = [H[0] + p.vx * g, H[1] + p.vy * g], d = Math.hypot(h[0] - a.x, h[1] - a.y);
          // A step under way is always finished. Starting it again every frame kept the foot behind, and the leg grew across the page.
          if (a.u >= 1 && (d > 17 * s && (moving < lerp(3, 5, smooth(Gait.of(p).v, 60, 220)) || d > 46 * s) && p.feet[(i + 4) % 8].u >= 1 || d > 60 * s)) { a.sx = a.x; a.sy = a.y; a.u = 0; }
          if (a.u < 1) { a.u = Math.min(1, a.u + dt / lerp(.13, .075, smooth(Gait.of(p).v, 60, 600))); const k = smooth(a.u); a.x = lerp(a.sx, h[0], k); a.y = lerp(a.sy, h[1], k); }
          // A leg has a length. Past it the foot is pulled along, whatever moved the body: a flick, a scroll or a jump to another place.
          const rx = a.x - H[0], ry = a.y - H[1], far = Math.hypot(rx, ry), max = 30 * s; if (far > max) { a.x = H[0] + rx / far * max; a.y = H[1] + ry / far * max; }
        });
      },
      click(p, q, a) { if (p.w.web) p.w.web(a.x, a.y, 26 * p.S); return T().to(q, { crouch: 1, duration: .1 }).to(q, { crouch: -.7, duration: .12 }).to(q, { crouch: 0, duration: .5, ease: 'elastic.out(1.2,.35)' }); },
      idle: [
        (p, q) => T().to(q, { act: 1, duration: .2 }).to(q, { act: 1, duration: 2 }).to(q, { act: 0, duration: .2 }).to(q, { crouch: -.6, duration: .3, yoyo: true, repeat: 3, ease: 'sine.inOut' }),
        (p, q) => { if (p.w.web) p.w.web(p.x, p.y - 16 * p.S, 74 * p.S, 9); return T().to(q, { crouch: .8, duration: .5 }).to(q, { lean: 1, duration: .3, yoyo: true, repeat: 7 }).to(q, { crouch: .8, duration: 2 }); },
      ],
      dream: (c, t) => SPECIES.frog.dream(c, t),
      under(p, c) { if (p.hang > .03) { const a = p.at(0, -48); line(c, [[a[0] + p.wind * 30, -10], [lerp(a[0], a[0] + p.wind * 14, .5), a[1] / 2], a], 1.6 * p.S, INK, .8); } },
      draw(p, c, f, q, t) {
        const s = p.S * p.u * p.pop, z = (p.z + q.z) * s, sp = p.w.spot, O = { line: p.w.rim || sp, lw: 1.5 }, sock = p.accent || PAPER;
        const dy = q.crouch * 7 + q.loaf * 7 + p.br * .5 - Gait.pose(p).up * 1.6, by = -29 + dy, hg = p.hang || 0;
        const leg = i => {
          const a = p.feet ? p.feet[i] : null, sd = i < 4 ? -1 : 1, k = i % 4;
          let fx = a ? (a.x - p.x) / s : sd * 30, fy = a ? (a.y - p.y + z) / s : 0; if (a && a.u < 1) fy -= Math.sin(Math.PI * a.u) * 8;
          if (q.act && (i === 0 || i === 4)) fy -= Math.max(0, Math.sin(t * 13 + i)) * 11 * q.act;
          fx = lerp(fx, sd * (24 + k * 3), hg); fy = lerp(fy, by + (k < 2 ? -22 : 20) + Math.sin(t * 6 + i) * 4, hg);
          const j = [sd * 10, by + 5 + (k - 1.5) * 2], kx = lerp(j[0], fx, .62) + sd * 3, ky = lerp(j[1], fy, .35) - 5 + k;
          return [[j[0], j[1], 4], [kx, ky, 3.8], [lerp(kx, fx, .75), lerp(ky, fy, .6), 3.3], [fx, fy - 2, 3.4]];
        };
        const socks = A => A.forEach(g => dot(c, g[3][0], g[3][1], 2.9, sock, 2.5)), back = [0, 1, 4, 5].map(leg), front = [2, 3, 6, 7].map(leg);
        on('legs'); shape(c, back, INK, { ...O, seed: 2 }); socks(back); shape(c, front, INK, { ...O, seed: 3 }); socks(front); on('body');
        const R = 21.5 + p.br * .4, tuft = Array.from({ length: 9 }, (_, i) => { const a = -Math.PI * (.08 + i * .105); return [[Math.cos(a) * (R - 5), by + Math.sin(a) * (R - 6), 4], [Math.cos(a + .08) * (R + 2.6), by + Math.sin(a + .08) * (R + 1.6), 1]]; });
        const rear = V ? [-V.co * lerp(5, 15, V.cam), by - 2 - V.si * 13 * V.cam, lerp(19, 20, V.cam)] : [-5 * f, by - 2, 19]; if (V) f = 0; // the big end trails behind
        shape(c, [[rear], [[-2.5, by, R - 1], [2.5, by, R - 1]], ...tuft], INK, { ...O, seed: 1 });
        const gx = f * 3 + p.lx * .8, gy = by + p.ly * .8;
        if (V) V.mode = 'face'; orb(c, p, gx - 8.8, gy - 1, 7.4); orb(c, p, gx + 8.8, gy - 1, 7.4);
        blush(c, gx, gy + 8, 13, '#ff9fb0', 2.8); smile(c, gx, gy + 8, 3.6, PAPER, 1.6); sur(0);
        wear(c, p, f, { x: gx, y: gy - 1, d: 8.8, r: 7.4, top: by - 20, w: 17, neck: by + 15 }); if (V) V.mode = V.base;
      },
    },
  };

  /* Drag: what it does while you hold something. Shake: what it does after quick back-and-forth strokes. */
  Object.assign(SPECIES.cat, { say: ['It digs in and will not let go.', 'It puffs up and bolts on the spot.'],
    drag: (p, q) => T().to(q, { crouch: .5, paw: 1, duration: .16 }).to(q, { tilt: .16, duration: .12, repeat: 80, yoyo: true }),
    shake: (p, q) => T().add(() => p.kick(-9)).to(q, { crouch: -.6, z: 26, duration: .12, ease: 'power2.out' }).to(q, { z: 0, duration: .16, ease: 'power2.in' }).add(() => p.kick(8)).to(q, { crouch: .8, duration: .1 }).to(q, { rot: .07, duration: .05, repeat: 11, yoyo: true }).to(q, { rot: 0, crouch: 0, duration: .4 }) });
  Object.assign(SPECIES.dog, { say: ['Tug of war.', 'It shakes itself dry from nose to tail.'],
    drag: (p, q) => T().to(q, { crouch: .9, act: 0, duration: .14 }).to(q, { rot: -.09, tilt: -.2, duration: .1, repeat: 90, yoyo: true, ease: 'sine.inOut' }),
    shake: (p, q) => T().to(q, { crouch: .4, duration: .1 }).to(q, { rot: .2, tilt: .4, duration: .06, repeat: 15, yoyo: true, ease: 'sine.inOut' }).to(q, { rot: 0, tilt: 0, crouch: 0, duration: .25 }).add(() => p.kick(5)) });
  Object.assign(SPECIES.mouse, { say: ['It nibbles the corner.', 'It runs in tight circles.'],
    drag: (p, q) => T().to(q, { sit: .6, paw: 1, act: 1, duration: .15 }).to(q, { tilt: .14, duration: .07, repeat: 120, yoyo: true }),
    shake: (p, q) => T().to(q, { spin: TAU * 5, duration: 1.3, ease: 'power1.inOut' }).set(q, { spin: 0 }).to(q, { sit: 1, duration: .15 }).to(q, { sit: 0, duration: .3 }, '+=.4') });
  Object.assign(SPECIES.rabbit, { say: ['It pushes with both front paws.', 'It thumps a warning.'],
    drag: (p, q) => T().to(q, { sit: .7, paw: 1, duration: .16 }).to(q, { lean: 1, tilt: .5, duration: .16, repeat: 60, yoyo: true }),
    shake: (p, q) => T().to(q, { sit: .6, duration: .12 }).add(() => p.kick(6)).to(q, { z: 7, duration: .08, yoyo: true, repeat: 7, onRepeat() { p.kick(3); } }).to(q, { sit: 0, z: 0, duration: .25 }) });
  Object.assign(SPECIES.duck, { say: ['It hauls backwards, wings out.', 'It flaps until the feathers settle.'],
    drag: (p, q) => T().to(q, { crouch: .4, flap: .7, duration: .14 }).to(q, { tilt: -.2, duration: .13, repeat: 70, yoyo: true }),
    shake: (p, q) => T().to(q, { flap: 1, act: 1, z: 14, duration: .12 }).to(q, { lean: 1, duration: .06, repeat: 13, yoyo: true }).to(q, { flap: 0, act: 0, z: 0, lean: 0, duration: .25 }) });
  Object.assign(SPECIES.frog, { say: ['It clings on with all four feet.', 'It swells up to look bigger.'],
    drag: (p, q) => T().to(q, { crouch: 1, act: .3, duration: .14 }).to(q, { rot: .06, duration: .14, repeat: 70, yoyo: true }),
    shake: (p, q) => T().to(q, { act: 1.5, crouch: -.4, duration: .3, ease: 'back.out(2)' }).to(q, { act: 1.2, duration: .12, repeat: 5, yoyo: true }).to(q, { act: 0, crouch: 0, duration: .4 }) });
  Object.assign(SPECIES.capybara, { say: ['It leans on it.', 'It blinks. The mandarin goes flying.'],
    drag: (p, q) => T().to(q, { sit: .5, tilt: .12, duration: .5 }).to(q, { lean: 1, duration: .4, repeat: 24, yoyo: true }),
    shake: (p, q) => T().to(q, { act: 1, duration: .15 }).to(q, { flap: 2.1, duration: .35, ease: 'power2.out' }, '<').to(q, { flap: 0, duration: .4, ease: 'power2.in' }).add(() => { p.fr.v = 9; p.kick(2); }).to(q, { act: 0, duration: .4 }) });
  Object.assign(SPECIES.spider, { say: ['It ties a line to it and pulls.', 'It tucks in every leg.'],
    drag: (p, q) => T().to(q, { crouch: .6, act: 1, duration: .14 }).to(q, { tilt: .1, duration: .12, repeat: 80, yoyo: true }),
    shake: (p, q) => T().to(q, { crouch: 1.6, duration: .1 }).to(q, { crouch: 1.6, duration: .8 }).to(q, { crouch: -.5, duration: .12 }).to(q, { crouch: 0, duration: .5, ease: 'elastic.out(1.2,.35)' }) });

  // Where it wants to stand: beside the pointer, on the side it came from, a little below the hot spot.
  function heel(p, W) {
    const S = p.S, half = 44 * S; if (Math.abs(p.x - W.px) > 30 * S) p.side = Math.sign(p.x - W.px);
    const gap = (p.k.wide + 22) * p.u * S * p.gap; if (W.px + p.side * gap < half || W.px + p.side * gap > W.W - half) p.side *= -1;
    return [W.px + p.side * gap, W.py + 34 * S];
  }

  // The same brushes for animals built from parts. plain: draw without the outline and eye rules a dark coat brings.
  // Draws once in code colours and reads the nearest one to the point. x, y are in the animal's own canvas. Null when nothing is close.
  let pad = null; const scan = (p, w, h, dx, dy) => { pad = pad || document.createElement('canvas'); pad.width = w; pad.height = h; const g = pad.getContext('2d', { willReadFrequently: true }), glow = p.glowk; g.translate(dx, dy); p.glowk = 0; pick = true; try { p.draw(g); } finally { pick = false; p.glowk = glow; skin = null; on('body'); } return g.getImageData(0, 0, w, h).data; };
  const codes = CODE.map(k => k.match(/\d+/g).map(Number)), read = (d, i) => (d[i + 3] < 250 ? -1 : codes.findIndex(k => k[0] === d[i] && k[1] === d[i + 1] && k[2] === d[i + 2])), named = i => PARTS[i] || 'wear';
  function partAt(p, x, y, reach = 14) { const n = reach * 2 + 1, d = scan(p, n, n, reach - Math.round(x), reach - Math.round(y)); let best = -1, far = 1e9; for (let i = 0; i < n * n; i++) { const r = ((i % n) - reach) ** 2 + ((i / n | 0) - reach) ** 2; if (r < far && r <= reach * reach) { const k = read(d, i * 4); if (k >= 0) { far = r; best = k; } } } return best < 0 ? null : named(best); }
  // Which parts this animal shows, and where the middle of each is.
  function partsOf(p, w, h) { const d = scan(p, w, h, 0, 0), n = {}; for (let i = 0; i < w * h; i++) { const k = read(d, i * 4); if (k < 0) continue; const o = n[named(k)] = n[named(k)] || { n: 0, x: 0, y: 0 }; o.n++; o.x += i % w; o.y += i / w | 0; } const out = {}; for (const k of [...PARTS, 'wear']) if (n[k] && n[k].n > 24) out[k] = { n: n[k].n, x: n[k].x / n[k].n, y: n[k].y / n[k].n }; return out; }

  const kit = { seen: () => V, spread, lat, back, enter, leave, sur, beside, calico, patch, on, tag, ownOf, shade, coded: () => (pick ? code() : null), shape, line, dot, orb, bead, blush, smile, wear, legs, paws, frame, tail, plain(fn) { const was = skin; skin = null; fn(); skin = was; } };
  root.Pets = { partAt, partsOf, kit, heel, wear, Pet, SPECIES, steer, pace, hopper, eye, order: ['cat', 'dog', 'mouse', 'rabbit', 'duck', 'frog', 'capybara', 'spider'] };
})(globalThis);
