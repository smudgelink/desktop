/* Habits and reactions, one set for every animal: the eight ready ones, the ones built from parts and anyone's own drawing.
   A habit is a short performance (idle), a way to take a fast scroll, and a way to dance.
   A reaction answers something the computer or the page is doing: music, volume, a busy processor, the battery, quiet time.
   Everything here moves the whole body or adds something beside it, so no species needs its own version. */
(function (root) {
  const { TAU, clamp, lerp, smooth, hash, damp, INK, PAPER } = Ink, { kit } = Pets, { shape, line, dot } = kit;
  const T = () => gsap.timeline({ defaults: { overwrite: 'auto' } });
  const later = (n, a, b) => +(a + hash(n * 3.3 + 1.7) * (b - a)).toFixed(2); let turn = 0; const some = (a, b) => later(++turn, a, b); // no two performances have the same length

  // The side edge of the screen it stands beside, and how far away that is in its own units. Null when it stands in the open.
  function edge(p) { const s = p.S * p.u, W = p.w.W; if (!(W > 0) || p.x < 0 || p.x > W) return null; const right = W - p.x < p.x, d = (right ? W - p.x : p.x) / s; return d < 190 ? [right ? 1 : -1, d] : null; }

  const BEAKED = p => p.kind === 'duck' || p.made && ['beak', 'bill', 'hook', 'trunk', 'long'].includes(p.made.nose);

  /* ---------- habits ---------- */
  const HABITS = {
    stare: (p, q) => T().to(q, { sit: 1, duration: .4 }).to(q, { stare: 1, duration: .15 }).to(q, { near: .42, duration: some(2, 3), ease: 'power1.in' }).to(q, { near: .42, duration: some(.7, 1.6) }).to(q, { near: 0, stare: 0, duration: .22, ease: 'back.out(2)' }),
    blep: (p, q) => T().to(q, { sit: 1, duration: .5, ease: 'power2.inOut' }).to(q, { blep: 1, duration: .16, ease: 'back.out(3)' }, '+=.4').to(q, { tilt: .14, duration: some(.9, 1.6), ease: 'sine.inOut' }).to(q, { tilt: .14, duration: some(1, 2) }).to(q, { blep: 0, tilt: 0, duration: .14 }),
    swat: (p, q) => T().to(q, { sit: .8, side: 1, duration: .4 }).to(q, { side: 0, stare: 1, duration: .3 }, '+=' + some(.5, 1)).to(q, { paw: 1, act: 1, lean: .7, duration: .12, repeat: 3, yoyo: true }).add(() => { if (p.w.swat) p.w.swat(p); }).to(q, { stare: 0, side: -1, duration: .4 }, '+=.2').to(q, { side: 0, duration: .3 }, '+=.8'),
    zoom: (p, q) => { const r = some(70, 105), up = p.kind === 'rabbit' || p.kind === 'frog' || p.gait === 'hop'; const t = T().to(q, { crouch: .8, duration: .16 }).to(q, { crouch: 0, ox: r, duration: .3, ease: 'power2.in' }).to(q, { ox: -r, duration: .42, ease: 'power1.inOut' }).to(q, { ox: r * .8, duration: .4, ease: 'power1.inOut' }).to(q, { ox: 0, duration: .34, ease: 'power2.out' }).add(() => p.kick(6)); if (up) t.to(q, { z: 20, duration: .12, repeat: 9, yoyo: true, ease: 'sine.out' }, .16); return t; },
    sploot: (p, q) => T().to(q, { loaf: 1, duration: .5, ease: 'power2.inOut' }).to(q, { flat: .8, duration: .5, ease: 'back.out(1.8)' }, '<.2').to(q, { tilt: .16, duration: .8, ease: 'sine.inOut' }).to(q, { flat: .8, duration: some(1.6, 3) }).to(q, { flat: 0, tilt: 0, duration: .4 }),
    flop: (p, q) => T().to(q, { tilt: -.2, duration: .5, ease: 'sine.inOut' }).to(q, { lean: .5, roll: -.16, duration: .3 }).to(q, { roll: 1.5, duration: .24, ease: 'power2.in' }).add(() => p.kick(8)).to(q, { act: .5, duration: .4 }).to(q, { roll: 1.5, duration: some(1.2, 2.4) }).to(q, { roll: 0, act: 0, lean: 0, duration: .5, ease: 'back.out(1.4)' }),
    faint: (p, q) => T().to(q, { stare: 1, flat: -.12, duration: .12 }).to(q, { stare: 1, duration: .5 }).to(q, { roll: 1.57, z: 0, duration: .17, ease: 'power3.in' }).add(() => p.kick(5)).to(q, { roll: 1.57, duration: some(1.6, 2.6) }).to(q, { stare: 0, side: 1, duration: .2 }).to(q, { roll: 0, flat: 0, side: 0, duration: .6, ease: 'back.out(1.6)' }, '+=.5'),
    roll: (p, q) => T().to(q, { crouch: .8, duration: .2 }).to(q, { roll: TAU, ox: 64, duration: .75, ease: 'power1.inOut' }).set(q, { roll: 0 }).add(() => p.kick(5)).to(q, { sit: 1, tilt: .2, duration: .3 }).to(q, { sit: 0, tilt: 0, crouch: .8, duration: .25 }, '+=' + some(.4, 1)).to(q, { roll: -TAU, ox: 0, duration: .75, ease: 'power1.inOut' }).set(q, { roll: 0 }).to(q, { crouch: 0, duration: .2 }),
    back: (p, q) => T().to(q, { crouch: .6, duration: .2 }).to(q, { roll: Math.PI, z: 5, duration: .34, ease: 'power2.inOut' }).to(q, { lean: 1, act: 1, roll: Math.PI + .2, duration: .15, repeat: 11, yoyo: true, ease: 'sine.inOut' }).to(q, { lean: 0, act: 0, duration: .15 }).to(q, { roll: Math.PI, duration: some(.3, .9) }).to(q, { roll: TAU, z: 0, crouch: 0, duration: .4, ease: 'back.out(1.3)' }).set(q, { roll: 0 }),
    side: (p, q) => T().to(q, { sit: 1, duration: .4 }).to(q, { side: 1, duration: .5, ease: 'power1.inOut' }).to(q, { side: 1, duration: some(1.2, 2.2) }).to(q, { side: -1, duration: .7, ease: 'power1.inOut' }).to(q, { side: -1, duration: some(.6, 1.4) }).to(q, { side: 0, duration: .2 }),
    bow: (p, q) => T().to(q, { rot: .17, crouch: .7, duration: .22, ease: 'back.out(2)' }).to(q, { lean: 1, act: 1, duration: .11, repeat: 9, yoyo: true }).to(q, { rot: 0, crouch: 0, z: 24, duration: .14, ease: 'power2.out' }).to(q, { z: 0, lean: 0, act: 0, duration: .15, ease: 'power2.in' }).add(() => p.kick(6)),
    binky: (p, q) => T().to(q, { crouch: .9, duration: .12 }).to(q, { crouch: 0, z: 52, rot: -.55, tilt: .5, duration: .2, ease: 'power2.out' }).to(q, { rot: .5, tilt: -.4, duration: .14 }).to(q, { z: 0, rot: 0, tilt: 0, duration: .17, ease: 'power2.in' }).add(() => p.kick(8)).to(q, { z: 34, rot: .5, duration: .17, ease: 'power2.out' }, '+=' + some(.15, .5)).to(q, { z: 0, rot: 0, duration: .16, ease: 'power2.in' }).add(() => p.kick(6)),
    scope: (p, q) => T().to(q, { sit: 1, flat: -.3, duration: .22, ease: 'back.out(2.4)' }).to(q, { side: 1, tilt: .12, duration: .1 }, '+=.5').to(q, { side: -1, tilt: -.12, duration: .1 }, '+=' + some(.4, 1)).to(q, { side: 0, tilt: 0, duration: .1 }, '+=' + some(.4, 1)).to(q, { flat: 0, duration: .18 }, '+=.3'),
    dabble: (p, q) => T().to(q, { rot: 1.25, z: 8, duration: .34, ease: 'back.out(1.5)' }).to(q, { lean: 1, act: 1, duration: .1, repeat: 15, yoyo: true }).to(q, { rot: 1.25, duration: some(.2, .8) }).to(q, { rot: 0, z: 0, lean: 0, act: 0, duration: .3 }).to(q, { tilt: .3, duration: .07, repeat: 7, yoyo: true }),
    sit: (p, q) => T().to(q, { sit: 1, loaf: .4, duration: .5 }).to(q, { stare: 1, duration: .2 }).to(q, { act: .8, duration: .7, repeat: 3, yoyo: true, ease: 'sine.inOut' }).to(q, { stare: 0, loaf: 0, duration: .4 }),
    stack: (p, q) => T().to(q, { sit: 1, duration: .5 }).to(q, { stack: 1, duration: .35, ease: 'bounce.out' }).to(q, { stack: 2, duration: .35, ease: 'bounce.out' }, '+=.5').to(q, { stack: 3, duration: .35, ease: 'bounce.out' }, '+=.5').to(q, { tilt: .07, duration: .9, repeat: 1, yoyo: true, ease: 'sine.inOut' }).to(q, { stack: 3, duration: some(1, 2) }).to(q, { tilt: .4, duration: .12 }).to(q, { stack: 0, duration: .25 }, '<').to(q, { tilt: 0, duration: .3 }),
    wave: (p, q) => T().to(q, { sit: .7, stare: .6, duration: .3 }).to(q, { paw: 1, act: 1, tilt: .1, duration: .2, repeat: 7, yoyo: true, ease: 'sine.inOut' }).to(q, { paw: 0, act: 0, tilt: 0, stare: 0, duration: .25 }),
    lamp: (p, q) => T().to(q, { lamp: 1, duration: .3 }).to(q, { stare: 1, z: 26, flap: 1, duration: .5 }).to(q, { ox: 30, duration: .45, ease: 'sine.inOut' }).to(q, { ox: -30, z: 40, duration: .7, ease: 'sine.inOut' }).to(q, { ox: 24, z: 24, duration: .6, ease: 'sine.inOut' }).to(q, { ox: 0, z: 50, duration: .3, ease: 'power2.in' }).add(() => p.kick(-6)).to(q, { rot: .4, duration: .08, yoyo: true, repeat: 3 }).to(q, { lamp: 0, stare: 0, flap: 0, z: 0, rot: 0, duration: .5 }, '+=.4'),
    waggle: (p, q) => T().to(q, { ox: 34, rot: .3, duration: .5, ease: 'sine.inOut' }).to(q, { lean: 1, tilt: .24, duration: .07, repeat: 13, yoyo: true }).to(q, { ox: -34, z: 16, rot: -.3, duration: .7, ease: 'sine.inOut' }).to(q, { lean: 0, tilt: .24, duration: .07, repeat: 13, yoyo: true }).to(q, { ox: 0, z: 0, rot: 0, tilt: 0, duration: .5, ease: 'sine.inOut' }),
    hang: (p, q) => T().to(q, { bar: 1, z: 34, duration: .4 }).to(q, { roll: Math.PI, duration: .4, ease: 'back.out(1.6)' }).to(q, { roll: Math.PI + .16, duration: .8, repeat: 3, yoyo: true, ease: 'sine.inOut' }).to(q, { stare: 1, duration: .1 }).to(q, { stare: 0, duration: .1 }, '+=.8').to(q, { roll: TAU, z: 0, bar: 0, duration: .45, ease: 'power2.inOut' }).set(q, { roll: 0 }).add(() => p.kick(5)),
    owl: (p, q) => T().to(q, { sit: 1, stare: 1, duration: .3 }).to(q, { tilt: 1.2, duration: .5, ease: 'power2.inOut' }).to(q, { tilt: 3.1, duration: .6, ease: 'power2.inOut' }, '+=.5').to(q, { tilt: 3.1, duration: some(1, 2) }).to(q, { tilt: 0, stare: 0, duration: .3, ease: 'power3.in' }),
    slide: (p, q) => T().to(q, { crouch: .5, ox: -30, duration: .3 }).to(q, { crouch: 0, rot: 1.05, flat: .15, z: 4, duration: .16 }).to(q, { ox: 88, duration: .8, ease: 'power2.out' }).to(q, { rot: 0, flat: 0, z: 0, duration: .3, ease: 'back.out(2)' }, '+=' + some(.2, .7)).to(q, { ox: 0, duration: .9, ease: 'sine.inOut' }),
    party: (p, q) => T().to(q, { flat: -.1, tilt: .42, ox: 9, duration: .17, ease: 'sine.inOut' }).to(q, { flat: .22, tilt: 0, ox: 0, duration: .17, ease: 'sine.inOut' }).to(q, { flat: -.1, tilt: -.42, ox: -9, duration: .17, ease: 'sine.inOut' }).to(q, { flat: .22, tilt: 0, ox: 0, duration: .17, ease: 'sine.inOut' }).repeat(4).to(q, { flat: 0, duration: .15 }),
    dive: (p, q) => T().to(q, { crouch: .7, stare: 1, tilt: .2, duration: .5 }).to(q, { crouch: .7, lean: .6, duration: .1, repeat: 5, yoyo: true }).to(q, { crouch: 0, tilt: 0, z: 58, rot: -.3, duration: .26, ease: 'power2.out' }).to(q, { rot: 1.4, z: 6, duration: .2, ease: 'power2.in' }).add(() => p.kick(9)).to(q, { act: 1, lean: 1, duration: .1, repeat: 7, yoyo: true }).to(q, { rot: 0, z: 0, stare: 0, act: 0, lean: 0, duration: .35 }, '+=.3').to(q, { tilt: .34, duration: .06, repeat: 9, yoyo: true }),
    pushup: (p, q) => T().to(q, { stare: .6, crouch: -.4, duration: .24, ease: 'power2.out' }).to(q, { crouch: 1.1, duration: .24, repeat: 7, yoyo: true, ease: 'power1.inOut' }).to(q, { side: 1, crouch: 0, duration: .3 }).to(q, { side: 0, stare: 0, duration: .3 }, '+=.8'),
    rock: (p, q) => T().to(q, { ox: 7, rot: .07, duration: .36, repeat: 1, yoyo: true, ease: 'sine.inOut' }).to(q, { ox: -7, rot: -.07, duration: .36, repeat: 1, yoyo: true, ease: 'sine.inOut' }).repeat(3),
    twist: (p, q) => T().to(q, { flat: .2, stare: .7, duration: .5 }).to(q, { roll: TAU * 2, ox: 44, duration: 1.05, ease: 'power1.inOut' }).set(q, { roll: 0 }).add(() => p.kick(6)).to(q, { act: 1, duration: .3 }).to(q, { act: 0, flat: 0, stare: 0, ox: 0, duration: .8, ease: 'sine.inOut' }),
    roar: (p, q) => T().to(q, { crouch: .8, duration: .3 }).to(q, { crouch: -.3, flat: -.22, act: 1.3, tilt: -.28, near: .16, duration: .2, ease: 'back.out(2)' }).to(q, { lean: 1, duration: .05, repeat: 17, yoyo: true }).to(q, { crouch: 0, flat: 0, act: 0, tilt: 0, near: 0, lean: 0, duration: .3 }).to(q, { side: 1, duration: .2 }, '+=.3').to(q, { side: 0, duration: .2 }, '+=.7'),
    breach: (p, q) => T().to(q, { crouch: 1, flat: .15, duration: .4 }).to(q, { crouch: 0, flat: 0, z: 84, rot: -.9, act: 1, duration: .42, ease: 'power2.out' }).to(q, { rot: .9, duration: .5, ease: 'sine.inOut' }, '-=.12').to(q, { z: 0, duration: .34, ease: 'power2.in' }, '-=.36').add(() => p.kick(10)).to(q, { rot: 0, act: 0, duration: .4 }),
    rave: (p, q) => T().to(q, { ox: 30, act: 1, paw: 1, z: 6, duration: .2, ease: 'power1.inOut' }).to(q, { act: 0, paw: 0, z: 0, duration: .16 }).to(q, { ox: -30, act: 1, paw: 1, z: 6, duration: .3, ease: 'power1.inOut' }).to(q, { act: 0, paw: 0, z: 0, duration: .16 }).repeat(3).to(q, { ox: 0, duration: .25 }),
    ball: (p, q) => T().to(q, { crouch: 1.2, loaf: 1, stare: 1, duration: .2 }).to(q, { stare: 0, roll: TAU, ox: 60, duration: .8, ease: 'power1.inOut' }).to(q, { roll: TAU, duration: some(.4, 1) }).to(q, { roll: 0, ox: 0, duration: .8, ease: 'power1.inOut' }).to(q, { loaf: 0, crouch: 0, side: 1, duration: .5 }).to(q, { side: 0, duration: .2 }, '+=.4'),
    hide: (p, q) => T().to(q, { crouch: 1.5, loaf: 1, flat: .35, duration: .12 }).to(q, { flat: .35, duration: some(.9, 1.8) }).to(q, { crouch: .8, flat: .1, side: 1, duration: .5 }).to(q, { side: -1, duration: .3 }, '+=.4').to(q, { crouch: 0, loaf: 0, flat: 0, side: 0, duration: .5 }, '+=.4'),
    drama: (p, q) => T().to(q, { spin: Math.PI, duration: .5, ease: 'power1.inOut' }).to(q, { spin: Math.PI, duration: some(.8, 1.4) }).to(q, { spin: TAU, stare: 1, duration: .16, ease: 'power3.out' }).to(q, { near: .5, duration: .12, ease: 'power3.in' }, '<.1').add(() => p.kick(4)).to(q, { near: .5, duration: some(1, 1.6) }).set(q, { spin: 0 }).to(q, { near: 0, stare: 0, duration: .3 }),
    box: (p, q) => T().to(q, { sit: .5, flat: -.12, stare: .7, duration: .25 }).to(q, { paw: 1, lean: .8, ox: 7, duration: .09, repeat: 5, yoyo: true }).to(q, { ox: -16, duration: .22 }).to(q, { paw: 1, ox: 12, act: 1, duration: .1, repeat: 1, yoyo: true }).add(() => p.kick(5)).to(q, { sit: 0, flat: 0, paw: 0, ox: 0, stare: 0, lean: 0, act: 0, duration: .35 }),
    // In three waves: a small false start, the whole thing with a tremble at the top, and a smack of the lips.
    yawn: (p, q) => T().to(q, { sit: 1, duration: .4 }).to(q, { gape: .3, lid: .4, duration: .22 }).to(q, { gape: .12, duration: .16 }).to(q, { tilt: -.34, flat: -.16, act: BEAKED(p) ? 1 : 0, lid: 1, gape: 1, duration: .8, ease: 'sine.inOut' }).to(q, { tilt: -.29, duration: .07, repeat: 7, yoyo: true }).to(q, { gape: 1, duration: some(.1, .5) }).to(q, { tilt: .1, flat: 0, act: 0, lid: .3, gape: 0, duration: .34, ease: 'power2.in' }).to(q, { gape: .22, duration: .09, repeat: 3, yoyo: true }).to(q, { lid: 0, gape: 0, tilt: 0, duration: .3 }).to(q, { sit: 0, loaf: 1, duration: .6 }).to(q, { loaf: 1, duration: 1.2 }),
    // The hind foot goes behind the ear in two goes, with a stop in between to think about it.
    scratch: (p, q) => T().to(q, { sit: 1, duration: .4, ease: 'power2.out' }).to(q, { itch: 1, tilt: .3, lid: .7, duration: .2 }).to(q, { lean: .8, duration: .06, repeat: 15, yoyo: true }).to(q, { lean: 0, lid: 0, stare: .8, duration: .1 }).to(q, { stare: .8, duration: some(.4, .9) }).to(q, { stare: 0, lid: .8, tilt: .38, duration: .12 }).to(q, { lean: 1, duration: .05, repeat: 11, yoyo: true }).to(q, { itch: 0, lean: 0, lid: 0, tilt: -.06, duration: .24 }).to(q, { tilt: 0, duration: .2 }).add(() => p.kick(4)).to(q, { sit: 1, duration: .8 }),
    // Front low and long, then the back half, one hind leg at a time.
    stretch: (p, q) => T().to(q, { rot: .2, crouch: .75, flat: .12, gape: .25, lid: .7, duration: .55, ease: 'sine.inOut' }).to(q, { lean: .5, rot: .24, lid: 1, duration: .5, ease: 'sine.inOut' }).to(q, { rot: -.16, crouch: -.25, flat: -.1, gape: 0, lid: .6, ox: p.dir * 9, duration: .6, ease: 'sine.inOut' }).to(q, { lean: 0, rot: -.18, duration: some(.3, .6) }).to(q, { rot: 0, crouch: 0, flat: 0, lid: 0, ox: 0, duration: .35, ease: 'power2.out' }).add(() => p.kick(4)),
    // Something small is over there. Low, lower, three careful steps, a wiggle, and it has caught nothing at all.
    stalk: (p, q) => { const d = p.dir, t = T().to(q, { crouch: 1, stare: 1, flat: .1, duration: .35, ease: 'power2.out' }); for (let i = 1; i <= 3; i++) t.to(q, { ox: d * i * 9, rot: i % 2 ? .05 : -.02, duration: .3, ease: 'sine.inOut' }, '+=' + some(.12, .4)); return t.to(q, { lean: 1, rot: 0, duration: .08, repeat: 9, yoyo: true }, '+=.2').to(q, { crouch: -.3, flat: -.15, z: 40, ox: d * 52, rot: -.3, lean: 0, duration: .2, ease: 'power2.out' }).to(q, { z: 0, rot: .25, crouch: .9, flat: .2, ox: d * 74, paw: 1, duration: .16, ease: 'power2.in' }).add(() => p.kick(8)).to(q, { rot: 0, flat: 0, duration: .2 }).to(q, { paw: 0, tilt: .3, duration: .25 }, '+=.35').to(q, { tilt: -.2, duration: .25 }, '+=.3').to(q, { stare: 0, crouch: 0, tilt: 0, ox: 0, duration: .55, ease: 'sine.inOut' }); },
    // It comes, it does not come, and then it comes.
    sneeze: (p, q) => T().to(q, { sit: .6, tilt: -.12, lid: .5, gape: .2, duration: .3 }).to(q, { tilt: -.2, lid: .8, gape: .35, duration: .3 }).to(q, { tilt: 0, lid: 0, gape: 0, stare: .7, duration: .15 }, '+=.15').to(q, { stare: .7, duration: some(.4, .9) }).to(q, { stare: 0, tilt: -.34, lid: 1, gape: .6, flat: -.14, duration: .32, ease: 'sine.in' }).to(q, { tilt: .4, gape: 0, flat: .22, crouch: .6, ox: -p.dir * 10, z: 6, duration: .07, ease: 'power4.in' }).add(() => p.kick(9)).to(q, { z: 0, flat: 0, crouch: 0, tilt: 0, duration: .25, ease: 'back.out(2)' }).to(q, { lid: 0, stare: 1, duration: .1 }).to(q, { stare: 0, ox: 0, sit: 0, duration: .4 }, '+=.5'),
    // Not tired. Not tired. Not. It happens just before it really goes to sleep.
    nod: (p, q) => { const t = T().to(q, { sit: 1, lid: .45, duration: .6, ease: 'sine.inOut' }); [.16, .26, .4].forEach((a, i) => { t.to(q, { tilt: a, lid: .8 + i * .1, crouch: i * .14, duration: .9 + i * .25, ease: 'sine.in' }); if (i < 2) t.to(q, { tilt: -.06, lid: 0, stare: .8, crouch: 0, duration: .12, ease: 'power3.out' }).add(() => p.kick(3)).to(q, { stare: 0, lid: .5, duration: .5 }, '+=.3'); }); return t.to(q, { tilt: 0, crouch: 0, lid: .6, duration: .5, ease: 'sine.inOut' }).to(q, { lid: 0, sit: 0, duration: .25 }); },
    // Turns its back, lets you know that it knows you are there, and gives in.
    sulk: (p, q) => T().to(q, { sit: 1, spin: Math.PI, duration: .34, ease: 'power2.inOut' }).add(() => p.kick(5)).to(q, { flat: .1, lid: .4, tilt: .1, duration: .3 }).to(q, { lid: .4, duration: some(.8, 1.5) }).to(q, { side: -1, lid: .2, duration: .16 }).to(q, { side: -1, duration: some(.4, .8) }).to(q, { side: 0, lid: .5, duration: .12 }).to(q, { lean: 1, duration: .07, repeat: 5, yoyo: true }).to(q, { flat: -.1, duration: .5, ease: 'sine.inOut' }).to(q, { flat: .14, duration: .24, ease: 'power2.in' }).to(q, { spin: TAU, tilt: 0, lid: 0, flat: 0, duration: .5, ease: 'power1.inOut' }, '+=' + some(.3, .8)).set(q, { spin: 0 }).to(q, { sit: 0, duration: .4 }),
    // All four feet off the ground, twice its size, and then nothing happened.
    startle: (p, q) => T().to(q, { stare: 1, flat: -.3, z: 46, act: 1, duration: .13, ease: 'power3.out' }).to(q, { z: 0, flat: .1, duration: .17, ease: 'power2.in' }).add(() => p.kick(8)).to(q, { flat: -.2, crouch: -.3, act: 0, duration: .1 }).to(q, { lean: 1, duration: .05, repeat: 7, yoyo: true }).to(q, { stare: 1, duration: some(.3, .7) }).to(q, { stare: 0, flat: 0, crouch: 0, lean: 0, duration: .5, ease: 'sine.inOut' }),
    // One foot behind the other, nose first. Then it looks round: did anyone see that? It was on purpose, of course, and it washes.
    trip: (p, q) => { const d = p.dir; return T().to(q, { rot: .3, crouch: .2, ox: d * 9, duration: .09, ease: 'power2.in' }).to(q, { rot: .5, z: 9, ox: d * 22, act: 1, duration: .11 }).to(q, { rot: .92, z: 13, ox: d * 36, flat: .08, duration: .11, ease: 'power2.in' }).add(() => p.kick(10)).to(q, { lid: 1, duration: .06 }).to(q, { rot: .92, duration: some(.35, .7) }).to(q, { rot: 0, z: 0, act: 0, flat: 0, crouch: 0, lid: 0, sit: 1, duration: .34, ease: 'back.out(1.6)' }).to(q, { side: -1, duration: .1 }, '+=.1').to(q, { side: 1, duration: .12 }, '+=' + some(.3, .6)).to(q, { side: 0, duration: .1 }, '+=.3').to(q, { paw: 1, tilt: .28, duration: .22 }).to(q, { tilt: .12, duration: .18, repeat: 3, yoyo: true }).to(q, { paw: 0, tilt: 0, sit: 0, ox: 0, duration: .4, ease: 'sine.inOut' }); },
    // The ground is ink and the ink was wet: the feet go on, the rest sits down.
    slip: (p, q) => { const d = p.dir; return T().to(q, { rot: -.42, ox: d * 26, act: 1, stare: 1, duration: .15, ease: 'power2.out' }).to(q, { rot: -.3, sit: 1, ox: d * 58, duration: .34, ease: 'power2.out' }).add(() => p.kick(7)).to(q, { act: 0, duration: some(.3, .7) }).to(q, { rot: 0, stare: 0, duration: .22, ease: 'back.out(2)' }).to(q, { tilt: .3, duration: .06, repeat: 7, yoyo: true }).to(q, { tilt: 0, sit: 0, ox: 0, duration: .6, ease: 'sine.inOut' }); },
    // Out past the edge of the screen, and then one eye comes back. Away from an edge it makes do with hiding behind itself.
    peek: (p, q) => { const e = edge(p); if (!e) return HABITS.hide(p, q); const [s, D] = e, look = k => () => { p.facing = k; }; return T().to(q, { ox: s * (D + p.k.wide + 46), duration: clamp(D / 260, .35, .9), ease: 'power1.in' }).add(look(-s)).to(q, { stare: .6, duration: some(.5, 1.1) }).to(q, { ox: s * (D + p.k.wide * .5), tilt: -.16, duration: .5, ease: 'power2.out' }).to(q, { stare: 1, duration: some(.8, 1.5) }).to(q, { ox: s * (D + p.k.wide + 46), duration: .16, ease: 'power3.in' }).to(q, { tilt: .22, duration: some(.4, 1) }).to(q, { ox: s * (D + p.k.wide * .2), duration: .6, ease: 'power2.out' }).to(q, { stare: 1, tilt: .1, duration: some(.5, 1) }).to(q, { ox: 0, tilt: 0, stare: 0, duration: clamp(D / 200, .4, 1), ease: 'power1.inOut' }).add(look(0)).add(() => p.kick(5)); },
    scurry: (p, q) => T().to(q, { ox: 58, duration: .2, ease: 'power1.in' }).to(q, { stare: 1, duration: .05 }).to(q, { ox: 20, duration: .16 }, '+=' + some(.4, .9)).to(q, { ox: -62, duration: .3 }, '+=.22').to(q, { act: 1, tilt: .1, duration: .09, repeat: 7, yoyo: true }, '+=.2').to(q, { ox: 0, stare: 0, act: 0, tilt: 0, duration: .24 }, '+=' + some(.3, .8)),
    pop: (p, q) => T().to(q, { z: 26, rot: .3, duration: .1, ease: 'power2.out' }).to(q, { z: 0, rot: 0, duration: .1, ease: 'power2.in' }).to(q, { z: 42, rot: -.44, duration: .13, ease: 'power2.out' }, '+=' + some(.05, .3)).to(q, { z: 0, rot: 0, duration: .12, ease: 'power2.in' }).add(() => p.kick(6)).to(q, { z: 20, spin: Math.PI, duration: .1 }, '+=.1').to(q, { z: 0, spin: TAU, duration: .1 }).set(q, { spin: 0 }).to(q, { sit: 1, duration: .2 }),
    pulse: (p, q) => T().to(q, { flat: .4, duration: .5, ease: 'sine.inOut' }).to(q, { flat: -.24, z: 28, duration: .34, ease: 'power2.out' }).to(q, { flat: .1, z: 14, duration: 1, ease: 'sine.inOut' }).to(q, { flat: -.2, z: 36, duration: .34, ease: 'power2.out' }).to(q, { flat: 0, z: 0, duration: 1.4, ease: 'sine.inOut' }),
    inch: (p, q) => T().to(q, { flat: -.34, duration: .5, ease: 'sine.inOut' }).to(q, { flat: .2, ox: 22, duration: .4, ease: 'power2.out' }).to(q, { flat: -.34, duration: .5, ease: 'sine.inOut' }).to(q, { flat: .2, ox: 44, duration: .4, ease: 'power2.out' }).to(q, { flat: 0, side: 1, duration: .3 }).to(q, { ox: 0, side: 0, duration: 1.4, ease: 'sine.inOut' }, '+=.5'),
    charm: (p, q) => T().to(q, { flat: -.36, stare: 1, duration: .8, ease: 'power2.out' }).to(q, { tilt: .26, rot: .06, duration: .6, ease: 'sine.inOut' }).to(q, { tilt: -.26, rot: -.06, duration: .8, repeat: 3, yoyo: true, ease: 'sine.inOut' }).to(q, { flat: 0, stare: 0, tilt: 0, rot: 0, duration: .5 }).to(q, { blep: 1, duration: .1, repeat: 3, yoyo: true }),
    beat: (p, q) => T().to(q, { sit: .4, flat: -.16, act: 1, stare: .6, duration: .3 }).to(q, { paw: 1, lean: 1, duration: .1, repeat: 13, yoyo: true }).to(q, { paw: 0, lean: 0, tilt: -.2, duration: .3 }).to(q, { sit: 0, flat: 0, act: 0, tilt: 0, stare: 0, duration: .4 }, '+=.5'),
    pose: (p, q) => T().to(q, { sit: 0, rot: -.3, flat: -.08, z: 3, duration: .5, ease: 'back.out(1.7)' }).to(q, { side: 1, duration: .2 }).to(q, { rot: -.34, duration: some(1.2, 2.2), ease: 'sine.inOut' }).to(q, { act: 1, duration: .14, repeat: 5, yoyo: true }).to(q, { rot: 0, side: 0, flat: 0, z: 0, duration: .3 }),
  };

  /* Who does what. Line: habits | how it takes a fast scroll | how it dances.
     Scroll: cling holds on, tumble rolls over and over, surf slides on its belly, gust is blown about, tuck pulls everything in, still does not care. */
  const WHO = {
    cat: 'stare blep swat stalk sploot zoom|cling|sway', dog: 'side bow sploot zoom roll|tumble|bounce', mouse: 'pop scope scurry blep|tumble|bob', rabbit: 'binky faint scope sploot|tumble|hop', duck: 'dabble rock stare party|surf|flap', frog: 'sit roar flop stare|tumble|puff', capybara: 'stack side sploot stare|still|nod', spider: 'wave hide scurry beat|cling|step',
    // by body, for every animal without a line of its own
    flutter: 'lamp waggle rock|gust|flap', bug: 'scurry back wave hide|tumble|step', bird: 'rock side drama dabble|gust|bob', beast: 'side roll blep flop zoom|tumble|bounce', fish: 'flop breach pulse|surf|sway', long: 'charm inch roll|tumble|sway', jelly: 'pulse wave hide|gust|puff', snail: 'hide inch stare|tuck|nod', crab: 'rave wave hide|tuck|step',
    // by gait, for drawings
    walk: 'roll bow side zoom faint|tumble|bounce', hop: 'binky pop drama flop|tumble|hop', slither: 'charm inch roll stare|surf|sway', float: 'pulse lamp hang rock|gust|sway',
    bat: 'hang rock drama|gust|flap', bee: 'waggle back side|gust|bob', wasp: 'waggle side roar|gust|bob', firefly: 'waggle lamp rock|gust|flap', ladybug: 'back hide scurry|tuck|step', beetle: 'back pushup hide|tuck|step', cricket: 'pop beat hide|tumble|hop', cockroach: 'scurry back hide wave|tumble|step', mantis: 'rock beat stare|cling|sway',
    owl: 'owl stare drama|gust|bob', penguin: 'slide faint wave|surf|sway', chicken: 'party side scurry|tumble|bob', rooster: 'roar party side|tumble|bob', chick: 'pop faint party|tumble|bob', parrot: 'party hang drama|gust|bob', crow: 'swat side dive|gust|bob', pigeon: 'party rock stare|gust|bob', eagle: 'stare dive roar|gust|flap', swan: 'dabble roar stare|surf|flap', flamingo: 'pose dabble rock|cling|sway', ostrich: 'dive zoom stare|tumble|bounce', peacock: 'pose drama side|cling|sway', turkey: 'roar party faint|tumble|bob',
    fox: 'dive stalk roar side blep|tumble|bounce', wolf: 'roar stalk side bow|tumble|bounce', bear: 'beat wave sploot|tumble|sway', polar_bear: 'slide back sploot|surf|sway', panda: 'roll faint back|tumble|sway', red_panda: 'beat faint side|tumble|sway', raccoon: 'swat side beat|tumble|bob', skunk: 'pose bow side|tumble|sway', badger: 'dive roar side|still|nod', lion: 'yawn stalk roar flop|still|nod', tiger: 'yawn stalk blep stare|cling|sway', leopard: 'yawn stalk blep hang|cling|sway', cheetah: 'zoom stalk yawn side|tumble|bounce',
    elephant: 'wave sit rock|still|sway', giraffe: 'blep side pose|cling|sway', zebra: 'side pop roll|tumble|bounce', horse: 'side roar roll|tumble|bounce', donkey: 'roar side faint|still|nod', unicorn: 'pose drama binky|gust|bounce', cow: 'blep stare zoom|still|nod', pig: 'flop sploot zoom|tumble|bounce', sheep: 'pop stare faint|tumble|hop', goat: 'faint roar pop|cling|hop', deer: 'stare binky scope|tumble|hop', moose: 'side roar stare|still|nod', buffalo: 'roar side roll|still|nod', camel: 'side blep yawn|still|nod', llama: 'side roar stare|still|bob',
    hippo: 'yawn sploot party|surf|bounce', rhino: 'zoom roar side|still|bounce', monkey: 'side swat hang|cling|bounce', gorilla: 'beat side sit|still|nod', sloth: 'wave hang yawn|cling|nod', koala: 'yawn hang flop|cling|nod', kangaroo: 'box flop scope|tumble|hop', squirrel: 'drama scurry flop|cling|bob', hamster: 'pop stare flop|tumble|bob', guinea_pig: 'pop scope sploot|tumble|bob', otter: 'back beat roll|surf|sway', beaver: 'beat sit side|still|nod', hedgehog: 'ball back blep|tumble|nod', porcupine: 'ball side beat|tuck|nod',
    turtle: 'hide back stare|tuck|nod', lizard: 'pushup scurry blep|cling|bob', chameleon: 'rock side blep|cling|sway', crocodile: 'twist yawn side|still|nod', axolotl: 'sit pulse wave|surf|sway', dinosaur: 'roar beat zoom|tumble|bounce', dragon: 'roar pose ball|gust|flap',
    goldfish: 'flop drama pulse|surf|sway', shark: 'side breach stare|surf|sway', whale: 'breach pulse yawn|surf|sway', dolphin: 'breach drama twist|surf|bounce', narwhal: 'breach pose side|surf|sway', pufferfish: 'ball sit stare|gust|puff', seal: 'pose beat flop|surf|bounce',
    snake: 'charm blep faint|cling|sway', worm: 'inch pop hide|tumble|sway', caterpillar: 'inch beat stare|cling|step', eel: 'charm twist hide|surf|sway', octopus: 'hide wave drama|gust|step', squid: 'breach hide pulse|surf|puff', snail: 'hide inch stare|tuck|nod', lobster: 'beat rave side|tuck|step',
  };
  // What every animal does, and what only happens to it: the first are habits, the second need a reason (see reflex below).
  const ALL = ['yawn', 'scratch', 'stretch', 'sneeze'], REFLEXES = ['peek', 'startle', 'trip', 'slip', 'sulk'];
  const kindOf = p => (p.kind === 'yours' ? p.gait || 'hop' : p.made ? (WHO[p.made.kind] ? p.made.kind : p.made.move === 'hop' && p.made.build === 'beast' ? 'kangaroo' : p.made.build) : p.kind);
  const about = k => { const [a, scroll, dance] = (WHO[k] || WHO.beast).split('|'); const own = a.split(' '); return { habits: [...own, ...ALL.filter(h => !own.includes(h))], scroll, dance }; };
  const of = p => { const k = kindOf(p); if (p.wk !== k) { p.wk = k; p.who = about(k); p.bag = null; } return p.who; };
  // The next performance: every habit once in an uneven order before any comes back.
  function next(p) { const h = of(p).habits; if (!p.bag || !p.bag.length) p.bag = h.map((x, i) => [hash(++turn * 7.1 + i), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]); return p.bag.pop(); }
  const perform = (p, name) => {
    if (!name && p.w.muse && !p.still && p.peeked !== true && edge(p)) { name = 'peek'; p.peeked = true; } else if (!name) p.peeked = false; // never twice running
    const k = name || next(p), f = HABITS[k]; if (!f || p.w.reduce || p.dizzy || p.woozy) return null; p.act = name; const tl = p.play(f); tl.act = k; return tl;
  };

  /* ---------- what happens to it ----------
     Only the animal with a world of its own, and only now and then. Trip and slip wait until it arrives after a run, so they never cost it a step while it follows.
     Anyone who moves on is followed at once: it gets up. */
  function reflex(p, dt) {
    const w = p.w; if (!w.muse || w.reduce || p.still) return; const r = p.re || (p.re = { top: 0, quiet: 0, fall: 7, fright: 3 }), v = p.speed, fast = Math.hypot(w.vx || 0, w.vy || 0) / p.S; r.fall -= dt; r.fright -= dt;
    const tl = p.tl, down = tl && (tl.act === 'trip' || tl.act === 'slip'); if (down && fast > 260 && tl.time() > .5) { p.alert(); return; }
    if (p.held || p.treat || p.mode || p.vol || p.dizzy || p.asleep || p.limp > .1 || p.air > .1 || p.hop || p.leap) { r.top = 0; r.quiet = 0; return; }
    const was = r.quiet; r.quiet = p.go < .12 && fast < 60 ? r.quiet + dt : 0; r.top = Math.max(v, r.top * Math.exp(-1.6 * dt));
    if (was > 3.5 && r.fright < 0 || r.scare > 0) { // it was at rest, and now the pointer comes straight at it
      if (was > 3.5) r.scare = .25; r.scare -= dt; const dx = p.x - w.px, dy = p.y - 40 * p.S * p.u - w.py, d = Math.hypot(dx, dy) || 1; if (fast > 900 && d < 320 * p.S && (dx * w.vx + dy * w.vy) / d > .7 * Math.hypot(w.vx, w.vy)) { r.scare = 0; r.fright = some(14, 30); r.top = 0; perform(p, 'startle'); return; }
    }
    if (!tl && r.fall < 0 && r.top > 420 && v < 150 && fast < 120) { const hard = r.top > 900; r.fall = some(25, 60); r.top = 0; perform(p, hard ? 'slip' : 'trip'); }
  }

  /* ---------- a fast scroll ---------- */
  function scrolled(p, dt, a) {
    const v = clamp((p.w.sv || 0) / p.S, -4200, 4200), how = of(p).scroll, hard = smooth(Math.abs(v), 700, 2300); p.sc = damp(p.sc || 0, hard, hard > (p.sc || 0) ? 12 : 3.2, dt); const k = p.sc, way = Math.sign(v) || p.sway || 1; p.sway = way;
    if (how === 'tumble') { if (k > .25) { p.tum = (p.tum || 0) + v * dt / 34; p.spun = Math.max(p.spun || 0, Math.abs(p.tum)); } else if (p.tum) { const rest = Math.round(p.tum / TAU) * TAU; p.tum = damp(p.tum, rest, 8, dt); if (Math.abs(p.tum - rest) < .02) { if (p.spun > TAU * 1.2) { p.kick(6); daze(p, 1.8, false); } p.tum = p.spun = 0; } } a.roll += p.tum || 0; a.flat += k * .12; }
    else if (how === 'surf') { a.rot += k * .5 * way * p.dir; a.flat += k * .22; a.x += Math.sin(p.t * 9) * 5 * k; }
    else if (how === 'gust') { a.rot += Math.sin(p.t * 7.3) * .42 * k; a.x += Math.sin(p.t * 5.1) * 26 * k; a.z += (Math.sin(p.t * 6.4) * 12 + 14) * k; }
    else if (how === 'tuck') { a.flat += k * .34; a.rot += Math.sin(p.t * 21) * .05 * k; }
  }

  /* ---------- reactions ---------- */
  // What the body does to a beat. u counts beats, e is the push of this one, big is how loud it is.
  const DANCE = {
    sway: (p, a, u, e, big) => { const s = Math.sin(u * Math.PI); a.x += s * 9 * big; a.rot += s * .1 * big; a.tilt += -s * .3 * big; a.flat += e * .07 * big; },
    bounce: (p, a, u, e, big) => { a.z += e * 17 * big; a.flat += (.5 - e) * .2 * big; a.tilt += Math.sin(u * Math.PI) * .24 * big; a.act = e * .6; },
    bob: (p, a, u, e, big) => { a.tilt += (e - .4) * .42 * big; a.flat += (.4 - e) * .26 * big; a.x += Math.sin(u * Math.PI) * 4 * big; },
    hop: (p, a, u, e, big) => { const s = u % 4 < 3 ? e : 0; a.z += s * 26 * big; a.rot += Math.sin(u * Math.PI) * .16 * big * s; a.flat += (.4 - s) * .16 * big; },
    flap: (p, a, u, e, big) => { a.flap = e * big; a.z += e * 9 * big; a.x += Math.sin(u * Math.PI * .5) * 13 * big; a.rot += Math.sin(u * Math.PI) * .14 * big; },
    puff: (p, a, u, e, big) => { a.act = e * 1.1; a.flat += (.45 - e) * .3 * big; a.z += Math.max(0, Math.sin(u * Math.PI * .5)) * 5 * big; },
    // The whole joke: everyone else is dancing and this one nods.
    nod: (p, a, u, e, big) => { a.tilt += e * .1 * big; a.flat += e * .025; },
    step: (p, a, u, e, big) => { const s = Math.sin(u * Math.PI * .5); a.x += s * 19 * big; a.z += e * 6 * big; a.rot += Math.cos(u * Math.PI * .5) * .06; a.act = u % 2 < 1 ? e : 0; a.paw = u % 2 < 1 ? 0 : e; },
  };
  const MODES = ['music', 'busy', 'low', 'charge', 'focus'];
  /* p.react('music', { level, tempo }), p.react(null) to end it. level is 0 to 1: loudness, load or battery.
     Answers true when something changed, so the page or the app can start its waiting time again. */
  function react(p, k, o = {}) {
    if (p.treat && k !== 'focus') return false; // first things first
    if (k && !MODES.includes(k)) return false; const m = p.mode; if (m && m.k === k) { Object.assign(m, o); return false; } if (!m && !k) return false;
    if (m) p.last = m; p.mode = k ? { k, level: .6, tempo: 112, ...o } : null; if (p.w.reduce) { p.mk = k ? 1 : 0; return true; } p.alert(); p.since = 0; if (m && m.k === 'focus') p.kick(7); return true;
  }
  // A change of loudness: it swells or shrinks with it for a moment, whatever else it is doing.
  function volume(p, level, was = level) { p.vol = { level: clamp(level), up: level >= was, t: 0, mute: level < .005 }; p.kick(level >= was ? -4 : 4); }
  const holds = p => !!p.mode && !p.held, POSE = { music: {}, busy: { sit: 1 }, low: { loaf: 1, tilt: .1 }, charge: { sit: 1 }, focus: { loaf: 1 } };

  function react2(p, dt, a) {
    const m = p.mode, still = m && !p.held && !p.dizzy && p.go < .3 && !p.asleep; p.mk = damp(p.mk || 0, still ? 1 : 0, still ? 5 : 11, dt); if (!m && p.mk < .01) { p.mk = 0; p.last = null; }
    const r = m || p.last, q = p.q; if (r && p.mk > .02) {
      p.since = (p.since || 0) + dt; const k = p.mk; r.t = (r.t || 0) + dt;
      if (still && !p.tl && p.since > .3) for (const n in POSE[r.k]) q[n] = damp(q[n], POSE[r.k][n], 6, dt);
      if (r.k === 'music') { // the beat it hears, or a steady one when the computer only says that something is playing
        r.u = (r.u || 0) + dt * r.tempo / 60; const f = r.u % 1, e = r.push === undefined ? Math.pow(Math.max(0, Math.sin(Math.PI * f)), .8) : r.push, big = k * lerp(.55, 1.2, clamp(r.level)); DANCE[of(p).dance](p, a, r.u, e, big); a.z += 4 * k; if (p.w.H && r.u - (r.shift || 0) > 16) { r.shift = r.u; p.dir *= -1; }
      } else if (r.k === 'busy') { const h = k * lerp(.5, 1, clamp((r.level - .6) / .4)); a.flat += .13 * h + Math.sin(p.t * 9) * .025 * h; a.tilt += Math.sin(p.t * 1.3) * .08 * h; a.x += Math.sin(p.t * 31) * .5 * h; }
      else if (r.k === 'low') { a.flat += .1 * k; a.lid = .55 * k; a.tilt += Math.sin(p.t * .7) * .06 * k; }
      else if (r.k === 'charge') { const g = Math.max(0, Math.sin(p.t * 3.4)); a.sx += g * .05 * k; a.tilt += .16 * k; a.lid = .3 * k * g; }
      else if (r.k === 'focus') { a.sx -= .13 * k; a.sy -= .13 * k; }
    }
    const v = p.vol; if (v) { v.t += dt; const u = v.t, e = Math.exp(-u * 2.6) * Math.cos(u * 11), hold = 1 - smooth(u, 1.1, 1.7), to = v.mute ? -.3 : lerp(-.24, .3, v.level); a.sx += (to * hold + e * .12 * (v.up ? 1 : -1)); a.sy += (to * hold + e * .12 * (v.up ? 1 : -1)); if (u > 1.8) p.vol = null; }
  }

  /* ---------- what crosses its mind ----------
     Small drawings, no words, so there is nothing to translate. Each fits a box of about 26 by 20 around 0, 0.
     Only an animal whose world has `muse` (its pet id) thinks out loud: the one on the page and the one on the desktop, never a shelf picture or a sticker. */
  const blob = (c, tubes, fill, seed = 3) => shape(c, tubes, fill, { lw: 1.7, seed, keep: 1 }), eyes2 = (c, x, y, d = 3, r = 1.1) => [-1, 1].forEach(s => dot(c, x + s * d, y, r));
  const THINGS = {
    fish: c => { blob(c, [[[-5, 0, 4.4], [4, 0, 5.4]], [[-6, 0, 2], [-12, -4, 2.2]], [[-6, 0, 2], [-12, 4, 2.2]]], '#8ecdf7'); dot(c, 5.4, -1.3, 1.2); },
    salmon: c => { blob(c, [[[-8, 4.6, 4.6], [8, 4.6, 4.6]]], PAPER); blob(c, [[[-9, -1.4, 4], [0, -4, 4.4], [9, -1.4, 4]]], '#ff9a6b', 5); [-5, 0, 5].forEach(x => line(c, [[x - 1.4, -6.4], [x + 1, -.4]], 1.4, PAPER, .6)); },
    mandarin: c => { blob(c, [[[0, 1.4, 8]]], '#ff9a3d'); line(c, [[0, -6.4], [4, -10]], 2.6, '#4fae5c', .6); },
    bone: c => blob(c, [[[-9.5, -2.8, 3], [-6, 0, 2.4], [6, 0, 2.4], [9.5, -2.8, 3]], [[-9.5, 2.8, 3], [-6, 0, 2.4], [6, 0, 2.4], [9.5, 2.8, 3]]], PAPER),
    cheese: c => { blob(c, [[[-9, 4, 4], [9, 4, 4]], [[-5, 1, 3], [8, -4, 3.4]]], '#ffd84a'); dot(c, -3, 4, 1.8, '#e0ab2f'); dot(c, 5, 0, 1.5, '#e0ab2f'); dot(c, 6, 5.4, 1.2, '#e0ab2f'); },
    carrot: c => { [-1, 0, 1].forEach(i => line(c, [[6, -5], [10 + i * 2, -11 + Math.abs(i) * 2]], 2.4, '#4fae5c', .6)); blob(c, [[[5, -3.4, 4.6], [-10, 7, 1]]], '#ff8a2b'); },
    fly: (c, t) => { const x = Math.sin(t * 2.3) * 6, y = Math.sin(t * 4.1) * 3; line(c, [[x - 12, y + 6], [x - 8, y + 2], [x - 5, y + 3]], 1, INK, .4); [-1, 1].forEach(s => blob(c, [[[x + s * 2, y - 2, 1.4], [x + s * 5, y - 6, 2.6]]], PAPER)); dot(c, x, y, 3.3, INK, 3.9); },
    sock: c => { blob(c, [[[3, -9, 4], [3, 2, 4], [-7, 6, 4.2]]], '#e6638c'); line(c, [[-1, -7], [7, -7]], 2, PAPER, .9); line(c, [[-1, -3], [7, -3]], 1.5, PAPER, .9); },
    moon: c => { blob(c, [[[0, 0, 9]]], '#ffd84a'); dot(c, -3, -2, 2, '#e0ab2f'); dot(c, 3.4, 2.4, 1.5, '#e0ab2f'); eyes2(c, 2, -3, 2.2, .9); },
    pointer: (c, t) => { const s = Math.sin(t * 9) * 3; [-1, 1].forEach(k => line(c, [[k * 2.4 + 1, 4], [k * 2.4 + 1 + k * s, 11]], 1.8, INK, .8)); c.beginPath(); c.moveTo(-5, -10); c.lineTo(-5, 6); c.lineTo(-1, 2.4); c.lineTo(7, 2.4); c.closePath(); c.fillStyle = PAPER; c.fill(); c.lineWidth = 2; c.lineJoin = 'round'; c.strokeStyle = INK; c.stroke(); },
    box: (c, t) => { blob(c, [[[-9, 0, 3], [9, 0, 3]], [[-9, 7, 3], [9, 7, 3]], [[-8, 3, 4], [8, 3, 4]]], '#c49a72'); const o = Math.sin(t * .9) > -.6; line(c, [[-10, -3], [10, -3]], 3.2, INK, .9); if (o) [-1, 1].forEach(s => { dot(c, s * 3.2, -5, 2.3, INK); dot(c, s * 3.2, -5, 1.2, '#ffd84a'); }); },
    laptop: (c, t) => { blob(c, [[[-7, -6, 3], [7, -6, 3]], [[-7, 0, 3], [7, 0, 3]], [[-6, -3, 4], [6, -3, 4]]], '#8ecdf7'); line(c, [[-13, 6], [13, 6]], 4, INK, .9); [-1, 1].forEach(s => line(c, [[s * 3.6 - 1.6, -3.4], [s * 3.6, -2.4], [s * 3.6 + 1.6, -3.4]], 1.4, INK, .7)); const u = t * .5 % 1; dot(c, 10 + u * 3, -8 - u * 4, 1.6 * (1 - u)); },
    shovel: c => { dot(c, 7, 9, 7, INK, 2.2); line(c, [[-10, -10], [3, 2]], 3, INK, .9); blob(c, [[[3, 2, 3.2], [8, 7, 1.8]]], '#9b958d'); },
    tea: (c, t) => { c.beginPath(); c.arc(8, 3, 3.6, 0, TAU); c.lineWidth = 2; c.strokeStyle = INK; c.stroke(); blob(c, [[[-5, 2, 4.4], [4, 2, 4.4]], [[-3, 6, 3.4], [2, 6, 3.4]]], '#a9e6bd'); [-3, 2].forEach((x, i) => line(c, [[x, -5], [x + Math.sin(t * 2 + i) * 1.6, -8], [x, -11]], 1.5, INK, .4)); },
    toast: c => { blob(c, [[[-5, -4, 5], [5, -4, 5]], [[-5, 4, 4], [5, 4, 4]], [[-3, 0, 5], [3, 0, 5]]], '#c49a72'); Ink.shape(c, [[[-4, -3, 3.4], [4, -3, 3.4]], [[-4, 3.4, 2.6], [4, 3.4, 2.6]], [[-2, 0, 4], [2, 0, 4]]], '#f8e8c8', { lw: 0 }); eyes2(c, 0, -1, 2.6); smileAt(c, 0, 2); },
    ufo: (c, t) => { const y = Math.sin(t * 2) * 1.4; [-5, 0, 5].forEach(x => line(c, [[x * .5, y + 4], [x, 11]], 1.4, '#e0ab2f', .8)); blob(c, [[[0, y - 5, 4.6]]], '#8ecdf7'); blob(c, [[[-10, y, 2.4], [0, y + .8, 3.6], [10, y, 2.4]]], '#d3cec6', 6); eyes2(c, 0, y - 5.4, 1.7, .8); },
    ghost: (c, t) => { const y = Math.sin(t * 1.7) * 1.6; blob(c, [[[0, y - 3, 7], [0, y + 4, 6.6]], [[-5, y + 4, 2], [-5, y + 9, 2]], [[5, y + 4, 2], [5, y + 9, 2]]], PAPER); eyes2(c, 0, y - 3, 2.6, 1.3); dot(c, 0, y + 1.6, 1.3, INK, 1.9); },
    cactus: c => { blob(c, [[[0, -8, 3.6], [0, 7, 3.6]], [[0, 2, 2], [-8, 1, 2.4], [-8, -4, 2.4]], [[0, 0, 2], [8, -1, 2.4], [8, -6, 2.4]]], '#4fae5c'); dot(c, 0, -11, 2.2, '#e6638c'); eyes2(c, 0, -5, 1.5, .8); },
    clock: (c, t) => { [-1, 1].forEach(s => dot(c, s * 6, -8, 3)); blob(c, [[[0, 1, 9]]], PAPER); line(c, [[0, 1], [Math.sin(t) * 6, 1 - Math.cos(t) * 6]], 1.7, INK, .8); line(c, [[0, 1], [Math.sin(t / 7) * 4, 1 - Math.cos(t / 7) * 4]], 2.2, INK, .8); },
    banana: c => { blob(c, [[[-9, -6, 1.6], [-5, 3, 4], [4, 5, 4], [10, -1, 1.8]]], '#ffd84a'); line(c, [[-9, -7], [-10, -10]], 2.2, INK, .9); },
    egg: (c, t) => { const s = Math.sin(t * 8) * 2.4; [-1, 1].forEach(k => line(c, [[k * 2.6, 6], [k * 2.6 + k * s, 12]], 1.8, '#ffab3d', .8)); blob(c, [[[0, -3, 5.4], [0, 1.4, 7]]], '#f8e8c8'); eyes2(c, 0, -1, 2.4); },
    book: c => { blob(c, [[[-9, -3, 3], [-2, -2, 3]], [[-9, 4, 3], [-2, 5, 3]], [[9, -3, 3], [2, -2, 3]], [[9, 4, 3], [2, 5, 3]], [[-6, 1, 4], [6, 1, 4]]], PAPER); line(c, [[0, -4], [0, 8]], 1.6, INK, .8); [-2, 1, 4].forEach(y => [-1, 1].forEach(s => line(c, [[s * 3, y], [s * 9, y - .8]], 1, INK, .7))); },
    snow: (c, t) => { for (let i = 0; i < 3; i++) { const a = i * TAU / 6 + t * .3; line(c, [[Math.cos(a) * 9, Math.sin(a) * 9], [-Math.cos(a) * 9, -Math.sin(a) * 9]], 2.2, '#3f7fe0', .8); } dot(c, 0, 0, 2.4, '#3f7fe0'); },
    pillow: c => { blob(c, [[[-8, 1, 6], [8, 1, 6]], [[-11, -4, 2], [11, 6, 2]], [[-11, 6, 2], [11, -4, 2]]], '#c3aef7'); line(c, [[-4, 1], [0, 2.6], [4, 1]], 1.4, INK, .5); },
    crown: c => { c.beginPath(); [[-10, 7], [-11, -6], [-5, 0], [0, -9], [5, 0], [11, -6], [10, 7]].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.lineJoin = 'round'; c.lineWidth = 3.4; c.strokeStyle = INK; c.stroke(); c.fillStyle = '#ffd84a'; c.fill(); dot(c, 0, 3, 2, '#dc3b34'); },
    heart: c => blob(c, [[[-3.6, -2.4, 4.2], [0, 6, 1]], [[3.6, -2.4, 4.2], [0, 6, 1]]], '#e0555a'),
  };
  const smileAt = (c, x, y) => line(c, [[x - 1.8, y], [x, y + 1.2], [x + 1.8, y]], 1.2, INK, .5);
  const LIKES = { cat: 'fish salmon box pointer laptop', dog: 'bone sock shovel bone', mouse: 'cheese cheese box', rabbit: 'carrot carrot book', duck: 'toast fish snow', frog: 'fly fly moon', capybara: 'mandarin tea pillow', spider: 'fly sock pointer', flutter: 'moon cactus tea', bug: 'toast banana box', bird: 'toast egg pointer', beast: 'carrot pillow sock', fish: 'tea snow moon', jelly: 'ghost moon', snail: 'clock carrot', crab: 'sock crown', long: 'egg sock' };
  const DRESSED = { scarf: 'snow tea', bow: 'heart', hat: 'cactus', crown: 'crown', glasses: 'book laptop', flower: 'cactus heart', collar: 'bone sock' }, ODD = Object.keys(THINGS).filter(k => k !== 'heart');
  const AT = h => (h < 6 || h > 21 ? 'moon ghost pillow clock' : h < 11 ? 'toast tea clock egg' : h < 15 ? 'salmon banana cheese' : 'laptop pillow ufo'), one = s => { const l = typeof s === 'string' ? s.split(' ') : s; return l[Math.floor(Math.random() * l.length)]; };
  // Every pet has one thing it keeps coming back to. It follows from its id, so yours is not the neighbour's.
  const fixation = id => { let n = 7; for (const ch of String(id)) n = (n * 31 + ch.charCodeAt(0)) % 99991; return ODD[n % ODD.length]; };
  function subject(p) { const r = Math.random(), wear = p.look && DRESSED[p.look.wear], k = kindOf(p), build = p.made && p.made.build; return r < .32 ? one(LIKES[k] || LIKES[build] || ODD) : r < .47 ? one(AT(new Date().getHours())) : r < .6 && wear ? one(wear) : r < .78 ? fixation(p.w.muse) : one(ODD); }
  const likes = p => { const k = kindOf(p), l = LIKES[k] || LIKES[p.made && p.made.build]; return [...new Set(l ? l.split(' ') : ODD)].filter(x => x !== 'pointer'); };
  const at = (c, k, x, y, s, t) => { c.save(); c.translate(x, y); c.scale(s, s); THINGS[k](c, t); c.restore(); }, sign = (c, x, plus) => { line(c, [[x - 2.6, 0], [x + 2.6, 0]], 1.9, INK, .8); if (plus) line(c, [[x, -2.6], [x, 2.6]], 1.9, INK, .8); else line(c, [[x - 2.6, 3], [x + 2.6, 3]], 1.9, INK, .8); };
  // One thing, one thing going for a walk, two things in love, or a sum that does not add up.
  function thought(p) {
    let a = subject(p); if (a === p.mused) a = subject(p); p.mused = a; const r = Math.random(), others = ODD.filter(k => k !== a), b = one(others), d = one(others.filter(k => k !== b));
    if (r < .42) return Object.assign((c, t) => at(c, a, 0, -1, 1, t), { about: [a] });
    if (r < .58) return Object.assign((c, t) => { const u = Math.sin(t * 7), x = Math.sin(t * .8) * 9; [-1, 1].forEach(s => line(c, [[x + s * 3, 3], [x + s * 3 + s * u * 3, 10]], 2, INK, .9)); at(c, a, x, -4 - Math.abs(u), .74, t); }, { about: [a] });
    if (r < .78) return Object.assign((c, t) => { at(c, a, -16, 1, .68, t); at(c, 'heart', 0, -3, .5 + Math.max(0, Math.sin(t * 5)) * .1, t); at(c, b, 16, 1, .68, t); }, { about: [a, b] });
    return Object.assign((c, t) => { at(c, a, -19, 0, .5, t); sign(c, -9.6, true); at(c, b, 0, 0, .5, t); sign(c, 9.6, false); at(c, d, 19, 0, .5, t); }, { about: [a, b, d] });
  }
  function ponder(p, dt) {
    if (!p.w.muse || p.w.reduce) { p.muse = null; return; }
    // Only when it stands or sits with nothing to do, and only when there is room above it.
    const m = p.muse, free = !p.asleep && !p.dizzy && !p.woozy && (!p.treat || p.treat.say) && p.q.dream < .05 && !p.mode && !p.held && !p.vol && !p.hop && !p.leap && p.go < .15 && p.air < .05 && p.q.z < 2 && Math.abs(p.q.roll) < .2 && p.y > (p.k.high * p.u + 74) * p.S;
    if (m) { m.t += dt; if (!free || m.t > m.life) m.out = true; m.k = damp(m.k, m.out ? 0 : 1, m.out ? 14 : 8, dt); if (m.out && m.k < .03) { p.muse = null; p.mw = some(4, 12); } return; }
    if (!free) { p.mw = Math.max(p.mw || 0, 1.4); return; } p.mw = (p.mw === undefined ? 1.4 : p.mw) - dt; if (p.mw < 0) p.muse = { t: 0, k: 0, life: some(3.2, 4.8), paint: thought(p) };
  }
  // Asleep the same mind goes on. About half the dreams are the animal's own old one; a new one comes every dozen seconds. Answers null for the old one.
  function dreamt(p) { if (!p.w.muse || p.w.reduce) return null; const d = p.dreams; if (!d || p.t - d.at > d.long || p.t < d.at) p.dreams = { at: p.t, long: some(9, 16), paint: Math.random() < .45 ? null : thought(p) }; return p.dreams.paint; }

  /* ---------- the pointer drawn round and round ----------
     Turning one way adds up, quick or unhurried; a zigzag, a pause or a very slow round takes it away. After a little over two rounds, or when the pointer stops after one and three quarters, the animal has had enough: it spins once, drops on its seat and sways there for 1.5 to 2.5 seconds, longer each time it follows soon after the last.
     Meanwhile it follows nobody. Then it gets up and is back at full speed after about a second and a half. A click wakes it at once. */
  const SPIN = .55, UP = 1.6, SITS = new Set(['cat', 'dog', 'mouse', 'rabbit', 'duck', 'capybara', 'beast', 'bird']); // the others have no seat: they sink down where they are
  const seat = p => { const k = kindOf(p); return SITS.has(k) || SITS.has(p.made && p.made.build) ? 'sit' : 'loaf'; };
  const REEL = (p, q) => T().to(q, { spin: TAU, crouch: .3, duration: SPIN, ease: 'power1.inOut' }).set(q, { spin: 0 }).to(q, { crouch: 0, duration: .25, ease: 'power2.out' });
  function daze(p, sway, spin = true) { if (p.w.reduce) return; p.swirl = 0; p.orbit = p.muse = null; if (spin) p.play(REEL).act = 'reel'; else p.alert(); p.dizzy = sway + (spin ? SPIN : 0); p.sways = sway; p.woozy = 1; p.sat = false; }
  // Clicked while it sways: wide awake, a hop, a shake of the head, and off it goes. What was done to it stays done.
  const WAKE = (p, q) => T().to(q, { stare: 1, duration: .06 }).to(q, { z: 20, duration: .13, ease: 'power2.out' }, '<').to(q, { z: 0, duration: .13, ease: 'power2.in' }).to(q, { tilt: .34, duration: .07, repeat: 5, yoyo: true, ease: 'sine.inOut' }).to(q, { tilt: 0, stare: 0, duration: .14 });
  function wake(p) { if (!p.dizzy) return false; p.play(WAKE).act = 'wake'; p.kick(6); return true; }
  function reeling(p, dt, a) {
    if (p.dizzy) { p.dizzy = Math.max(0, p.dizzy - dt); if (p.held) p.dizzy = 0; } else if (p.woozy) p.woozy = Math.max(0, p.woozy - dt / UP);
    // The seat follows from the state and not from a timeline: nothing can leave it half sitting.
    const spins = p.dizzy > p.sways, n = seat(p), deep = n === 'sit' ? 1 : .85; if (p.dizzy && !spins) { p.q[n] = damp(p.q[n], deep, 13, dt); if (!p.sat && p.q[n] > .8 * deep) { p.sat = true; p.kick(5); } } else if (!p.dizzy && p.woozy) p.q[n] = damp(p.q[n], 0, 4.5, dt); else if (p.sat && !p.woozy) { p.sat = false; if (!p.tl && !p.asleep) p.q[n] = 0; }
    const k = p.reel = damp(p.reel, p.dizzy ? (spins ? .3 : 1) : p.woozy * .35, p.dizzy ? 9 : p.woozy ? 5 : 16, dt); if (k < .004) { p.reel = 0; if (!p.dizzy) return; }
    a.rot += Math.sin(p.t * 5.2) * .15 * k; a.x += Math.sin(p.t * 5.2 - .5) * 8 * k; a.tilt += Math.sin(p.t * 4.3) * .28 * k; a.lid = Math.max(a.lid, .22 * k); p.lx = lerp(p.lx, Math.cos(p.t * 8), k * .9); p.ly = lerp(p.ly, Math.sin(p.t * 8), k * .9);
  }
  function swirled(p, dt) {
    const w = p.w; if (!w.muse || !w.has || w.reduce || p.asleep || p.held || p.treat || p.dizzy || p.woozy > .4) { p.orbit = null; p.swirl = 0; return; }
    const o = p.orbit || (p.orbit = { x: w.px, y: w.py, X: w.px, Y: w.py, dir: null, quiet: 0, rate: 0 }); o.X = damp(o.X, w.px, 45, dt); o.Y = damp(o.Y, w.py, 45, dt); // a hand trembles
    const dx = o.X - o.x, dy = o.Y - o.y, calm = o.rate > 3.2 ? 0 : .5; p.swirl = (p.swirl || 0) * Math.exp(-calm * dt); o.quiet += dt; if (o.quiet > .1 && Math.abs(p.swirl) > TAU * 1.75) { reel(p); return; } if (o.quiet > .35) { p.swirl = o.rate = 0; o.dir = null; }
    if (Math.hypot(dx, dy) < 6) return; const dir = Math.atan2(dy, dx); if (o.dir !== null) { const by = Math.atan2(Math.sin(dir - o.dir), Math.cos(dir - o.dir)); p.swirl = Math.abs(by) > 2.2 ? p.swirl * .3 : p.swirl + by; o.rate = lerp(o.rate, by / Math.max(o.quiet, dt) * Math.sign(p.swirl), 1 - Math.exp(-2.5 * o.quiet)); } o.dir = dir; o.x = o.X; o.y = o.Y; o.quiet = 0;
    if (Math.abs(p.swirl) > TAU * 2.2) reel(p);
  }
  function reel(p) { p.kick(6); daze(p, lerp(1.5, 2.5, (p.sore || 0) / 3)); rough(p, 1.75); } // the third time in a row leaves it limping

  /* ---------- rough handling ----------
     Being picked up, shaken and made dizzy adds up, and only rest takes it away. First it is cross: it frowns and looks the other way. Then it is worn out: it limps, goes slower and its eyes droop.
     It always gets better by itself, in about half a minute, and a click while it limps is a pat: it helps. */
  const CROSS = 2, WORN = 3.4;
  function rough(p, n) { if (!p.w.muse || p.w.reduce) return; p.sore = Math.min(6, (p.sore || 0) + n); }
  function ache(p, dt, a) {
    const was = p.sore || 0; if (!was && !p.limp && !p.cross) return; const s = p.sore = Math.max(0, was - dt * (p.asleep ? .3 : p.held ? 0 : .11)); p.cross = damp(p.cross || 0, s > 1.4 && s < WORN && !p.held && !p.dizzy ? 1 : 0, 4, dt); p.limp = damp(p.limp || 0, s >= WORN || p.limp > .3 && s > 1 ? 1 : 0, 3, dt); if (p.limp < .004) p.limp = 0; if (p.cross < .004) p.cross = 0;
    if (p.limp && !p.held) { const k = p.limp, beat = Math.max(0, Math.sin(p.phase * TAU)), go = p.go * k; a.z -= 0; a.rot += beat * .11 * go; a.flat += beat * .1 * go + .05 * k; a.lid = .42 * k; a.tilt += .12 * k * (1 - p.go); }
    if (p.sulk && !p.held && !p.tl && !p.mode && !p.treat && !p.dizzy && !p.asleep) { p.sulk = false; if (s >= CROSS) perform(p, 'sulk'); }
  }

  /* ---------- hooks: pets.js calls these for every animal ---------- */
  function step(p, dt) {
    ponder(p, dt); swirled(p, dt); reflex(p, dt); const a = p.a, q = p.q; a.x = a.z = a.rot = a.roll = a.flat = a.sx = a.sy = a.tilt = a.lid = 0; a.act = a.flap = a.paw = 0; scrolled(p, dt, a); react2(p, dt, a); ache(p, dt, a);
    reeling(p, dt, a);
    if (q.stare > .05) { const k = clamp(q.stare); p.lx = lerp(p.lx, 0, k); p.ly = lerp(p.ly, 0, k); p.blink *= 1 - k; } if (Math.abs(q.side) > .05) { p.lx = lerp(p.lx, q.side * p.dir, Math.min(1, Math.abs(q.side))); p.ly *= 1 - Math.abs(q.side); a.lid = Math.max(a.lid, .22 * Math.abs(q.side)); }
    p.blink = Math.max(p.blink, a.lid, q.lid);
  }

  const wellAt = p => p.k.wide * p.u + 25, note = (c, x, y, s, i) => { dot(c, x, y, 4 * s, INK, 3.2 * s); line(c, [[x + 3.3 * s, y - 1], [x + 3.6 * s, y - 15 * s], [x + (i % 2 ? 9 : 3.6) * s, y - (i % 2 ? 11 : 15) * s]], 2.2 * s, INK, .9); };
  // An inkwell that shows the battery: full, sipped from, or tipped over with one drop left.
  function well(c, x, k, level, tipped, t) {
    c.save(); c.translate(x, 0); c.scale(k, k); if (tipped) { c.rotate(1.38); c.translate(-12, 4); }
    shape(c, [[[-11, -9, 9], [11, -9, 9]], [[-6, -22, 5], [6, -22, 5]]], PAPER, { seed: 21, lw: 2.2 }); const h = clamp(level); if (h > .02) shape(c, [[[-10, -7.5, 1 + 6.4 * h], [10, -7.5, 1 + 6.4 * h]]], INK, { lw: 0, seed: 22 }); line(c, [[-10, -27], [10, -27]], 4.2, INK, .9); c.restore();
    if (tipped) { c.save(); c.scale(1, .28); dot(c, x + 25 * k, 0, 9 * k, INK); c.restore(); const u = t % 3.2 / 3.2; c.globalAlpha *= 1 - smooth(u, .75, 1); dot(c, x + 17 * k, (-7 + 7 * smooth(u, .1, .7)) * k, 2.6 * k * smooth(u, 0, .2), INK); c.globalAlpha /= Math.max(.001, 1 - smooth(u, .75, 1)); }
  }
  const tent = (p, k) => [Math.max(p.k.wide * p.u + 24, 50), Math.max(p.k.high * p.u * 1.02 + 16, 66) * k];
  // Behind the animal, in its own units with the ground at 0.
  function under(p, c) {
    const r = p.mode || p.last, k = p.mk || 0; if (k > .03 && r) { const w = p.k.wide * p.u, was = c.globalAlpha;
      if (r.k === 'music') { // it stands on a turning record
        const R = (w + 15) * k, u = (r.u || 0) * 1.7; c.save(); c.scale(1, .3); dot(c, 0, 3, R + 1, INK); [.86, .7, .55].forEach((g, i) => { c.beginPath(); c.arc(0, 3, R * g, u + i * 2, u + i * 2 + 4.6); c.lineWidth = 1.5; c.strokeStyle = '#6d655d'; c.stroke(); }); dot(c, 0, 3, R * .34, p.w.spot || '#ffcb3d'); dot(c, Math.cos(u) * R * .2, 3 + Math.sin(u) * R * .2, R * .07, INK); c.restore();
      } else if (r.k === 'busy') { const g = smooth(Math.min(1, (r.t || 0) / 6)) * k; c.save(); c.scale(1, .2); dot(c, 0, 6, (w * .5 + 22 * g), INK); c.restore(); }
      else if (r.k === 'focus') { c.globalAlpha = was * k; const [W2, H] = tent(p, k); c.beginPath(); c.moveTo(-W2, 4); c.lineTo(-W2 * .8, -H * .66); c.lineTo(0, -H); c.lineTo(W2 * .8, -H * .66); c.lineTo(W2, 4); c.closePath(); c.fillStyle = '#d3cec6'; c.fill(); c.lineWidth = 3; c.lineJoin = 'round'; c.strokeStyle = INK; c.stroke(); c.globalAlpha = was; }
    }
    if (p.q.lamp > .03) { const y = -(p.k.high * p.u + 62), k2 = p.q.lamp; c.save(); c.globalAlpha *= k2; [[34, .12], [24, .18], [15, .5]].forEach(([r2, o]) => { const g = c.globalAlpha; c.globalAlpha = g * o; dot(c, 0, y, r2, '#ffd44f'); c.globalAlpha = g; }); line(c, [[0, y - 60], [1, y - 34], [0, y - 13]], 2.4, INK, .9); shape(c, [[[0, y, 8.5]]], '#ffe38a', { lw: 2, seed: 5 }); line(c, [[-4, y - 9], [4, y - 9]], 4, INK, .9); c.restore(); }
    if (p.q.bar > .03) { const y = -(p.k.high * p.u + 31); c.save(); c.globalAlpha *= p.q.bar; line(c, [[-46, y + 2], [0, y], [46, y + 3]], 4.2, INK, .5); c.restore(); }
  }
  // In front of the animal, same units.
  function over(p, c) {
    const r = p.mode || p.last, k = p.mk || 0, t = p.t, w = p.k.wide * p.u, h = p.k.high * p.u, was = c.globalAlpha; if (k > .03 && r) {
      if (r.k === 'music') { for (let i = 0; i < 3; i++) { const u = ((r.u || 0) * .22 + i / 3) % 1, s = i % 2 ? 1 : -1; c.globalAlpha = was * k * smooth(u, 0, .15) * (1 - smooth(u, .65, 1)); note(c, s * (w * .7 + 16 + Math.sin(u * 7 + i * 2) * 7), -h * .7 - u * 46, .8 + .3 * r.level, i); } c.globalAlpha = was; }
      else if (r.k === 'busy') { // its ink starts to run, and it fans itself
        const n = 5; for (let i = 0; i < n; i++) { const u = (t * (.34 + hash(i) * .2) + hash(i * 3.1)) % 1, x = (i / (n - 1) - .5) * w * 1.25, y = lerp(-h * .26, 0, u * u); c.globalAlpha = was * k * (1 - smooth(u, .86, 1)); dot(c, x, y, 2.5 * smooth(u, 0, .2), INK, 3.6 * smooth(u, 0, .2)); } c.globalAlpha = was;
        const a = Math.sin(t * 13) * .5 - .5, x = p.dir * (w + 24), y = -h * .3; c.save(); c.translate(x, y); c.scale(p.dir * k, k); c.rotate(a - .35); shape(c, [-.7, -.35, 0, .35, .7].map(g => [[0, 0, 1.6], [Math.sin(g) * 23, -Math.cos(g) * 23, 5.6]]), PAPER, { lw: 2, seed: 8 }); [-.52, -.18, .18, .52].forEach(g => line(c, [[Math.sin(g) * 5, -Math.cos(g) * 5], [Math.sin(g) * 25, -Math.cos(g) * 25]], 1.4, INK, .7)); line(c, [[0, 0], [0, 9]], 3.4, INK, .9); c.restore();
      } else if (r.k === 'charge' || r.k === 'low') { const x = p.dir * wellAt(p), full = r.k === 'charge'; well(c, x, k, r.level, !full, t); if (full) { const m = [p.dir * w * .5, -h * .46], top = [x, -25 * k], mid = [(m[0] + top[0]) / 2, Math.min(m[1], top[1]) - 13], at = u => [lerp(lerp(top[0], mid[0], u), lerp(mid[0], m[0], u), u), lerp(lerp(top[1], mid[1], u), lerp(mid[1], m[1], u), u)]; c.globalAlpha = was * k; const S = [0, .25, .5, .75, 1].map(at); line(c, S, 5, INK, .95); line(c, S, 2, PAPER, .95); const g = at((t * .9) % 1); dot(c, g[0], g[1], 2.3, INK); c.globalAlpha = was; } }
      else if (r.k === 'focus') { // a sheet of paper folded over it; only the middle stays open
        const [W2, H] = tent(p, k), at = p.f * w * .42, o = w * .56 + 6; c.globalAlpha = was * k; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(0, -H); c.lineTo(s * W2 * .8, -H * .66); c.lineTo(s * W2, 4); c.lineTo(at + s * o, 5); c.lineTo(at + s * o * .8, -H * .42); c.lineTo(at * .4, -H * .84); c.closePath(); c.fillStyle = PAPER; c.fill(); c.lineWidth = 3; c.lineJoin = 'round'; c.strokeStyle = INK; c.stroke(); line(c, [[s * W2 * .82, -H * .12], [s * W2 * .7, -H * .4]], 1.5, INK, .3); } line(c, [[-5, -H - 5], [0, -H], [5, -H - 6]], 3, INK, .6); c.globalAlpha = was; }
    }
    const tl = p.tl && p.tl.act, at = tl ? p.tl.time() : 0, ax = p.q.ox * p.u;
    if (tl === 'startle' && at < .5) { const k = smooth(at, 0, .06) * (1 - smooth(at, .3, .5)); c.globalAlpha = was * k; for (let i = -2; i <= 2; i++) { const a = i * .42 - Math.PI / 2, R = h * .62 + 12 + at * 40; line(c, [[ax + Math.cos(a) * R, -h * .55 - 40 * k + Math.sin(a) * R], [ax + Math.cos(a) * (R + 13), -h * .55 - 40 * k + Math.sin(a) * (R + 13)]], 3, INK, .6); } c.globalAlpha = was; }
    if (tl === 'slip' && at < 1.6) { const d = Math.sign(p.q.ox) || p.dir; c.globalAlpha = was * .8 * (1 - smooth(at, 1, 1.6)); [0, 1].forEach(i => line(c, [[d * i * 12 - d * w * .3, 1 + i * 4], [ax - d * 6, 2 + i * 4]], 2.6, INK, .25)); c.globalAlpha = was; } // two marks in the wet ink
    if (tl === 'trip' && at > .31 && at < .8) { const u = (at - .31) / .49, d = p.dir; c.globalAlpha = was * (1 - u); [0, 1, 2].forEach(i => dot(c, ax + d * (w + 4 + u * (10 + i * 7)), -3 - i * 5 * u, 2.6 + i * .7, INK)); c.globalAlpha = was; }
    if (tl === 'scratch' && p.q.itch > .6) for (let i = 0; i < 3; i++) { const u = (t * 2.1 + i / 3) % 1; c.globalAlpha = was * (1 - u); const x = -p.dir * (6 + i * 5 + u * 16), y = -h * .7 - Math.sin(u * 3) * 12 + u * 16; line(c, [[x, y], [x - p.dir * 4, y + 3]], 1.6, INK, .5); } c.globalAlpha = was;
    if (tl === 'sulk' && at > .5) { const k = smooth(at, .5, .8) * (1 - smooth(at, p.tl.duration() - .9, p.tl.duration() - .5)), P = []; for (let i = 0; i < 26; i++) { const a = i * .9 + t * .6; P.push([Math.cos(a) * (7 + i % 5 * 2.4), -h - 18 + Math.sin(a * 1.13) * 9]); } c.globalAlpha = was * k; line(c, P, 1.9, INK, .5); c.globalAlpha = was; } // a scribble for a mood
    if (p.vol) { const v = p.vol, u = v.t; const n = v.mute ? 0 : 1 + Math.round(v.level * 3); for (let i = 0; i < n; i++) { const g = clamp(u * 5 - i * .6), o = (1 - smooth(u, .9, 1.5)) * g; if (o < .02) continue; c.globalAlpha = was * o; const R = 13 + i * 11 + g * 4, x = p.dir * w * .72, y = -h * .55, pts = [-.62, -.3, 0, .3, .62].map(b => [x + p.dir * Math.cos(b) * R, y + Math.sin(b) * R]); line(c, pts, 3.2, INK, .4); } c.globalAlpha = was; }
  }
  // On the head: x, y is the middle of the face, d half the distance between the eyes, r an eye.
  function head(c, p, h) {
    const q = p.q; if (q.gape > .04 && !BEAKED(p)) { const k = clamp(q.gape), R = h.r * .95, y = h.y + h.r + 2 + R * k * .7; c.save(); dot(c, h.x, y, R * (.5 + .34 * k) + 1.3, p.skin && p.skin.light ? INK : PAPER, R * k + 1.3); dot(c, h.x, y, R * (.5 + .34 * k), '#6b1f2a', R * k); dot(c, h.x, y + R * k * .48, R * .5 * k, '#ff8fa6', R * .4 * k); c.restore(); }
    if (q.blep > .04) { const k = q.blep, y = h.y + h.r + 7; c.save(); c.translate(h.x + 2.2, y); shape(c, [[[0, 0, 2.4], [0, 4.4 * k, 3.1]]], '#ff8fa6', { lw: 1.5, seed: 9, keep: 1 }); c.restore(); }
    if (p.vol && p.vol.mute) { const y = h.y + h.r + 6, k = 1 - smooth(p.vol.t, 1.2, 1.7); c.save(); c.globalAlpha *= k; [-1, 1].forEach(s => line(c, [[h.x - 7, y - 4 * s], [h.x + 7, y + 4 * s]], 3.4, INK, .8)); c.restore(); }
    if (q.stack > .02) for (let i = 0; i < Math.ceil(q.stack); i++) { const k = clamp(q.stack - i), y = h.top - 7 - i * 12.5 - (1 - k) * 34, x = h.x * .5 + Math.sin(p.t * 2 + i) * i * .8; shape(c, [[[x, y, 7.4]]], '#ff9a3d', { lw: 2, seed: 30 + i }); line(c, [[x, y - 7], [x + 3, y - 10]], 2.2, '#4fae5c', .6); }
    if (p.cross > .05) { const k = p.cross, x = h.x + h.w + 5, y = h.top - 3; [[0, 0], [7, 4], [2, 9]].forEach(([a, b], i) => line(c, [[x + a - 3 * k, y + b - 3 * k], [x + a, y + b], [x + a + (i - 1) * 3 * k, y + b + 4 * k]], 2.2 * k, '#dc3b34', .7)); }
    if (p.limp > .05) { const k = p.limp, x = h.x - h.w * .55, y = h.top + 3.5; line(c, [[x - 6 * k, y + 2], [x + 6 * k, y - 2]], 6.4 * k, INK, 1); line(c, [[x - 6 * k, y + 2], [x + 6 * k, y - 2]], 4.2 * k, '#f8d9b8', 1); dot(c, x, y, 1.1 * k, '#c49a72'); } // a plaster
    if (p.reel > .02) for (let i = 0; i < 4; i++) { const u = p.t * 5 + i * TAU / 4, x = h.x + Math.cos(u) * (h.w + 9), y = h.top - 5 + Math.sin(u) * 5, k = p.reel; line(c, [[x - 4 * k, y], [x + 4 * k, y]], 2.2, INK, .7); line(c, [[x, y - 4 * k], [x, y + 4 * k]], 2.2, INK, .7); }
  }

  /* ---------- deciding which reaction to show ----------
     Tell it what is known; it answers with one reaction, or null. Short peaks do nothing, and warnings are shown for a while, not for ever. */
  function senses() {
    let hot = 0, busy = false, wasCharging, charge = 0, low = 0, lowAt = -1e9, now = 0;
    return function tell(s, dt) {
      now += dt; const load = s.cpu === undefined || s.cpu === null ? 0 : s.cpu; hot = load > .85 ? hot + dt : load < .65 ? hot - dt * 1.5 : hot; hot = clamp(hot, 0, 8); if (hot >= 6) busy = true; if (hot <= .5) busy = false;
      if (s.battery !== undefined && s.battery !== null) { if (s.charging && wasCharging === false) charge = 12; wasCharging = !!s.charging; charge = s.charging ? Math.max(0, charge - dt) : 0; if (!s.charging && s.battery <= .15 && now - lowAt > 300) { lowAt = now; low = 14; } low = s.charging ? 0 : Math.max(0, low - dt); }
      if (s.focus) return { k: 'focus' }; if (charge) return { k: 'charge', level: s.battery }; if (low) return { k: 'low', level: s.battery }; if (busy) return { k: 'busy', level: load }; if (s.music) return { k: 'music', level: s.level === undefined ? .6 : s.level }; return null;
    };
  }

  Object.assign(Pets.Pet.prototype, { react(k, o) { return react(this, k, o); }, volume(l, was) { volume(this, l, was); }, perform(n) { return perform(this, n); } });
  root.Antics = { HABITS, WHO, MODES, REFLEXES, edge, reflex, about, of, kindOf, next, perform, react, holds, step, rough, daze, wake, under, over, head, senses, THINGS, likes, thought, dreamt, fixation };
  Pets.antics = root.Antics;
})(globalThis);
