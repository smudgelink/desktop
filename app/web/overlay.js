(function () {
  const { clamp, lerp, line, dot, INK, TAU, damp } = Ink;
  const { Pet, SPECIES } = Pets;
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;
  const CFG = window.SMUDGEL_CONFIG || {};
  // On Windows and Linux the app draws by itself (native.js). Elsewhere this is a page with one canvas.
  const STAGE = window.SMUDGEL_STAGE || null;
  const Toys = STAGE && window.Toys;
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
  let prevDirty = null;
  let forceFullClear = true;
  let toyPress = false;
  let marksT = 0;
  let ballDrawn = '';
  let flyShown = false;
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
      forceFullClear = true;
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
      if (STAGE) {
        for (let i = 0; i < 4; i++) STAGE.hide(i);
        ballDrawn = '';
        flyShown = false;
      } else if (canvas.width && canvas.height) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      prevDirty = null;
      forceFullClear = true;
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
      forceFullClear = true;
      prevDirty = null;
    }
    canvas.d = d;
    canvas.cw = cw;
    canvas.ch = ch;
  }

  function taskbarTop() {
    // Top of taskbar or bottom edge in monitor-local logical coords.
    const bottom = mon.workY + mon.workH;
    return clamp(bottom - 2, 120, W.H - 6);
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

    if (hidden) {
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
    if (!pet || !prevFile) {
      spawnPet(r.file);
    } else if (changedPet && !W.reduce) {
      // Wake up before walking off (handles expiry while asleep).
      stage = 0;
      idleT = 0;
      ledgeY = null;
      pet.alert();
      forceFullClear = true;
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
      forceFullClear = true;
      if (W.reduce) parkPet();
    } else {
      spawnPet(r.file);
      forceFullClear = true;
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

  function handlePlatformTick(snap) {
    if (!state) return;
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
    const elsewhere = resting() && W.has && (Math.abs(newMon.x - mon.x) > 1 || Math.abs(newMon.y - mon.y) > 1);
    const monChanged = !elsewhere && (Math.abs(newMon.x - mon.x) > 1 || Math.abs(newMon.y - mon.y) > 1 || Math.abs(newMon.w - mon.w) > 1);
    if (!elsewhere) mon = newMon;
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

    const px = snap.pointerX / dpi - mon.x;
    const py = snap.pointerY / dpi - mon.y;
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
        if (strokes.length >= 4 && now - shookAt > 2600 && !downAt && !toyPress && !resting()) {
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
      if (Toys && Toys.ball && Toys.ball.held) toyPress = true;
      else if (!resting()) downAt = [px, py];
    } else if (!btn && prevBtn && (toyPress || !downAt)) {
      toyPress = false;
    } else if (!btn && prevBtn) {
      const wasDragged = dragged;
      downAt = null;
      dragged = false;
      if (pet && pet.held) {
        pet.release();
      } else if (!wasDragged && pet && !tempHidden) {
        onInput();
        if (W.reduce) {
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

    if (monChanged && pet) {
      pet.place(clamp(pet.x, 60, W.W - 60), clamp(pet.y, 90, taskbarTop()));
    }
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
    const lure = Toys && idleT < 8 ? Toys.lure(pet, taskbarTop()) : null;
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
      if (Math.random() < 0.5) pet.fidget(1);
      else Antics.perform(pet);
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
    const more = pet.mode || pet.tl || pet.mk ? 90 * s : 0;
    const half = Math.max(120, pet.k.wide * 3.4 * s + 100) + Math.abs(pet.aside());
    const up = Math.max(160, pet.k.high * 1.9 * s + 110) + more;
    const top = pet.y - (pet.z + pet.q.z) * s;
    STAGE.show(1, { x: pet.x - half, y: top - up, w: half * 2, h: up + 36 * s + 24 }, mon, c => pet.draw(c));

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
  }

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

    const dozing = !W.reduce && pet.asleep && pet.q.dream > 0.98 && !switching && idleT > 18 && !pet.mode && !pet.vol && !W.marks.length && !(Toys && Toys.busy());
    if (dozing && !fromDozeTimer) {
      setRunMode('dozing');
      return;
    }
    // It still listens while it sleeps, or music could never wake it.
    if (dozing) sense(clamp(ms / 1000, 0.001, 0.5));
    if ((!dozing || pet.mode) && fromDozeTimer) {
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
      Toys.set(resting() || W.reduce || !W.has ? 'none' : state.settings.toy || 'none', W, taskbarTop());
      if (Toys.step(dt, W, pet, taskbarTop(), prevBtn, idleT)) chirp(1.35);
      if (Toys.ball && Toys.busy()) onInput();
    }

    if (W.reduce) {
      sense(dt);
      idleT += dt;
      if (resting()) idleT = 20;
      const q = pet.q;
      const ex = W.has ? W.px - pet.x : -1;
      const ey = W.has ? W.py - pet.y : 0;
      const l = Math.hypot(ex, ey) || 1;
      pet.lx = ex / l;
      pet.ly = ey / l;
      pet.blink = q.sleep;
      if (idleT > 14) {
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
      const calm = !pet.tl && !switching && !Toys.busy() && Math.hypot(pet.vx, pet.vy) < 3 && (hush || Math.hypot(W.vx, W.vy) < 3) && !pet.hop && !pet.leap && pet.z < 0.5;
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
    if (overlayMode === 'fullscreen' && !forceFullClear && W.marks.length === 0 && prevDirty) {
      ctx.clearRect(prevDirty.x, prevDirty.y, prevDirty.w, prevDirty.h);
    } else {
      ctx.clearRect(0, 0, canvas.cw, canvas.ch);
      forceFullClear = W.marks.length > 0;
    }
    drawMarks(dt, ox, oy);
    ctx.save();
    ctx.translate(-ox, -oy);
    pet.draw(ctx);
    ctx.restore();

    if (overlayMode === 'fullscreen') {
      const s = pet.S * pet.u;
      const sx = pet.x - ox;
      const sy = pet.y - oy - (pet.z + pet.q.z) * s;
      const dx = Math.max(120, pet.k.wide * 3.4 * s + 100);
      const dyTop = Math.max(160, pet.k.high * 1.9 * s + 110);
      const dyBot = 36 * s + 24;
      prevDirty = {
        x: Math.max(0, Math.floor(sx - dx)),
        y: Math.max(0, Math.floor(sy - dyTop)),
        w: Math.ceil(dx * 2),
        h: Math.ceil(dyTop + dyBot),
      };
    } else {
      prevDirty = null;
    }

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
    await listen('feel', ev => onFeel(ev.payload));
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
