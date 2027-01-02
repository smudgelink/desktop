(function () {
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;
  const dialog = window.__TAURI__.dialog;
  const CFG = window.SMUDGEL_CONFIG || {};
  const STUDIO_URL = typeof CFG.studioUrl === 'string' && CFG.studioUrl.trim() ? CFG.studioUrl.trim() : '';
  const GATE = CFG.ownDrawingGate && CFG.ownDrawingGate.enabled ? CFG.ownDrawingGate : null;
  const { Pet, SPECIES, order } = Pets;

  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  let state = null;
  let dict = {};
  let lang = 'en';
  let part = 'coat';
  let brush = null; // the colour last picked; a tap on the animal puts it on that part
  let partsKey = '';
  let syncParts = () => {};
  const past = [];
  let pastOf = '';
  let pastBody = '';
  let activeFile = null;
  let bigPet = null;
  let deleteArm = false;
  let deleteTimer = null;
  let pendingConflictText = null;
  let pendingConflictPath = null;
  let visitTick = null;
  let lastView = 'animals';
  // Only animals that are really on the screen are moved and drawn: not those on a hidden tab or further down the page.
  const seen = new Set();
  const watch = new IntersectionObserver(list => list.forEach(e => (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target))), { rootMargin: '40px' });
  const readyTiles = [];
  const userTiles = [];
  const paper = $('#paper');
  const pg = paper.getContext('2d');
  const bw = { spot: '#ffcb3d', rim: '#fffdf8', has: false, px: 0, py: 0, sv: 0, W: 300, H: 260, reduce: false };

  function petExtents(p) {
    const hasTopWear = !!(p.look && ['hat', 'crown', 'bow', 'flower'].includes(p.look.wear));
    const topBase = p.kind === 'yours' && p.rig ? Math.max(p.rig.H + 14, 72) : Math.max(p.k.high, 98);
    const topNeed = (topBase + (hasTopWear ? 38 : 14)) * p.u;
    const wideBase = p.kind === 'yours' && p.rig
      ? Math.max(p.rig.W + 26, 124)
      : p.kind === 'mouse'
        ? 168
        : Math.max(p.k.wide * 2.8, 138);
    const wideNeed = wideBase * p.u;
    return { topNeed, wideNeed, hasTopWear };
  }

  const josa = s => s.replace(/(.)\((.+?)\/(.+?)\)/g, (_, c, a, b) => {
    const k = c.charCodeAt(0) - 0xac00;
    let end = k >= 0 && k < 11172 ? k % 28 : /[178lr]/i.test(c) ? 8 : /[036mn]/i.test(c) ? 1 : 0;
    if (a === '으로' && end === 8) end = 0;
    return c + (end ? a : b);
  });

  function t(key, vars = {}) {
    let s = dict[key] ?? key;
    s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));
    return lang === 'ko' ? josa(s) : s;
  }

  function animalLabel(b) {
    if (!b) return '';
    if (b.animal === 'yours') return t('who.yours');
    const k = 'a.' + (b.animal === 'made' && b.made ? b.made.kind : b.animal);
    return dict[k] || k.slice(2).replace(/_/g, ' ');
  }

  function petTitle(file) {
    if (!file || !file.body) return '';
    if (file.body.name) return file.body.name;
    return animalLabel(file.body);
  }

  function spotOf(b) {
    if (!b) return '#ffcb3d';
    if (b.look && b.look.page && Looks.COLORS[b.look.page]) return Looks.ground(b.look.page);
    if (b.animal === 'made' && b.made) return Pets.species(b.made).spot;
    return SPECIES[b.animal] ? SPECIES[b.animal].spot : '#ffcb3d';
  }

  const tenth = p => p.map(v => v / 10);
  const rigOf = b => {
    if (!b || b.animal !== 'yours') return null;
    const f = b.fixes;
    const fixes = f && {
      legs: f.legs && f.legs.map(tenth),
      eyes: f.eyes && f.eyes.map(tenth),
      tail: f.tail && tenth(f.tail),
    };
    return Drawn.analyse(PetFile.unpack(b.strokes), fixes);
  };

  function makePet(file, w, sized = true) {
    const p = new Pet(file.body.animal, w, 1);
    p.dress(PetFile.look(file.body), sized, file.body.tune);
    if (file.body.animal === 'yours') {
      p.rig = rigOf(file.body);
      p.gait = file.body.gait;
    }
    return p;
  }

  function drawBrushRules() {
    $$('.brush-rule').forEach((c, idx) => {
      const w = Math.max(120, Math.round(c.clientWidth || 300));
      const h = 10;
      const d = Math.min(2, devicePixelRatio || 1);
      c.width = w * d;
      c.height = h * d;
      const g = c.getContext('2d');
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, w, h);
      const pts = [];
      const steps = Math.max(6, Math.round(w / 48));
      for (let i = 0; i <= steps; i++) {
        const x = (w * i) / steps;
        const y = 5 + (Ink.hash(i + idx * 17) - 0.5) * 2.2;
        pts.push([x, y]);
      }
      Ink.line(g, pts, 3, Ink.INK, 0.2);
    });
  }

  async function loadLang(code) {
    lang = ['en', 'zh', 'ko', 'ja'].includes(code) ? code : 'en';
    const [enRes, ownRes] = await Promise.all([
      fetch('lang/en.json').then(r => r.json()),
      lang === 'en' ? Promise.resolve({}) : fetch(`lang/${lang}.json`).then(r => r.json()),
    ]);
    dict = { ...enRes, ...ownRes };
    document.documentElement.lang = lang;
    $$('[data-t]').forEach(n => { n.textContent = t(n.dataset.t); });
    $$('[data-ph]').forEach(n => { n.placeholder = t(n.dataset.ph); });
    $$('[data-al]').forEach(n => { n.setAttribute('aria-label', t(n.dataset.al)); });
    if (window.AppHead) window.AppHead.setLang(lang, true);
    updateDynamicLabels();
    renderShelves();
    renderSettings();
    renderGateUi();
  }

  function cap(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  function updateDynamicLabels() {
    if (window.AppHead) {
      window.AppHead.setHidden(!!(state && state.hidden), state && state.hidden ? t('show') : t('hide'));
    }
    $$('#part-group .face').forEach(s => { if (s.dataset.k) s.textContent = partLabel(s.dataset.k); });
    showUndo();
    if (brush === null) $('#brush').textContent = t('brush.first');
    $$('#mood-group .face').forEach(s => { if (s.dataset.k) s.textContent = t('m.' + s.dataset.k); });
    $$('#style-group .face').forEach(s => { if (s.dataset.k) s.textContent = t('style.' + s.dataset.k); });
    $('#style-say').textContent = t('style.' + (activeFile?.body.look.view || 'ink') + '.say');
    $$('#eyes-group .face').forEach(s => { if (s.dataset.k) s.textContent = t('eyes.' + s.dataset.k); });
    $$('#looks .face').forEach(s => { s.textContent = t('ready.' + s.dataset.k); });
    $$('#wear-group .face').forEach(s => { if (s.dataset.k) s.textContent = cap(t('w.' + s.dataset.k)); });
    $$('#gait-group .face').forEach(s => { if (s.dataset.k) s.textContent = t('g.' + s.dataset.k); });
    $$('#swatches .sw').forEach(b => {
      b.setAttribute('aria-label', b.dataset.c ? t('c.' + b.dataset.c) : t('c.own'));
      b.title = b.dataset.c ? t('c.' + b.dataset.c) : t('c.own');
    });
    ['size', 'outline', 'follow', 'nerve'].forEach(k => {
      const l = $('#lbl-' + k);
      const lo = $('#lo-' + k);
      const hi = $('#hi-' + k);
      if (l) l.textContent = t('s.' + k);
      if (lo) lo.textContent = t(`s.${k}.lo`);
      if (hi) hi.textContent = t(`s.${k}.hi`);
    });
    const snd = $('#lbl-sound');
    if (snd) snd.textContent = t('s.sound');
    if (state) {
      $('#shelf-count').textContent = t('app.shelf.count', { n: state.pets.length, max: 200 });
    }
  }

  const partLabel = k => t('part.' + (k.startsWith('p:') ? k.slice(2) : k));

    function makeRadios(box, name, keys, getVal, onVal) {
      box.querySelectorAll('.chip').forEach(c => c.remove());
      keys.forEach(k => {
        const l = el('label', 'chip');
        const inp = el('input');
        inp.type = 'radio';
        inp.name = name;
        inp.value = k;
        const face = el('span', 'face');
        face.dataset.k = k;
        l.append(inp, face);
        inp.addEventListener('change', () => onVal(k));
        box.append(l);
      });
      return () => box.querySelectorAll('input').forEach(i => { i.checked = i.value === getVal(); });
    }

  // The ready-made looks of the studio, each shown on the animal that is out.
  let spots = {};
  let looksKey = '';
  const looks = Object.keys(Looks.READY).map(k => {
    const b = el('button');
    b.type = 'button';
    const c = el('canvas');
    const face = el('span', 'face');
    face.dataset.k = k;
    b.append(c, face);
    b.addEventListener('click', () => {
      editBody(x => Looks.dress(x.look, k, spots));
      $('#brush').textContent = t('ready.did', { l: t('ready.' + k) });
    });
    $('#looks').append(b);
    return { k, b, c, face };
  });

  function drawLooks() {
    if (!activeFile || !looks[0].c.clientWidth) return;
    const b = activeFile.body;
    const key = JSON.stringify([b.animal, b.made, b.look.view, b.look.size, (b.strokes || []).length, looks[0].c.clientWidth]);
    if (key === looksKey) return;
    looksKey = key;
    const d = Math.min(2, devicePixelRatio || 1);
    for (const o of looks) {
      const w = o.c.clientWidth;
      const h = o.c.clientHeight;
      const g = o.c.getContext('2d');
      const f = structuredClone(activeFile);
      Looks.dress(f.body.look, o.k, spots);
      o.c.width = w * d;
      o.c.height = h * d;
      const p = makePet(f, { spot: bw.spot, has: false, px: 0, py: 0, sv: 0, W: w, H: h, reduce: true }, false);
      p.still = true;
      const { topNeed, wideNeed } = petExtents(p);
      p.S = Math.min((h - 24) / topNeed, (w - 8) / wideNeed);
      p.place(w / 2, h - Math.max(10, p.reach().down));
      if (p.k.tick) for (let i = 0; i < 30; i++) p.k.tick(p, 0.016);
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, w, h);
      p.draw(g);
    }
  }

  // The name as rows of strokes, "width height row from to ...", because the animal's own picture is drawn without letters.
  function inkName(name) {
    if (!name) return '';
    const H = 26;
    const c = el('canvas');
    const g = c.getContext('2d', { willReadFrequently: true });
    const font = `700 20px ${getComputedStyle(document.body).fontFamily}`;
    g.font = font;
    const w = Math.min(400, Math.ceil(g.measureText(name).width) + 4);
    c.width = w;
    c.height = H;
    g.font = font;
    g.textBaseline = 'middle';
    g.fillText(name, 2, H / 2 + 1, w - 4);
    const px = g.getImageData(0, 0, w, H).data;
    const out = [w, H];
    for (let y = 0; y < H; y++) {
      for (let x = 0, from = -1; x <= w; x++) {
        const on = x < w && px[(y * w + x) * 4 + 3] > 110;
        if (on && from < 0) from = x;
        if (!on && from >= 0) { out.push(y, from, x); from = -1; }
      }
    }
    return out.length > 2 ? out.join(' ') : '';
  }

  // Only the parts this animal has are offered, read from the drawing itself.
  function buildParts() {
    const b = activeFile.body;
    const key = JSON.stringify([b.animal, b.made, b.gait, (b.strokes || []).length, b.fixes, !!(b.look.wear || []).length]);
    if (key === partsKey) return;
    partsKey = key;
    const p = makePet(activeFile, { ...bw, has: false }, true);
    p.still = true;
    p.S = 190 / Math.max(p.k.high, p.k.wide * 2) / p.u;
    p.place(150, 250);
    const has = Pets.partsOf(p, 300, 300);
    spots = has;
    const list = ['coat', ...Looks.PARTS.filter(k => has[k]).map(k => 'p:' + k), 'marks', 'eye_color', 'line_color', ...((b.look.wear || []).length ? ['wear_color'] : []), 'page'];
    if (!list.includes(part)) part = 'coat';
    syncParts = makeRadios($('#part-group'), 'part', list, () => part, k => {
      part = k;
      if (k.startsWith('p:')) flash(k.slice(2));
      syncSwatches();
      $('#brush').textContent = t('brush.part', { p: partLabel(k) });
    });
    $$('#part-group .face').forEach(s => { s.textContent = partLabel(s.dataset.k); });
  }

  function flash(k) {
    if (!bigPet) return;
    bigPet.flash(k);
    if (bw.reduce) {
      drawCanvases(0);
      setTimeout(() => { if (bigPet) bigPet.glowk = 0; drawCanvases(0); }, 420);
    }
  }

  function paint(where, k) {
    editBody(x => {
      const l = x.look;
      if (where === 'wear_color') {
        const w = (l.wear || [])[0] || { item: 'scarf' };
        l.wear = [k ? { item: w.item, color: k } : { item: w.item }];
      } else if (where.startsWith('p:')) {
        const p = { ...(l.parts || {}) };
        if (k) p[where.slice(2)] = k; else delete p[where.slice(2)];
        if (Object.keys(p).length) l.parts = p; else delete l.parts;
      } else {
        if (where === 'coat') delete l.parts;
        if (k) l[where] = k; else delete l[where];
      }
    });
    if (where.startsWith('p:')) flash(where.slice(2));
    $('#brush').textContent = t('brush.did', { p: partLabel(where), c: t(k ? 'c.' + k : 'c.own') });
  }

  function showUndo() {
    const b = $('#btn-undo');
    b.disabled = !past.length;
    b.firstElementChild.textContent = t(past.length > 1 ? 'undo.n' : 'undo.one', { n: past.length });
  }

  function undo() {
    const o = past.pop();
    if (!o) return;
    editBody(b => {
      for (const k of Object.keys(b)) if (k !== 'name') delete b[k];
      Object.assign(b, JSON.parse(o.body));
    }, true);
    $('#brush').textContent = t('undo.done');
  }

  function buildTuneControls() {

    buildTuneControls.syncRadios = [
      () => { buildParts(); syncParts(); },
      makeRadios($('#style-group'), 'style', ['ink', 'above'], () => (activeFile?.body.look.view || 'ink'), async k => {
        // A ready animal stays a ready animal: how those are drawn is a setting. One of your own carries it in its file.
        const ready = state.activePetId.startsWith('ready:');
        if (!ready) editBody(b => { if (k === 'ink') delete b.look.view; else b.look.view = k; });
        const next = await invoke('update_settings', { patch: { style: k } });
        if (ready) applyState(next);
        else { state.settings.style = next.settings.style; renderShelves(); updateDynamicLabels(); }
      }),
      makeRadios($('#mood-group'), 'mood', ['none', ...Object.keys(Looks.MOODS)], () => (activeFile?.body.look.mood || 'none'), k => {
        editBody(b => { if (k === 'none') delete b.look.mood; else b.look.mood = k; });
      }),
      makeRadios($('#wear-group'), 'wear', ['none', ...Looks.WEAR], () => (((activeFile?.body.look.wear || [])[0] || {}).item || 'none'), k => {
        editBody(b => {
          const c = ((b.look.wear || [])[0] || {}).color;
          if (k === 'none') delete b.look.wear;
          else b.look.wear = [c ? { item: k, color: c } : { item: k }];
        });
      }),
      makeRadios($('#eyes-group'), 'eyes', ['none', ...Looks.EYES], () => (activeFile?.body.look.eyes || 'none'), k => {
        editBody(b => { if (k === 'none') delete b.look.eyes; else b.look.eyes = k; });
      }),
      makeRadios($('#gait-group'), 'gait', PetFile.MOVES, () => (activeFile?.body.gait || 'walk'), k => {
        editBody(b => { b.gait = k; });
      }),
    ];

    const sw = $('#swatches');
    sw.textContent = '';
    ['', ...Object.keys(Looks.COLORS)].forEach(k => {
      const b = el('button', 'sw');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.c = k;
      const i = el('i');
      if (k) i.style.background = Looks.COLORS[k];
      b.append(i);
      b.addEventListener('click', () => {
        brush = k;
        paint(part, k);
      });
      sw.append(b);
    });

    const sliders = $('#sliders');
    sliders.textContent = '';
    ['size', 'outline', 'follow', 'nerve'].forEach(k => {
      const [, lo, hi] = PetFile.TUNE[k];
      const d = el('div', 'slide');
      const l = el('label');
      l.id = 'lbl-' + k;
      l.htmlFor = 's-' + k;
      const inp = el('input');
      inp.type = 'range';
      inp.id = 's-' + k;
      inp.min = String(lo);
      inp.max = String(hi);
      const loSpan = el('span', 'lo');
      loSpan.id = 'lo-' + k;
      const hiSpan = el('span', 'hi');
      hiSpan.id = 'hi-' + k;
      d.append(l, inp, loSpan, hiSpan);
      inp.addEventListener('input', () => {
        editBody(b => {
          b.tune[k] = +inp.value;
          if (k === 'size') delete b.look.size;
          if (k === 'outline') delete b.look.line;
        });
      });
      sliders.append(d);
    });

    const sndLabel = el('label', 'chip');
    const sndInp = el('input');
    sndInp.type = 'checkbox';
    sndInp.id = 's-sound';
    const sndFace = el('span', 'face');
    sndFace.id = 'lbl-sound';
    sndLabel.append(sndInp, sndFace);
    sndInp.addEventListener('change', () => {
      editBody(b => { b.tune.sound = sndInp.checked; });
      invoke('update_settings', { patch: { sound: sndInp.checked } }).catch(() => {});
    });
    sliders.append(sndLabel);
  }

  function currentPartColor() {
    if (!activeFile) return '';
    const l = activeFile.body.look || {};
    if (part === 'wear_color') return ((l.wear || [])[0] || {}).color || '';
    if (part.startsWith('p:')) return (l.parts || {})[part.slice(2)] || '';
    return l[part] || '';
  }

  function syncSwatches() {
    const col = currentPartColor();
    $$('#swatches .sw').forEach(b => {
      const checked = b.dataset.c === col;
      b.setAttribute('aria-checked', String(checked));
      b.tabIndex = checked ? 0 : -1;
    });
  }

  function syncTuneControls() {
    if (!activeFile) return;
    ownPast();
    showUndo();
    if (buildTuneControls.syncRadios) buildTuneControls.syncRadios.forEach(fn => fn());
    syncSwatches();
    ['size', 'outline', 'follow', 'nerve'].forEach(k => {
      const inp = $('#s-' + k);
      if (inp) inp.value = String(activeFile.body.tune[k]);
    });
    const snd = $('#s-sound');
    if (snd) snd.checked = !!activeFile.body.tune.sound;
    $('#gait-group').hidden = activeFile.body.animal !== 'yours';
    drawLooks();
  }

  function setStatus(msg) {
    $('#pet-status').textContent = msg;
  }

  let saveTimer = null;
  const bare = b => JSON.stringify({ ...b, name: undefined });
  // The steps back belong to one animal. Its id changes at the first save, so unchanged contents count as the same one.
  function ownPast() {
    if (pastOf === activeFile.id) return;
    if (bare(activeFile.body) === pastBody) pastOf = activeFile.id;
    else past.length = 0;
  }
  function editBody(fn, undoing) {
    if (!activeFile) return;
    ownPast();
    const prevFp = PetFile.fingerprint(activeFile.body);
    const before = bare(activeFile.body);
    const slider = document.activeElement && document.activeElement.type === 'range' ? document.activeElement.id : '';
    fn(activeFile.body);
    // One pull on a slider is one step back, however many values it passed.
    const last = past[past.length - 1];
    if (!undoing && bare(activeFile.body) !== before && !(slider && last && last.slider === slider)) {
      past.push({ body: before, slider });
      if (past.length > 80) past.shift();
    }
    const r = PetFile.read(activeFile);
    if (r.error) return;
    activeFile = r.file;
    pastOf = activeFile.id;
    pastBody = bare(activeFile.body);
    if (activeFile.proof && PetFile.fingerprint(activeFile.body) !== prevFp) {
      activeFile.parent = prevFp;
      delete activeFile.proof;
    }
    applySpot();
    renewBigPet();
    syncTuneControls();
    updateSignLine();

    clearTimeout(saveTimer);
    const toSave = activeFile;
    saveTimer = setTimeout(async () => {
      try {
        const next = await invoke('save_pet_edit', { file: toSave });
        applyState(next, true);
        showUndo();
      } catch (e) {
        setStatus(e === 'limit' ? t('app.err.limit') : t('app.err.save'));
      }
    }, 80);
  }

  function applySpot() {
    const col = spotOf(activeFile && activeFile.body);
    bw.spot = col;
    document.documentElement.style.setProperty('--spot', col);
  }

  function sizeBigSheet() {
    const d = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, paper.clientWidth);
    const h = Math.max(1, paper.clientHeight);
    paper.width = w * d;
    paper.height = h * d;
    bw.W = w;
    bw.H = h;
    paper.d = d;
    if (bigPet) {
      const { topNeed, wideNeed } = petExtents(bigPet);
      const botPad = Math.max(24, Math.round(h * 0.14));
      const topPad = 16;
      const sidePad = 28;
      const fitCap = Math.min((h - botPad - topPad) / topNeed, (w - sidePad) / wideNeed);
      const k = bigPet.k;
      const target = Math.min((h * 0.62) / (k.high * k.size), (w * 0.36) / (k.wide * k.size));
      bigPet.S = Math.min(fitCap, target * (bigPet.u / k.size));
      bigPet.place(w / 2, h - Math.max(botPad, bigPet.reach().down));
      if (bw.reduce && bigPet.k.tick) {
        for (let i = 0; i < 40; i++) bigPet.k.tick(bigPet, 0.016);
      }
      drawCanvases(0);
    }
  }

  function renewBigPet() {
    if (!activeFile) return;
    bigPet = makePet(activeFile, bw, true);
    bigPet.still = true;
    if (activeFile.body.animal !== 'yours' && brush === null) bigPet.q.sit = 1; // stands up once it is being painted
    sizeBigSheet();
  }

  function updateSignLine() {
    const elSign = $('#sign-status');
    if (!activeFile) {
      elSign.textContent = '';
      elSign.hidden = true;
      return;
    }
    const isSigned = !!(activeFile.proof && activeFile.proof.tx);
    const changed = !isSigned && !!activeFile.parent;
    if (isSigned) {
      elSign.textContent = t('app.pet.signed');
      elSign.hidden = false;
    } else if (changed) {
      elSign.textContent = t('app.pet.changed');
      elSign.hidden = false;
    } else {
      elSign.textContent = '';
      elSign.hidden = true;
    }
  }

  function createShelfTile(container, id, file, labelText, checked) {
    const b = el('button', 'shelf-item');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(checked));
    const c = el('canvas');
    const face = el('span', 'face', labelText);
    b.append(c, face);
    b.addEventListener('click', async () => {
      try {
        const next = await invoke('select_pet', { id });
        applyState(next);
        if (state && !state.settings.firstRunDone) {
          const u = await invoke('update_settings', { patch: { firstRunDone: true } });
          applyState(u);
        }
      } catch {
        setStatus(t('app.err.unknown'));
      }
    });
    container.append(b);
    const w = { spot: bw.spot, has: false, px: 0, py: 0, sv: 0, W: 120, H: 100, reduce: bw.reduce };
    const p = makePet(file, w, false);
    p.still = true;
    if (file.body.animal !== 'yours') p.q.sit = 1;
    watch.observe(c);
    return { b, c, g: c.getContext('2d'), w, p };
  }

  function renderShelves() {
    if (!state) return;
    for (const tile of [...readyTiles, ...userTiles]) {
      watch.unobserve(tile.c);
      seen.delete(tile.c);
    }
    const readyBox = $('#ready-shelf');
    readyBox.textContent = '';
    readyTiles.length = 0;

    order.forEach(k => {
      const id = 'ready:' + k;
      const blank = PetFile.blank(k);
      if (state.settings.style === 'above') blank.body.look.view = 'above';
      const tile = createShelfTile(readyBox, id, blank, cap(t('a.' + k)), state.activePetId === id);
      readyTiles.push(tile);
    });

    const userBox = $('#user-shelf');
    userBox.textContent = '';
    userTiles.length = 0;
    const hasUsers = state.pets && state.pets.length > 0;
    $('#user-shelf-block').hidden = !hasUsers;
    if (hasUsers) {
      state.pets.forEach(sum => {
        const r = PetFile.read(sum.file);
        if (r.error) return;
        const label = sum.name || animalLabel(r.file.body);
        const tile = createShelfTile(userBox, sum.id, r.file, label, state.activePetId === sum.id);
        userTiles.push(tile);
      });
    }
    sizeTiles();
  }

  function sizeTiles() {
    const d = Math.min(2, devicePixelRatio || 1);
    for (const tile of [...readyTiles, ...userTiles]) {
      const w = Math.max(40, tile.c.clientWidth || 72);
      const h = Math.max(48, tile.c.clientHeight || 104);
      tile.c.width = w * d;
      tile.c.height = h * d;
      tile.d = d;
      tile.cw = w;
      tile.ch = h;
      tile.w.W = w;
      tile.w.H = h;
      const { topNeed, wideNeed } = petExtents(tile.p);
      const botPad = Math.max(12, Math.round(h * 0.13));
      const topPad = 8;
      const sidePad = 8;
      tile.p.S = Math.min(1.0, (h - botPad - topPad) / topNeed, (w - sidePad) / wideNeed);
      tile.p.place(w / 2, h - Math.max(botPad, tile.p.reach().down));
      if (bw.reduce && tile.p.k.tick) {
        for (let i = 0; i < 30; i++) tile.p.k.tick(tile.p, 0.016);
      }
    }
    drawCanvases(0);
  }

  function renderSettings() {
    if (!state) return;
    const s = state.settings;
    $('#set-autostart').checked = !!s.startWithComputer;
    $('#set-sound').checked = !!s.sound;
    if (document.activeElement !== $('#set-hotkey')) {
      $('#set-hotkey').value = s.hotkey || 'Ctrl+Alt+H';
    }
    $('#set-fullscreen').checked = !!s.hideInFullscreen;
    $('#set-typing').checked = !!s.hideWhileTyping;
    $('#set-capture').checked = !!s.showInScreenshots;
    $('#hotkey-status').textContent = state.hotkeyError === 'taken' ? t('app.set.hotkey.taken') : '';
    $('#wayland-note').hidden = !state.waylandUnsupported;
    $('#reduce-note').hidden = !state.reduceMotion;
    $('#set-rest').checked = !!s.resting;
    $('#set-reacts').checked = s.reacts !== false;
    $('#set-focus').checked = s.focusUntil > Date.now();
    $('#reacts-mac').hidden = state.os !== 'macos';
    $$('#toy-group input').forEach(i => { i.checked = i.value === (s.toy || 'none'); });
    $$('#toy-group .face').forEach(f => { f.textContent = t('app.toy.' + f.dataset.k); });
    $('#toy-hint').textContent = s.toy && s.toy !== 'none' ? t('app.toy.' + s.toy + '.hint') : '';
    $('#toy-group input[value=ball]').parentElement.hidden = state.os === 'macos';
    $$('#give-group .face').forEach(f => { f.textContent = t('app.tray.' + f.dataset.k); });
    $$('#break-group input').forEach(i => { i.checked = +i.value === (s.breakEvery || 0); });
    $$('#break-group .face').forEach(f => { f.textContent = +f.dataset.n ? t('app.set.break.n', { n: f.dataset.n }) : t('app.set.break.off'); });
    $$('#later-group input').forEach(i => { i.checked = +i.value === (s.breakLater || 10); });
    $$('#later-group .face').forEach(f => { f.textContent = t('app.set.later.n', { n: f.dataset.n }); });
    $('#later-group').hidden = !s.breakEvery;
    if (document.activeElement !== $('#set-call')) $('#set-call').value = s.callMe || '';
    $('#btn-apps').hidden = state.os !== 'windows';
    $('#off-how').textContent = t('app.off.how.' + (state.os === 'windows' ? 'win' : state.os === 'macos' ? 'mac' : 'linux'));
    $('#storage-path').textContent = t('app.off.where', { path: state.dataDir });
  }

  function renderGateUi() {
    const banner = $('#gate-banner');
    const sec = $('#gate-settings');
    const gateActive = !!(GATE || (state && state.gateEnabled));
    if (!gateActive || !state) {
      banner.hidden = true;
      sec.hidden = true;
      return;
    }

    const price = GATE ? GATE.priceUsd : state.gatePriceUsd;
    const validReceipt = !!(state.receipt && state.receipt.valid);
    sec.hidden = false;
    sec.textContent = '';
    const h = el('h3', '', t('gate.title'));
    const pPrice = el('p', 'hint', t('gate.price', { price }));
    const pNote = el('p', 'hint', validReceipt ? t('gate.unlocked') : t('gate.note'));
    const row = el('div', 'row');
    const btnImp = el('button', 'btn');
    btnImp.type = 'button';
    btnImp.append(el('span', 'face', t('gate.import')));
    const statusP = el('p', 'hint');
    btnImp.addEventListener('click', async () => {
      try {
        const picked = await dialog.open({
          multiple: false,
          filters: [{ name: 'Receipt JSON', extensions: ['json'] }],
        });
        if (!picked) return;
        const chk = await invoke('import_receipt_file', { path: String(picked) });
        statusP.textContent = chk.valid ? t('gate.ok') : (chk.reason || t('gate.bad'));
        if (chk.valid) {
          const next = await invoke('get_app_state');
          applyState(next);
        }
      } catch {
        statusP.textContent = t('gate.bad');
      }
    });
    row.append(btnImp);
    sec.append(h, pPrice, pNote, row, statusP);

    if (state.visitExpired) {
      banner.hidden = false;
      banner.textContent = t('gate.expired');
    } else if (!validReceipt && typeof state.visitRemainingSecs === 'number') {
      const leftSec = Math.max(0, state.visitRemainingSecs);
      const mm = Math.floor(leftSec / 60);
      const ss = String(leftSec % 60).padStart(2, '0');
      banner.hidden = false;
      banner.textContent = leftSec > 0 ? t('gate.visit', { time: `${mm}:${ss}` }) : t('gate.expired');
      if (!visitTick) {
        visitTick = setInterval(async () => {
          try {
            const fresh = await invoke('get_app_state');
            applyState(fresh, true);
            if (!fresh.gateEnabled || (fresh.receipt && fresh.receipt.valid) || typeof fresh.visitRemainingSecs !== 'number') {
              clearInterval(visitTick);
              visitTick = null;
            }
          } catch {
            clearInterval(visitTick);
            visitTick = null;
          }
        }, 1000);
      }
    } else {
      banner.hidden = true;
      if (visitTick) {
        clearInterval(visitTick);
        visitTick = null;
      }
    }
  }

  function applyState(next, skipInputs = false) {
    state = next;
    bw.reduce = !!next.reduceMotion;
    if (window.AppHead) window.AppHead.setReduce(bw.reduce);
    const r = PetFile.read(next.activePet);
    if (!r.error) activeFile = r.file;

    // Show "Draw one" buttons only when studioUrl is set.
    const hasStudio = !!STUDIO_URL;
    $('#first-draw').hidden = !hasStudio;
    $('#btn-draw').hidden = !hasStudio;

    // First-run card
    $('#first-run').hidden = !!next.settings.firstRunDone;
    $('#first-autostart').hidden = !!next.settings.autostartAsked;

    // Delete button shown only for saved user animals
    const isUser = !next.activePetId.startsWith('ready:');
    $('#btn-delete').hidden = !isUser;
    if (!isUser) {
      deleteArm = false;
      $('#btn-delete .face').textContent = t('app.pet.delete');
    }

    if (!skipInputs && document.activeElement !== $('#pet-name') && activeFile) {
      $('#pet-name').value = activeFile.body.name || '';
    }

    applySpot();
    if (!skipInputs) {
      renewBigPet();
      syncTuneControls();
      renderShelves();
    }
    updateSignLine();
    updateDynamicLabels();
    renderSettings();
    renderGateUi();
  }

  function handleImportResult(res, rawText, rawPath) {
    if (res.status === 'conflict') {
      pendingConflictText = rawText;
      pendingConflictPath = rawPath;
      const existingName = res.existingName || 'animal';
      $('#conflict-body').textContent = t('app.conflict.body', { name: existingName });
      $('#conflict-replace .face').textContent = t('app.conflict.replace', { name: existingName });
      $('#conflict-dialog').showModal();
      return;
    }
    if (!res.ok) {
      const k = 'app.err.' + (res.error || 'unknown');
      setStatus(dict[k] ? t(k) : t('app.err.unknown'));
      return;
    }
    if (res.status === 'same') {
      setStatus(t('app.pet.same'));
    } else {
      const r = res.file ? PetFile.read(res.file) : { error: 'broken' };
      const who = r.file ? petTitle(r.file) : '';
      setStatus(t('app.pet.imported', { who }));
    }
  }

  async function importViaDialog() {
    const picked = await dialog.open({
      multiple: false,
      filters: [{ name: 'Smudgel Pet', extensions: [CFG.fileEnding || 'smudgel'] }],
    });
    if (!picked) return;
    const p = String(picked);
    const res = await invoke('import_pet_file', { path: p });
    handleImportResult(res, null, p);
    if (res.ok) {
      const next = await invoke('get_app_state');
      applyState(next);
    }
  }

  function switchView(name) {
    lastView = name === 'settings' ? 'settings' : 'animals';
    const isAnimals = lastView === 'animals';
    $('#view-animals').hidden = !isAnimals;
    $('#view-settings').hidden = isAnimals;
    if (window.AppHead) window.AppHead.setView(lastView);
    if (isAnimals) {
      requestAnimationFrame(() => {
        sizeBigSheet();
        sizeTiles();
        drawLooks();
        drawBrushRules();
      });
    }
  }

  function wireEvents() {

    $('#first-import').addEventListener('click', importViaDialog);
    $('#first-pick').addEventListener('click', async () => {
      const next = await invoke('update_settings', { patch: { firstRunDone: true } });
      applyState(next);
      const firstReady = $('#ready-shelf .shelf-item');
      if (firstReady) firstReady.focus();
    });
    $('#first-auto-yes').addEventListener('click', async () => {
      const next = await invoke('update_settings', { patch: { startWithComputer: true, autostartAsked: true } });
      applyState(next);
    });
    $('#first-auto-no').addEventListener('click', async () => {
      const next = await invoke('update_settings', { patch: { startWithComputer: false, autostartAsked: true } });
      applyState(next);
    });

    if (STUDIO_URL) {
      const openStudio = () => invoke('open_studio').catch(() => {});
      $('#first-draw').addEventListener('click', openStudio);
      $('#btn-draw').addEventListener('click', openStudio);
    }

    $('#pet-name').addEventListener('input', e => {
      editBody(b => { b.name = e.target.value; });
    });

    $('#btn-import').addEventListener('click', importViaDialog);

    $('#btn-export').addEventListener('click', async () => {
      if (!state || !activeFile) return;
      const base = (PetFile.name(activeFile.body.name).replace(/[\\/:*?"<>|]/g, '').trim() || activeFile.body.animal || 'pet');
      const out = await dialog.save({
        defaultPath: `${base}.${CFG.fileEnding || 'smudgel'}`,
        filters: [{ name: 'Smudgel Pet', extensions: [CFG.fileEnding || 'smudgel'] }],
      });
      if (!out) return;
      try {
        await invoke('export_pet_file', { id: state.activePetId, outPath: String(out) });
        setStatus(t('app.pet.exported'));
      } catch {
        setStatus(t('app.err.save'));
      }
    });

    $('#btn-export-all').addEventListener('click', async () => {
      const out = await dialog.save({
        defaultPath: 'smudgel-pets.zip',
        filters: [{ name: 'ZIP Archive', extensions: ['zip'] }],
      });
      if (!out) return;
      try {
        await invoke('export_all_pets_zip', { outPath: String(out) });
        setStatus(t('app.pet.exportedall'));
      } catch {
        setStatus(t('app.err.save'));
      }
    });

    $('#btn-delete').addEventListener('click', async () => {
      if (!state || state.activePetId.startsWith('ready:')) return;
      if (!deleteArm) {
        deleteArm = true;
        $('#btn-delete .face').textContent = t('app.pet.confirm_delete');
        clearTimeout(deleteTimer);
        deleteTimer = setTimeout(() => {
          deleteArm = false;
          $('#btn-delete .face').textContent = t('app.pet.delete');
        }, 4000);
        return;
      }
      deleteArm = false;
      clearTimeout(deleteTimer);
      try {
        const next = await invoke('remove_pet', { id: state.activePetId });
        applyState(next);
        setStatus(t('app.pet.removed'));
      } catch {
        setStatus(t('app.err.unknown'));
      }
    });

    // Drag and drop on the white sheet
    const sheet = $('#drop-sheet');
    const dropLabel = $('#drop-label');
    ['dragenter', 'dragover'].forEach(ev => {
      sheet.addEventListener(ev, e => {
        e.preventDefault();
        sheet.classList.add('dragover');
        dropLabel.hidden = false;
      });
    });
    ['dragleave', 'drop'].forEach(ev => {
      sheet.addEventListener(ev, e => {
        e.preventDefault();
        sheet.classList.remove('dragover');
        dropLabel.hidden = true;
      });
    });
    sheet.addEventListener('drop', async e => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      if (f.size > PetFile.MAX) {
        setStatus(t('app.err.size'));
        return;
      }
      const text = await f.text();
      const res = await invoke('import_pet_content', { text });
      handleImportResult(res, text, null);
      if (res.ok) {
        const next = await invoke('get_app_state');
        applyState(next);
      }
    });

    $('#btn-undo').addEventListener('click', undo);
    addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      if (e.target.tagName === 'INPUT' && !/radio|range|checkbox/.test(e.target.type)) return;
      e.preventDefault();
      undo();
    });

    paper.addEventListener('click', e => {
      const box = paper.getBoundingClientRect();
      const hit = bigPet && Pets.partAt(bigPet, e.clientX - box.left, e.clientY - box.top, 8);
      if (hit) {
        part = hit === 'wear' ? 'wear_color' : 'p:' + hit;
        if (brush !== null) { paint(part, brush); return; }
        syncTuneControls();
        $('#brush').textContent = t('brush.part', { p: partLabel(part) });
      }
      if (bigPet && !bw.reduce) bigPet.play(bigPet.k.click, { x: bw.W / 2, y: bw.H / 2 });
    });

    // Conflict dialog
    const dlg = $('#conflict-dialog');
    $('#conflict-replace').addEventListener('click', async () => {
      dlg.close();
      const res = pendingConflictPath
        ? await invoke('import_pet_file', { path: pendingConflictPath, mode: 'replace' })
        : await invoke('import_pet_content', { text: pendingConflictText || '', mode: 'replace' });
      handleImportResult(res, null, null);
      if (res.ok) applyState(await invoke('get_app_state'));
    });
    $('#conflict-keep').addEventListener('click', async () => {
      dlg.close();
      const res = pendingConflictPath
        ? await invoke('import_pet_file', { path: pendingConflictPath, mode: 'keep_both' })
        : await invoke('import_pet_content', { text: pendingConflictText || '', mode: 'keep_both' });
      handleImportResult(res, null, null);
      if (res.ok) applyState(await invoke('get_app_state'));
    });
    $('#conflict-cancel').addEventListener('click', () => dlg.close());

    $('#btn-reset-look').addEventListener('click', () => {
      editBody(b => {
        b.look = {};
        b.tune.size = 100;
        b.tune.outline = 50;
      });
    });

    // Settings
    $('#set-autostart').addEventListener('change', async e => {
      applyState(await invoke('update_settings', { patch: { startWithComputer: e.target.checked, autostartAsked: true } }));
    });
    $('#set-sound').addEventListener('change', async e => {
      applyState(await invoke('update_settings', { patch: { sound: e.target.checked } }));
    });
    $('#set-reacts').addEventListener('change', async e => {
      applyState(await invoke('update_settings', { patch: { reacts: e.target.checked } }));
    });
    $('#set-focus').addEventListener('change', async e => {
      applyState(await invoke('update_settings', { patch: { focusMinutes: e.target.checked ? 25 : 0 } }));
    });
    $('#set-rest').addEventListener('change', async e => {
      applyState(await invoke('update_settings', { patch: { resting: e.target.checked } }));
    });
    for (const k of ['none', 'ball', 'firefly', 'thread', 'pot']) {
      const l = el('label', 'chip');
      const inp = el('input');
      inp.type = 'radio';
      inp.name = 'toy';
      inp.value = k;
      const face = el('span', 'face');
      face.dataset.k = k;
      inp.addEventListener('change', async () => applyState(await invoke('update_settings', { patch: { toy: k } })));
      l.append(inp, face);
      $('#toy-group').append(l);
    }
    const give = k => invoke('give_treat', { kind: k }).then(() => { $('#give-said').textContent = t('app.set.give.said'); });
    for (const k of ['salmon', 'pillow', 'box', 'garden', 'friend']) {
      const b = el('button', 'btn');
      b.type = 'button';
      const face = el('span', 'face');
      face.dataset.k = k;
      b.append(face);
      b.addEventListener('click', () => give(k));
      $('#give-group').append(b);
    }
    $('#btn-break').addEventListener('click', () => give('laptop'));
    for (const n of [0, 30, 45, 60, 90]) {
      const l = el('label', 'chip');
      const inp = el('input');
      inp.type = 'radio';
      inp.name = 'break';
      inp.value = n;
      const face = el('span', 'face');
      face.dataset.n = n;
      inp.addEventListener('change', async () => applyState(await invoke('update_settings', { patch: { breakEvery: n } })));
      l.append(inp, face);
      $('#break-group').append(l);
    }
    for (const n of [5, 10, 20, 30]) {
      const l = el('label', 'chip');
      const inp = el('input');
      inp.type = 'radio';
      inp.name = 'later';
      inp.value = n;
      const face = el('span', 'face');
      face.dataset.n = n;
      inp.addEventListener('change', async () => applyState(await invoke('update_settings', { patch: { breakLater: n } })));
      l.append(inp, face);
      $('#later-group').append(l);
    }
    $('#set-call').addEventListener('change', async e => {
      const name = e.target.value.trim().slice(0, 16);
      applyState(await invoke('update_settings', { patch: { callMe: name, callInk: inkName(name) } }));
    });
    const tried = p => p.then(() => { $('#off-status').textContent = ''; }, () => { $('#off-status').textContent = t('app.off.failed'); });
    $('#btn-apps').addEventListener('click', () => tried(invoke('open_uninstall_page')));
    $('#btn-folder').addEventListener('click', () => tried(invoke('open_data_folder')));
    const erase = $('#erase-dialog');
    $('#btn-erase').addEventListener('click', () => {
      $('#erase-body').textContent = t('app.off.body', { n: (state.pets || []).length });
      erase.showModal();
    });
    $('#erase-no').addEventListener('click', () => erase.close());
    $('#erase-yes').addEventListener('click', () => {
      erase.close();
      tried(invoke('erase_everything'));
    });
    $('#set-fullscreen').addEventListener('change', async e => {
      applyState(await invoke('update_settings', { patch: { hideInFullscreen: e.target.checked } }));
    });
    $('#set-typing').addEventListener('change', async e => {
      applyState(await invoke('update_settings', { patch: { hideWhileTyping: e.target.checked } }));
    });
    $('#set-capture').addEventListener('change', async e => {
      applyState(await invoke('update_settings', { patch: { showInScreenshots: e.target.checked } }));
    });
    $('#btn-save-hotkey').addEventListener('click', async () => {
      const val = $('#set-hotkey').value.trim();
      try {
        const next = await invoke('update_settings', { patch: { hotkey: val } });
        applyState(next);
        $('#hotkey-status').textContent = t('app.set.hotkey.saved');
      } catch (err) {
        $('#hotkey-status').textContent = err === 'taken' ? t('app.set.hotkey.taken') : t('app.set.hotkey.bad');
      }
    });

    addEventListener('resize', () => {
      sizeBigSheet();
      sizeTiles();
      drawLooks();
      drawBrushRules();
    });
  }

  function drawCanvases(step) {
    if (bigPet && paper.d && (!step || seen.has(paper))) {
      if (step > 0 && !bw.reduce) bigPet.update(step);
      pg.setTransform(paper.d, 0, 0, paper.d, 0, 0);
      pg.clearRect(0, 0, bw.W, bw.H);
      bigPet.draw(pg);
    }
    for (const tile of [...readyTiles, ...userTiles]) {
      if (!tile.d || (step && !seen.has(tile.c))) continue;
      tile.w.spot = bw.spot;
      if (step > 0 && !bw.reduce) tile.p.update(step);
      tile.g.setTransform(tile.d, 0, 0, tile.d, 0, 0);
      tile.g.clearRect(0, 0, tile.cw, tile.ch);
      tile.p.draw(tile.g);
    }
  }

  let acc = 0;
  function tick(time, ms) {
    const dt = Math.min(0.05, ms / 1000);
    acc += dt;
    if (acc < 1 / (document.hasFocus() ? 24 : 12)) return;
    const step = Math.min(0.09, acc);
    acc = 0;
    if (!bw.reduce) Ink.simmer(step, 1);
    drawCanvases(step);
  }

  async function boot() {
    buildTuneControls();
    if (window.AppHead) {
      window.AppHead.init({
        onView: v => switchView(v),
        onHide: async () => {
          const next = await invoke('set_hidden', { hidden: !(state && state.hidden) });
          applyState(next);
        },
        onLang: async code => {
          await loadLang(code);
          if (window.AppHead) window.AppHead.setLang(code, false);
          const next = await invoke('update_settings', { patch: { language: code } });
          applyState(next);
        },
      });
    }
    wireEvents();
    const initial = await invoke('get_app_state');
    await loadLang(initial.settings.language || 'en');
    applyState(initial);
    if (window.AppHead) {
      window.AppHead.setView('animals', true);
      window.AppHead.setLang(initial.settings.language || 'en', true);
      window.AppHead.snap();
    }
    drawBrushRules();
    drawCanvases(0);
    await listen('state-changed', ev => applyState(ev.payload));
    await listen('open-tab', ev => { if (ev.payload === 'settings') switchView('settings'); else switchView('animals'); });
    // A file opened by double-click: from outside, or before this window was ready to hear about it.
    const arrived = async () => {
      const a = await invoke('take_arrived');
      if (!a) return;
      switchView('animals');
      applyState(await invoke('get_app_state'));
      handleImportResult(a.result, null, a.path);
    };
    await listen('external-import', arrived);
    await arrived();
    watch.observe(paper);
    gsap.ticker.add(tick);
  }

  boot().catch(e => console.error(e));
})();
