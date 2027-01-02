/* The header, adapted from site/js/head.js and site/js/shell.js.
   The ink stroke under the mark is the cat's tail: it curls round the open view,
   and whips to the one pointed at or focused. The hide button is the animal's box.
   The language signs stand on posts and lean away from the chosen one. */
(function () {
  const { clamp, lerp } = Ink;
  const N = 96;
  const tip = { x: 0, y: 0, vx: 0, vy: 0 };
  let head, nameEl, peek, off, offFace, ink, links, signs;
  let current = 'animals';
  let want = null;
  let reduce = false;
  let awake = false;
  let clock = 0;
  let geo = null;
  let tickerOn = false;
  let onViewCb = null;
  let onHideCb = null;
  let onLangCb = null;

  const at = e => {
    const r = e.getBoundingClientRect();
    const o = head.getBoundingClientRect();
    return { l: r.left - o.left, r: r.right - o.left, t: r.top - o.top, b: r.bottom - o.top, w: r.width };
  };

  function measure() {
    if (!head || !peek || !nameEl) return;
    const m = at(peek);
    const n = at(nameEl);
    geo = { c: (m.l + m.r) / 2, b: m.b + 5, end: n.r, pw: m.w || 46 };
  }

  function activeLink() {
    return links.find(a => a.dataset.p === current) || links[0] || null;
  }

  function goal() {
    const target = want || activeLink();
    if (!target) return [geo.end + 2, geo.b];
    const q = at(target);
    return [q.r + 1, geo.b];
  }

  function through(keys) {
    const fine = [];
    const P = i => keys[clamp(i, 0, keys.length - 1)];
    for (let i = 0; i < keys.length - 1; i++) {
      for (let j = 0; j < 14; j++) {
        const [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
        const u = j / 14;
        fine.push([0, 1].map(k => 0.5 * (
          2 * b[k] +
          (c[k] - a[k]) * u +
          (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u +
          (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u
        )));
      }
    }
    fine.push(keys[keys.length - 1]);
    const len = [0];
    for (let i = 1; i < fine.length; i++) {
      len.push(len[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
    }
    const out = [];
    let k = 1;
    for (let i = 0; i < N; i++) {
      const L = len[len.length - 1] * (1 - Math.pow(1 - i / (N - 1), 1.5));
      while (k < len.length - 1 && len[k] < L) k++;
      const u = clamp((L - len[k - 1]) / (len[k] - len[k - 1] || 1));
      out.push([lerp(fine[k - 1][0], fine[k][0], u), lerp(fine[k - 1][1], fine[k][1], u)]);
    }
    return out;
  }

  const curl = (x, y, s = 1) => [
    [x + 3 * s, y - 1 * s],
    [x + 12 * s, y - 7 * s],
    [x + 13 * s, y - 18 * s],
    [x + 6 * s, y - 24 * s],
  ];

  function draw() {
    if (!geo || !ink) return;
    const { c, b, pw } = geo;
    const leftScale = clamp(pw / 46, 0.55, 1);
    const curlScale = clamp(pw / 46, 0.72, 1);
    const sweep = [
      [c - Math.min(37 * leftScale, c - 4), b - 9 * leftScale],
      [c - Math.min(22 * leftScale, Math.max(4, c - 8)), b - 2],
      [c, b],
    ];
    const along = (x, y) => {
      const k = [];
      for (let i = 1; i < 6; i++) k.push([lerp(c, x, i / 6), y + (i % 2 ? 0.9 : -0.7)]);
      return k;
    };
    let pts = through([...sweep, ...along(tip.x, b), ...curl(tip.x, tip.y, curlScale)]);
    const whip = clamp(tip.vx / 90, -11, 11);
    if (Math.abs(whip) > 0.2) {
      pts = pts.map(([x, y], i) => {
        const u = i / (N - 1);
        const w = Math.sin(u * 9 - clock * 16) * whip * u * (1 - u) * 2.6;
        return [x, y + w];
      });
    }
    const L = [];
    const R = [];
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)];
      const z = pts[Math.min(N - 1, i + 1)];
      const l = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1;
      const u = i / (N - 1);
      const w = Math.min(1, 0.3 + u * 12) * (2.5 + 0.45 * Math.sin(u * 21) + 1.1 * Math.pow(u, 5)) * clamp(pw / 46, 0.8, 1);
      const nx = -(z[1] - a[1]) / l * w;
      const ny = (z[0] - a[0]) / l * w;
      L.push((p[0] + nx).toFixed(1) + ' ' + (p[1] + ny).toFixed(1));
      R.push((p[0] - nx).toFixed(1) + ' ' + (p[1] - ny).toFixed(1));
    });
    ink.setAttribute('d', `M${L.join('L')}A3.6 3.6 0 0 0 ${R.reverse().join('L')}Z`);
  }

  function step(_time, ms) {
    if (!awake || !geo || reduce) {
      stopTicker();
      return;
    }
    const dt = Math.min((ms || 16) / 1000, 0.03);
    clock += dt;
    const [x, y] = goal();
    tip.vx += ((x - tip.x) * 210 - tip.vx * 17) * dt;
    tip.vy += ((y - tip.y) * 210 - tip.vy * 17) * dt;
    tip.x += tip.vx * dt;
    tip.y += tip.vy * dt;
    if (Math.abs(x - tip.x) + Math.abs(y - tip.y) < 0.2 && Math.abs(tip.vx) + Math.abs(tip.vy) < 4) {
      awake = false;
      tip.x = x;
      tip.y = y;
      tip.vx = tip.vy = 0;
      stopTicker();
    }
    draw();
  }

  function startTicker() {
    if (tickerOn || reduce) return;
    tickerOn = true;
    gsap.ticker.add(step);
  }

  function stopTicker() {
    if (!tickerOn) return;
    tickerOn = false;
    gsap.ticker.remove(step);
  }

  function snap() {
    if (!head) return;
    measure();
    const g = goal();
    tip.x = g[0];
    tip.y = g[1];
    tip.vx = tip.vy = 0;
    awake = false;
    stopTicker();
    draw();
  }

  function reach(el) {
    want = el || activeLink();
    measure();
    if (reduce) snap();
    else {
      awake = true;
      startTicker();
    }
  }

  function thump() {
    if (!reduce && offFace) {
      gsap.fromTo(offFace, { scaleY: 0.72, scaleX: 1.07 }, { scaleY: 1, scaleX: 1, duration: 0.6, ease: 'elastic.out(1.1,.4)', clearProps: 'transform' });
    }
  }

  function leanAngle(i, lang) {
    const atIdx = signs.findIndex(b => b.dataset.lang === lang);
    const active = atIdx >= 0 ? atIdx : 0;
    return i < active ? -15 + i * 2 : 11 + i * 2;
  }

  function poseSigns(lang, instant) {
    if (!signs) return;
    signs.forEach((b, i) => {
      const onIt = b.dataset.lang === lang;
      b.setAttribute('aria-checked', String(onIt));
      b.tabIndex = onIt ? 0 : -1;
      const p = b.querySelector('.post');
      if (!p) return;
      const rot = onIt ? 0 : leanAngle(i, lang);
      if (instant || reduce) {
        gsap.set(p, { rotation: rot });
      } else {
        gsap.to(p, {
          rotation: rot,
          duration: onIt ? 1 : 0.6,
          ease: onIt ? 'elastic.out(1.1,.32)' : 'bounce.out',
          overwrite: true,
        });
      }
    });
  }

  function setView(viewName, instant = false) {
    current = viewName === 'settings' ? 'settings' : 'animals';
    links.forEach(a => {
      if (a.dataset.p === current) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    want = activeLink();
    measure();
    if (instant || reduce) snap();
    else {
      awake = true;
      startTicker();
    }
  }

  function setHidden(hidden, labelText) {
    if (!off || !offFace) return;
    if (labelText !== undefined) offFace.textContent = labelText;
    off.classList.toggle('in', !!hidden);
    if (geo) snap();
  }

  function setLang(lang, instant = false) {
    poseSigns(lang, instant);
    requestAnimationFrame(() => snap());
  }

  function setReduce(val) {
    reduce = !!val;
    if (reduce) snap();
  }

  function init({ onView, onHide, onLang } = {}) {
    head = document.getElementById('top');
    nameEl = head && head.querySelector('.name');
    peek = head && head.querySelector('.peek');
    off = document.getElementById('off');
    offFace = off && off.querySelector('.face');
    ink = document.querySelector('#tail path');
    links = [...document.querySelectorAll('.pages a')];
    signs = [...document.querySelectorAll('#signs .sign')];
    onViewCb = onView || null;
    onHideCb = onHide || null;
    onLangCb = onLang || null;

    if (!head || !ink) return;

    links.forEach(a => {
      a.addEventListener('pointerenter', e => {
        if (e.pointerType !== 'touch') reach(a);
      });
      a.addEventListener('focus', () => reach(a));
      a.addEventListener('blur', () => reach());
      a.addEventListener('click', e => {
        e.preventDefault();
        if (onViewCb) onViewCb(a.dataset.p);
      });
    });

    const pages = head.querySelector('.pages');
    if (pages) pages.addEventListener('pointerleave', () => reach());

    if (nameEl && peek) {
      nameEl.addEventListener('pointerenter', () => {
        if (!reduce) {
          gsap.timeline({ overwrite: true })
            .to(peek, { y: 21, duration: 0.13, ease: 'power2.in' })
            .to(peek, { y: 0, duration: 0.7, ease: 'elastic.out(1,.45)' }, '+=.12');
        }
      });
      nameEl.addEventListener('click', e => {
        e.preventDefault();
        if (onViewCb) onViewCb('animals');
      });
    }

    if (off) {
      off.addEventListener('click', () => {
        thump();
        if (onHideCb) onHideCb();
      });
    }

    signs.forEach(b => {
      b.addEventListener('click', () => {
        if (onLangCb) onLangCb(b.dataset.lang);
      });
    });

    const signBox = document.getElementById('signs');
    if (signBox) {
      signBox.addEventListener('keydown', e => {
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!d) return;
        e.preventDefault();
        const curIdx = Math.max(0, signs.indexOf(document.activeElement));
        const next = signs[(curIdx + d + signs.length) % signs.length];
        next.focus();
        if (onLangCb) onLangCb(next.dataset.lang);
      });
    }

    addEventListener('resize', () => snap());
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => snap()).catch(() => {});
    }
    snap();
  }

  window.AppHead = { init, setView, setHidden, setLang, snap, setReduce };
})();
