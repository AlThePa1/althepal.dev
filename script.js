(() => {
  "use strict";

  /* ═════════ Helpers ═════════ */
  const S = window.SITE;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Icons from the supplied Vista icon pack: assets/icons/<slug>-<px>.png (alpha preserved). Most have 16/32/48/64/96
  // frames; the exceptions are listed. `px` is the displayed size: the hand-tuned frame for 1x, a larger one for 2x.
  const PNG_SIZES = {
    mail: [16, 32, 48, 256], "photo-gallery": [16, 32, 48, 96, 256], notepad: [16, 32, 48, 96, 256],
    "default-programs": [16, 32, 48], calendar: [16, 32, 48],
    folder: [16, 32, 48, 256], "folder-docs": [16, 32, 48, 256], user: [16, 32, 48, 256], cmd: [16, 32, 48],
    globe: [16, 32, 48, 256], personalize: [16, 32, 48, 256], "media-player": [16, 32, 48, 256],
    "recycle-bin": [16, 32, 48, 96, 256], "recycle-bin-full": [16, 32, 48, 96, 256],
    // the glossy social orbs (generated, not from the pack), pre-scaled to every size used
    ...Object.fromEntries(["instagram", "x", "twitter", "discord", "spotify"].map((s) => [`orb-${s}`, [16, 32, 48, 64, 96, 128, 256]])),
  };
  const png = (slug, px, cls = "") => {
    const sizes = PNG_SIZES[slug] || [16, 32, 48, 64, 96];
    const pick = (n) => sizes.find((x) => x >= n) ?? sizes[sizes.length - 1];
    const f = (n) => `assets/icons/${slug}-${n}.png`;
    return `<img class="ico ${cls}" src="${f(pick(px))}" srcset="${f(pick(px))} 1x, ${f(pick(px * 2))} 2x" alt="" aria-hidden="true" draggable="false">`;
  };
  // Inline SVG sprites from index.html (glyphs with no Vista bitmap, e.g. the Explorer back/forward arrow).
  const SPRITE_PNG = { "i-paint": "personalize" };
  const icon = (id, cls = "", px = 32) => SPRITE_PNG[id] ? png(SPRITE_PNG[id], px, cls)
    : `<svg class="ico ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const avatar = () => `<img class="avatar" src="${esc(S.avatar)}" alt="${esc(S.name)}">`;
  // Account picture: config.js `avatar`, else the supplied flower photo (used unchanged).
  const accountImg = (alt = "") => S.avatar ? avatar()
    : `<img class="avatar" src="assets/avatars/logon-flower.png" alt="${esc(alt)}" draggable="false">`;
  const coarse = matchMedia("(pointer: coarse)").matches;
  const isMobile = () => innerWidth <= 700;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ═════════ iPhone Safari: run under the status bar ═════════ */
  // Safari only draws page content behind the status bar / Dynamic Island once the page is scrolled, so on iPhone
  // Safari the screens sit --pad below the top of a slightly taller page (styles.css :root) and the page is kept
  // scrolled to exactly --pad: the band above (wallpaper or logon photo) is what shows behind the island. Swipes
  // never scroll it (a drag that doesn't start in something scrollable is cancelled), and it's put back after the
  // keyboard or a rotation moves it.
  const ua = navigator.userAgent;
  const phoneSafari = /iPhone|iPod/.test(ua) && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua) && !navigator.standalone;
  if (phoneSafari) {
    document.documentElement.classList.add("ios-phone-safari");
    try { history.scrollRestoration = "manual"; } catch {}
    const typing = () => document.activeElement?.matches?.("input, textarea, [contenteditable=true]");
    const pin = () => {
      if (typing()) return;
      const pad = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--pad")) || 0;
      if (Math.abs(scrollY - pad) > 0.5 || scrollX) scrollTo(0, pad);
    };
    let pinTimer = 0;
    const pinSoon = (ms = 60) => { clearTimeout(pinTimer); pinTimer = setTimeout(pin, ms); };
    pin();
    for (const ev of ["load", "pageshow", "resize", "orientationchange"]) addEventListener(ev, () => pinSoon(), { passive: true });
    visualViewport?.addEventListener("resize", () => pinSoon(150));
    addEventListener("scroll", () => pinSoon(150), { passive: true });
    addEventListener("focusout", () => pinSoon(250));
    const canScroll = (el) => {
      const cs = getComputedStyle(el);
      return (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1)
        || (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1);
    };
    let dragOwnsScroll = false;
    addEventListener("touchstart", (e) => {
      dragOwnsScroll = false;
      for (let el = e.target; el && el !== document.body && el.nodeType === 1; el = el.parentElement) {
        if (el.matches("input, textarea, select") || canScroll(el)) { dragOwnsScroll = true; break; }
      }
    }, { capture: true, passive: true });
    addEventListener("touchmove", (e) => { if (!dragOwnsScroll && e.cancelable) e.preventDefault(); }, { capture: true, passive: false });
  }

  // Storage can throw (private mode, blocked cookies) — never let that break the page.
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
    sget(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    sset(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch {} },
  };

  document.title = S.name;

  /* ═════════ Sound engine (Web Audio, synthesized; only the startup sound is a file: assets/audio/startup.mp3) ═════════ */
  const Sound = (() => {
    let ctx = null, master, sfx, music, analyser, reverb, delay;
    const state = { volume: store.get("aero-volume", 0.7), muted: store.get("aero-muted", false) };
    const listeners = new Set();
    const level = () => (state.muted ? 0 : state.volume);
    const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

    function gain(v, dest) {
      const g = ctx.createGain();
      g.gain.value = v;
      if (dest) g.connect(dest);
      return g;
    }
    function impulse(sec) {
      const len = Math.floor(ctx.sampleRate * sec);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
      }
      return buf;
    }
    function ensure() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = gain(level(), ctx.destination);
        sfx = gain(0.7, master);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.82;
        analyser.connect(master);
        music = gain(0.65, analyser);
        reverb = ctx.createConvolver();
        reverb.buffer = impulse(3);
        reverb.connect(gain(0.5, master));
        delay = ctx.createDelay(1);
        delay.delayTime.value = 0.36;
        delay.connect(gain(0.33, delay));          // feedback
        delay.connect(gain(0.35, music));          // wet out
      }
      if (ctx.state === "suspended") ctx.resume();
      return ctx;
    }
    function tone({ freq, type = "sine", t, dur, vol = 0.2, attack = 0.005, hold = 0, dest, rev = 0, dly = 0, detune = 0 }) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + attack);
      if (hold) g.gain.setValueAtTime(vol, t + attack + hold);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(dest || sfx);
      const sends = [];
      if (rev) sends.push(gain(rev, reverb));
      if (dly) sends.push(gain(dly, delay));
      sends.forEach((s) => g.connect(s));
      o.onended = () => { g.disconnect(); sends.forEach((s) => s.disconnect()); };
      o.start(t);
      o.stop(t + dur + 0.05);
      return o;
    }
    // Soft water-drop "bloop"
    function pop() {
      if (!ensure()) return;
      const t = ctx.currentTime, base = 360 + Math.random() * 280;
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * 3.2, t + 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.32, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      const s = gain(0.25, reverb);
      o.connect(g); g.connect(sfx); g.connect(s);
      o.onended = () => { g.disconnect(); s.disconnect(); };
      o.start(t); o.stop(t + 0.16);
    }
    function apply() {
      if (ctx) master.gain.setTargetAtTime(level(), ctx.currentTime, 0.05);
      store.set("aero-volume", state.volume);
      store.set("aero-muted", state.muted);
      listeners.forEach((fn) => fn(state));
    }
    return {
      state, ensure, tone, mtof, pop,
      level,
      setVolume(v) { state.volume = Math.max(0, Math.min(1, v)); if (state.volume > 0) state.muted = false; apply(); },
      setMuted(m) { state.muted = m; apply(); },
      onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      get ctx() { return ctx; },
      get music() { return music; },
      get analyser() { return analyser; },
    };
  })();

  // Original generative ambient tracks: pads + marimba arpeggio + bass + bell sparkles.
  const BUILTIN_TRACKS = [
    { title: "Aqua Morning", artist: "Built-in · original ambient", bpm: 90,
      chords: [[48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 55, 59]], arp: [0, 2, 1, 3, 2, 4, 3, 1] },
    { title: "Glass Garden", artist: "Built-in · original ambient", bpm: 76,
      chords: [[50, 57, 61, 64, 69], [47, 54, 57, 62], [43, 50, 54, 59], [45, 52, 57, 61]], arp: [0, 1, 2, 3, 4, 3, 2, 1] },
    { title: "Bubble Lounge", artist: "Built-in · original ambient", bpm: 100,
      chords: [[41, 48, 52, 57, 60], [40, 47, 50, 55], [38, 45, 48, 53, 57], [36, 43, 47, 52]], arp: [0, 3, 1, 4, 2, 3, 1, 2] },
  ];

  function generative(song) {
    let timer = null, step = 0, next = 0;
    const spb = 60 / song.bpm / 4;
    function play(n, t) {
      const { tone, mtof, music } = Sound;
      const bar = Math.floor(n / 16), s = n % 16;
      const chord = song.chords[Math.floor(bar / 2) % song.chords.length];
      if (s === 0 && bar % 2 === 0) {
        const len = spb * 32;
        chord.forEach((m) => {
          tone({ freq: mtof(m + 12), type: "triangle", t, attack: 1.2, hold: len - 1.2, dur: len + 1.8, vol: 0.022, dest: music, rev: 0.6 });
          tone({ freq: mtof(m + 12), detune: 8, t, attack: 1.5, hold: len - 1.5, dur: len + 2, vol: 0.02, dest: music, rev: 0.6 });
        });
      }
      if (s === 0 || s === 10) tone({ freq: mtof(chord[0] - 12), type: "triangle", t, attack: 0.02, dur: 1.4, vol: 0.1, dest: music });
      if (s % 2 === 0 && Math.random() > 0.12) {
        const i = song.arp[(s / 2) % song.arp.length];
        const f = mtof(chord[i % chord.length] + 24 + (i >= chord.length ? 12 : 0));
        tone({ freq: f, t, attack: 0.004, dur: 0.6, vol: 0.07, dest: music, rev: 0.35, dly: 0.45 });
        tone({ freq: f * 4, t, attack: 0.002, dur: 0.09, vol: 0.014, dest: music });
      }
      if ((s === 4 || s === 12) && Math.random() < 0.25) {
        const m = chord[Math.floor(Math.random() * chord.length)] + 36;
        tone({ freq: mtof(m), t, attack: 0.01, dur: 3, vol: 0.035, dest: music, rev: 0.9 });
      }
    }
    return {
      start() {
        const ctx = Sound.ensure();
        if (!ctx) return;
        step = 0;
        next = ctx.currentTime + 0.12;
        timer = setInterval(() => {
          while (next < ctx.currentTime + 0.25) { play(step++, next); next += spb; }
        }, 60);
      },
      stop() { clearInterval(timer); timer = null; },
    };
  }

  /* ═════════ Bubbles ═════════
     Soap bubbles that drift over the desktop (above the shortcuts, below the windows). Each one wanders on its own
     slow, smooth heading — a sum of two gentle sine waves — eases back in when it nears an edge, wobbles a little
     like a real soap film, and swirls its iridescent rim. Click or tap one to pop it; a new one floats in later. */
  const bubbleLayer = $("#desk-bubbles"), bubbleDesk = $("#desktop");
  let pops = store.get("aero-pops", 0);
  const bubbles = [];
  let bubbleTarget = 0, bubbleRaf = 0, bubbleLast = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);

  function bubbleArea() { return { w: bubbleLayer.clientWidth, h: bubbleLayer.clientHeight }; }
  function spawnBubble({ initial = false, burst = false } = {}) {
    const { w, h } = bubbleArea();
    if (!w || !h) return;
    const k = Math.min(1.1, Math.max(0.6, Math.min(w, h * 1.6) / 1100));     // smaller bubbles on small screens
    const size = Math.round((20 + Math.random() ** 1.8 * 108) * k);
    const el = document.createElement("span");
    el.className = "bubble";
    el.style.width = el.style.height = size + "px";
    el.style.setProperty("--spin", rnd(12, 26).toFixed(1) + "s");
    el.style.setProperty("--tilt", Math.round(rnd(0, 360)) + "deg");
    // No two alike: one of three reflection styles, turned to its own light direction (mostly from above),
    // with its own reflection and rim strength.
    el.classList.add(["r1", "r1", "r2", "r3"][Math.floor(Math.random() * 4)]);
    el.style.setProperty("--rot", Math.round(Math.random() < 0.8 ? rnd(-60, 110) : rnd(0, 360)) + "deg");
    el.style.setProperty("--ref", rnd(0.65, 1).toFixed(2));
    el.style.setProperty("--rim", rnd(0.55, 0.95).toFixed(2));
    // Small ones read as further away: they drift behind the rest and pass through them; the nearer ones bounce.
    const far = size < 42 * k;
    if (far) el.classList.add("far");
    const fromBelow = !initial;
    const b = {
      el, size, burst, far,
      x: rnd(-size * 0.2, w - size * 0.8),
      y: fromBelow ? h + size * 0.1 : rnd(0, h - size),
      a0: fromBelow ? -Math.PI / 2 + rnd(-0.5, 0.5) : rnd(0, Math.PI * 2),   // base heading (radians)
      f1: rnd(0.06, 0.16), f2: rnd(0.17, 0.33), p1: rnd(0, 7), p2: rnd(0, 7),
      // px per second: big ones are slower, and everything a bit slower on a small screen
      spd: burst ? rnd(80, 150) : rnd(20, 38) * (1.25 - size / k / 260) * Math.max(0.75, k),
      wf: rnd(1.6, 3), wp: rnd(0, 7), wob: Math.min(0.035, size / 3000),
      t: rnd(0, 100), ttl: burst ? rnd(3.5, 6.5) : Infinity,
      sq: 0, sqV: 0, sqA: 0,                                                   // squish: amount, its speed, its axis
    };
    // A near bubble fading in picks a spot clear of the other near ones (a few tries, then anywhere).
    if (!far && !fromBelow) {
      for (let i = 0; i < 12 && bubbles.some((o) => !o.far && !o.popped && bubblesTouch(b, o)); i++) {
        b.x = rnd(-size * 0.2, w - size * 0.8);
        b.y = rnd(0, h - size);
      }
    }
    // Already cruising along its own heading — no start from rest.
    const a = bubbleHeading(b);
    b.vx = Math.cos(a) * b.spd;
    b.vy = Math.sin(a) * b.spd - 5;
    el._bubble = b;
    bubbleLayer.append(el);
    bubbles.push(b);
    if (!fromBelow) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: "ease-out" });   // a soft fade in place
    placeBubble(b);
  }
  function bubbleHeading(b) { return b.a0 + 1.1 * Math.sin(b.t * b.f1 + b.p1) + 0.55 * Math.sin(b.t * b.f2 + b.p2); }
  // Position goes in `translate` (applied outermost), the soap-film wobble and the bounce squish in `transform`, so the
  // pop's `scale` grows the bubble about its own centre instead of scaling its position toward the corner.
  // The squish flattens the bubble along the line it was hit on (and bulges it sideways, keeping its volume), then a
  // damped spring lets it jiggle back to round: a couple of shrinking wobbles over about half a second.
  const SQ_W = 2 * Math.PI * 4.2, SQ_K = SQ_W * SQ_W, SQ_C = 2 * 0.2 * SQ_W;   // ~4 Hz, lightly damped
  function placeBubble(b) {
    const s = b.wob * Math.sin(b.t * b.wf + b.wp);
    b.el.style.translate = `${b.x.toFixed(1)}px ${b.y.toFixed(1)}px`;
    const wobble = `scale(${(1 + s).toFixed(4)}, ${(1 - s).toFixed(4)})`;
    if (!b.sq) { b.el.style.transform = wobble; return; }
    const a = b.sqA.toFixed(3);
    b.el.style.transform =
      `rotate(${a}rad) scale(${(1 - b.sq).toFixed(4)}, ${(1 + b.sq * 0.85).toFixed(4)}) rotate(${-a}rad) ${wobble}`;
  }
  function stepSquish(b, dt) {
    if (!b.sq && !b.sqV) return;
    b.sqV += (-SQ_K * b.sq - SQ_C * b.sqV) * dt;
    b.sq += b.sqV * dt;
    if (Math.abs(b.sq) < 2e-4 && Math.abs(b.sqV) < 2e-3) b.sq = b.sqV = 0;
  }
  // A hit along direction (nx, ny): harder hits squish more, big soft bubbles more than small firm ones.
  function squish(b, nx, ny, speed) {
    const amt = Math.min(0.16, Math.max(0.05, speed / 260)) * (0.65 + 0.35 * Math.min(1, b.size / 110));
    b.sqA = Math.atan2(ny, nx);
    b.sq = Math.max(b.sq, 0);
    b.sqV += amt * SQ_W * 1.15;              // flattening outward from round, peaking a quarter-wobble later
  }
  function removeBubble(b) {
    const i = bubbles.indexOf(b);
    if (i >= 0) bubbles.splice(i, 1);
    b.el.remove();
  }
  function bubbleTick(now) {
    bubbleRaf = 0;
    if (bubbleDesk.hidden || document.hidden) return;                          // resumes via setBubbleCount / visibilitychange
    const dt = Math.min(0.05, (now - (bubbleLast || now)) / 1000);
    bubbleLast = now;
    const { w, h } = bubbleArea();
    for (const b of bubbles.slice()) {
      if (b.popped) continue;
      b.t += dt;
      const a = bubbleHeading(b);
      let dx = Math.cos(a) * b.spd, dy = Math.sin(a) * b.spd - 5;           // a faint upward lift
      if (!b.burst) {
        // Ease back in near the edges (they may graze them), turning the base heading inward so they don't hug a wall.
        const lo = -b.size * 0.25, hiX = w - b.size * 0.75, hiY = h - b.size * 0.75;
        const ex = b.x < lo ? lo - b.x : b.x > hiX ? hiX - b.x : 0;
        const ey = b.y < lo ? lo - b.y : b.y > hiY ? hiY - b.y : 0;
        if (ex || ey) {
          dx += Math.max(-70, Math.min(70, ex * 0.8));
          dy += Math.max(-70, Math.min(70, ey * 0.8));
          const inward = Math.atan2(ey, ex);
          b.a0 += Math.atan2(Math.sin(inward - a), Math.cos(inward - a)) * dt * 0.9;
        }
      }
      const ease = Math.min(1, dt * 0.9);
      b.vx += (dx - b.vx) * ease;
      b.vy += (dy - b.vy) * ease;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      stepSquish(b, dt);
      if (b.burst && ((b.ttl -= dt) <= 0 || b.y < -b.size)) {
        b.popped = true;
        b.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400 }).onfinish = () => removeBubble(b);
      }
    }
    collideBubbles();
    for (const b of bubbles) if (!b.popped) placeBubble(b);
    if (bubbles.length) bubbleRaf = requestAnimationFrame(bubbleTick);
  }
  // Near bubbles bounce off each other like soft balls: overlapping pairs are eased apart (the smaller one moves more),
  // trade momentum along the line between their centres, and turn their wandering heading to the new direction so they
  // carry on away from each other instead of steering straight back.
  function bubblesTouch(a, b) {
    const ra = a.size / 2, rb = b.size / 2, dx = b.x + rb - (a.x + ra), dy = b.y + rb - (a.y + ra), min = (ra + rb) * 0.97;
    return dx * dx + dy * dy < min * min;
  }
  function turnToVelocity(b) {
    const a = bubbleHeading(b), want = Math.atan2(b.vy + 5, b.vx);
    b.a0 += Math.atan2(Math.sin(want - a), Math.cos(want - a));
  }
  function collideBubbles() {
    const near = bubbles.filter((b) => !b.far && !b.popped && !b.burst);
    for (let i = 0; i < near.length; i++) {
      for (let j = i + 1; j < near.length; j++) {
        const A = near[i], B = near[j], ra = A.size / 2, rb = B.size / 2;
        const dx = B.x + rb - (A.x + ra), dy = B.y + rb - (A.y + ra), min = (ra + rb) * 0.97, d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 < 0.01) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, ma = ra * ra, mb = rb * rb;
        const push = Math.min(min - d, 3);                                       // separate gently, not in one jump
        A.x -= nx * push * mb / (ma + mb); A.y -= ny * push * mb / (ma + mb);
        B.x += nx * push * ma / (ma + mb); B.y += ny * push * ma / (ma + mb);
        const closing = (B.vx - A.vx) * nx + (B.vy - A.vy) * ny;
        if (closing >= 0) continue;                                              // already moving apart
        const J = (-1.85 * closing) / (1 / ma + 1 / mb);                         // nearly elastic
        A.vx -= (J / ma) * nx; A.vy -= (J / ma) * ny;
        B.vx += (J / mb) * nx; B.vy += (J / mb) * ny;
        squish(A, nx, ny, -closing);
        squish(B, nx, ny, -closing);
        turnToVelocity(A);
        turnToVelocity(B);
      }
    }
  }
  function runBubbles() {
    if (!bubbleRaf && bubbles.length) { bubbleLast = 0; bubbleRaf = requestAnimationFrame(bubbleTick); }
  }
  document.addEventListener("visibilitychange", runBubbles);
  // How many float at once: DESK_BUBBLES, scaled to the screen (fewer on a phone).
  function bubbleGoal() {
    const { w, h } = bubbleArea();
    return Math.round(bubbleTarget * Math.min(1.3, Math.max(0.5, Math.sqrt((w * h) / (1366 * 700)))));
  }
  function setBubbleCount(n) {
    bubbleTarget = reduceMotion ? 0 : n;
    const goal = bubbleGoal(), live = bubbles.filter((b) => !b.burst && !b.popped);
    for (let i = live.length; i < goal; i++) spawnBubble({ initial: true });
    live.slice(goal).forEach(removeBubble);
    runBubbles();
  }
  let bubbleResize = 0;
  addEventListener("resize", () => { clearTimeout(bubbleResize); bubbleResize = setTimeout(() => !bubbleDesk.hidden && setBubbleCount(bubbleTarget), 300); });
  function burstBubbles(count = 16) {
    if (reduceMotion) return;
    for (let i = 0; i < count; i++) setTimeout(() => { spawnBubble({ burst: true }); runBubbles(); }, i * 60);
  }
  function popBubble(el) {
    const b = el._bubble;
    if (!b || b.popped) return;
    b.popped = true;
    Sound.pop();
    // The film snaps: a quick flash outward, a faint ring, and a spray of tiny droplets.
    const cx = b.x + b.size / 2, cy = b.y + b.size / 2;
    el.classList.add("pop");
    const ring = document.createElement("span");
    ring.className = "splash";
    ring.style.cssText = `left:${cx}px;top:${cy}px;width:${b.size}px;height:${b.size}px;margin:${-b.size / 2}px 0 0 ${-b.size / 2}px`;
    ring.addEventListener("animationend", () => ring.remove());
    bubbleLayer.append(ring);
    const nDrops = Math.round(7 + b.size / 14);
    for (let i = 0; i < nDrops; i++) {
      const d = document.createElement("span");
      d.className = "droplet";
      const ang = (i / nDrops) * Math.PI * 2 + rnd(-0.3, 0.3), r0 = b.size / 2, r1 = r0 + rnd(12, 26) + b.size * 0.15;
      const sz = rnd(2, 4.5);
      d.style.cssText = `left:${cx}px;top:${cy}px;width:${sz}px;height:${sz}px`;
      bubbleLayer.append(d);
      d.animate([
        { transform: `translate(${Math.cos(ang) * r0}px, ${Math.sin(ang) * r0}px)`, opacity: 1 },
        { transform: `translate(${Math.cos(ang) * r1}px, ${Math.sin(ang) * r1 + 14}px)`, opacity: 0 },
      ], { duration: rnd(380, 560), easing: "cubic-bezier(.2,.7,.4,1)" }).onfinish = () => d.remove();
    }
    setTimeout(() => removeBubble(b), 160);
    pops++;
    store.set("aero-pops", pops);
    const c = $("#pop-count");
    if (c) c.textContent = pops;
    // A fresh one fades in somewhere else a little later, keeping the count steady.
    if (!b.burst) setTimeout(() => {
      if (bubbleDesk.hidden || bubbles.filter((o) => !o.burst && !o.popped).length >= bubbleGoal()) return;
      spawnBubble({ initial: true });
      runBubbles();
    }, rnd(900, 3200));
  }
  // The bubbles never take the pointer themselves (pointer-events: none), so a tap on a shortcut, the media bar or
  // any other control under one always reaches that control. Only a tap on open desktop pops the bubble there; the
  // nearer (bouncing) ones are hit first since they're drawn on top.
  const BUBBLE_SHIELD = "a, button, input, textarea, select, label, [role], [tabindex], #windows, #taskbar, #ctxmenu, #startmenu, #volume, #wmp-pill";
  function bubbleAt(e) {
    if (bubbleDesk.hidden || !bubbles.length || !bubbleDesk.contains(e.target) || e.target.closest(BUBBLE_SHIELD)) return null;
    const r = bubbleLayer.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return null;
    let hit = null;
    for (const b of bubbles) {
      if (b.popped) continue;
      const rad = b.size / 2, dx = x - (b.x + rad), dy = y - (b.y + rad);
      if (dx * dx + dy * dy <= rad * rad && (!hit || (hit.far && !b.far))) hit = b;
    }
    return hit;
  }
  document.addEventListener("pointerdown", (e) => {
    if (Sound.ctx && Sound.ctx.state !== "running") Sound.ctx.resume();   // also iOS's "interrupted" (calls, Siri…)
    const b = e.isPrimary !== false && bubbleAt(e);
    if (b) popBubble(b.el);
  });
  // A mouse over a bubble on open desktop gets the hand pointer, as when the bubbles took clicks themselves.
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") bubbleDesk.classList.toggle("over-bubble", !!bubbleAt(e));
  }, { passive: true });

  /* ═════════ Personal data (config.js) — only what is configured is shown ═════════ */
  const safeUrl = (u) => /^https:\/\/[^\s"'<>]+$/i.test(String(u ?? "").trim());
  const LINKS = (S.links || []).filter((l) => l && l.name && safeUrl(l.url)).map((l) => ({ ...l, url: l.url.trim() }));
  const PHOTOS = (S.photos || []).filter((p) => p && p.src);
  // Your own tracks (config.js) make up the playlist; the built-in generated ones are only the fallback when there are none.
  const allTracks = () => { const own = (S.music?.tracks || []).filter((t) => t && t.src); return own.length ? own : BUILTIN_TRACKS; };
  const spotifyLink = LINKS.find((l) => /spotify/i.test(l.name));
  const extLink = (l, cls, inner) =>
    `<a class="${cls}" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" title="${esc(l.url)}">${inner}</a>`;
  const openExternal = (url) => { if (safeUrl(url)) window.open(url, "_blank", "noopener,noreferrer"); };
  const fileName = (src) => String(src).split(/[\\/]/).pop().replace(/\.[^.]+$/, "");

  // Half a second of silence as an 8 kHz, 8-bit mono WAV, made once. Playing it inside a press "unlocks" an audio
  // element on Safari/iOS (which then lets it play real sound later, outside the press) without anything audible.
  let silence = "";
  function silentClip() {
    if (silence) return silence;
    const n = 4000, v = new DataView(new ArrayBuffer(44 + n));
    const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
    v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, "data"); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
    return (silence = URL.createObjectURL(new Blob([v.buffer], { type: "audio/wav" })));
  }

  /* ═════════ Player: the one music engine behind both the desktop transport pill and the Media Player window ═════════ */
  // Either surface calls play/pause/stop/prev/next here and repaints from onChange, so the two always agree, and music
  // keeps playing (under the pill's control) after the window is closed.
  const Player = (() => {
    const tracks = allTracks();
    const audio = new Audio();
    audio.preload = "none";
    // `loaded` is the track whose file is in `audio`, so Pause then Play resumes it where it was; the built-in
    // generative tracks have no position, so their clock keeps `elapsed` across pauses instead.
    // Each visit starts on a random song; Next/Previous and the end of a song then go through the list in order.
    let idx = Math.floor(Math.random() * tracks.length), status = "stopped", gen = null, started = 0, elapsed = 0, loaded = -1, error = "";
    let blocked = false;                        // the browser refused to start sound before any click/tap/key
    const listeners = new Set();
    const emit = () => listeners.forEach((fn) => fn(api));
    // Music sits well under the system sounds: the volume slider maps on a squared (perceptual) curve, and each song
    // is scaled by its loudness-matching `gain` from config.js — at the default 70% a typical song plays ~14 dB below
    // its file's own level.
    // iPhones and iPads ignore `volume` on media (it stays 1), so neither the slider, the per-song gain nor Mute did
    // anything there. On such a device the music is routed through a Web Audio gain node, which they do honour.
    // Current iOS accepts and reports back whatever volume is set but still plays at full level, so a read-back test
    // can't detect it: every iPhone/iPad (iPadOS reports itself as a Mac with touch) takes the Web Audio route.
    const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const fixedVolume = isIOS || (() => { try { const a = new Audio(); a.volume = 0.5; return a.volume !== 0.5; } catch { return false; } })();
    let route = null;                           // the gain node, once the element is routed
    const ensureRoute = () => {
      if (!fixedVolume || route) return;
      // Web Audio on iOS is "ambient" (silenced by the ring/silent switch); music should play like media does.
      try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
      const ctx = Sound.ensure();
      if (!ctx) return;
      try {
        route = ctx.createGain();
        ctx.createMediaElementSource(audio).connect(route);
        route.connect(ctx.destination);
      } catch { route = null; }
    };
    const syncVol = () => {
      const g = Number(tracks[idx]?.gain), gain = Number.isFinite(g) ? Math.max(0, Math.min(1, g)) : 0.4;
      const v = Sound.level() ** 2 * gain;
      audio.muted = v === 0;                    // Mute / volume 0: the element's own switch as well (works everywhere)
      if (route) route.gain.value = v;
      else audio.volume = v;
    };
    Sound.onChange(syncVol);
    // Silence whatever is sounding, keeping the position.
    const halt = () => {
      if (gen) { elapsed += (performance.now() - started) / 1000; gen.stop(); gen = null; }
      audio.pause();
    };
    function setPlaying(on) {
      halt();
      error = "";
      blocked = false;
      status = on ? "playing" : "paused";
      if (on) {
        const t = tracks[idx];
        if (t.src) {
          if (loaded !== idx) { audio.src = t.src; loaded = idx; }
          ensureRoute();
          if (route) Sound.ensure();            // a suspended context would play the routed music silently
          syncVol();
          const want = idx;
          audio.play().catch((err) => {
            // AbortError just means a newer src/pause replaced this play(); blocked autoplay just pauses; anything else fails.
            if (err?.name === "AbortError" || status !== "playing" || idx !== want) return;
            if (err?.name !== "NotAllowedError") return fail();
            setPlaying(false);
            blocked = true;
            emit();
          });
        } else {
          started = performance.now();
          gen = generative(t);
          gen.start();
        }
      }
      emit();
    }
    // A file that can't be played: stop on it and say so, rather than skipping on (which could spin through a list of bad files).
    function fail() {
      loaded = -1;
      halt();
      status = "paused";
      error = "Can't play this file";
      emit();
    }
    function go(i) {
      halt();                                   // before the reset, so the old track's time isn't carried over
      idx = (i + tracks.length) % tracks.length;
      loaded = -1; elapsed = 0;
      setPlaying(true);
    }
    function stop() {
      halt();
      status = "stopped";
      elapsed = 0;
      error = "";
      if (loaded === idx) { try { audio.currentTime = 0; } catch {} }
      emit();
    }
    audio.onended = () => { if (loaded === idx && status === "playing") go(idx + 1); };   // not the unlock's silence
    audio.onerror = () => { if (status === "playing" && loaded === idx && tracks[idx].src) fail(); };
    const api = {
      tracks,
      get index() { return idx; },
      get track() { return tracks[idx]; },
      get status() { return status; },
      get playing() { return status === "playing"; },
      get error() { return error; },
      get isFile() { return !!tracks[idx].src; },
      get generating() { return !!gen; },
      get blocked() { return blocked; },
      // Called inside the logon click/key so browsers that only allow sound from a gesture (Safari, iOS) let the
      // desktop start the music a couple of seconds later. It plays a moment of generated silence, never the song:
      // iPhones ignore `muted`/`volume` tricks here, so a muted song would be heard over the Welcome screen.
      unlock() {
        if (status !== "stopped" || !tracks[idx].src) return;
        loaded = -1;                            // the song itself loads when the desktop starts it
        ensureRoute();                          // inside the press, so the audio context starts running too
        audio.src = silentClip();
        audio.play().then(() => { if (status !== "playing") audio.pause(); }, () => {});
      },
      seconds() {
        return tracks[idx].src ? (loaded === idx ? audio.currentTime || 0 : 0)
          : elapsed + (gen ? (performance.now() - started) / 1000 : 0);
      },
      play() { if (status !== "playing") setPlaying(true); },
      pause() { if (status === "playing") setPlaying(false); },
      toggle() { setPlaying(status !== "playing"); },
      stop,
      next: () => go(idx + 1),
      prev: () => go(idx - 1),
      go,
      onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    };
    return api;
  })();

  // Per-event activation: a touch/pen tap (or a keyboard Enter/Space "click", detail 0) opens; a mouse click selects and a
  // mouse double-click opens. Decided per event, so a hybrid laptop with a touch screen behaves right for each input.
  // The input is read from the press that began the click (pointerdown / touchstart), not from the click itself:
  // iPhone Safari labels the click after a finger tap pointerType "mouse", which made taps only select.
  let lastPointer = "mouse";
  addEventListener("pointerdown", (e) => { lastPointer = e.pointerType || "mouse"; }, true);
  addEventListener("touchstart", () => { lastPointer = "touch"; }, { capture: true, passive: true });
  const activates = (e) => e.detail === 0 || lastPointer !== "mouse";
  const mouseDbl = () => lastPointer === "mouse";

  // The user folder (C:\Users\<name>): four standard subfolders. Paths are "" (the folder itself) or a subfolder name.
  const FOLDERS = {
    "": { name: S.name, slug: "user" },
    Documents: { name: "Documents", slug: "folder-docs" },
    Pictures: { name: "Pictures", slug: "fm-pictures" },
    Music: { name: "Music", slug: "fm-music" },
    Links: { name: "Links", slug: "folder" },
  };
  const SUBFOLDERS = ["Documents", "Pictures", "Music", "Links"];
  function folderItems(path) {
    switch (path) {
      case "": return SUBFOLDERS.map((n) => ({ key: n, kind: "folder", go: n, name: n, slug: FOLDERS[n].slug, type: "File Folder" }));
      case "Documents": return [{ key: "Documents/Notes", kind: "doc", name: "Notes", slug: "fm-documents", type: "Text Document",
        desc: "Opens in Notepad. Saved only in this browser." }];
      case "Pictures": return PHOTOS.map((p, i) => ({ key: `Pictures/${i}`, kind: "photo", i, name: p.caption || fileName(p.src), src: p.src, type: "Picture" }));
      case "Music": return allTracks().map((t, i) => ({ key: `Music/${i}`, kind: "track", i, name: t.title, slug: "wmp",
        type: t.src ? "Audio file" : "Built-in ambient", desc: t.artist || "" }));
      case "Links": return LINKS.map((l, i) => ({ key: `Links/${i}`, kind: "link", name: l.name, url: l.url, slug: l.icon || "globe", type: "Link", desc: l.url }));
      default: return [];
    }
  }
  const findFolder = (s) => SUBFOLDERS.find((n) => n.toLowerCase() === String(s).trim().toLowerCase());

  // Names that open something: URL hashes (#documents,wmp — older #about/#projects/#music/#contact/#terminal still work),
  // the Command Prompt's start/open, and Start Search. [app id, argument].
  const TARGETS = {
    explorer: ["explorer", ""], user: ["explorer", ""], [S.name.toLowerCase()]: ["explorer", ""], about: ["explorer", ""], projects: ["explorer", ""],
    documents: ["explorer", "Documents"], pictures: ["explorer", "Pictures"], links: ["explorer", "Links"], contact: ["explorer", "Links"],
    notepad: ["notepad"], notes: ["notepad"],
    photos: ["photos"], gallery: ["photos"], "photo-gallery": ["photos"],
    wmp: ["wmp"], wmplayer: ["wmp"], music: ["wmp"], "media-player": ["wmp"],
    cmd: ["cmd"], terminal: ["cmd"],
    bin: ["bin"], "recycle-bin": ["bin"], personalize: ["personalize"],
  };
  const resolveTarget = (s) => TARGETS[String(s).trim().toLowerCase().replace(/\s+/g, "-")] || TARGETS[String(s).trim().toLowerCase()];

  /* ═════════ Apps ═════════ */
  const APPS = {
    explorer: {
      title: S.name, icon: "user", w: 760, h: 500,
      render(body, win) {
        body.classList.add("glass-top");
        const st = { path: "", q: "", sel: null, mode: "icons", back: [], fwd: [] };
        body.innerHTML = `
          <div class="vx">
            <div class="vx-nav">
              <div class="vx-arrows">
                <button class="vx-arrow back" aria-label="Back" title="Back">${icon("i-arrow")}</button>
                <button class="vx-arrow fwd" aria-label="Forward" title="Forward">${icon("i-arrow")}</button>
              </div>
              <div class="vx-crumbs" role="navigation" aria-label="Address"></div>
              <input class="vx-search" type="search" placeholder="Search" aria-label="Search this folder" autocomplete="off" spellcheck="false">
            </div>
            <div class="vx-cmd"></div>
            <div class="vx-main">
              <nav class="vx-pane" aria-label="Favorite Links">
                <h4>Favorite Links</h4>
                ${SUBFOLDERS.map((n) => `<button class="vx-link" data-go="${n}">${png(FOLDERS[n].slug, 16)}${n}</button>`).join("")}
              </nav>
              <div class="vx-content" tabindex="-1"></div>
            </div>
            <div class="vx-details" aria-live="polite"></div>
          </div>`;
        const $b = (s) => $(s, body);
        const content = $b(".vx-content"), crumbs = $b(".vx-crumbs"), cmd = $b(".vx-cmd"), details = $b(".vx-details");
        const search = $b(".vx-search"), backBtn = $b(".back"), fwdBtn = $b(".fwd");
        let shown = [];

        function visible() {
          if (!st.q) return folderItems(st.path);
          const q = st.q.toLowerCase(), out = [];
          const walk = (p) => folderItems(p).forEach((it) => {
            if ([it.name, it.type, it.desc].some((s) => String(s || "").toLowerCase().includes(q))) out.push({ ...it, where: p });
            if (it.kind === "folder") walk(it.go);
          });
          walk(st.path);
          return out;
        }
        const pic = (it, px) => it.kind === "photo"
          ? `<span class="vx-photo" style="--px:${px}px"><img src="${esc(it.src)}" alt="" loading="lazy" draggable="false"></span>`
          : png(it.slug, px);
        const itemAttrs = (it, cls) => it.kind === "link"
          ? `<a class="${cls}${st.sel === it.key ? " sel" : ""}" data-key="${esc(it.key)}" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" draggable="false"`
          : `<button class="${cls}${st.sel === it.key ? " sel" : ""}" data-key="${esc(it.key)}"`;
        const closeTag = (it) => (it.kind === "link" ? "</a>" : "</button>");
        const where = (it) => (it.where !== undefined ? `${FOLDERS[it.where].name}` : "");
        const openBtn = (it) => it.kind === "link"
          ? extLink(it, "", "Open")
          : `<button data-act="open">${it.kind === "folder" ? "Open" : it.kind === "track" ? "Play" : it.kind === "photo" ? "Preview" : "Open"}</button>`;

        function render() {
          shown = visible();
          backBtn.disabled = !st.back.length;
          fwdBtn.disabled = !st.fwd.length;
          crumbs.innerHTML = `${png(FOLDERS[st.path].slug, 16)}
            <button class="crumb" data-go="">${esc(S.name)}</button>
            ${st.path ? `<span class="crumb-sep" aria-hidden="true">▶</span><button class="crumb" data-go="${st.path}">${st.path}</button>` : ""}
            ${st.q ? `<span class="crumb-sep" aria-hidden="true">▶</span><span class="crumb static">Search Results</span>` : ""}`;
          if (!shown.length) {
            content.innerHTML = `<div class="vx-empty">${st.q ? "No items match your search." : "This folder is empty."}</div>`;
          } else if (st.mode === "icons") {
            content.innerHTML = `<div class="vx-grid">${shown.map((it) =>
              `${itemAttrs(it, "vx-item")} title="${esc(it.desc || it.name)}">${pic(it, 64)}<span>${esc(it.name)}</span>${closeTag(it)}`).join("")}</div>`;
          } else {
            content.innerHTML = `<div class="vx-table" role="list">
              <div class="vx-thead" aria-hidden="true"><span>Name</span><span>Type</span><span>${st.q ? "Folder" : "Details"}</span></div>
              ${shown.map((it) => `${itemAttrs(it, "vx-row")} role="listitem"><span class="vx-c1">${pic(it, 16)}${esc(it.name)}</span><span>${esc(it.type)}</span><span>${esc(st.q ? where(it) : it.desc || "")}</span>${closeTag(it)}`).join("")}
            </div>`;
          }
          renderSel();
        }
        // Selection changes only the highlight, command bar and details pane (the items stay put, so a double-click
        // lands on the same element twice).
        function renderSel() {
          const sel = shown.find((it) => it.key === st.sel) || null;
          $$("[data-key]", content).forEach((el) => el.classList.toggle("sel", el.dataset.key === st.sel));
          cmd.innerHTML = `<button data-act="views">Views: ${st.mode === "icons" ? "Large Icons" : "Details"}</button>${sel ? openBtn(sel) : ""}`;
          const f = FOLDERS[st.path];
          details.innerHTML = sel
            ? `${pic(sel, 48)}<div><b>${esc(sel.name)}</b><div class="meta">${esc(sel.type)}${sel.where !== undefined ? ` · in ${esc(where(sel))}` : ""}</div>
               ${sel.desc ? `<div class="desc">${sel.kind === "link" ? extLink(sel, "vx-url", esc(sel.desc)) : esc(sel.desc)}</div>` : ""}</div>`
            : `${png(f.slug, 48)}<div><b>${shown.length} item${shown.length === 1 ? "" : "s"}</b><div class="meta">${st.q ? `Search results in ${esc(f.name)}` : esc(st.path ? `C:\\Users\\${S.name}\\${st.path}` : `C:\\Users\\${S.name}`)}</div></div>`;
        }
        function nav(path, push = true) {
          path = path in FOLDERS ? path : "";
          if (path === st.path && !st.q) return render();
          if (push) { st.back.push(st.path); st.fwd = []; }
          st.path = path;
          st.q = search.value = "";
          st.sel = null;
          win.setTitle(FOLDERS[path].name);
          render();
        }
        function openItem(it, viaAnchor) {
          if (it.kind === "folder") return nav(it.go);
          if (it.kind === "doc") return openApp("notepad");
          if (it.kind === "photo") return openApp("photos", it.i);
          if (it.kind === "track") return openApp("wmp", it.i);
          if (it.kind === "link" && !viaAnchor) openExternal(it.url);
        }
        const select = (key) => { st.sel = key; renderSel(); $(`[data-key="${CSS.escape(key)}"]`, content)?.focus({ preventScroll: true }); };

        body.addEventListener("click", (e) => {
          const g = e.target.closest("[data-go]");
          if (g) return nav(g.dataset.go);
          const a = e.target.closest("[data-act]");
          if (a?.dataset.act === "views") { st.mode = st.mode === "icons" ? "details" : "icons"; return render(); }
          if (a?.dataset.act === "open") { const it = shown.find((x) => x.key === st.sel); return it && openItem(it); }
          const el = e.target.closest("[data-key]");
          if (el && content.contains(el)) {
            const it = shown.find((x) => x.key === el.dataset.key);
            if (!it) return;
            if (activates(e)) { st.sel = it.key; return openItem(it, it.kind === "link"); }   // links: the anchor itself navigates
            e.preventDefault();                                                                // mouse: single click only selects
            return select(it.key);
          }
          if (e.target.closest(".vx-content") && st.sel) { st.sel = null; renderSel(); }
        });
        body.addEventListener("dblclick", (e) => {
          const el = e.target.closest("[data-key]");
          if (!el || !content.contains(el) || !mouseDbl(e)) return;
          const it = shown.find((x) => x.key === el.dataset.key);
          if (it) openItem(it);
        });
        body.addEventListener("keydown", (e) => {
          if (e.target === search) {
            if (e.key === "Escape" && search.value) { e.stopPropagation(); st.q = search.value = ""; render(); }
            return;
          }
          if ((e.key === "Backspace" || (e.altKey && e.key === "ArrowLeft")) && st.back.length) { e.preventDefault(); backBtn.click(); }
          else if (e.altKey && e.key === "ArrowRight" && st.fwd.length) { e.preventDefault(); fwdBtn.click(); }
        });
        backBtn.onclick = () => { if (!st.back.length) return; st.fwd.push(st.path); nav(st.back.pop(), false); };
        fwdBtn.onclick = () => { if (!st.fwd.length) return; st.back.push(st.path); nav(st.fwd.pop(), false); };
        search.addEventListener("input", () => { st.q = search.value.trim(); st.sel = null; render(); });
        win.api = { open: (path) => nav(path ?? "") };
        render();
      },
    },

    notepad: {
      // Stock Vista Notepad: "Untitled - Notepad", File/Edit/Format/View/Help, Lucida Console, both scroll bars and the
      // size grip, Word Wrap and the status bar off (Word Wrap on for phones). What's typed is still kept quietly in
      // this browser, so it's there next visit.
      title: "Untitled - Notepad", icon: "notepad", w: 600, h: 400,
      render(body, win) {
        const KEY = "aero-notepad";
        const opts = Object.assign({ wrap: isMobile(), status: false }, store.get("aero-notepad-opts", {}));
        body.classList.add("np-body");
        body.innerHTML = `
          <div class="np">
            <div class="np-menu" role="menubar">${["File", "Edit", "Format", "View", "Help"].map((m) =>
              `<button role="menuitem" aria-haspopup="true" aria-expanded="false" data-menu="${m}">${m}</button>`).join("")}</div>
            <div class="np-drop" role="menu" hidden></div>
            <textarea class="np-text" spellcheck="false" aria-label="Text"></textarea>
            <div class="np-status"><span class="np-pos"></span></div>
          </div>`;
        const ta = $(".np-text", body), drop = $(".np-drop", body), posEl = $(".np-pos", body), np = $(".np", body);
        const saved = store.get(KEY, null);
        ta.value = typeof saved === "string" ? saved : S.note || "";
        let t = 0;
        const save = (now) => {
          clearTimeout(t);
          const go = () => store.set(KEY, ta.value);
          now ? go() : (t = setTimeout(go, 300));
        };
        const pos = () => {
          const before = ta.value.slice(0, ta.selectionStart).split("\n");
          posEl.textContent = `Ln ${before.length}, Col ${before[before.length - 1].length + 1}`;
        };
        const applyOpts = () => {
          ta.wrap = opts.wrap ? "soft" : "off";
          ta.classList.toggle("nowrap", !opts.wrap);
          np.classList.toggle("no-status", !opts.status);
          store.set("aero-notepad-opts", opts);
        };
        const insert = (s) => { ta.setRangeText(s, ta.selectionStart, ta.selectionEnd, "end"); ta.dispatchEvent(new Event("input")); };
        const stamp = () => { const d = new Date(); return `${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} ${d.toLocaleDateString()}`; };
        const MENUS = {
          File: [["New", () => { ta.value = ""; save(true); pos(); }], ["Save", () => save(true)], "-", ["Exit", () => closeWindow("notepad")]],
          Edit: [["Time/Date", () => insert(stamp())], "-", ["Select All", () => ta.select()]],
          Format: [["Word Wrap", () => { opts.wrap = !opts.wrap; applyOpts(); }, () => opts.wrap]],
          View: [["Status Bar", () => { opts.status = !opts.status; applyOpts(); }, () => opts.status]],
          Help: [["About Notepad", () => openApp("np-about")]],
        };
        let openMenu = null;
        const closeDrop = () => { drop.hidden = true; openMenu = null; $$(".np-menu button", body).forEach((b) => b.setAttribute("aria-expanded", "false")); };
        const showDrop = (btn) => {
          const m = btn.dataset.menu;
          if (openMenu === m) return closeDrop();
          closeDrop();
          openMenu = m;
          btn.setAttribute("aria-expanded", "true");
          drop.innerHTML = MENUS[m].map((it, i) => it === "-" ? `<div class="np-sep"></div>`
            : `<button role="menuitem${it[2] ? "checkbox" : ""}" ${it[2] ? `aria-checked="${it[2]()}"` : ""} data-i="${i}"><i class="np-chk" aria-hidden="true">${it[2] && it[2]() ? "✓" : ""}</i><span>${it[0]}</span></button>`).join("");
          drop.style.left = btn.offsetLeft + "px";
          drop.hidden = false;
          $("button", drop)?.focus({ preventScroll: true });
        };
        body.addEventListener("click", (e) => {
          const mb = e.target.closest(".np-menu button");
          if (mb) return showDrop(mb);
          const item = e.target.closest(".np-drop button");
          if (item) {
            const fn = MENUS[openMenu][+item.dataset.i][1];
            closeDrop();
            fn();
            if (wins.has("notepad")) ta.focus();
          }
        });
        body.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && !drop.hidden) { e.stopPropagation(); const m = openMenu; closeDrop(); $(`[data-menu="${m}"]`, body)?.focus(); }
          if (e.key === "F5" && e.target === ta) { e.preventDefault(); insert(stamp()); }
        });
        // Any press outside the menu bar and open menu closes it: the titlebar, the desktop, the taskbar, other windows.
        const outside = (e) => { if (!drop.hidden && !(e.target instanceof Element && body.contains(e.target) && e.target.closest(".np-menu, .np-drop"))) closeDrop(); };
        document.addEventListener("pointerdown", outside, true);
        addEventListener("blur", closeDrop);
        ta.addEventListener("input", () => { save(); pos(); });
        ["keyup", "click", "select"].forEach((ev) => ta.addEventListener(ev, pos));
        applyOpts();
        pos();
        win.onClose = () => {
          if (t) save(true);
          document.removeEventListener("pointerdown", outside, true);
          removeEventListener("blur", closeDrop);
        };
        win.onFocus = () => { if (!coarse) ta.focus({ preventScroll: true }); };
      },
    },

    "np-about": {
      title: "About Notepad", icon: "notepad", w: 360, h: 196,
      render(body) {
        body.innerHTML = `
          <div class="np-about">
            ${png("notepad", 48)}
            <div class="np-about-text">
              <b>Notepad</b>
              <p>A plain text editor on ${esc(S.name)}'s desktop.</p>
              <button class="aero-btn np-about-ok">OK</button>
            </div>
          </div>`;
        $(".np-about-ok", body).onclick = () => closeWindow("np-about");
      },
    },

    photos: {
      title: "Windows Photo Gallery", icon: "photo-gallery", w: 660, h: 480,
      render(body, win) {
        body.classList.add("pg-body");
        if (!PHOTOS.length) {
          body.innerHTML = `
            <div class="pg-empty">
              ${png("photo-gallery", 48)}
              <h2>No pictures to show</h2>
              <p>This gallery doesn't have any pictures yet.</p>
            </div>`;
          win.api = { open() {} };
          return;
        }
        const label = (p, i) => p.caption || fileName(p.src) || `Picture ${i + 1}`;
        body.innerHTML = `
          <div class="pg">
            <div class="pg-head"><b>All Pictures</b><span>${PHOTOS.length} item${PHOTOS.length === 1 ? "" : "s"}</span></div>
            <div class="pg-grid">${PHOTOS.map((p, i) => `
              <button class="pg-thumb" data-i="${i}" title="${esc(label(p, i))}">
                <span class="pg-frame"><img src="${esc(p.src)}" alt="${esc(label(p, i))}" loading="lazy" draggable="false"></span>
                <span class="pg-cap">${esc(label(p, i))}</span>
              </button>`).join("")}</div>
            <div class="pg-viewer" role="dialog" aria-label="Picture viewer" hidden>
              <div class="pg-stage"><img alt="" draggable="false"></div>
              <div class="pg-title"></div>
              <div class="pg-ctl">
                <button class="pg-btn" data-v="gallery">Back to Gallery</button>
                <button class="pg-btn round" data-v="prev" aria-label="Previous">◀</button>
                <span class="pg-count"></span>
                <button class="pg-btn round" data-v="next" aria-label="Next">▶</button>
              </div>
            </div>
          </div>`;
        const viewer = $(".pg-viewer", body), vImg = $(".pg-stage img", body), vTitle = $(".pg-title", body), vCount = $(".pg-count", body);
        let cur = -1, sel = -1;
        const view = (i) => {
          cur = (i + PHOTOS.length) % PHOTOS.length;
          sel = cur;
          const p = PHOTOS[cur];
          vImg.src = p.src;
          vImg.alt = label(p, cur);
          vTitle.textContent = label(p, cur);
          vCount.textContent = `${cur + 1} of ${PHOTOS.length}`;
          viewer.hidden = false;
          win.setTitle(`${label(p, cur)} - Windows Photo Gallery`);
          $("[data-v=next]", viewer).focus({ preventScroll: true });
        };
        const gallery = () => {
          viewer.hidden = true;
          win.setTitle("Windows Photo Gallery");
          $(`.pg-thumb[data-i="${cur}"]`, body)?.focus({ preventScroll: true });
          cur = -1;
        };
        const markSel = () => $$(".pg-thumb", body).forEach((b) => b.classList.toggle("sel", +b.dataset.i === sel));
        body.addEventListener("click", (e) => {
          const v = e.target.closest("[data-v]")?.dataset.v;
          if (v === "gallery") return gallery();
          if (v === "prev") return view(cur - 1);
          if (v === "next") return view(cur + 1);
          const tile = e.target.closest(".pg-thumb");
          if (!tile) return;
          sel = +tile.dataset.i;
          if (activates(e)) view(sel); else markSel();
        });
        body.addEventListener("dblclick", (e) => {
          const tile = e.target.closest(".pg-thumb");
          if (tile && mouseDbl(e)) view(+tile.dataset.i);
        });
        body.addEventListener("keydown", (e) => {
          if (viewer.hidden) return;
          if (e.key === "Escape") { e.stopPropagation(); gallery(); }
          else if (e.key === "ArrowLeft") { e.preventDefault(); view(cur - 1); }
          else if (e.key === "ArrowRight") { e.preventDefault(); view(cur + 1); }
        });
        win.api = { open: (i) => { if (Number.isInteger(i) && PHOTOS[i]) view(i); } };
      },
    },

    wmp: {
      title: "Windows Media Player", icon: "wmp", w: 440, h: 540,
      render(body, win) {
        const tracks = Player.tracks;
        const nBuiltIn = tracks.filter((t) => !t.src).length;   // the built-in tracks, when they are in use, come first
        const row = (t, i) => `<li><button data-i="${i}"><span>${esc(t.title)}</span><small>${esc(t.artist || "")}</small></button></li>`;
        const bars = Array.from({ length: 24 }, (_, i) =>
          `<span class="viz-bar" style="--peak:${30 + Math.random() * 65}%;animation-delay:${(-i * 0.13).toFixed(2)}s"></span>`).join("");
        body.classList.add("wmp-body");
        body.innerHTML = `
          <div class="wmp">
            <div class="wmp-screen"><div class="wmp-np"><b></b><small></small></div><div class="wmp-time">0:00</div>${bars}</div>
            <div class="wmp-bar">
              <button class="wmp-btn stop" aria-label="Stop" title="Stop">■</button>
              <button class="wmp-btn prev" aria-label="Previous" title="Previous">⏮</button>
              <button class="wmp-btn play" aria-label="Play" title="Play">▶</button>
              <button class="wmp-btn next" aria-label="Next" title="Next">⏭</button>
              <input class="wmp-vol" type="range" min="0" max="100" aria-label="Volume">
            </div>
            <div class="wmp-list">
              ${nBuiltIn ? `<div class="wmp-head">Built-in ambient <small>original, generated in your browser</small></div>
              <ol>${tracks.slice(0, nBuiltIn).map(row).join("")}</ol>` : ""}
              ${tracks.length > nBuiltIn ? `<div class="wmp-head">Music</div><ol>${tracks.slice(nBuiltIn).map((t, i) => row(t, i + nBuiltIn)).join("")}</ol>` : ""}
            </div>
            ${spotifyLink ? `<div class="wmp-foot">${extLink(spotifyLink, "aero-btn", `${png(spotifyLink.icon || "fm-music", 16)}Spotify profile ↗`)}</div>` : ""}
          </div>`;
        // A view on the shared Player: the buttons drive it, and every change (from here or the desktop pill) repaints.
        const wmp = $(".wmp", body), playBtn = $(".play", body), vol = $(".wmp-vol", body), time = $(".wmp-time", body);
        const vizBars = $$(".viz-bar", body);
        let raf = 0;
        const syncVol = () => { vol.value = Math.round(Sound.state.volume * 100); };
        const offVol = Sound.onChange(syncVol);
        syncVol();
        vol.oninput = () => Sound.setVolume(vol.value / 100);

        const paintTime = () => {
          const s = Math.floor(Player.seconds());
          time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
        };
        const loop = () => {
          paintTime();
          if (Player.generating && Sound.analyser) {
            const data = new Uint8Array(Sound.analyser.frequencyBinCount);
            Sound.analyser.getByteFrequencyData(data);
            vizBars.forEach((b, i) => (b.style.height = Math.max(6, (data[i + 1] / 255) * 100) + "%"));
          }
          raf = requestAnimationFrame(loop);
        };
        const paint = () => {
          const t = Player.track, on = Player.playing;
          $(".wmp-np b", body).textContent = t.title;
          $(".wmp-np small", body).textContent = Player.error || t.artist || "";
          $$(".wmp-list button[data-i]", body).forEach((b) => b.parentElement.classList.toggle("current", +b.dataset.i === Player.index));
          wmp.classList.toggle("playing", on);
          wmp.classList.toggle("fake", on && Player.isFile);
          playBtn.textContent = on ? "❚❚" : "▶";
          playBtn.setAttribute("aria-label", on ? "Pause" : "Play");
          playBtn.title = on ? "Pause" : "Play";
          cancelAnimationFrame(raf);
          raf = 0;
          if (on) loop();
          else { vizBars.forEach((b) => (b.style.height = "")); paintTime(); }
        };
        const offPlayer = Player.onChange(paint);
        playBtn.onclick = () => Player.toggle();
        $(".stop", body).onclick = () => Player.stop();
        $(".prev", body).onclick = () => Player.prev();
        $(".next", body).onclick = () => Player.next();
        $(".wmp-list", body).addEventListener("click", (e) => {
          const b = e.target.closest("button[data-i]");
          if (b) Player.go(+b.dataset.i);
        });
        win.onClose = () => { cancelAnimationFrame(raf); offPlayer(); offVol(); };
        win.api = { open: (i) => { if (Number.isInteger(i) && tracks[i]) Player.go(i); } };
        paint();
      },
    },

    cmd: {
      title: "Command Prompt", icon: "cmd", w: 660, h: 400,
      render(body, win) {
        body.classList.add("dark");
        const home = `C:\\Users\\${S.name}`;
        let cwd = "";
        const promptText = () => (cwd ? `${home}\\${cwd}>` : `${home}>`);
        body.innerHTML = `<div class="term"><div class="term-out"></div><label class="term-line"><span class="term-prompt"></span><input spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Command"></label></div>`;
        const term = $(".term", body), out = $(".term-out", body), input = $("input", body), promptEl = $(".term-prompt", body);
        promptEl.textContent = promptText();
        const history = [];
        let hIdx = 0;
        const print = (html = "") => { out.insertAdjacentHTML("beforeend", html + "\n"); term.scrollTop = term.scrollHeight; };
        const pad = (s, n) => esc(s) + " ".repeat(Math.max(1, n - String(s).length));
        const openables = ["notepad", "explorer", "photos", "wmp", "documents", "pictures", "music", "links", ...LINKS.map((l) => l.name.toLowerCase())];
        const start = (arg) => {
          const raw = arg.trim().replace(/^"(.*)"$/, "$1");
          if (!raw) return print(`Try one of: ${openables.map(esc).join(", ")}`);
          const l = LINKS.find((x) => x.name.toLowerCase() === raw.toLowerCase());
          if (l) { openExternal(l.url); return print(`Opening ${esc(l.name)}: <a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.url)}</a>`); }
          const folder = findFolder(raw);
          const tgt = folder ? ["explorer", folder] : resolveTarget(raw);
          if (!tgt) return print(`<span class=err>The system cannot find the file ${esc(raw)}.</span>\nTry one of: ${openables.map(esc).join(", ")}`);
          openApp(tgt[0], tgt[1]);
        };
        const dir = () => {
          const items = folderItems(cwd);
          const d = new Date(), stampD = d.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });
          print([` Directory of ${esc(cwd ? `${home}\\${cwd}` : home)}`, "",
            ...items.map((it) => `${stampD}  ${it.kind === "folder" ? "&lt;DIR&gt;         " : it.kind === "link" ? "&lt;LINK&gt;        " : "              "}${it.kind === "folder" ? `<span class=hl>${esc(it.name)}</span>` : esc(it.name)}`),
            `${" ".repeat(15)}${items.length} item(s)`].join("\n"));
        };
        const HELP = [
          ["HELP", "Shows this list."],
          ["WHOAMI", "Shows who is logged on."],
          ["LINKS", `Lists ${S.name}'s links.`],
          ["START name", "Opens a program, folder or link (OPEN works too)."],
          ["", `e.g. start notepad · start pictures${LINKS[0] ? ` · start ${LINKS[0].name.toLowerCase()}` : ""}`],
          ["DIR", "Lists the files and folders here."],
          ["CD folder", "Changes folder (CD .. goes back up)."],
          ["NOTEPAD", "Opens Notepad."],
          ["EXPLORER", "Opens this folder in Windows Explorer."],
          ["DATE / TIME", "Shows the date or time."],
          ["VER", "Shows the Windows version."],
          ["ECHO text", "Prints text."],
          ["CLS", "Clears the screen."],
          ["EXIT", "Closes Command Prompt."],
        ];
        const cmds = {
          help: () => print(HELP.map(([c, d]) => `${c ? `<span class=hl>${pad(c, 13)}</span>` : " ".repeat(13)}${esc(d)}`).join("\n")),
          whoami: () => print(esc(`${S.name}-PC\\${S.name}`.toLowerCase())),
          links: () => print(LINKS.length
            ? LINKS.map((l) => `  ${pad(l.name, 11)}<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.url)}</a>`).join("\n")
            : "No links."),
          start, open: start,
          notepad: () => openApp("notepad"),
          explorer: (arg) => { const f = arg.trim() === "." || !arg.trim() ? cwd : findFolder(arg); openApp("explorer", f ?? cwd); },
          dir,
          cd: (arg) => {
            const a = arg.trim().replace(/^"(.*)"$/, "$1");
            if (!a) return print(esc(cwd ? `${home}\\${cwd}` : home));
            if (a === ".." || a === "\\" || a === "~" || a.toLowerCase() === home.toLowerCase()) { cwd = ""; return; }
            const f = findFolder(a.replace(/[\\/]+$/, ""));
            if (f && !cwd) cwd = f;
            else print("<span class=err>The system cannot find the path specified.</span>");
          },
          date: () => print(`The current date is: ${new Date().toLocaleDateString([], { weekday: "short", year: "numeric", month: "2-digit", day: "2-digit" })}`),
          time: () => print(`The current time is: ${new Date().toLocaleTimeString()}`),
          ver: () => print("\nMicrosoft Windows [Version 6.0.6000]"),
          echo: (arg) => print(esc(arg || "ECHO is on.")),
          cls: () => (out.innerHTML = ""),
          exit: () => closeWindow("cmd"),
        };
        cmds["cd.."] = () => cmds.cd("..");
        input.addEventListener("keydown", (e) => {
          if (e.key === "ArrowUp" && hIdx > 0) { input.value = history[--hIdx]; e.preventDefault(); }
          else if (e.key === "ArrowDown") { hIdx = Math.min(hIdx + 1, history.length); input.value = history[hIdx] ?? ""; e.preventDefault(); }
          else if (e.key === "Enter") {
            const raw = input.value.trim();
            input.value = "";
            print(`${esc(promptText())}${esc(raw)}`);
            if (raw) {
              history.push(raw);
              hIdx = history.length;
              const [c, ...rest] = raw.split(/\s+/);
              const fn = cmds[c.toLowerCase()];
              if (fn) { fn(rest.join(" ")); if (c.toLowerCase() !== "cls") print(); }
              else print(`'${esc(c)}' is not recognized as an internal or external command,\noperable program or batch file. Type <span class=hl>help</span> for a list.\n`);
            }
            if (wins.has("cmd")) promptEl.textContent = promptText();
          }
        });
        term.addEventListener("click", () => { if (!getSelection().toString()) input.focus({ preventScroll: true }); });
        print(`Microsoft Windows [Version 6.0.6000]\nCopyright (c) 2006 Microsoft Corporation.  All rights reserved.\n\nType <span class=hl>help</span> for a list of commands.\n`);
        win.onFocus = () => { if (!coarse) input.focus({ preventScroll: true }); };
      },
    },

    personalize: {
      title: "Personalize", icon: "personalize", w: 520, h: 300,
      render(body, win) {
        body.innerHTML = `
          <div class="pz">
            <h2>Personalize appearance and sounds</h2>
            <h3>Window Color and Appearance</h3>
            <div class="pz-colors">${GLASS.map((g) =>
              `<button class="pz-color" data-glass="${g.id}" style="--c:${g.rgb}" title="${esc(g.name)}" aria-label="${esc(g.name)}"></button>`).join("")}</div>
            <label class="pz-check"><input type="checkbox" class="pz-trans"> Enable transparency</label>
            <h3>Sounds</h3>
            <label class="pz-check"><input type="checkbox" class="pz-sound"> Play sounds (bubbles, startup sound, music)</label>
          </div>`;
        const sync = () => {
          $$(".pz-color", body).forEach((b) => b.classList.toggle("sel", b.dataset.glass === prefs.glass));
          $(".pz-trans", body).checked = prefs.transparency;
          $(".pz-sound", body).checked = !Sound.state.muted;
        };
        body.addEventListener("click", (e) => {
          const g = e.target.closest("[data-glass]");
          if (g) setPrefs({ glass: g.dataset.glass });
          sync();
        });
        $(".pz-trans", body).onchange = (e) => setPrefs({ transparency: e.target.checked });
        $(".pz-sound", body).onchange = (e) => Sound.setMuted(!e.target.checked);
        const off = Sound.onChange(sync);
        win.onClose = off;
        sync();
      },
    },

    bin: {
      title: "Recycle Bin", icon: "recycle-bin", w: 380, h: 270,
      render(body) {
        body.innerHTML = `<div class="bin"><p class="muted">This folder is empty.</p></div>`;
      },
    },
  };

  /* ═════════ Desktop background ═════════ */
  // Animated backgrounds that shuffle: each visit starts on a random one, and after its turn the next fades in, in a
  // shuffled order that never repeats back to back. A seamless loop stays up for about a minute; a clip plays once
  // through. Each lives in assets/backgrounds/desktop-<id>-{720,1080,1440,2160}.mp4 plus desktop-<id>-poster.jpg, and
  // every screen gets the copy it can actually show: 4K for 4K screens, then 1440p, 1080p, and 720p for small screens
  // or data-saver mode (phones stop at 1080p). Nothing plays while the desktop is hidden; reduced motion keeps one
  // still frame. To add one, drop in the files and list it here. `sat` gives a clip a light colour lift on phones only
  // (styles.css, .wp-video.lift), where these softer clips looked flat next to the vivid landscape. `top` is the colour
  // along the clip's top edge: the desktop's own background colour, which iOS Safari uses for any strip it tints.
  // `phoneX` is where a clip is anchored on phone-width screens (object-position x), which only show a slice of it.
  // `phone` means the clip has its own cut for upright phones, desktop-<id>-phone-{720,1080}.mp4 and -phone-poster.jpg:
  // a tall slice of it with more of its own sky (and moving clouds) built on above, sat at the foot of the screen
  // (styles.css, .wallpaper.tall); `sky` is a gradient behind it, for any gap above on an unusually tall screen.
  const WALLPAPERS = [
    // "ISLAND: 2006 Aero Ambience | Wii Menu Beach Channel" by Focusyn Audio (YouTube), 53:24–54:24, its end
    // crossfaded into its start for a seamless 58.5 s loop. Its phone cut is the beach on its left third, with clouds
    // matted from the clip's clear sky (25 s out of step, scaled up 2.1×) stacked above it and feathered in.
    { id: "island", loop: true, top: "#1e39d8", phone: true, sky: ["#1e39d8", "#2645fd"] },
    { id: "landscape", loop: true, top: "#0a48a0" },  // "Frutiger Aero Landscape 2009" by whitekraw (Wallpaper Engine), seamless 14.4 s
    { id: "lounge", sat: 1.15, top: "#6a93ba" }, // "Lucid Skies | Frutiger Aero Ambience" by Dreamfibre (YouTube), 0:55–1:53
    { id: "tomorrow", sat: 1.08, top: "#55c2e8" }, // "Tomorrow Awaits | Frutiger Aero Ambience" by Dreamfibre (YouTube), 53:50–54:49
  ];
  const WP_TURN = 58, WP_FADE = 1.6, WP_PRELOAD = 10;   // seconds: a loop's turn, the crossfade, head start for the next
  const wallEl = $("#wallpaper"), wpDesk = $("#desktop");
  const upright = matchMedia("(max-width: 700px) and (orientation: portrait)");   // matches styles.css .wallpaper.tall
  const wpCut = (w) => (w.phone && upright.matches ? "phone-" : "");
  const wpFile = (w, tier) => `assets/backgrounds/desktop-${w.id}-${wpCut(w)}${wpCut(w) ? Math.min(tier, 1080) : tier}.mp4`;
  const wpPoster = (w) => `url("assets/backgrounds/desktop-${w.id}-${wpCut(w)}poster.jpg")`;
  let wpTop = WALLPAPERS[0].top;
  const wpShow = (w) => {
    wallEl.style.backgroundImage = wpPoster(w);
    wallEl.style.setProperty("--wp-x", w.phoneX || "center");
    wallEl.style.setProperty("--wp-poster", wpPoster(w));
    wallEl.classList.toggle("tall", !!w.phone);
    if (w.sky) { wallEl.style.setProperty("--wp-sky1", w.sky[0]); wallEl.style.setProperty("--wp-sky2", w.sky[1]); }
    if (w.top) { wpTop = w.top; wpDesk.style.setProperty("--wp-top", w.top); }
    syncPageColor();
  };
  // The page's own background colour follows the screen on top: black for power-on, boot and shut-down, the logon
  // photo's sky, the wallpaper's top edge on the desktop. iOS Safari shows it in the strip under the status bar
  // (nothing is position: fixed for it to sample instead, see styles.css :root), and browsers that read
  // theme-color tint their bars with it.
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  function syncPageColor() {
    const shown = (id) => { const el = document.getElementById(id); return el && !el.hidden; };
    const color = shown("poweron") || shown("bootscreen") || shown("off") ? "#000"
      : shown("logon") ? (phoneSafari ? "#408c97" : "#b8e4ad")   // iPhone Safari: only the strip under its toolbar shows it
      : shown("desktop") ? wpTop : "#000";
    document.documentElement.style.backgroundColor = color;
    themeMeta?.setAttribute("content", color);
  }
  for (const id of ["poweron", "bootscreen", "logon", "desktop", "off"]) {
    const el = document.getElementById(id);
    if (el) new MutationObserver(syncPageColor).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  }
  let deck = [];
  const nextWall = (last) => {          // deal from a shuffled deck, reshuffling (never repeating `last`) when empty
    if (!deck.length) {
      deck = WALLPAPERS.slice();
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      if (deck.length > 1 && deck[0] === last) deck.push(deck.shift());
    }
    return deck.shift();
  };
  let wpCur = nextWall(null), wpRecut = null;
  wpShow(wpCur);
  upright.addEventListener("change", () => { wpShow(wpCur); wpRecut?.(); });   // turned: the other cut, same moment
  if (!reduceMotion) {
    const c = navigator.connection, lite = c?.saveData || /(^|-)(2g|3g)$/.test(c?.effectiveType || "");
    const dpr = devicePixelRatio || 1;
    // the screen's (or a bigger window's) long side, in device pixels
    const px = Math.max(screen.width, screen.height, innerWidth, innerHeight) * dpr;
    const phone = coarse && Math.min(screen.width, screen.height) < 700;
    const tier = lite ? 720 : px >= 3200 && !phone ? 2160 : px >= 2300 && !phone ? 1440 : px > 1280 ? 1080 : 720;
    const vids = [...wallEl.querySelectorAll(".wp-video")];
    let front = vids[0], back = vids[1], queued = null, fading = false, shown = 0, lastT = 0;
    const load = (v, w) => {
      v.loop = !!w.loop || WALLPAPERS.length === 1; v.preload = "auto"; v.src = wpFile(w, tier); v.load();
      v.style.setProperty("--wp-x", w.phoneX || "center");
      v.classList.toggle("tall", !!w.phone);   // each video keeps its own layout through a crossfade
      v.classList.toggle("lift", !!w.sat); if (w.sat) v.style.setProperty("--wp-sat", w.sat);
    };
    const play = (v) => { if (!wpDesk.hidden) v.play().catch(() => {}); };
    load(front, wpCur); front.classList.add("on");
    const swap = () => {                // fade the queued background in over the current one
      if (fading || !queued || back.readyState < 3) return;
      fading = true; back.currentTime = 0; play(back);
      back.classList.add("on", "top"); front.classList.remove("top");
      wpShow(queued);
      setTimeout(() => {
        front.classList.remove("on"); front.pause(); front.removeAttribute("src"); front.load();
        [front, back] = [back, front]; wpCur = queued; queued = null; fading = false; shown = 0; lastT = 0;
      }, WP_FADE * 1000 + 100);
    };
    vids.forEach((v) => v.addEventListener("canplay", () => { if (v === back && queued && endsSoon()) swap(); }));
    const left = () => (front.loop ? WP_TURN - shown : (front.duration || Infinity) - front.currentTime);
    const endsSoon = () => left() <= WP_FADE || front.ended;
    vids.forEach((v) => v.addEventListener("timeupdate", () => {
      if (v !== front || fading || WALLPAPERS.length < 2) return;
      const t = v.currentTime; shown += t >= lastT ? t - lastT : t; lastT = t;   // seconds on screen, across loops
      if (!queued && left() <= WP_PRELOAD) { queued = nextWall(wpCur); load(back, queued); }
      if (queued && endsSoon()) {
        // iOS may hold off buffering a video that isn't playing: start the next one (still invisible) so it loads
        if (back.readyState < 3 && back.paused) play(back);
        swap();
      }
    }));
    vids.forEach((v) => v.addEventListener("ended", () => { if (v === front) swap(); }));
    const syncWallpaper = () => {
      if (wpDesk.hidden) vids.forEach((v) => v.pause());
      else { play(front); if (fading) play(back); }
    };
    new MutationObserver(syncWallpaper).observe(wpDesk, { attributes: true, attributeFilter: ["hidden"] });
    syncWallpaper();
    wpRecut = () => {
      if (!wpCur.phone || fading) return;
      const t = front.currentTime, v = front;
      load(v, wpCur);
      v.addEventListener("loadedmetadata", () => { v.currentTime = t; }, { once: true });
      if (!wpDesk.hidden) play(v);
    };
  }
  const DESK_BUBBLES = 20;                // floating at once on a laptop-sized screen (scaled to the screen)

  /* ═════════ Personalization ═════════ */
  const GLASS = [
    { id: "sky", name: "Sky", rgb: "110, 170, 230" },
    { id: "aqua", name: "Aqua", rgb: "70, 195, 210" },
    { id: "leaf", name: "Leaf", rgb: "110, 205, 130" },
    { id: "violet", name: "Violet", rgb: "160, 130, 225" },
    { id: "blush", name: "Blush", rgb: "235, 135, 185" },
    { id: "graphite", name: "Graphite", rgb: "85, 95, 112" },
  ];
  const savedPrefs = store.get("aero-prefs", {});
  delete savedPrefs.wallpaper;              // left over from when there were several backgrounds to pick from
  const prefs = Object.assign({ glass: "sky", transparency: true }, savedPrefs, { v: 3 });
  function setPrefs(patch) {
    Object.assign(prefs, patch);
    store.set("aero-prefs", prefs);
    applyPrefs();
  }
  function applyPrefs() {
    const glass = GLASS.find((g) => g.id === prefs.glass) || GLASS[0];
    document.documentElement.style.setProperty("--glass", glass.rgb);
    document.body.classList.toggle("no-glass", !prefs.transparency);
    if (!$("#desktop").hidden) setBubbleCount(DESK_BUBBLES);
  }

  /* ═════════ Window manager ═════════ */
  const layer = $("#windows"), tasks = $("#tasks");
  const wins = new Map();
  let z = 10, cascade = 0;

  // Each app is a single window: opening it again brings that window back (and passes `arg` on, e.g. a folder path).
  function openApp(id, arg) {
    const app = APPS[id];
    if (!app) return;
    closeMenus();
    if (wins.has(id)) {
      restore(id);
      if (arg !== undefined) wins.get(id).api?.open?.(arg);
      return;
    }

    const el = document.createElement("section");
    el.className = "window";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", app.title);
    el.innerHTML = `
      <header class="titlebar">${png(app.icon, 16)}<span class="tb-title">${esc(app.title)}</span>
        <div class="caption">
          <button class="cap min" aria-label="Minimize"></button>
          <button class="cap max" aria-label="Maximize"></button>
          <button class="cap close" aria-label="Close"></button>
        </div>
      </header>
      <div class="window-body"></div>`;

    const area = layer.getBoundingClientRect();
    const w = Math.min(app.w, area.width - 16), h = Math.min(app.h, area.height - 16);
    const off = (cascade++ % 6) * 26;
    el.style.width = w + "px";
    el.style.height = h + "px";
    el.style.left = Math.max(8, Math.min(area.width - w - 8, (area.width - w) / 2 - 70 + off)) + "px";
    el.style.top = Math.max(8, Math.min(area.height - h - 8, (area.height - h) / 2 - 40 + off)) + "px";
    if (isMobile()) el.classList.add("maximized");

    const btn = document.createElement("button");
    btn.className = "task-btn";
    btn.innerHTML = `${png(app.icon, 22)}<span>${esc(app.title)}</span>`;
    btn.title = app.title;
    btn.onclick = () => {
      const win = wins.get(id);
      if (win.el.classList.contains("minimized")) restore(id);
      else if (!win.el.classList.contains("inactive")) minimize(id);
      else focusWin(id);
    };
    tasks.append(btn);

    const win = { el, btn, onClose: null, onFocus: null, api: null };
    win.setTitle = (t) => {
      $(".tb-title", el).textContent = t;
      $("span", btn).textContent = t;
      btn.title = t;
      el.setAttribute("aria-label", t);
    };
    wins.set(id, win);
    layer.append(el);
    app.render($(".window-body", el), win);

    $(".min", el).onclick = () => minimize(id);
    $(".max", el).onclick = () => el.classList.toggle("maximized");
    $(".close", el).onclick = () => closeWindow(id);
    el.addEventListener("pointerdown", () => focusWin(id));
    makeDraggable(el);
    focusWin(id);
    if (arg !== undefined) win.api?.open?.(arg);
  }

  function focusWin(id) {
    const win = wins.get(id);
    if (!win) return;
    const wasActive = !win.el.classList.contains("inactive") && +win.el.style.zIndex === z;
    for (const [k, w] of wins) {
      w.el.classList.toggle("inactive", k !== id);
      w.btn.classList.toggle("active", k === id);
    }
    win.el.style.zIndex = ++z;
    if (!wasActive) win.onFocus?.();
  }
  function focusTopmost() {
    let top = null;
    for (const [k, w] of wins) {
      if (!w.el.classList.contains("minimized") && (!top || +w.el.style.zIndex > +wins.get(top).el.style.zIndex)) top = k;
    }
    if (top) focusWin(top);
    else for (const w of wins.values()) w.btn.classList.remove("active");
  }
  function minimize(id) {
    const w = wins.get(id);
    w.el.classList.add("minimized", "inactive");
    w.btn.classList.remove("active");
    focusTopmost();
  }
  function restore(id) {
    wins.get(id).el.classList.remove("minimized");
    focusWin(id);
  }
  function closeWindow(id) {
    const w = wins.get(id);
    if (!w) return;
    w.onClose?.();
    w.el.remove();
    w.btn.remove();
    wins.delete(id);
    focusTopmost();
  }
  // Leaving the desktop (log off, restart, shut down) closes every window and stops the music.
  function closeAllWindows() { [...wins.keys()].forEach(closeWindow); Player.stop(); }

  function makeDraggable(el) {
    const bar = $(".titlebar", el);
    bar.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) el.classList.toggle("maximized"); });
    bar.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button") || el.classList.contains("maximized") || e.button !== 0) return;
      const sx = e.clientX - el.offsetLeft, sy = e.clientY - el.offsetTop;
      bar.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const maxX = layer.clientWidth - 80, maxY = layer.clientHeight - 30;
        el.style.left = Math.min(maxX, Math.max(80 - el.offsetWidth, ev.clientX - sx)) + "px";
        el.style.top = Math.min(maxY, Math.max(0, ev.clientY - sy)) + "px";
      };
      const up = () => { bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", up); };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", up);
    });
  }

  // Anything with data-open opens that app (data-arg, if present, is passed on — e.g. a folder for Explorer)
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-open]");
    if (t) openApp(t.dataset.open, t.dataset.arg);
  });

  /* ═════════ Desktop hub: profile pill + a row of link orbs (centred); Recycle Bin, Notepad, Photos (top-left) ═════════ */
  // The bin art is the supplied empty/full pair, trimmed to one shared box (so a state swap never shifts the can) and
  // pre-scaled to every frame used: 48 on the desktop (96 on 2x screens), 16 in a window title / taskbar button.
  let binFull = false;                      // stock Vista starts with an empty bin; true shows the full art
  const binImg = (px) => png(binFull ? "recycle-bin-full" : "recycle-bin", px);
  // Shortcut overlay: the small white tile with a curved blue arrow that Vista draws on program and Internet shortcuts.
  const SHORTCUT = `<svg class="lnk" viewBox="0 0 16 16" aria-hidden="true"><rect x=".5" y=".5" width="15" height="15" rx="1.5" fill="#fff" stroke="#8f9eb0"/><path d="M4.2 12.2c.2-4 2.2-6 6-6.1" fill="none" stroke="#1f6fd6" stroke-width="2.2" stroke-linecap="round"/><path d="M8.3 2.9 12.2 6.2 8.4 9.2z" fill="#1f6fd6"/></svg>`;
  // Under the profile pill: the config.js links (the first four) as glossy orbs, one row, opening in a new tab.
  // Top-left corner, stacked like a classic desktop: Recycle Bin, then the Notepad and Photos shortcuts.
  const HUB_COLS = 4;
  const linkTile = (l) => ({ link: l, label: l.name, slug: l.icon || "globe" });
  const DESK = [
    ...LINKS.slice(0, HUB_COLS).map(linkTile),
    { app: "bin", label: "Recycle Bin", bin: true, corner: true },
    { app: "notepad", label: "Notepad", slug: "notepad", corner: true, lnk: true },
    { app: "photos", label: "Photos", slug: "photo-gallery", corner: true, lnk: true },
  ];
  const deskArea = $("#deskarea"), hubEl = $("#hub"), iconsEl = $("#icons"), cornerEl = $("#desk-corner");
  const deskIcon = (d, i) => {
    // The orbs are drawn a little larger than the stock 48px icons, with no shortcut arrow over the glass.
    const orb = /^orb-/.test(d.slug || "");
    const pic = d.bin ? binImg(48) : png(d.slug, orb ? 72 : 48);
    const inner = `<span class="di-pic${orb ? " di-orb" : ""}">${pic}${(d.lnk || d.link) && !orb ? SHORTCUT : ""}</span><span class="di-label">${esc(d.label)}</span>`;
    // No hover tooltip (the label says what it is); screen readers get the name from aria-label.
    return d.link
      ? `<a class="desk-icon" data-i="${i}" href="${esc(d.link.url)}" target="_blank" rel="noopener noreferrer" draggable="false" aria-label="${esc(d.label)} (opens in a new tab)">${inner}</a>`
      : `<button class="desk-icon" data-i="${i}" aria-label="${esc(d.label)}">${inner}</button>`;
  };
  iconsEl.innerHTML = DESK.map((d, i) => (d.corner ? "" : deskIcon(d, i))).join("");
  cornerEl.innerHTML = DESK.map((d, i) => (d.corner ? deskIcon(d, i) : "")).join("");
  cornerEl.setAttribute("aria-label", "Recycle Bin, Notepad and Photos");
  const openDesk = (d) => (d.link ? openExternal(d.link.url) : openApp(d.app, d.arg));
  const deselect = () => $$(".desk-icon.selected", deskArea).forEach((n) => n.classList.remove("selected"));
  deskArea.addEventListener("click", (e) => {
    const b = e.target.closest(".desk-icon");
    if (!b) return;
    const d = DESK[+b.dataset.i];
    if (d.link && (e.ctrlKey || e.metaKey || e.shiftKey)) return;   // modified clicks: the browser's own new tab/window
    deselect();
    b.classList.add("selected");
    if (activates(e)) { if (!d.link) openDesk(d); return; }         // touch/pen tap or keyboard opens (a link's anchor navigates itself)
    if (d.link) e.preventDefault();                                  // a mouse click only selects
  });
  deskArea.addEventListener("dblclick", (e) => {
    const b = e.target.closest(".desk-icon");
    if (b && mouseDbl(e)) openDesk(DESK[+b.dataset.i]);
  });
  // Arrow keys move the selection along the row of orbs; the corner icons are their own Tab stops.
  iconsEl.addEventListener("keydown", (e) => {
    const b = e.target.closest(".desk-icon");
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: HUB_COLS, ArrowUp: -HUB_COLS }[e.key];
    if (!b || !step) return;
    e.preventDefault();
    const all = $$(".desk-icon", iconsEl), i = all.indexOf(b);
    const n = Math.abs(step) === 1 ? all[(i + step + all.length) % all.length] : all[i + step] || b;
    deselect();
    n.classList.add("selected");
    n.focus();
  });

  // Profile pill: account picture in the Vista glass frame, then the account name centred in the rest of the pill.
  $("#hub-id").innerHTML = `
    <span class="hub-pic"><span class="hub-pic-in">${accountImg()}</span></span>
    <span class="hub-names"><b>${esc(S.name)}</b></span>`;
  hubEl.setAttribute("aria-label", `${S.name}: desktop`);

  /* ═════════ Desktop Media Player controls (the WMP 11 transport bar as a glass capsule) ═════════ */
  // Stop · [Previous (Play/Pause) Next] · Mute. Drives the shared Player, so the Media Player window and this pill
  // always show the same state. Double-clicking the capsule itself (not a button) opens the full player.
  const PC = {
    stop: `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.2"/></svg>`,
    prev: `<svg viewBox="0 0 20 16" aria-hidden="true"><rect x="2" y="3" width="2.4" height="10" rx=".8"/><path d="M11 3.2v9.6L4.8 8z"/><path d="M17.6 3.2v9.6L11.4 8z"/></svg>`,
    next: `<svg viewBox="0 0 20 16" aria-hidden="true"><path d="M2.4 3.2v9.6L8.6 8z"/><path d="M9 3.2v9.6L15.2 8z"/><rect x="15.6" y="3" width="2.4" height="10" rx=".8"/></svg>`,
    // Triangle sits ~0.7 units right of the box centre: optically centred (its mass is on the flat left side).
    play: `<svg class="pc-play" viewBox="0 0 20 20" aria-hidden="true"><path transform="translate(-1.6 0)" d="M6.5 3.6v12.8a.8.8 0 0 0 1.2.7l10.1-6.4a.8.8 0 0 0 0-1.4L7.7 2.9a.8.8 0 0 0-1.2.7z"/></svg>`,
    pause: `<svg class="pc-pause" viewBox="0 0 20 20" aria-hidden="true"><rect x="4.6" y="3.4" width="4" height="13.2" rx="1"/><rect x="11.4" y="3.4" width="4" height="13.2" rx="1"/></svg>`,
    vol: `<svg viewBox="0 0 20 16" aria-hidden="true"><path d="M2 5.6h3.2L9.4 2v12L5.2 10.4H2z"/><g class="pc-waves" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 5.4a3.6 3.6 0 0 1 0 5.2"/><path d="M14.4 3.2a6.8 6.8 0 0 1 0 9.6"/></g><g class="pc-x" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m12.4 5.6 4.8 4.8M17.2 5.6l-4.8 4.8"/></g></svg>`,
  };
  const pill = $("#wmp-pill");
  pill.innerHTML = `
    <button class="pc-btn pc-stop" data-pc="stop" aria-label="Stop" title="Stop">${PC.stop}</button>
    <span class="pc-transport">
      <button class="pc-btn pc-skip" data-pc="prev" aria-label="Previous" title="Previous">${PC.prev}</button>
      <button class="pc-orb" data-pc="toggle" aria-label="Play" title="Play">${PC.play}${PC.pause}</button>
      <button class="pc-btn pc-skip" data-pc="next" aria-label="Next" title="Next">${PC.next}</button>
    </span>
    <button class="pc-btn pc-mute" data-pc="mute" aria-label="Mute" aria-pressed="false" title="Mute">${PC.vol}</button>
    <span class="pc-status" aria-live="polite"></span>`;
  const pcOrb = $(".pc-orb", pill), pcMute = $(".pc-mute", pill), pcStatus = $(".pc-status", pill);
  // Now playing, in bubbly lettering above the bar (screen readers get the same from the pill's live status).
  const npEl = $("#np-label");
  let npShown = null;
  const paintNowPlaying = () => {
    const t = Player.track;
    if (npShown === t) return;
    npShown = t;
    npEl.innerHTML = `<span class="np-view"><span class="np-track"><b>${esc(t.title)}</b>${t.artist ? `<span>${esc(t.artist)}</span>` : ""}</span></span>`;
    npEl.title = `${t.title}${t.artist ? ` · ${t.artist}` : ""}`;
    npEl.classList.remove("swap");
    void npEl.offsetWidth;                      // restart the fade-in on every track change
    npEl.classList.add("swap");
    fitNowPlaying();
    npResize?.observe(npEl.firstChild);
  };
  // A song too long for the space glides side to side (a pause at each end) instead of being cut off.
  const fitNowPlaying = () => {
    const view = npEl.firstChild, track = view?.firstChild;
    if (!track) return;
    const pad = parseFloat(getComputedStyle(track).paddingLeft) * 2 || 0;   // the faded-edge padding, when already on
    const over = Math.ceil(track.scrollWidth - pad - view.clientWidth);
    const scroll = over > 1 && view.clientWidth > 0;
    view.classList.toggle("scroll", scroll);
    if (!scroll) return;
    view.style.setProperty("--np-shift", `${-over - 28}px`);   // 28px = the faded edges, so the ends land fully in view
    view.style.setProperty("--np-dur", `${Math.max(4, (over + 28) / 30 / 0.7).toFixed(2)}s`);
  };
  const npResize = "ResizeObserver" in window ? new ResizeObserver(() => fitNowPlaying()) : null;
  addEventListener("resize", fitNowPlaying);
  document.fonts?.ready.then(fitNowPlaying);
  const paintPill = () => {
    const t = Player.track, on = Player.playing;
    paintNowPlaying();
    npEl.dataset.state = Player.status;
    pill.dataset.state = Player.status;
    pcOrb.setAttribute("aria-label", on ? "Pause" : "Play");
    pcOrb.title = `${on ? "Pause" : "Play"}: ${t.title}`;
    pcStatus.textContent = `${t.title}: ${Player.error || (on ? "Playing" : Player.status === "paused" ? "Paused" : "Stopped")}`;
  };
  const paintMute = () => {
    const m = Sound.state.muted;
    pcMute.classList.toggle("is-muted", m);
    pcMute.setAttribute("aria-pressed", String(m));
    pcMute.title = m ? "Unmute" : `Mute (volume ${Math.round(Sound.state.volume * 100)}%; scroll to change)`;
  };
  Player.onChange(paintPill);
  Sound.onChange(paintMute);
  paintPill();
  paintMute();
  pill.addEventListener("click", (e) => {
    const c = e.target.closest("[data-pc]")?.dataset.pc;
    if (!c) return;
    closeMenus();
    if (c === "toggle") Player.toggle();
    else if (c === "stop") Player.stop();
    else if (c === "prev") Player.prev();
    else if (c === "next") Player.next();
    else if (c === "mute") Sound.setMuted(!Sound.state.muted);
  });
  pill.addEventListener("dblclick", (e) => { if (!e.target.closest("button") && mouseDbl(e)) openApp("wmp"); });
  pcMute.addEventListener("wheel", (e) => {
    e.preventDefault();
    Sound.setVolume(Math.round((Sound.state.volume + (e.deltaY < 0 ? 0.05 : -0.05)) * 20) / 20);
  }, { passive: false });

  // Stock entries with no app behind them "start" like Vista does: the menu closes and the pointer shows the
  // working-in-background ring for a moment. Nothing opens.
  let launchTimer = 0;
  function launch() {
    closeMenus();
    desktopEl.dataset.busy = "";
    clearTimeout(launchTimer);
    launchTimer = setTimeout(() => delete desktopEl.dataset.busy, 1400);
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-launch]")) launch(); });

  /* ═════════ Quick Launch ═════════ */
  // Show desktop: minimize everything; click again to bring those windows back.
  let shownDesktop = [];
  $("#ql-desktop").addEventListener("click", () => {
    closeMenus();
    const open = [...wins.keys()].filter((id) => !wins.get(id).el.classList.contains("minimized"));
    if (open.length) { shownDesktop = open; open.forEach(minimize); }
    else { shownDesktop.filter((id) => wins.has(id)).forEach(restore); shownDesktop = []; }
  });
  // Switch between windows: bring the next window (by stacking order) to the front.
  $("#ql-switch").addEventListener("click", () => {
    closeMenus();
    const ids = [...wins.keys()].sort((a, b) => +wins.get(a).el.style.zIndex - +wins.get(b).el.style.zIndex);
    if (!ids.length) return;
    const top = ids[ids.length - 1];
    const next = wins.get(top).el.classList.contains("minimized") || wins.get(top).el.classList.contains("inactive") ? top : ids[0];
    restore(next);
  });

  /* ═════════ Start menu (stock Vista two-column layout) ═════════ */
  // Entries with an app behind them open it; the other stock entries only "start" (busy pointer, see launch()).
  const START_APPS = {
    "Windows Media Player": ["wmp"], "Windows Photo Gallery": ["photos"], "Command Prompt": ["cmd"], Notepad: ["notepad"],
    [S.name]: ["explorer", ""], Documents: ["explorer", "Documents"], Pictures: ["explorer", "Pictures"], Music: ["explorer", "Music"],
  };
  const action = (name) => {
    const a = START_APPS[name];
    return a ? `data-open="${a[0]}"${a[1] !== undefined ? ` data-arg="${esc(a[1])}"` : ""}` : `data-launch="${esc(name)}"`;
  };
  const SM_PINNED = [["Internet", "Internet Explorer", "ie"], ["E-mail", "Windows Mail", "mail"]];
  const SM_RECENT = [["Welcome Center", "welcome-center"], ["Windows Media Center", "media-center"],
    ["Windows Ultimate Extras", "ultimate-extras"], ["Windows Media Player", "wmp"], ["Windows Photo Gallery", "photo-gallery"],
    ["Windows Live Messenger Download", "messenger"], ["Windows DVD Maker", "dvd-maker"], ["Windows Meeting Space", "meeting-space"]];
  const SM_ALL = [["Default Programs", "default-programs"], ["Internet Explorer", "ie"], ["Windows Calendar", "calendar"],
    ["Windows Contacts", "contacts"], ["Windows Defender", "defender"], ["Windows DVD Maker", "dvd-maker"],
    ["Windows Fax and Scan", "fax-scan"], ["Windows Live Messenger Download", "messenger"], ["Windows Mail", "mail"],
    ["Windows Media Center", "media-center"], ["Windows Media Player", "wmp"], ["Windows Meeting Space", "meeting-space"],
    ["Windows Movie Maker", "movie-maker"], ["Windows Photo Gallery", "photo-gallery"], ["Windows Ultimate Extras", "ultimate-extras"],
    ["Windows Update", "windows-update"]];
  const SM_FOLDERS = ["Accessories", "Extras and Upgrades", "Games", "Maintenance", "Startup"];
  // Accessories opens in place, as in Vista, listing the accessories this desktop has.
  const SM_ACCESSORIES = [["Command Prompt", "cmd"], ["Notepad", "notepad"]];
  // Extra Start Search terms → [name, icon]
  const SM_ALIASES = { cmd: "Command Prompt", terminal: "Command Prompt", notes: "Notepad", wmp: "Windows Media Player",
    wmplayer: "Windows Media Player", "media player": "Windows Media Player", photos: "Windows Photo Gallery", gallery: "Windows Photo Gallery" };
  // Right column: [label, hover picture, extra]. "-" is a separator.
  const SM_RIGHT = [[S.name, null, "user"], ["Documents", "fm-documents"], ["Pictures", "fm-pictures"], ["Music", "fm-music"],
    ["Games", "fm-games"], "-", ["Recent Items", "fm-recent", "sub"], ["Computer", "computer"], ["Network", "network"],
    ["Connect To", "connect-to"], "-", ["Control Panel", "control-panel"], ["Default Programs", "default-programs"],
    ["Help and Support", "help"]];

  const startOrb = $("#start-orb"), startMenu = $("#startmenu");
  const accountPic = () => accountImg();
  const smRow = (name, slug, sub) => `<button class="sm-item${sub ? " two" : ""}" ${action(sub || name)}>${png(slug, 32)}<span class="sm-txt">${sub ? `<b>${esc(name)}</b><small>${esc(sub)}</small>` : esc(name)}</span></button>`;
  const smSmall = (name, slug, folder, extra = "") => `<button class="sm-item small${folder ? " folder" : ""}${extra}" ${folder ? `data-folder="${esc(name)}"` : action(name)}>${png(slug, 16)}<span class="sm-txt">${esc(name)}</span></button>`;
  let smMode = "pinned", smAcc = false;

  startMenu.innerHTML = `
    <div class="sm-tile" aria-hidden="true"><div class="sm-pic" id="sm-pic">${accountPic()}</div></div>
    <div class="sm-left">
      <div class="sm-pane">
        <div class="sm-list" id="sm-list" role="menu"></div>
        <div class="sm-foot"><div class="sm-sep"></div><button class="sm-all" id="sm-all"></button></div>
      </div>
      <label class="sm-search"><input id="sm-search" type="text" placeholder="Start Search" autocomplete="off" spellcheck="false" aria-label="Start Search"><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="9.5" cy="6.5" r="4.2" fill="#eaf4ff" stroke="#3d6fb6" stroke-width="1.6"/><path d="M6.4 9.6 2 14" stroke="#2c5aa0" stroke-width="2.4" stroke-linecap="round"/><ellipse cx="8.6" cy="5.2" rx="2" ry="1.2" fill="#fff"/></svg></label>
    </div>
    <div class="sm-right">
      <div class="sm-places">${SM_RIGHT.map((r) => r === "-" ? `<div class="sm-rsep"></div>`
        : `<button class="sm-r${r[2] === "sub" ? " has-sub" : ""}" ${r[2] === "sub" ? `data-flyout="recent"` : action(r[0])} ${r[1] ? `data-tile="${r[1]}"` : ""}>${esc(r[0])}</button>`).join("")}</div>
      <i class="sm-more up" aria-hidden="true"></i><i class="sm-more down" aria-hidden="true"></i>
      <div class="sm-power">
        <button class="sm-pwr power" id="sm-shutdown" title="Shut down" aria-label="Shut down"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.2 3.9a5.4 5.4 0 1 0 5.6 0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M8 1.6v6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></button>
        <button class="sm-pwr lock" id="sm-lock" title="Lock this computer" aria-label="Lock"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.9 7.5V5.6a3.1 3.1 0 0 1 6.2 0v1.9" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="3.2" y="7.2" width="9.6" height="7.2" rx="1" fill="currentColor"/></svg></button>
        <button class="sm-pwr more" id="sm-more" data-flyout="power" aria-label="More power options" aria-haspopup="true"><svg viewBox="0 0 8 16" aria-hidden="true"><path d="M2.5 4.5 6 8l-3.5 3.5z" fill="currentColor"/></svg></button>
      </div>
    </div>
    <div class="sm-flyout" id="sm-flyout" role="menu" hidden></div>`;
  const smList = $("#sm-list"), smSearch = $("#sm-search"), smAll = $("#sm-all"), smPic = $("#sm-pic"), smFly = $("#sm-flyout");
  // When a short screen makes the places column scroll, fade (and arrow) the edge that has more.
  const smPlaces = $(".sm-places", startMenu);
  const smPlacesCue = () => {
    const more = smPlaces.scrollHeight - smPlaces.clientHeight;
    smPlaces.classList.toggle("more-up", more > 1 && smPlaces.scrollTop > 1);
    smPlaces.classList.toggle("more-down", more > 1 && smPlaces.scrollTop < more - 1);
  };
  smPlaces.addEventListener("scroll", smPlacesCue, { passive: true });
  addEventListener("resize", () => { if (!startMenu.hidden) smPlacesCue(); });
  smPlaces.addEventListener("focusin", (e) => e.target.scrollIntoView?.({ block: "nearest" }));

  function renderStartList() {
    const q = smSearch.value.trim().toLowerCase();
    smAll.parentElement.hidden = !!q;
    if (q) {
      // Vista groups results: Programs, then places/files, then links ("Favorites").
      const seen = new Set(), progs = [], places = [];
      const add = (list, name, slug) => { if (!seen.has(name) && name.toLowerCase().includes(q)) { seen.add(name); list.push([name, slug]); } };
      Object.entries(SM_ALIASES).forEach(([alias, name]) => {
        if (alias.startsWith(q) && !seen.has(name)) { seen.add(name); progs.push([name, [...SM_ALL, ...SM_ACCESSORIES].find((x) => x[0] === name)[1]]); }
      });
      SM_ACCESSORIES.forEach(([n, slug]) => add(progs, n, slug));
      SM_PINNED.forEach(([, sub, slug]) => add(progs, sub, slug));
      [...SM_RECENT, ...SM_ALL].forEach(([n, slug]) => add(progs, n, slug));
      add(places, S.name, "user");
      SM_RIGHT.forEach((r) => r !== "-" && r[1] && add(places, r[0], r[1]));
      if ("links".startsWith(q)) add(places, "Links", "folder");
      const links = LINKS.filter((l) => l.name.toLowerCase().includes(q) || l.url.toLowerCase().includes(q));
      const linkRow = (l) => extLink(l, "sm-item small", `${png(l.icon || "globe", 16)}<span class="sm-txt">${esc(l.name)}</span>`);
      const placeRow = ([n, slug]) => n === "Links"
        ? `<button class="sm-item small" data-open="explorer" data-arg="Links">${png(slug, 16)}<span class="sm-txt">Links</span></button>`
        : smSmall(n, slug);
      smList.innerHTML = progs.length + places.length + links.length
        ? (progs.length ? `<div class="sm-head">Programs</div>${progs.map(([n, slug]) => smSmall(n, slug)).join("")}` : "")
          + (places.length ? `<div class="sm-head">Files</div>${places.map(placeRow).join("")}` : "")
          + (links.length ? `<div class="sm-head">Favorites</div>${links.map(linkRow).join("")}` : "")
        : `<div class="sm-empty">No items match your search.</div>`;
      return;
    }
    if (smMode === "all") {
      smList.innerHTML = `<div class="sm-all-list">${SM_ALL.map(([n, slug]) => smSmall(n, slug)).join("")}${SM_FOLDERS.map((n) =>
        smSmall(n, "folder", true, n === "Accessories" && smAcc ? " open" : "")
        + (n === "Accessories" && smAcc ? SM_ACCESSORIES.map(([an, slug]) => smSmall(an, slug, false, " sub-item")).join("") : "")).join("")}</div>`;
      smAll.innerHTML = `<i class="sm-arrow back"></i><span>Back</span>`;
    } else {
      smList.innerHTML = SM_PINNED.map(([n, sub, slug]) => smRow(n, slug, sub)).join("")
        + `<div class="sm-sep"></div>` + SM_RECENT.map(([n, slug]) => smRow(n, slug)).join("");
      smAll.innerHTML = `<i class="sm-arrow"></i><span>All Programs</span>`;
    }
  }
  function closeFlyout() { smFly.hidden = true; $$(".sm-r.open, .sm-pwr.open", startMenu).forEach((b) => b.classList.remove("open")); }
  function openFlyout(btn) {
    const kind = btn.dataset.flyout;
    if (!smFly.hidden && btn.classList.contains("open")) return closeFlyout();
    closeFlyout();
    smFly.innerHTML = kind === "recent"
      ? `<button class="fly-item" disabled>(Empty)</button>`
      : [["Switch User", "switch"], ["Log Off", "logoff"], ["Lock", "lock"], "-", ["Restart", "restart"], ["Shut Down", "shutdown"]]
          .map((i) => i === "-" ? `<div class="fly-sep"></div>` : `<button class="fly-item" data-power="${i[1]}">${i[0]}</button>`).join("");
    smFly.hidden = false;
    btn.classList.add("open");
    const m = startMenu.getBoundingClientRect(), r = btn.getBoundingClientRect();
    smFly.style.left = Math.min(r.right - m.left - 2, innerWidth - m.left - smFly.offsetWidth - 2) + "px";
    smFly.style.top = Math.max(-m.top + 2, Math.min(r.top - m.top, m.height - smFly.offsetHeight)) + "px";
  }
  function openStart() {
    closeMenus();
    smMode = "pinned";
    smAcc = false;
    smSearch.value = "";
    renderStartList();
    smPic.innerHTML = accountPic();
    startMenu.hidden = false;
    smPlaces.scrollTop = 0;
    smPlacesCue();
    startOrb.setAttribute("aria-expanded", "true");
    if (!coarse) smSearch.focus({ preventScroll: true });
  }
  function closeStart() {
    startMenu.hidden = true;
    closeFlyout();
    startOrb.setAttribute("aria-expanded", "false");
  }
  startOrb.addEventListener("click", () => (startMenu.hidden ? openStart() : closeStart()));
  smAll.addEventListener("click", () => { smMode = smMode === "all" ? "pinned" : "all"; renderStartList(); smList.scrollTop = 0; });
  smSearch.addEventListener("input", renderStartList);
  smSearch.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); $(".sm-item[data-launch], .sm-item[data-open], a.sm-item", smList)?.click(); }
  });
  startMenu.addEventListener("click", (e) => {
    const fly = e.target.closest("[data-flyout]");
    if (fly) return openFlyout(fly);
    if (e.target.closest("[data-folder=Accessories]")) { smAcc = !smAcc; renderStartList(); return; }
    if (e.target.closest("a.sm-item")) return closeStart();      // a link result opens in a new tab
    const p = e.target.closest("[data-power]")?.dataset.power;
    if (p) {
      closeStart();
      if (p === "shutdown") shutDown();
      else if (p === "restart") restart();
      else logOff();
      return;
    }
    if (!e.target.closest(".sm-flyout")) closeFlyout();
  });
  // Vista: hovering a right-column place swaps the account picture for that place's icon.
  let picTimer = 0;
  startMenu.addEventListener("pointerover", (e) => {
    const r = e.target.closest(".sm-r");
    if (!r) return;
    clearTimeout(picTimer);
    const want = r.dataset.tile || "";
    if (smPic.dataset.showing === want) return;
    smPic.dataset.showing = want;
    smPic.innerHTML = want ? png(want, 48) : accountPic();
  });
  startMenu.addEventListener("pointerout", (e) => {
    if (!e.target.closest(".sm-r") || e.relatedTarget?.closest?.(".sm-r")) return;
    picTimer = setTimeout(() => { smPic.dataset.showing = ""; smPic.innerHTML = accountPic(); }, 120);
  });
  $("#sm-lock").onclick = () => { closeStart(); logOff(); };
  $("#sm-shutdown").onclick = () => { closeStart(); shutDown(); };

  /* ═════════ Context menu ═════════ */
  const ctxMenu = $("#ctxmenu");
  // Stock Vista desktop menu. View / Sort By / New are shown as in Vista but have no submenus here; Paste is greyed.
  const CTX = [
    ["", "View", null, "sub"], ["", "Sort By", null, "sub"], ["refresh", "Refresh"],
    "-",
    ["", "Paste", null, "off"], ["", "Paste Shortcut", null, "off"],
    "-",
    ["", "New", null, "sub"],
    "-",
    ["personalize", "Personalize", "i-paint"],
  ];
  ctxMenu.innerHTML = CTX.map((c) => c === "-" ? `<div class="ctx-sep"></div>`
    : `<button class="ctx-item${c[3] === "sub" ? " sub" : ""}" role="menuitem" ${c[0] ? `data-ctx="${c[0]}"` : ""} ${c[3] === "off" ? "disabled" : ""}>${c[2] ? icon(c[2], "", 16) : `<span class="ctx-blank"></span>`}${esc(c[1])}</button>`).join("");
  $("#desktop").addEventListener("contextmenu", (e) => {
    if (e.target.closest(".window, #taskbar, #startmenu, .ctxmenu, a, input")) return;
    e.preventDefault();
    closeMenus();
    ctxMenu.hidden = false;
    const { innerWidth: W, innerHeight: H } = window;
    ctxMenu.style.left = Math.min(e.clientX, W - ctxMenu.offsetWidth - 4) + "px";
    ctxMenu.style.top = Math.min(e.clientY, H - ctxMenu.offsetHeight - 4) + "px";
  });
  ctxMenu.addEventListener("click", (e) => {
    const item = e.target.closest(".ctx-item");
    if (!item || item.classList.contains("sub")) return;   // submenu parents stay open, like Vista
    const act = item.dataset.ctx;
    closeMenus();
    if (act === "refresh") {
      deskArea.style.opacity = "0";
      setTimeout(() => (deskArea.style.opacity = ""), 120);
      setBubbleCount(0);
      applyPrefs();
    }
    if (act === "bubbles") burstBubbles(24);
    if (act === "personalize") openApp("personalize");
  });

  /* ═════════ Tray: volume + clock ═════════ */
  const volPop = $("#volume"), volRange = $("#vol-range"), traySound = $("#tray-sound"), volMute = $("#vol-mute");
  volMute.innerHTML = traySound.innerHTML;
  // Vista's tray speaker: no wave at 0, then one, two or three green waves as the volume rises; a red no-symbol when muted.
  const volIcon = () => {
    const { muted, volume } = Sound.state;
    const s = muted ? "mute" : volume <= 0 ? 0 : volume < 0.34 ? 1 : volume < 0.67 ? 2 : 3;
    return [`assets/icons/tray-vol-${s}-22.png`, `assets/icons/tray-vol-${s}-44.png`];
  };
  const syncTray = () => {
    volRange.value = Math.round(Sound.state.volume * 100);
    traySound.classList.toggle("is-muted", Sound.state.muted);
    volMute.classList.toggle("is-muted", Sound.state.muted);
    const [one, two] = volIcon();
    for (const img of [traySound, volMute].map((b) => $(".vol-ico", b))) {
      if (img && !img.src.endsWith(one)) { img.src = one; img.srcset = `${one} 1x, ${two} 2x`; }
    }
    traySound.title = Sound.state.muted ? "Muted" : `Volume: ${volRange.value}%`;
  };
  Sound.onChange(syncTray);
  syncTray();
  traySound.addEventListener("click", () => {
    const open = volPop.hidden;
    closeMenus();
    volPop.hidden = !open;
  });
  volRange.addEventListener("input", () => Sound.setVolume(volRange.value / 100));
  volMute.addEventListener("click", () => Sound.setMuted(!Sound.state.muted));

  const clock = $("#clock");
  const tickClock = () => {
    const d = new Date();
    clock.textContent = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    clock.dateTime = d.toISOString();
    clock.title = d.toLocaleDateString([], { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  };
  tickClock();
  setInterval(tickClock, 1000);

  function closeMenus() {
    closeStart();
    ctxMenu.hidden = true;
    volPop.hidden = true;
  }
  $("#desktop").addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#startmenu, #start-orb")) closeStart();
    if (!e.target.closest(".ctxmenu")) ctxMenu.hidden = true;
    if (!e.target.closest("#volume, #tray-sound")) volPop.hidden = true;
    if (!e.target.closest(".desk-icon")) deselect();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });

  /* ═════════ Boot → logon → desktop ═════════ */
  const bootEl = $("#bootscreen"), logonEl = $("#logon"), desktopEl = $("#desktop"), offEl = $("#off"), powerOnEl = $("#poweron");
  const tile = $("#user-tile"), logonGo = $("#logon-go"), logonPass = $("#logon-pass");
  // The password box is optional and never checked: its value is not read, sent, logged or stored — only wiped.
  const clearPass = () => { logonPass.value = ""; };

  // Default account picture: the supplied flower photo, used unchanged; config.js `avatar` still replaces it.
  $("#tile-img").innerHTML = accountImg(S.name);
  $("#logon-name").textContent = S.name;
  $("#logon-brand").innerHTML =
    `<img src="assets/icons/flag-48.png" srcset="assets/icons/flag-48.png 48w, assets/icons/flag-96.png 96w" sizes="(min-width: 701px) and (min-height: 820px) 96px, 48px" alt="" draggable="false">` +
    `<span class="lb-name"><b>Windows</b> Vista<sup>&reg;</sup></span><span class="lb-ed">Ultimate</span>`;
  tile.setAttribute("aria-label", `Log on as ${S.name}`);

  // Startup sound: the supplied recording is ~4.7 s long: ~1.45 s of silence, a swell peaking ~1.6–2.5 s, then the
  // decaying tail. The visuals are keyed to these points (scaled to the file's real duration).
  const STARTUP = { src: "assets/audio/startup.mp3", dur: 4.75, onset: 1.45 };
  // Phase 1 loader: seconds per left→right sweep, number of sweeps.
  const LOADER = { pass: 1.8, passes: 2 };   // timing measured from the reference GIFs (100 ms frames)
  // Between loader and orb (seconds; the reference stills carry no timestamps, so these are kept brief): black,
  // then the pointer alone (the real cursor on mouse devices), then pointer + spinning disc (over one and a half 0.45 s loops), then
  // it vanishes as phase 2 starts — the recording's ~1.1 s of lead-in silence is the black beat before the orb.
  const POINTER = { black: 0.45, arrow: 0.9, busy: 0.75 };
  let bootRun = 0, bootAudio = null;
  // The boot pointer is the real cursor on mouse devices (styles.css): warm the cache with its 10 images while the
  // loader runs, so the hand and every disc frame are ready the instant the cursor role switches (no fallback flash).
  const bootCursorImgs = [];
  const preloadBootCursors = () => {
    if (bootCursorImgs.length || !matchMedia("(pointer: fine)").matches) return;
    ["wii/pointer.png", ...Array.from({ length: 9 }, (_, i) => `wii/working/${String(i + 1).padStart(2, "0")}.png`)]
      .forEach((f) => { const img = new Image(); img.src = `assets/cursors/${f}`; bootCursorImgs.push(img); });
  };
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const ease = (a, b, t) => { const x = clamp01((t - a) / (b - a)); return x * x * (3 - 2 * x); };

  // Orb-phase timeline, measured frame by frame from the reference captures (seconds, before scaling to the
  // file's duration): the orb is up by the time the swell lands; the light swells for ~1.8 s, quickly at
  // first then levelling off; then the orb fades linearly to pure black in ~0.55 s, the spikes trailing it
  // by ~0.1 s; a beat of black before the logon shows through.
  const ORB = { inA: -0.35, inB: 0.3, rayA: 0.3, rayB: 2.1, fadeA: 2.15, fadeB: 2.7, auraLag: 0.1 };
  // when the screen has gone fully black (aura included) for a recording of length dur
  const bootBlackAt = (dur) => (STARTUP.onset + ORB.fadeB + ORB.auraLag) * (dur / STARTUP.dur);
  function setBootFrame(t, dur) {
    const k = dur / STARTUP.dur, on = STARTUP.onset * k, at = (x) => on + x * k;
    const orbIn = ease(at(ORB.inA), at(ORB.inB), t);
    const r = clamp01((t - at(ORB.rayA)) / (at(ORB.rayB) - at(ORB.rayA)));
    const rayIn = 1 - Math.pow(1 - r, 1.6);                       // ease-out swell
    const lin = (a, b) => clamp01((t - at(a)) / (at(b) - at(a)));
    const fade = lin(ORB.fadeA, ORB.fadeB);
    const auraFade = lin(ORB.fadeA + ORB.auraLag, ORB.fadeB + ORB.auraLag);
    const st = bootEl.style;
    st.setProperty("--orb", orbIn.toFixed(3));
    st.setProperty("--fade", fade.toFixed(3));
    st.setProperty("--aura-fade", auraFade.toFixed(3));
    st.setProperty("--ray", rayIn.toFixed(3));
    st.setProperty("--scale", reduceMotion ? 1 : (0.96 + 0.04 * orbIn).toFixed(4));
    st.setProperty("--ray-len", reduceMotion ? 1 : (0.72 + 0.28 * rayIn).toFixed(3));
  }
  function stopBootAudio() {
    if (bootAudio) { bootAudio.pause(); bootAudio.removeAttribute("src"); bootAudio = null; }
  }
  // `primed`: an audio element already unlocked inside the power-button press (see pressPower), so Safari/iOS let
  // it play the startup recording a few seconds later; without one, a plain element is tried.
  function showBoot(then, primed = null) {
    const run = ++bootRun;
    stopBootAudio();
    offEl.hidden = desktopEl.hidden = logonEl.hidden = powerOnEl.hidden = true;
    bootEl.hidden = false;
    bootEl.classList.remove("leaving", "loading");
    delete bootEl.dataset.pointer;
    setBootFrame(0, STARTUP.dur);
    // Phase 1: the silent progress bar. Re-adding the class after a reflow restarts its CSS sweep on every boot.
    void bootEl.offsetWidth;
    bootEl.style.setProperty("--pass", `${LOADER.pass}s`);
    bootEl.style.setProperty("--passes", LOADER.passes);
    bootEl.classList.add("loading");
    preloadBootCursors();

    let started = false, finished = false;
    const live = () => run === bootRun;
    const finish = () => {
      if (finished || !live()) return;
      finished = true;
      delete bootEl.dataset.pointer;
      then();
      bootEl.classList.add("leaving");
      setTimeout(() => { if (live()) bootEl.hidden = true; }, 700);
    };
    // Each frame reads the clock (the audio's own currentTime when there is sound) so the orb,
    // rays and fade stay locked to the recording even if it buffers.
    const animate = (clock, dur) => {
      const frame = () => {
        if (!live() || bootEl.hidden) return;  // stops once the boot screen has faded away
        const t = clock();
        setBootFrame(t, dur);
        if (t >= bootBlackAt(dur) + 0.15) finish();  // a beat of pure black, then the logon fades in under the tail
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    };
    const runSilent = () => {
      if (started || !live()) return;
      started = true;
      const t0 = performance.now();
      animate(() => (performance.now() - t0) / 1000, STARTUP.dur);
      setTimeout(finish, STARTUP.dur * 1000 + 400);   // safety net if rAF is throttled (background tab)
    };

    const silent = Sound.state.muted || Sound.level() === 0;
    // Created now so it buffers while the bar runs; nothing plays until phase 2.
    const audio = silent ? null : (bootAudio = primed || new Audio());
    if (audio) { audio.preload = "auto"; audio.src = STARTUP.src; audio.load(); }
    else if (primed) primed.pause();
    // After a couple of passes the bar + caption clear → black → pointer → pointer + ring → pointer gone and
    // phase 2 (orb + sound) starts. Each step is its own timer, guarded so a restart mid-way cancels the rest.
    const loaderMs = reduceMotion ? 1500 : LOADER.pass * LOADER.passes * 1000;
    const arrowMs = loaderMs + POINTER.black * 1000, busyMs = arrowMs + POINTER.arrow * 1000;
    const phase2Ms = busyMs + POINTER.busy * 1000;
    const at = (ms, fn) => setTimeout(() => { if (live()) fn(); }, ms);
    at(loaderMs, () => bootEl.classList.remove("loading"));
    at(arrowMs, () => (bootEl.dataset.pointer = "arrow"));
    at(busyMs, () => (bootEl.dataset.pointer = "busy"));
    at(phase2Ms, () => { delete bootEl.dataset.pointer; startPhase2(); });
    // Phase 2 runs unattended: try the startup recording; if autoplay is refused (or the file fails / stalls),
    // the orb sequence carries on immediately on its silent clock with the same timing. Never waits for input.
    function startPhase2() {
      if (!audio) return runSilent();
      audio.volume = Sound.level();
      const fallBack = () => { if (live() && !started) { stopBootAudio(); runSilent(); } };
      audio.addEventListener("error", fallBack);
      audio.addEventListener("ended", () => { if (live()) finish(); });
      audio.play().then(() => {
        if (!live() || started) return;          // already fell back to silent → stopBootAudio() paused it
        started = true;
        const dur = Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : STARTUP.dur;
        animate(() => audio.currentTime, dur);
        setTimeout(finish, (dur + 1.5) * 1000);  // safety net if playback stalls mid-way
      }).catch(fallBack);
      setTimeout(fallBack, 1500);                // play() still pending (slow buffer) → don't hold the screen
    }
  }

  const welcomeRingImg = new Image();
  function setLogonState(state) {
    logonEl.dataset.state = state;
    const status = $("#logon-status");
    status.innerHTML = state === "pick" ? ""
      : state === "welcome" ? `<span class="welcome-ring" aria-hidden="true"></span><span class="welcome-msg">Welcome</span>`
      : `<span class="spinner"></span><span class="logon-msg">Shutting down…</span>`;
  }
  function showLogon() {
    closeAllWindows();
    closeMenus();
    desktopEl.hidden = true;
    offEl.hidden = true;
    logonEl.hidden = false;
    logonEl.classList.remove("leaving");
    clearPass();                          // every visit to the logon starts with an empty field
    setLogonState("pick");
    welcomeRingImg.src ||= "assets/cursors/busy-strip.png";   // warm the Welcome ring so its first frame is there at once
    // Like Vista, the caret waits in the password box (desktop only — don't pop an on-screen keyboard on touch).
    if (!coarse) requestAnimationFrame(() => logonPass.focus({ preventScroll: true }));
  }
  // Theatrical sign-in: the arrow, Enter (in the field or anywhere) or the picture log on, whatever was typed.
  function logOn() {
    if (logonEl.dataset.state !== "pick") return;
    clearPass();
    logonPass.blur();                     // drop focus (and any on-screen keyboard) before the row hides
    Sound.ensure();                       // unlock audio inside the click
    Player.unlock();                      // …and the music player's, so the desktop can start the playlist
    setLogonState("welcome");
    setTimeout(() => enterDesktop(false), reduceMotion ? 500 : 2200);
  }
  function enterDesktop(instant) {
    store.sset("aero-session", "1");
    desktopEl.hidden = false;
    applyPrefs();
    if (instant) logonEl.hidden = true;
    else {
      logonEl.classList.add("leaving");
      setTimeout(() => (logonEl.hidden = true), 900);
    }
    openFromHash();
    autoPlay();
  }
  // The playlist starts by itself on arrival. Straight-to-desktop reloads have had no click yet, so most browsers
  // refuse sound (Player.blocked, known only once play() settles); then the first tap, click or key anywhere starts
  // it, unless that press is on the player controls, which act on their own.
  let autoPlayRetry = null;
  function autoPlay() {
    if (Player.status !== "stopped") return;
    Player.play();
    if (autoPlayRetry) return;
    autoPlayRetry = (e) => {
      removeEventListener("pointerup", autoPlayRetry, true);
      removeEventListener("keydown", autoPlayRetry, true);
      autoPlayRetry = null;
      if (desktopEl.hidden || e.target.closest?.("#wmp-pill, .wmp")) return;
      if (Player.blocked) Player.play();
    };
    addEventListener("pointerup", autoPlayRetry, true);      // pointerup, not down: a touch only counts as a gesture on release
    addEventListener("keydown", autoPlayRetry, true);
  }
  // Direct links: #documents,wmp opens those windows after logon (see TARGETS for every name, old ones included).
  function openFromHash() {
    for (const part of decodeURIComponent(location.hash.slice(1)).split(",")) {
      const t = part.trim() && resolveTarget(part);
      if (t) openApp(t[0], t[1]);
    }
  }
  addEventListener("hashchange", () => { if (!desktopEl.hidden) openFromHash(); });
  function logOff() {
    store.sset("aero-session", null);
    showLogon();
  }
  // Restart: the same "Shutting down…" logon beat as Shut Down, then the existing boot sequence back to the logon.
  function restart() {
    closeAllWindows();
    closeMenus();
    store.sset("aero-session", null);
    clearPass();
    desktopEl.hidden = true;
    logonEl.hidden = false;
    logonEl.classList.remove("leaving");
    setLogonState("off");
    setTimeout(() => showBoot(showLogon), reduceMotion ? 500 : 2000);
  }
  function shutDown() {
    closeAllWindows();
    closeMenus();
    store.sset("aero-session", null);
    clearPass();
    desktopEl.hidden = true;
    logonEl.hidden = false;
    logonEl.classList.remove("leaving");
    setLogonState("off");
    setTimeout(() => {
      logonEl.hidden = true;
      offEl.hidden = false;
    }, reduceMotion ? 500 : 2000);
  }

  tile.addEventListener("click", logOn);
  logonGo.addEventListener("click", logOn);
  logonPass.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();                   // no form, but keep Enter from doing anything else
    e.stopPropagation();                  // the window-level Enter handler below must not fire a second time
    logOn();
  });
  addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || logonEl.hidden || logonEl.dataset.state !== "pick") return;
    if (e.target.closest && e.target.closest("button, a, input, textarea")) return;   // focused buttons handle Enter themselves
    e.preventDefault();
    logOn();
  });
  $("#logon-power").addEventListener("click", shutDown);
  // A power button press (first visit, or "Turn back on"): everything that may only start inside a press happens now:
  // the system sounds' audio context, the music player, and a fresh element for the startup recording, each
  // playing a moment of silence. Then the button lights up, its screen fades, and the boot runs with sound.
  function pressPower(screen) {
    if (screen.classList.contains("leaving")) return;
    Sound.ensure();
    Player.unlock();
    const primed = Sound.state.muted || Sound.level() === 0 ? null : new Audio(silentClip());
    primed?.play().catch(() => {});
    $(".ap-wrap", screen)?.classList.add("pressed");
    setTimeout(() => screen.classList.add("leaving"), reduceMotion ? 0 : 320);
    setTimeout(() => {
      screen.classList.remove("leaving");
      $(".ap-wrap", screen)?.classList.remove("pressed");
      showBoot(showLogon, primed);
    }, reduceMotion ? 200 : 850);
  }
  $("#power-on").addEventListener("click", () => pressPower(offEl));
  $("#poweron-btn").addEventListener("click", () => pressPower(powerOnEl));
  function showPowerOn() { powerOnEl.hidden = false; }
  // Enter or Space presses it at once, without parking a focus ring on the bubble first.
  addEventListener("keydown", (e) => {
    if (powerOnEl.hidden || (e.key !== "Enter" && e.key !== " ") || e.target.closest?.("button")) return;
    e.preventDefault();
    pressPower(powerOnEl);
  });

  /* ═════════ Go ═════════ */
  applyPrefs();
  if (store.sget("aero-session")) enterDesktop(true);     // returning in the same session → straight to the desktop
  else showPowerOn();                                     // a fresh visit: the power button, then the boot
})();
