/* How it goes at each speed. Going faster is not the same legs moving quicker: a walk, a trot, a gallop and a sprint put the feet down in another order,
   keep them on the ground for another share of the time, and use the back differently. One gear box for every animal, drawing and thing, in both styles.
   It never moves the animal: where it stands is decided by steer() and hopper() in pets.js. */
(function (root) {
  const { TAU, clamp, lerp, smooth, damp } = Ink;
  const GEARS = ['idle', 'walk', 'trot', 'gallop', 'sprint'];
  // Speed in the animal's own units a second. It shifts up later than it shifts down, so a speed near a border never makes it flicker.
  const UP = [0, 14, 110, 330, 690], DOWN = [0, 7, 84, 262, 560], TOP = 1400, DWELL = .16, BLEND = 9;

  /* One row a gear, from walk to sprint; idle is a walk with nothing in it unless a row says otherwise. Left out means 0.
     s: stride, from the slow to the fast end of the gear   duty: share of a stride a foot stands   step, lift: reach and height of a foot   off: when each foot comes down
     bob: rise, twice a stride   pitch: front and back rocking, once a stride   flex: the back gathering and stretching, never more than a tenth of the body, or it turns into a tube   low: how far it sinks   nod, sway: head and hips
     tip: whole body, nose down is plus   air: the same while it flies   beat: wings, tail or bell in radians a second   amp: how far those go   wing: half open wings on a run
     high, reach, rock: for hoppers, height of a hop, how far it stretches, tipping from side to side   wave: bends along a long body
     long: stretched along its way, for bodies without legs */
  const WALK = [0, .75, .5, .25], TROT = [0, .5, .5, 0], ROTARY = [0, .55, .9, .45], FLAT = [0, .54, .94, .48], CROSS = [0, .62, .86, .46], BOUND = [0, .5, 0, .5], CANTER = [0, .7, .7, .45]; // near hind, near fore, far hind, far fore
  const row = (s, duty, step, lift, more) => ({ s, duty, step, lift, ...more });
  const ROWS = {
    cat: [row([44, 52], .68, 28, 5, { off: WALK, bob: .8, low: 1.5, nod: 1.4, sway: 1 }), row([64, 104], .48, 31, 8, { off: TROT, bob: 2.6, nod: .7, sway: .5 }), row([132, 186], .34, 40, 11, { off: ROTARY, bob: 3.4, pitch: 3.6, flex: 2.2, low: 2, nod: 1 }), row([212, 290], .24, 46, 13, { off: FLAT, bob: 4.2, pitch: 5, flex: 2.6, low: 5 })],
    dog: [row([46, 54], .64, 28, 7, { off: WALK, bob: 1.5, nod: 1.8, sway: 1 }), row([66, 106], .46, 32, 12, { off: TROT, bob: 6, nod: 1, sway: .5 }), row([130, 184], .34, 40, 12, { off: ROTARY, bob: 4.4, pitch: 4.8, flex: 2, low: 1, nod: 1.4 }), row([208, 286], .25, 46, 14, { off: FLAT, bob: 5, pitch: 6, flex: 2.6, low: 3.4 })],
    hoof: [row([48, 56], .64, 29, 7, { off: WALK, bob: 1.2, nod: 3.2, sway: .9 }), row([70, 112], .44, 32, 14, { off: TROT, bob: 6, nod: .6, sway: .3 }), row([138, 196], .34, 40, 13, { off: CROSS, bob: 3, pitch: 6.4, flex: 1.2, nod: 3.6 }), row([224, 310], .25, 47, 14, { off: CROSS, bob: 3.6, pitch: 5, flex: 2.4, low: 3, nod: 4 })],
    heavy: [row([46, 52], .74, 28, 5, { off: WALK, bob: .6, nod: 1.2, sway: 1.4 }), row([62, 94], .58, 32, 7, { off: WALK, bob: 1.6, nod: 2, sway: 1 }), row([116, 164], .44, 37, 9, { off: CANTER, bob: 2.4, pitch: 3.6, flex: 1, nod: 2.4, sway: .3 }), row([188, 256], .32, 42, 11, { off: CROSS, bob: 3.4, pitch: 4.6, flex: 2.3, low: 2, nod: 2.6 })],
    small: [row([28, 34], .66, 16, 4, { off: WALK, bob: .5, low: 1, nod: .6, sway: .8 }), row([40, 62], .48, 20, 7, { off: TROT, bob: 1.8, nod: .6, sway: .5 }), row([90, 136], .34, 27, 9, { off: BOUND, bob: 3.6, pitch: 3.6, flex: 1.8, low: .6 }), row([160, 230], .24, 32, 11, { off: BOUND, bob: 4.2, pitch: 4.4, flex: 2.8, low: 2.4 })],
    bird: [row([32, 42], .62, 18, 7, { off: 'pair', bob: .6, nod: 3.5, sway: 1, beat: 20, amp: 1, air: .04 }), row([48, 72], .47, 24, 10, { off: 'pair', bob: 3, nod: 1.8, sway: .6, tip: .07, beat: 18, amp: .95, air: .1 }), row([92, 140], .34, 32, 13, { off: 'pair', bob: 5, nod: .6, sway: .2, tip: .17, wing: .3, beat: 16, amp: .9, air: .17 }), row([160, 230], .26, 38, 15, { off: 'pair', bob: 5.6, tip: .26, wing: .6, low: 2, beat: 26, amp: .55, air: .27 })],
    bug: [row([24, 30], .76, 11, 4, { off: 'wave', bob: .2, air: .03 }), row([40, 62], .6, 13, 5, { off: 'four', bob: .6, air: .1 }), row([80, 112], .5, 17, 7, { off: 'three', bob: 1.4, tip: -.03, air: .2 }), row([130, 190], .36, 21, 8, { off: 'three', bob: 1.8, low: 1.6, tip: -.09, air: .32 })],
    flit: [row([60, 60], .5, 0, 0, { beat: 13, amp: 1, air: .02 }), row([60, 60], .5, 0, 0, { beat: 18, amp: .94, air: .06 }), row([60, 60], .5, 0, 0, { beat: 24, amp: .8, air: .12 }), row([60, 60], .5, 0, 0, { beat: 33, amp: .56, air: .18, long: -.05 })],
    swim: [row([70, 70], .5, 0, 0, { beat: 5, amp: .5, wave: 1 }), row([70, 70], .5, 0, 0, { beat: 9, amp: .74, wave: 1 }), row([70, 70], .5, 0, 0, { beat: 13, amp: .92, wave: .85, long: .05 }), row([70, 70], .5, 0, 0, { beat: 21, amp: .6, wave: .6, air: -.04, long: .15 })],
    jelly: [row([60, 60], .5, 0, 0, { beat: 3.4, amp: 1.2, air: .07 }), row([60, 60], .5, 0, 0, { beat: 4.8, amp: 1.8, air: .15 }), row([60, 60], .5, 0, 0, { beat: 6.8, amp: 2.6, air: .28, long: -.05 }), row([60, 60], .5, 0, 0, { beat: 9, amp: 3, air: .42, long: -.12 })],
    long: [row([40, 46], .5, 0, 0, { amp: .5, wave: 1.15 }), row([56, 84], .5, 0, 0, { amp: 1, wave: 1 }), row([104, 140], .5, 0, 0, { amp: 1.25, wave: .8 }), row([170, 240], .5, 0, 0, { amp: .75, wave: .55, low: 3 })],
    hop: [row([80, 80], .5, 0, 0, { high: .5, reach: .4, pitch: .05, rock: .13 }), row([80, 80], .5, 0, 0, { high: 1, reach: .8, pitch: .1, rock: .05 }), row([80, 80], .5, 0, 0, { high: .85, reach: 1.15, pitch: .2, low: 1 }), row([80, 80], .5, 0, 0, { high: .6, reach: 1.5, pitch: .3, low: 2.4 })],
    float: [row([60, 60], .5, 0, 0, { amp: .85, air: -.05 }), row([60, 60], .5, 0, 0, { amp: .6, air: .03 }), row([60, 60], .5, 0, 0, { amp: .36, air: .12, long: .03 }), row([60, 60], .5, 0, 0, { amp: .16, air: .2, long: .09 })],
    wheel: [row([52, 52], .5, 0, 0, { bob: .3 }), row([52, 52], .5, 0, 0, { bob: .8, tip: -.015 }), row([52, 52], .5, 0, 0, { bob: 1.3, tip: -.04, low: .6 }), row([52, 52], .5, 0, 0, { bob: .7, tip: .035, low: 2.6, long: .07 })],
  };
  const IDLE = { bird: { beat: 22, amp: 1 }, flit: { beat: 11, amp: 1 }, swim: { beat: 3, amp: .35, wave: 1 }, jelly: { beat: 2.6, amp: 1 }, float: { amp: 1 }, wheel: {}, bug: {}, hop: { high: .5, reach: .4, pitch: .05, rock: .13 } };
  const KEYS = ['duty', 'step', 'lift', 'bob', 'pitch', 'flex', 'low', 'nod', 'sway', 'tip', 'air', 'beat', 'amp', 'wing', 'high', 'reach', 'rock', 'wave', 'long'], FAST = [0, 0, .08, .66, 1];
  for (const k in ROWS) { const R = ROWS[k]; R.unshift({ ...R[0], bob: 0, pitch: 0, flex: 0, low: 0, tip: 0, air: 0, ...IDLE[k] }); R.forEach(r => KEYS.forEach(f => { r[f] = r[f] || 0; })); }
  // Strides a second, at most. Past it a leg is only a blur, and the stride grows instead.
  const MOST = { bug: 8, small: 7, long: 4.5 }, FIXED = new Set(['wheel', 'hop', 'flit', 'swim', 'jelly', 'float']);

  const CAT = /^(lion|tiger|leopard|cheetah|panther|puma|jaguar|lynx|kitten|cat)$/, HOOF = /^(horse|donkey|unicorn|zebra|giraffe|deer|moose|cow|goat|camel|llama|sheep|antelope|pony)$/, HEAVY = /^(elephant|hippo|rhino|bear|polar_bear|panda|gorilla|sloth|koala|buffalo|pig|turtle|dinosaur|capybara)$/;
  const OWN = { cat: 'cat', dog: 'dog', mouse: 'small', rabbit: 'hop', frog: 'hop', duck: 'bird', capybara: 'heavy', spider: 'bug' };
  function family(p) {
    if (p.kind === 'yours') { const r = p.rig, g = p.gait, n = r ? r.legs.length : 0; if (r && (r.rolls || r.thing === 'ball')) return 'wheel'; return g === 'hop' || g === 'float' ? g : g === 'slither' ? 'long' : n === 4 ? 'dog' : n > 4 || n === 3 ? 'bug' : 'bird'; }
    const m = p.made; if (!m) return OWN[p.kind] || 'dog'; if (m.move === 'hop') return 'hop'; if (m.build !== 'beast') return { flutter: 'flit', bug: 'bug', crab: 'bug', bird: 'bird', fish: 'swim', jelly: 'jelly' }[m.build] || 'long';
    return CAT.test(m.kind) ? 'cat' : HOOF.test(m.kind) ? 'hoof' : HEAVY.test(m.kind) ? 'heavy' : m.legs === 'long' ? 'hoof' : m.legs === 'short' ? (m.shape === 'chubby' && m.kind !== 'hamster' && m.kind !== 'guinea_pig' ? 'heavy' : 'small') : 'dog';
  }
  // How long its legs are against the cat's: long legs take longer steps and change gear later.
  function legs(p) {
    if (p.kind === 'yours') { const l = p.rig && p.rig.legs; return p.gait === 'walk' && l && l.length && !p.rig.rolls ? clamp(l.reduce((n, a) => n + a.len, 0) / l.length / 24, .5, 1.3) : 1; }
    const m = p.made; return !m ? 1 : m.build === 'beast' ? { short: .74, normal: 1, long: 1.3 }[m.legs] : m.build === 'bird' ? { short: .8, normal: 1, long: 1.5 }[m.legs] : 1;
  }
  // When foot i comes down. Feet are counted from the back: two sides of a beast, or i along a side plus half the count for the other side.
  const order = (off, i) => (off === 'pair' ? (i % 2) * .5 : off === 'wave' ? (i % 3) * .17 + (i > 2 ? .5 : 0) : off === 'four' ? (i % 3) * .33 + (i > 2 ? .5 : 0) : off === 'three' ? ((i % 3 + (i > 2 ? 1 : 0)) % 2) * .5 : off ? off[i % 4] : 0);

  const fresh = () => ({ n: 0, held: 1, v: 0, push: 0, w: [1, 0, 0, 0, 0], off: [], beat: 0, wag: 0, fast: 0, stride: 50, side: 1, fam: '' });
  function set(g, fam, calm) { const R = ROWS[fam]; for (const k of KEYS) { let n = 0; for (let i = 0; i < 5; i++) n += g.w[i] * R[i][k]; g[k === 'beat' ? 'beat1' : k] = n; } g.fast = 0; for (let i = 0; i < 5; i++) g.fast += g.w[i] * FAST[i]; if (calm) { g.bob = g.pitch = g.flex = g.low = g.tip = g.air = g.rock = g.nod = g.fast = g.long = 0; } }
  function start(p) { const g = p.gear = fresh(); g.fam = family(p); g.k = legs(p); for (let i = 0; i < 9; i++) g.off[i] = order(ROWS[g.fam][1].off, i); set(g, g.fam, false); return g; }

  // One moment further: d is how far it came, in page units. Chooses the gear, blends towards it and turns the legs.
  function run(p, d, dt) {
    let g = p.gear || start(p); const fam = family(p); if (fam !== g.fam) { const was = g; g = start(p); g.n = was.n; g.w = was.w; g.v = was.v; g.beat = was.beat; } g.k = legs(p);
    const calm = !!p.w.reduce, R = ROWS[fam], scale = Math.sqrt(g.k), was = g.v; g.v = damp(g.v, p.speed / p.u / scale, fam === 'hop' ? 4 : 18, dt); // a hopper is judged by its journey, not by one hop
    g.push = damp(g.push, clamp((g.v - was) / Math.max(dt, .004) / 2400, -1, 1), 10, dt);
    // Pulling away hard it shifts up a little sooner, braking hard it shifts down a little sooner.
    const up = 1 - .14 * Math.max(0, g.push), down = 1 + .18 * Math.max(0, -g.push); let n = g.n; while (n < 4 && g.v > UP[n + 1] * up) n++; while (n > 0 && g.v < DOWN[n] * down) n--; if (calm) n = Math.min(n, 2);
    g.held += dt; if (n !== g.n && (g.held > DWELL || Math.abs(n - g.n) > 1)) { g.n = n; g.held = 0; }
    const b = 1 - Math.exp(-BLEND * dt); for (let i = 0; i < 5; i++) g.w[i] += ((i === g.n ? 1 : 0) - g.w[i]) * b; set(g, fam, calm);
    for (let i = 0; i < 9; i++) { const by = order(R[g.n].off, i) - g.off[i]; g.off[i] += (by - Math.round(by)) * b; } // the short way round, so no foot jumps
    let s = 0; for (let i = 0; i < 5; i++) { const r = R[i]; s += g.w[i] * lerp(r.s[0], r.s[1], i ? clamp((g.v - UP[i]) / ((UP[i + 1] || TOP) - UP[i])) : 0); } g.stride = s * (FIXED.has(fam) ? 1 : g.k);
    const on = d / p.S / p.u / (FIXED.has(fam) ? p.k.stride || 60 : g.stride); p.phase += FIXED.has(fam) ? on : Math.min(on, (MOST[fam] || 5.6) * dt);
    g.beat += dt * g.beat1; g.wag += dt * p.go;
    if (fam === 'bird') g.amp *= lerp(1, .3 + .7 * smooth(.5 + .5 * Math.sin(g.beat * .15)), g.w[3] * .9); // on a long flight it beats a few times, then glides
    return g;
  }
  const of = p => p.gear || start(p);

  /* The body of a walking animal right now, in its own units. up: height, rock: front end up and back end down, reach: front forward and back backward,
     nod: head, sway: hips. Highest just before the hind feet land, stretched when they have pushed off, gathered when the front feet have. */
  function pose(p) {
    const g = of(p), a = p.phase * TAU, go = p.go, on = 1 - clamp(p.lift || 0);
    return { up: (g.bob * (.5 + .5 * Math.cos(2 * (a - .94 * TAU))) - g.low) * go * on, rock: g.pitch * Math.cos(a - .17 * TAU) * go * on + Math.max(0, g.push) * 2.4 * go * (p.w.reduce ? 0 : 1), reach: g.flex * Math.cos(a - .42 * TAU) * go * on, nod: g.nod * Math.sin(2 * a + .8) * go, sway: g.sway * Math.sin(a) * go, fast: g.fast * go };
  }
  // Foot i of a walking animal: how far ahead and how high. Braking it puts the feet out in front, setting off it pushes from behind.
  function foot(p, i, hind = false, k = 1) { const g = of(p), f = Ink.foot(p.phase + g.off[i], g.duty, g.step * g.k * k, g.lift * lerp(1, g.k, .6) * k, p.go); if (!p.w.reduce) f[0] += (g.push < 0 ? -g.push * (hind ? 9 : 7) : -g.push * (hind ? 5 : 1)) * p.go * g.k * k; return f; }
  // The same for a drawing, whose legs are counted from left to right.
  function drawn(p, r) { const n = r.legs.length; return r.legs.map((l, i) => { const j = r.native > 0 ? i : n - 1 - i, f = foot(p, n === 4 ? [0, 2, 1, 3][j] : j, j < n / 2); return [clamp(f[0] / Math.max(8, l.len), -.8, .8), f[1] * clamp(l.len / 24, .4, 1)]; }); }
  // How far the whole body is tipped, for everything that is not carried by walking legs. Nose down is plus.
  function tip(p) {
    const g = of(p), f = g.fam; if (p.w.reduce || p.kind === 'frog') return 0;
    if (f === 'hop') return p.up ? ((p.u01 || 0) - .5) * 2 * g.pitch * clamp(p.up * 2) : 0;
    if (f === 'wheel') return (g.tip - g.push * .05) * p.go; const air = f === 'float' ? p.hv || 0 : f === 'jelly' || f === 'swim' || f === 'flit' || f === 'bird' || f === 'bug' ? clamp(p.lift || 0) : 0; return g.air * p.go * air;
  }
  // A thing that hops slowly goes from one edge to the other.
  const rock = p => (p.up && !p.w.reduce ? of(p).rock * of(p).side * p.up : 0);
  root.Gait = { GEARS, UP, DOWN, run, of, pose, foot, drawn, tip, rock, family, name: p => GEARS[of(p).n] };
})(globalThis);
