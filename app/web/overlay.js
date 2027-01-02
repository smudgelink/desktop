(function () {
  const { clamp, lerp, line, dot, INK, TAU, damp } = Ink;
  const { Pet, SPECIES } = Pets;
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;
  const CFG = window.SMUDGEL_CONFIG || {};
  // On Windows and Linux the app draws by itself (native.js). Elsewhere this is a page with one canvas.
  const STAGE = window.SMUDGEL_STAGE || null;
  const Toys = window.Toys;
  const Guests = window.Guests;
  // Loudness, load and battery arrive as numbers from the app. They turn into a reaction here, with the same rules as on the website.
  const tell = Antics.senses();
  const REST = 150;
  let feel = {};
  let feltFor = 0;
  let shownFor = 0;
  let tiredFor = 0;
  let loud = null;

  const canvas = document.getElementById('live');
  const ctx = canvas.getContext('2d');

  // Desktop world coordinates in logical pixels relative to current monitor.
  const W = {
    W: 1280,
    H: 720,
    px: 640,
    py: 360,
    vx: 0,
    vy: 0,
    has: false,
    sv: 0,
    spot: '#ffcb3d',
    reduce: false,
    marks: [],
  };
  W.print = p => {
    const k = p.k.print;
    if (k && !W.reduce) {
      mark(k, p.x - p.dir * 6 * p.S, p.y, { s: p.S * p.u, a: Math.atan2(p.vy, p.vx || p.dir), life: 3.2 });
    }
  };
  W.scratch = () => {};
  W.web = (x, y, r, life = 6) => mark('web', x, y, { r, life });
  W.doodle = (x, y) => mark('doodle', x, y, { life: 9, seed: Math.random() * 9 });

  const VOICE = {
    cat: [620, 880],
    dog: [260, 180],
    mouse: [1900, 2300],
    rabbit: [340, 300],
    duck: [420, 340],
    frog: [150, 210],
    capybara: [300, 260],
    spider: [1200, 700],
    yours: [520, 780],
    made: [700, 940],
  };

  let state = null;
  let overlayMode = 'fullscreen';
  let offscreen = false;
  let benchEnabled = false;
  let file = null;
  let rig = null;
  let pet = null;
  let hidden = false;
  let tempHidden = false;
  let asleepReported = false;
  let asleepLooks = '';
  let sameFor = 0;
  let idleT = 0;
  let stage = 0;
  let ledgeY = null;
  let stepAt = 0;
  let mon = { x: 0, y: 0, w: 1280, h: 720, workY: 0, workH: 680, dpi: 1 };
  let screens = 1;
  let winOrigin = { x: 0, y: 0, w: 260, h: 240 };
  let lastMoved = { x: -1, y: -1, w: -1, h: -1 };
  let prevBtn = false;
  let downAt = null;
  let dragged = false;
  let strokes = [];
  let turn = null;
  let shookAt = 0;
  let lastPx = 0;
  let lastPy = 0;
  let audio = null;
  let switching = null;
  let lastBenchFlush = 0;
  let runMode = 'paused'; // 'active' | 'dozing' | 'paused'
  let dozeTimer = null;
  let lastDozeTick = 0;
  let walkingTotalFrames = 0;
  let asleepTotalFrames = 0;
  // The wheel: a running total from the app, what is not drawn yet, and how much came lately.
  let wheelAt = null;
  let wheelD = 0;
  let wheelLately = 0;
  let wheelSeen = 0;
  let toyPress = false;
  let marksT = 0;
  let ballDrawn = '';
  let flyShown = false;
  let friendShown = false;
  let cardShown = false;
  let cardPress = false;
  let pressedAt = -1e9;
  let catching = false;
  const walkingSamples = [];
  const asleepSamples = [];
  const SMALL_W = 260;
  const SMALL_H = 240;

  function flushBench(force = false) {
    if (!benchEnabled) return;
    if (!force && performance.now() - lastBenchFlush < 4000) return;
    lastBenchFlush = performance.now();
    invoke('report_bench_frames', {
      data: {
        mode: overlayMode,
        runMode,
        walkingTotalFrames,
        asleepTotalFrames,
        walkingSamples,
        asleepSamples,
      },
    }).catch(() => {});
  }

  function setRunMode(next) {
    if (runMode === next) return;
    runMode = next;
    gsap.ticker.remove(frame);
    if (dozeTimer) {
      clearInterval(dozeTimer);
      dozeTimer = null;
    }
    // How often the pointer has to be looked at: with every picture, now and then, or never.
    if (STAGE) STAGE.poll(next === 'active' ? 0 : next === 'dozing' ? (resting() ? 1000 : 100) : hidden ? -1 : 250);
    if (next === 'active') {
      invoke('set_overlay_sleeping', { sleeping: false }).catch(() => {});
      asleepReported = false;
      gsap.ticker.wake();
      gsap.ticker.add(frame);
    } else if (next === 'dozing') {
      invoke('set_overlay_sleeping', { sleeping: true }).catch(() => {});
      asleepReported = true;
      gsap.ticker.sleep();
      lastDozeTick = performance.now();
      dozeTimer = setInterval(() => {
        const now = performance.now();
        const ms = Math.max(1, now - lastDozeTick);
        lastDozeTick = now;
        stepFrame(ms, true);
      }, STAGE ? 200 : 83);
    } else {
      invoke('set_overlay_sleeping', { sleeping: true }).catch(() => {});
      asleepReported = true;
      gsap.ticker.sleep();
      // Out of sight it must never keep the clicks it took for the card.
      if (catching) {
        catching = false;
        invoke('catch_clicks', { on: false }).catch(() => {});
      }
      if (STAGE) {
        for (let i = 0; i < 6; i++) STAGE.hide(i);
        ballDrawn = '';
        flyShown = friendShown = cardShown = false;
      } else if (canvas.width && canvas.height) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    flushBench(true);
  }

  const resting = () => !!(state && state.settings.resting);
  const quiet = () => !resting() && !!(state && state.settings.focusUntil > Date.now());

  // Which reaction it shows now. Quiet time comes first. Music and a busy computer can last for hours, so it plays for a while and then has a break.
  function sense(dt) {
    feltFor += dt;
    tiredFor = Math.max(0, tiredFor - dt);
    if (feltFor < 0.2 || !pet || switching) return;
    const on = state.settings.reacts !== false && !resting();
    let r = tell({ ...(on ? feel : {}), focus: quiet() }, feltFor);
    if (r && (r.k === 'music' || r.k === 'busy')) {
      if (tiredFor) r = null;
      else if ((shownFor += feltFor) > 45) {
        shownFor = 0;
        tiredFor = REST;
        r = null;
      }
    } else shownFor = 0;
    feltFor = 0;
    if (!pet.react(r && r.k, r ? { level: r.level === undefined ? 0.6 : r.level } : undefined)) return;
    stage = 0;
    idleT = 0.3;
    ledgeY = null;
    asleepLooks = '';
  }

  function onFeel(next) {
    const was = loud;
    feel = next || {};
    if (typeof feel.volume !== 'number') return;
    loud = feel.volume;
    if (was === null || Math.abs(was - loud) < 0.015 || !pet || hidden || tempHidden || resting()) return;
    if (state.settings.sound && loud > 0) chirp(1.2);
    if (state.settings.reacts === false || W.reduce) return;
    // Asleep or lying down it first gets up, or nobody would see it swell.
    if (pet.asleep) onInput();
    pet.volume(loud, was);
  }
  const tenth = p => p.map(v => v / 10);
  const fixesOf = b => {
    const f = b.fixes;
    return f && {
      legs: f.legs && f.legs.map(tenth),
      eyes: f.eyes && f.eyes.map(tenth),
      tail: f.tail && tenth(f.tail),
    };
  };
  const rigOf = b => (b.animal === 'yours' ? Drawn.analyse(PetFile.unpack(b.strokes), fixesOf(b)) : null);
  const spotOf = b => (
    b.look && b.look.page && Looks.COLORS[b.look.page]
      ? Looks.ground(b.look.page)
      : b.animal === 'made'
        ? Pets.species(b.made).spot
        : (SPECIES[b.animal] ? SPECIES[b.animal].spot : '#ffcb3d')
  );

  function dressPet(p, f, g) {
    p.dress(PetFile.look(f.body), true, f.body.tune);
    if (f.body.animal === 'yours') {
      p.rig = g;
      if (p.gait !== f.body.gait) {
        p.gait = f.body.gait;
        p.hop = null;
        p.z = 0;
      }
    }
    return p;
  }

  function makePet(f, g) {
    const p = new Pet(f.body.animal, W, 1);
    return dressPet(p, f, g);
  }

  function chirp(k) {
    if (offscreen || !file || !state || !state.settings.sound) return;
    if (STAGE) {
      const pair = VOICE[file.body.animal] || VOICE.cat;
      STAGE.chirp(pair[0] * k, pair[1] * k);
      return;
    }
    try {
      audio = audio || new AudioContext();
      const o = audio.createOscillator();
      const g = audio.createGain();
      const pair = VOICE[file.body.animal] || VOICE.cat;
      const t = audio.currentTime;
      o.type = 'triangle';
      o.frequency.setValueAtTime(pair[0] * k, t);
      o.frequency.exponentialRampToValueAtTime(pair[1] * k, t + 0.13);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
      o.connect(g).connect(audio.destination);
      o.start(t);
      o.stop(t + 0.2);
    } catch {
      // no sound device
    }
  }

  function mark(kind, x, y, o = {}) {
    W.marks.push({ kind, x, y, t: 0, life: 5, ...o });
    if (W.marks.length > 60) W.marks.shift();
  }

  function stamp(c, kind) {
    if (kind === 'paw') {
      dot(c, 0, 0, 3.4, INK, 2.8);
      [-3.2, 0, 3.2].forEach(v => dot(c, 4.4 - Math.abs(v) * 0.3, v, 1.4));
    } else if (kind === 'web3' || kind === 'toes') {
      [-0.5, 0, 0.5].forEach(v => line(c, [[0, 0], [Math.cos(v) * 8, Math.sin(v) * 8]], 2.4));
    } else if (kind === 'long') {
      [-5, 5].forEach(v => dot(c, 0, v, 6.5, INK, 2.4));
    } else {
      dot(c, 0, 0, 1.9);
    }
  }

  function drawMarks(dt, ox, oy) {
    W.marks = W.marks.filter(m => (m.t += dt) < m.life);
    for (const m of W.marks) {
      const mx = m.x - ox;
      const my = m.y - oy;
      if (!STAGE && (mx < -100 || mx > canvas.clientWidth + 100 || my < -100 || my > canvas.clientHeight + 100)) continue;
      const a = Math.min(1, (m.life - m.t) / 1.4);
      const grow = Math.min(1, m.t / 0.35);
      const s = m.s || 1;
      ctx.save();
      ctx.globalAlpha = a * 0.6;
      ctx.translate(mx, my);
      if (m.kind === 'web') {
        ctx.globalAlpha = a;
        const n = 9;
        for (let i = 0; i < n; i++) {
          const u = (i / n) * TAU + 0.2;
          line(ctx, [[0, 0], [Math.cos(u) * m.r * grow, Math.sin(u) * m.r * 0.72 * grow]], 1.4, INK, 0.5);
        }
        for (let k = 1; k <= 3; k++) {
          const q = (m.r * k) / 3.4 * grow;
          const pts = [];
          for (let i = 0; i < n; i++) {
            const u = (i / n) * TAU + 0.2;
            const v = ((i + 0.5) / n) * TAU + 0.2;
            pts.push([Math.cos(u) * q, Math.sin(u) * q * 0.72], [Math.cos(v) * q * 0.84, Math.sin(v) * q * 0.6]);
          }
          pts.push(pts[0]);
          line(ctx, pts, 1.2, INK, 0.7);
        }
      } else if (m.kind === 'doodle') {
        ctx.globalAlpha = a * 0.9;
        const k = clamp(m.t / 1.5);
        const pts = [];
        for (let i = 0; i <= 40 * k; i++) {
          const u = (i / 40) * TAU * 2;
          pts.push([Math.cos(u) * (5 + i * 0.36), Math.sin(u + m.seed) * (4 + i * 0.22)]);
        }
        if (pts.length > 2) line(ctx, pts, 2.6);
      } else {
        ctx.rotate(m.a || 0);
        ctx.scale(s, s);
        stamp(ctx, m.kind);
      }
      ctx.restore();
    }
  }

  function resizeCanvas() {
    const d = Math.min(2, devicePixelRatio || 1);
    const cw = Math.max(1, innerWidth);
    const ch = Math.max(1, innerHeight);
    if (canvas.width !== Math.round(cw * d) || canvas.height !== Math.round(ch * d)) {
      canvas.width = Math.round(cw * d);
      canvas.height = Math.round(ch * d);
    }
    canvas.d = d;
    canvas.cw = cw;
    canvas.ch = ch;
  }

  function taskbarTop() {
    // Top of taskbar or bottom edge in monitor-local logical coords.
    const bottom = mon.workY + mon.workH;
    // Without a taskbar below it, it stands high enough for its shadow.
    return clamp(bottom - 2, 120, W.H - Math.max(6, pet ? pet.reach().down : 0));
  }

  function settlePose(p) {
    p.f = p.dir;
    if (p.k.tick) {
      for (let i = 0; i < 40; i++) p.k.tick(p, 0.016);
    }
  }

  function parkPet() {
    if (!pet) return;
    pet.still = true;
    pet.S = 1;
    pet.dir = -1;
    pet.place(W.W * 0.78, taskbarTop());
    settlePose(pet);
  }

  function spawnPet(nextFile, fromPos) {
    const r = PetFile.read(nextFile);
    if (r.error) return;
    file = r.file;
    rig = rigOf(file.body);
    W.spot = spotOf(file.body);
    W.muse = file.id; // it thinks out loud, see antics.js
    if (pet && pet.tl) pet.tl.kill();
    pet = makePet(file, rig);
    window.__pet = pet; // for tools/stage-check.mjs
    stage = 0;
    idleT = 0;
    ledgeY = null;
    if (W.reduce) {
      parkPet();
      return;
    }
    const startX = fromPos ? fromPos.x : clamp(W.px + 120, 80, W.W - 80);
    const startY = fromPos ? fromPos.y : taskbarTop();
    pet.place(startX, startY);
    pet.kick(-6);
  }

  // "width height row from to row from to ...", see inkName in app.js.
  function nameOf(s) {
    const d = String(s || '').split(' ').map(Number);
    return d.length > 4 && d.every(n => n >= 0 && n < 1000) && d[0] && d[1] ? { w: d[0], h: d[1], d: d.slice(2) } : null;
  }

  function applyState(next) {
    const prevId = state ? state.activePetId : null;
    const prevFile = file;
    const wasResting = resting();
    state = next;
    overlayMode = next.overlayMode || 'fullscreen';
    offscreen = !!next.offscreen;
    benchEnabled = !!next.benchEnabled;
    hidden = !!next.hidden;
    W.reduce = !!next.reduceMotion;
    W.call = nameOf(next.settings.callInk);

    if (hidden) {
      Guests.end();
      if (pet && pet.tl) pet.tl.kill();
      setRunMode('paused');
      return;
    }

    if (wasResting !== resting() && pet && !W.reduce) {
      // Either way it has to get up first: to walk to its corner, or back to you.
      stage = 0;
      idleT = 0;
      ledgeY = null;
      pet.alert();
    }

    const r = PetFile.read(next.activePet);
    if (r.error) return;
    const changedPet = prevId !== null && prevId !== next.activePetId;
    if (changedPet) Guests.free();
    if (!pet || !prevFile) {
      spawnPet(r.file);
    } else if (changedPet && !W.reduce) {
      // Wake up before walking off (handles expiry while asleep).
      stage = 0;
      idleT = 0;
      ledgeY = null;
      pet.alert();
      // Old walks off, new walks in under 1 second (0.35s off + 0.35s in).
      const exitX = pet.x < W.W * 0.5 ? -80 : W.W + 80;
      const enterX = exitX < 0 ? -80 : W.W + 80;
      const targetY = clamp(pet.y, 120, taskbarTop());
      const incoming = r.file;
      switching = { phase: 'out', t: 0, exitX, targetY, enterX, incoming };
    } else if (r.file.body.animal === prevFile.body.animal) {
      // Same animal: live tuning update with no jump.
      file = r.file;
      rig = rigOf(file.body);
      W.spot = spotOf(file.body);
      dressPet(pet, file, rig);
      if (W.reduce) parkPet();
    } else {
      spawnPet(r.file);
    }
    if (!tempHidden && (offscreen || !document.hidden)) setRunMode('active');
  }

  function onInput() {
    if (resting()) return;
    idleT = 0;
    if (stage && pet) {
      stage = 0;
      ledgeY = null;
      if (!W.reduce) pet.alert();
    }
    if (!hidden && !tempHidden && (offscreen || !document.hidden) && runMode === 'dozing') {
      setRunMode('active');
    }
  }

  // A friend comes by, plays tag with your animal and is brought to your pointer (guests.js). Which one is a surprise; it is drawn in the same style as yours.
  function friend() {
    if (Guests.now || resting() || (!STAGE && overlayMode === 'small')) return;
    const kinds = [...Pets.order, ...Object.keys(Kinds.KINDS)].filter(k => k !== 'yours' && k !== file.body.animal && !(file.body.made && file.body.made.kind === k));
    const k = kinds[Math.floor(Math.random() * kinds.length)];
    // It is never saved, so its id is only its kind. PetFile.blank would ask for real random numbers, which this place without a page does not have.
    const body = Pets.order.includes(k) ? { animal: k } : { animal: 'made', made: Kinds.made(k) };
    const f = PetFile.read({ kind: 'pet', v: 2, id: k.replace(/\W/g, '').padEnd(22, '0'), body }).file;
    if (file.body.look.view) f.body.look.view = file.body.look.view;
    const own = { spot: { value: spotOf(f.body), writable: true }, muse: { value: f.id } };
    const make = (w, S) => dressPet(new Pet(f.body.animal, w, S), f, null);
    const face = make(Object.create(W, { spot: own.spot, has: { value: false }, print: { value() {} } }), 0.5);
    face.still = true;
    if (pet.treat) Treats.stop(pet);
    if (Toys) Toys.drop();
    if (pet.asleep) pet.alert();
    Guests.begin({ pet, guest: make(Object.create(W, own), pet.S * 0.88), face, W, floor: taskbarTop(), patience: 60, on: k2 => {
      if (k2 === 'tap') chirp(1.3);
      else if (k2 === 'card') chirp(1.1);
      else if (k2 === 'liked') chirp(1.5);
      else if (k2 === 'passed') chirp(0.8);
    } });
    if (runMode === 'dozing') setRunMode('active');
  }

  // A button on the friend's card. Both the card's own window and the pointer report a press, whichever comes first counts.
  function pressCard(k) {
    const now = performance.now();
    if (!k || now - pressedAt < 250) return;
    pressedAt = now;
    if (Guests.press(k) && k === 'stroke') chirp(1.2);
  }

  // From the menu, the settings page, or the break reminder. While nobody can see it, it is skipped; the reminder comes back by itself.
  function onTreat({ kind, asks }) {
    if (!pet || hidden || tempHidden || switching || (pet.mode && pet.mode.k === 'focus')) return;
    onInput();
    if (kind === 'friend') {
      friend();
      return;
    }
    Guests.free();
    if (Toys) Toys.drop();
    // A bed goes where the pointer comes to rest; the animal walks to it.
    if (Toys && !asks && Treats.BEDS.includes(kind) && W.has && !W.reduce && !resting()) {
      if (pet.treat) Treats.stop(pet);
      Toys.lay(kind, W, taskbarTop(), pet);
      if (runMode === 'dozing') setRunMode('active');
      return;
    }
    if (!pet.give(kind, taken => { idleT = 0; stage = 0; if (asks && taken) invoke('break_taken'); })) return;
    if (asks) chirp(1.2);
    if (runMode === 'dozing') setRunMode('active');
  }

  // Something scrolls: a standing animal holds on, as on the website. One that sleeps wakes only for a long turn, or nobody who reads would ever see it asleep.
  function roll(total) {
    const d = wheelAt === null ? 0 : total - wheelAt;
    wheelAt = total;
    if (!d || !pet || W.reduce || resting() || hidden || tempHidden || (pet.mode && pet.mode.k === 'focus')) return;
    const now = performance.now();
    wheelLately = wheelLately * Math.exp((wheelSeen - now) / 600) + Math.abs(d);
    wheelSeen = now;
    if (pet.asleep && wheelLately < 600) return;
    wheelD = clamp(wheelD + d, -600, 600);
    onInput();
  }

  // The pointer is on another screen, or this one changed its size. Every place that is remembered is told again from the new corner and in the new scale,
  // so the animal walks over from where it really was and a move across the border is one move.
  function cross(next) {
    const old = mon;
    const X = v => ((old.x + v) * old.dpi) / next.dpi - next.x;
    const Y = v => ((old.y + v) * old.dpi) / next.dpi - next.y;
    mon = next;
    W.W = mon.w;
    W.H = mon.h;
    if (W.has) {
      W.px = X(W.px);
      W.py = Y(W.py);
      lastPx = X(lastPx);
      lastPy = Y(lastPy);
    }
    if (downAt) downAt = [X(downAt[0]), Y(downAt[1])];
    W.marks.length = 0;
    if (STAGE) STAGE.hide(0);
    ledgeY = null;
    const floor = taskbarTop();
    if (switching) {
      switching.exitX = X(switching.exitX);
      switching.enterX = clamp(X(switching.enterX), -160, W.W + 160);
      switching.targetY = clamp(Y(switching.targetY), 90, floor);
    }
    if (pet) {
      const x = X(pet.x);
      const y = Y(pet.y);
      // Its picture is a window of its own and may hang over the border for a few steps. In a page it would be cut off, so there it starts inside.
      const over = STAGE && !W.reduce && !resting() ? 260 : -60;
      const inX = clamp(x, -over, W.W + over);
      const inY = clamp(y, over > 0 ? -over : 90, floor + Math.max(0, over));
      const vx = pet.vx * (old.dpi / next.dpi);
      const vy = pet.vy * (old.dpi / next.dpi);
      pet.place(inX, inY);
      // A leap under way and something it sits in are tied to places too.
      if (pet.leap) {
        pet.leap.x = inX;
        pet.leap.y = inY;
        pet.leap.X = X(pet.leap.X);
        pet.leap.Y = Y(pet.leap.Y);
      }
      if (pet.treat && pet.treat.x !== undefined) {
        pet.treat.x = clamp(X(pet.treat.x), 60, W.W - 60);
        pet.treat.y = clamp(Y(pet.treat.y), 90, floor);
      }
      if (inX === x && inY === y) {
        pet.vx = vx;
        pet.vy = vy;
      }
    }
    if (Toys) Toys.cross(X, Y, W, floor);
    Guests.cross(X, Y, W, floor);
  }

  function handlePlatformTick(snap) {
    if (!state) return;
    if (typeof snap.scroll === 'number') roll(snap.scroll);
    const dpi = snap.dpiScale || 1;
    const newMon = {
      x: snap.monX / dpi,
      y: snap.monY / dpi,
      w: Math.max(320, snap.monW / dpi),
      h: Math.max(240, snap.monH / dpi),
      workY: (snap.workY - snap.monY) / dpi,
      workH: Math.max(160, snap.workH / dpi),
      dpi,
    };
    // While it rests it stays on its own screen, wherever the pointer goes.
    // When a screen is taken away it comes to the one with the pointer, or it would rest where nobody can see it.
    const gone = (snap.screens || 1) < screens;
    screens = snap.screens || 1;
    const otherScreen = Math.abs(newMon.x * dpi - mon.x * mon.dpi) > 1 || Math.abs(newMon.y * dpi - mon.y * mon.dpi) > 1;
    const resized = Math.abs(newMon.w - mon.w) > 1 || Math.abs(newMon.h - mon.h) > 1 || newMon.dpi !== mon.dpi;
    const elsewhere = resting() && W.has && otherScreen && !gone;
    if (!elsewhere && W.has && (otherScreen || resized)) cross(newMon);
    else if (!elsewhere) mon = newMon;
    W.W = mon.w;
    W.H = mon.h;

    if (typeof snap.reduceMotion === 'boolean' && snap.reduceMotion !== W.reduce) {
      W.reduce = snap.reduceMotion;
      if (pet) {
        if (W.reduce) parkPet();
        else pet.still = false;
      }
    }

    const hideNow =
      hidden ||
      (state.settings.hideInFullscreen && snap.fullscreenActive) ||
      (state.settings.hideWhileTyping && snap.likelyTyping);
    tempHidden = hideNow;
    if (hideNow) {
      setRunMode('paused');
    } else if (runMode === 'paused' && pet && (offscreen || !document.hidden)) {
      setRunMode('active');
    }

    if (!snap.pointerOk) {
      return;
    }

    const px = snap.pointerX / mon.dpi - mon.x;
    const py = snap.pointerY / mon.dpi - mon.y;
    const moved = !W.has || Math.hypot(px - W.px, py - W.py) >= 1.5;

    if (moved) {
      const dx = px - W.px;
      const first = !W.has;
      W.px = px;
      W.py = py;
      W.has = true;
      onInput();
      if (downAt && !dragged && Math.hypot(px - downAt[0], py - downAt[1]) > 12) {
        dragged = true;
        if (pet && !W.reduce) pet.grab();
      }
      if (!first && Math.abs(dx) >= 2) {
        const d = Math.sign(dx);
        const now = performance.now();
        if (!turn || turn.d !== d) {
          if (turn && turn.n > 46) {
            strokes = strokes.filter(v => now - v < 1000);
            strokes.push(now);
          }
          turn = { d, n: 0 };
        }
        turn.n += Math.abs(dx);
        // Circles are not a shake: they make it dizzy (antics.js).
        const round = pet && (pet.dizzy || pet.woozy || Math.abs(pet.swirl || 0) > 7);
        if (strokes.length >= 4 && now - shookAt > 2600 && !downAt && !toyPress && !round && !resting()) {
          shookAt = now;
          strokes = [];
          if (pet && !W.reduce) {
            pet.shake();
            chirp(1.5);
          }
        }
      }
    }

    // Button click / drag tracking without blocking clicks.
    const btn = !!snap.buttonDown;
    if (btn && !prevBtn) {
      dragged = false;
      const key = Guests.over(px, py, W);
      if (key) {
        cardPress = true;
        pressCard(key);
      } else if (Toys && Toys.ball && Toys.ball.held) toyPress = true;
      else if (!resting()) downAt = [px, py];
    } else if (!btn && prevBtn && (cardPress || toyPress || !downAt)) {
      toyPress = cardPress = false;
    } else if (!btn && prevBtn) {
      const wasDragged = dragged;
      downAt = null;
      dragged = false;
      if (pet && pet.held) {
        pet.release();
      } else if (!wasDragged && pet && !tempHidden) {
        onInput();
        if (W.reduce && pet.treat) {
          if (pet.touches(px, py)) {
            pet.treat.taken = true;
            Treats.stop(pet);
          }
        } else if (W.reduce) {
          const q = pet.q;
          const s = q.loaf ? 0 : q.sit ? 2 : 1;
          q.sleep = q.dream = 0;
          q.sit = s === 1 ? 1 : 0;
          q.loaf = s === 2 ? 1 : 0;
        } else {
          pet.click(px, py);
          chirp(1);
        }
      }
    }
    prevBtn = btn;
  }

  function aim() {
    if (!pet) return;
    if (switching) {
      if (switching.phase === 'out') {
        pet.tx = switching.exitX;
        pet.ty = switching.targetY;
        pet.lead = 1;
        pet.level = false;
        return;
      } else {
        pet.tx = clamp(W.px + 80, 70, W.W - 70);
        pet.ty = clamp(W.py + 34, 90, taskbarTop());
        pet.lead = 1;
        pet.level = false;
        return;
      }
    }

    const S = pet.S;
    const h = pet.k.high * pet.u * S;
    const half = 44 * S;
    let x;
    let y;
    let follow = false;
    const lure = Guests.lure(pet, taskbarTop()) || (Toys && idleT < 8 ? Toys.lure(pet, taskbarTop()) : null);
    if (resting() || (pet.mode && pet.mode.k === 'focus')) {
      x = W.W - half - 30;
      y = taskbarTop();
    } else if (lure) {
      follow = true;
      [x, y] = lure;
    } else if (ledgeY !== null) {
      x = clamp(pet.x, half + 20, W.W - half - 20);
      y = ledgeY;
    } else if (!W.has) {
      x = W.W * 0.78;
      y = taskbarTop();
    } else {
      follow = true;
      [x, y] = Pets.heel(pet, W);
    }
    x = clamp(x, half, W.W - half);
    y = clamp(y, h + 6, taskbarTop());
    pet.tx = x;
    pet.ty = y;
    pet.lead = follow ? pet.keen : 0;
    pet.level = false;
  }

  function idle(dt) {
    if (!pet || switching) return;
    idleT += dt * pet.rush;
    // What it was given, it finishes first. With a friend there is no time to doze off either.
    if (pet.treat || Guests.mine()) {
      stage = 0;
      idleT = Math.min(idleT, 1);
      return;
    }
    if (resting()) {
      if (pet.asleep) idleT = Math.max(idleT, 20);
      else if (!pet.tl && Math.hypot(pet.tx - pet.x, pet.ty - pet.y) < 16) {
        stage = 4;
        pet.sleep();
      }
      return;
    }
    // A reaction is a performance of its own; waiting starts after it.
    if (pet.mode) {
      stage = 0;
      idleT = Math.min(idleT, 1);
      return;
    }
    const near = Math.hypot(pet.tx - pet.x, pet.ty - pet.y) < 60 * pet.S;
    if (stage === 0 && idleT > 2.2 && near && !pet.tl) {
      stage = 1;
      pet.fidget(0);
    } else if (stage === 1 && idleT > 6 && !pet.tl) {
      stage = 2;
      Antics.perform(pet);
    } else if (stage === 2 && idleT > 11 && !pet.tl) {
      stage = 2.5;
      const r = Math.random();
      if (r < 0.35) pet.fidget(1);
      else Antics.perform(pet, r < 0.65 ? 'nod' : undefined);
    } else if (stage === 2.5 && idleT > 16 && !pet.tl) {
      stage = 3;
      pet.alert();
      ledgeY = taskbarTop();
    } else if (stage === 3 && idleT > 17 && near) {
      stage = 4;
      pet.sleep();
    }
  }

  // Draws each thing into its own small picture and puts it on the desktop.
  function paintStage(dt) {
    const s = pet.S * pet.u;
    // Asleep it barely moves. A picture that would look the same as the last one is not painted again; twice a second is enough for the dream above it.
    const looks = runMode === 'dozing' ? [Ink.boil, Math.round(pet.br * 6), Math.round(pet.blink * 8), Math.round(pet.x), Math.round(pet.y), mon.x, mon.y].join(' ') : '';
    sameFor += dt;
    if (looks && looks === asleepLooks && sameFor < 0.5) return;
    asleepLooks = looks;
    sameFor = 0;
    // A habit can take it sideways or hang a lamp above it; the picture grows for that and shrinks again.
    const more = pet.mode || pet.treat || pet.gone || pet.tl || pet.mk ? 90 * s : 0;
    const shade = pet.reach();
    const half = Math.max(120, pet.k.wide * 3.4 * s + 100, shade.side + 12) + Math.abs(pet.aside());
    const up = Math.max(160, pet.k.high * 1.9 * s + 110) + more;
    const low = pet.y + Math.max(36 * s, shade.down) + 24;
    // The spider's thread comes from the top edge of the screen.
    const high = pet.hang > 0.03 ? Math.min(-12, pet.y - up) : pet.y - (pet.z + pet.q.z) * s - up;
    STAGE.show(1, { x: pet.x - half, y: high, w: half * 2, h: low - high }, mon, c => pet.draw(c));

    // Footprints only fade, so they need far fewer pictures than the animal that makes them.
    marksT += dt;
    if (W.marks.length && marksT > 0.066) {
      const t = marksT;
      marksT = 0;
      let l = Infinity, u = Infinity, r = -Infinity, b = -Infinity;
      for (const m of W.marks) {
        const k = m.kind === 'web' ? m.r + 4 : m.kind === 'doodle' ? 28 : 14 * (m.s || 1);
        l = Math.min(l, m.x - k);
        u = Math.min(u, m.y - k);
        r = Math.max(r, m.x + k);
        b = Math.max(b, m.y + k);
      }
      STAGE.show(0, { x: l, y: u, w: r - l, h: b - u }, mon, () => drawMarks(t, 0, 0));
      if (!W.marks.length) STAGE.hide(0);
    }

    if (Toys.ball) {
      const q = Toys.ball;
      const key = `${q.x.toFixed(1)} ${q.y.toFixed(1)} ${q.a.toFixed(2)} ${mon.x} ${mon.y}`;
      if (key !== ballDrawn) STAGE.show(3, Toys.ballBox(), mon, Toys.drawBall);
      ballDrawn = key;
    } else if (ballDrawn) {
      STAGE.hide(3);
      ballDrawn = '';
    }
    if (Toys.soft()) {
      STAGE.show(2, Toys.softBox(), mon, Toys.drawSoft);
      flyShown = true;
    } else if (flyShown) {
      STAGE.hide(2);
      flyShown = false;
    }
    if (Guests.now) {
      STAGE.show(4, Guests.box(), mon, c => { Guests.now.p.draw(c); Guests.draw(c); });
      friendShown = true;
    } else if (friendShown) {
      STAGE.hide(4);
      friendShown = false;
    }
    if (Guests.shown()) {
      STAGE.show(5, Guests.cardAt(W), mon, c => Guests.drawCard(c, W));
      cardShown = true;
    } else if (cardShown) {
      STAGE.hide(5);
      cardShown = false;
    }
  }

  // The friend, for one picture. In a page every click goes through to what is below, except while the pointer is on the card.
  function visit(dt) {
    if (Guests.mine() && (resting() || (pet.mode && pet.mode.k === 'focus'))) Guests.free();
    Guests.step(dt, W, pet, taskbarTop());
    const v = Guests.now;
    if (v && !v.calm) v.p.update(dt);
    const on = v ? Guests.over(W.px, W.py, W) : null;
    if (v) v.hover = on;
    if (!STAGE && !!on !== catching) {
      catching = !!on;
      invoke('catch_clicks', { on: catching }).catch(() => {});
    }
  }

  // In the web view nothing can be picked up, because every click goes through to what is below. The other toys work there too.
  const toyHere = () => { const k = state.settings.toy || 'none'; return !STAGE && k === 'ball' ? 'none' : k; };

  function frame(time, ms) {
    stepFrame(ms, false);
  }

  function stepFrame(ms, fromDozeTimer) {
    const t0 = performance.now();
    // Hidden: do not draw at all.
    if (hidden || tempHidden || (!offscreen && document.hidden) || !pet) {
      setRunMode('paused');
      return;
    }

    const dozing = !W.reduce && pet.asleep && pet.q.dream > 0.98 && !switching && idleT > 18 && !pet.mode && !pet.treat && !pet.gone && !pet.vol && !Guests.now && !W.marks.length && !(Toys && Toys.busy());
    if (dozing && !fromDozeTimer) {
      setRunMode('dozing');
      return;
    }
    // It still listens while it sleeps, or music could never wake it.
    if (dozing) sense(clamp(ms / 1000, 0.001, 0.5));
    if ((!dozing || pet.mode || pet.treat) && fromDozeTimer) {
      setRunMode('active');
      return;
    }

    const dt = clamp(ms / 1000, 0.001, dozing ? 0.2 : 0.04);
    if (!W.reduce) Ink.simmer(dt, pet.asleep ? 1 : clamp(1 - Math.hypot(pet.vx, pet.vy) / 60));

    if (!W.has) {
      lastPx = W.px;
      lastPy = W.py;
    }
    Pets.pace(W, (W.px - lastPx) / dt, (W.py - lastPy) / dt, dt);
    if (Math.hypot(W.px - lastPx, W.py - lastPy) > 420) W.vx = W.vy = 0;
    lastPx = W.px;
    lastPy = W.py;
    // A notch arrives all at once; a page would take a moment to move that far, so it is handed out over a few pictures.
    const part = wheelD * (1 - Math.exp(-14 * dt));
    wheelD = Math.abs(wheelD) < 2 ? 0 : wheelD - part;
    W.sv = damp(W.sv, part / dt, 11, dt);
    if (Math.abs(W.sv) < 2) W.sv = 0;

    if (switching) {
      switching.t += dt;
      if (switching.phase === 'out') {
        pet.x = lerp(pet.x, switching.exitX, clamp(switching.t / 0.35));
        pet.dir = Math.sign(switching.exitX - pet.x) || 1;
        if (switching.t >= 0.35) {
          spawnPet(switching.incoming, { x: switching.enterX, y: switching.targetY });
          switching = { phase: 'in', t: 0 };
        }
      } else if (switching.phase === 'in' && switching.t >= 0.45) {
        switching = null;
      }
    }

    if (Toys) {
      Toys.set(resting() || W.reduce || !W.has ? 'none' : toyHere(), W, taskbarTop());
      if (Toys.step(dt, W, Guests.mine() ? null : pet, taskbarTop(), prevBtn, idleT)) chirp(1.35);
      if ((Toys.ball || Toys.bed) && Toys.busy()) onInput();
    }

    visit(dt);
    if (W.reduce) {
      sense(dt);
      idleT = Guests.now ? 0 : idleT + dt;
      if (resting()) idleT = 20;
      const q = pet.q;
      const ex = W.has ? W.px - pet.x : -1;
      const ey = W.has ? W.py - pet.y : 0;
      const l = Math.hypot(ex, ey) || 1;
      pet.lx = ex / l;
      pet.ly = ey / l;
      pet.blink = q.sleep;
      if (idleT > 14 && !pet.treat) {
        q.loaf = q.sleep = q.dream = 1;
        q.sit = 0;
        stage = 4;
      }
    } else {
      sense(dt);
      aim();
      idle(dt);
      pet.update(dt);
      const st = Math.floor(pet.phase * 2);
      if (st !== stepAt) {
        stepAt = st;
        if (pet.go > 0.4 && pet.z < 2 && !pet.hop && pet.air < 0.3) W.print(pet);
      }
    }

    if (STAGE) {
      paintStage(dt);
      // Nothing moves quickly while it stands or sits, so half the pictures are enough.
      const hush = !!pet.mode && pet.mode.k === 'focus';
      const calm = !pet.tl && !W.sv && !switching && !Toys.busy() && !Guests.busy() && Math.hypot(pet.vx, pet.vy) < 3 && (hush || Math.hypot(W.vx, W.vy) < 3) && !pet.hop && !pet.leap && pet.z < 0.5;
      STAGE.pace(W.reduce ? 8 : calm ? (hush ? 12 : 30) : 60);
      if (benchEnabled) bench(dozing, ms, t0);
      return;
    }

    resizeCanvas();
    let ox = 0;
    let oy = 0;
    if (overlayMode === 'small') {
      const targetX = clamp(pet.x - SMALL_W / 2, 0, Math.max(0, W.W - SMALL_W));
      const targetY = clamp(pet.y - SMALL_H + 34, 0, Math.max(0, W.H - SMALL_H));
      ox = targetX;
      oy = targetY;
      winOrigin.x = targetX;
      winOrigin.y = targetY;
      const px = Math.round((mon.x + targetX) * mon.dpi);
      const py = Math.round((mon.y + targetY) * mon.dpi);
      const pw = Math.round(SMALL_W * mon.dpi);
      const ph = Math.round(SMALL_H * mon.dpi);
      if (Math.abs(px - lastMoved.x) >= 1 || Math.abs(py - lastMoved.y) >= 1 || pw !== lastMoved.w || ph !== lastMoved.h) {
        lastMoved = { x: px, y: py, w: pw, h: ph };
        invoke('move_overlay_rect', { x: px, y: py, w: pw, h: ph }).catch(() => {});
      }
    }

    ctx.setTransform(canvas.d, 0, 0, canvas.d, 0, 0);
    // Everything is wiped for every picture. Wiping only a box around the last one left pieces of legs and thread behind whenever a habit, a dance or a fast turn reached outside it.
    ctx.clearRect(0, 0, canvas.cw + 1, canvas.ch + 1);
    drawMarks(dt, ox, oy);
    ctx.save();
    ctx.translate(-ox, -oy);
    if (Toys && Toys.soft() && overlayMode !== 'small') Toys.drawSoft(ctx);
    pet.draw(ctx);
    if (Guests.now) {
      Guests.now.p.draw(ctx);
      Guests.draw(ctx);
      if (Guests.shown()) Guests.drawCard(ctx, W);
    }
    ctx.restore();

    if (benchEnabled) bench(dozing, ms, t0);
  }

  function bench(dozing, ms, t0) {
    const drawMs = performance.now() - t0;
    if (dozing) {
      asleepTotalFrames++;
      asleepSamples.push({ dt: +ms.toFixed(2), drawMs: +drawMs.toFixed(2) });
      if (asleepSamples.length > 1000) asleepSamples.shift();
    } else {
      walkingTotalFrames++;
      // gap: how far the animal is from the pointer. speed: how fast the pointer goes.
      walkingSamples.push({ dt: +ms.toFixed(2), drawMs: +drawMs.toFixed(2), gap: +Math.hypot(W.px - pet.x, W.py - pet.y).toFixed(1), speed: Math.round(Math.hypot(W.vx, W.vy)), t: Math.round(t0), px: Math.round(W.px), x: +pet.x.toFixed(1) });
      if (walkingSamples.length > 1500) walkingSamples.shift();
    }
    flushBench(false);
  }

  async function boot() {
    resizeCanvas();
    const initial = await invoke('get_app_state');
    applyState(initial);
    if (initial.initialSnap && initial.initialSnap.pointerOk) {
      handlePlatformTick(initial.initialSnap);
    }
    await listen('state-changed', ev => applyState(ev.payload));
    await listen('platform-tick', ev => handlePlatformTick(ev.payload));
    await listen('toy-grab', () => {
      if (!Toys || !Toys.ball || tempHidden) return;
      Toys.grab();
      downAt = null;
      dragged = false;
      toyPress = true;
      onInput();
    });
    await listen('card-touch', () => pressCard(Guests.over(W.px, W.py, W)));
    await listen('feel', ev => onFeel(ev.payload));
    await listen('treat', ev => onTreat(ev.payload));
    document.addEventListener('visibilitychange', () => {
      if (offscreen) return;
      if (document.hidden) setRunMode('paused');
      else if (!hidden && !tempHidden && pet) setRunMode('active');
    });
    addEventListener('resize', resizeCanvas);
    gsap.ticker.lagSmoothing(500, 33);
    if (!hidden && !tempHidden && (offscreen || !document.hidden) && pet) setRunMode('active');
  }

  boot().catch(e => console.error(e));
})();
