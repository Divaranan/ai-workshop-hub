/* =========================================================
   AI WORKSHOP HUB — FX ENGINE
   neural background • robot mascot • keyboard reactions • sounds
   ========================================================= */
(function () {
  const FX = (window.FX = {});
  const COLORS = ['#22e5ff', '#8b5cf6', '#ff2bd6', '#3cffa0', '#ffc53d'];
  let muted = false;
  try { muted = localStorage.getItem('fx_muted') === '1'; } catch (e) {}

  /* ---------------- Sound ---------------- */
  let ac = null;
  function ctx() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }
  const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  FX.blip = function (ch, type) {
    if (muted) return;
    const a = ctx(); if (!a) return;
    const code = (ch || 'a').toLowerCase().charCodeAt(0);
    let f = 440 * Math.pow(2, SCALE[code % SCALE.length] / 12);
    if (type === 'back') f = 180; if (type === 'enter') f = 880; if (type === 'space') f = 300;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type === 'back' ? 'sawtooth' : 'triangle';
    o.frequency.setValueAtTime(f, a.currentTime);
    if (type === 'enter') o.frequency.exponentialRampToValueAtTime(f * 2, a.currentTime + 0.12);
    g.gain.setValueAtTime(0.05, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.12);
    o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.13);
  };
  FX.chime = function () {
    if (muted) return; const a = ctx(); if (!a) return;
    [523, 659, 784, 1046].forEach((f, i) => {
      const o = a.createOscillator(), g = a.createGain(); o.type = 'sine';
      o.frequency.value = f; const t = a.currentTime + i * 0.08;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.4);
    });
  };
  /* Siren — used for SOS alarm. returns stop() */
  FX.siren = function () {
    const a = ctx(); if (!a) return () => {};
    const o = a.createOscillator(), o2 = a.createOscillator(), g = a.createGain(), lfo = a.createOscillator(), lg = a.createGain();
    o.type = 'square'; o2.type = 'sawtooth'; o.frequency.value = 760; o2.frequency.value = 763;
    lfo.frequency.value = 1.6; lg.gain.value = 320; lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
    g.gain.value = 0.22; o.connect(g); o2.connect(g); g.connect(a.destination);
    o.start(); o2.start(); lfo.start();
    return () => { try { g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.1); o.stop(a.currentTime + 0.12); o2.stop(a.currentTime + 0.12); lfo.stop(a.currentTime + 0.12); } catch (e) {} };
  };
  FX.unlockAudio = ctx;
  FX.isMuted = () => muted;
  FX.toggleMute = function () { muted = !muted; try { localStorage.setItem('fx_muted', muted ? '1' : '0'); } catch (e) {} return muted; };

  /* ---------------- Toast ---------------- */
  FX.toast = function (msg, err) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.className = err ? 'err show' : 'show';
    clearTimeout(t._h); t._h = setTimeout(() => (t.className = err ? 'err' : ''), 3200);
  };

  /* ---------------- Robot SVG ---------------- */
  FX.robotSVG = function (id) {
    return `<svg class="robot" ${id ? 'id="' + id + '"' : ''} viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <linearGradient id="rbHead" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2f5c"/><stop offset="1" stop-color="#0a1430"/></linearGradient>
        <linearGradient id="rbEdge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22e5ff"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient>
        <radialGradient id="rbFace" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#06213a"/><stop offset="1" stop-color="#020814"/></radialGradient>
      </defs>
      <g class="float">
        <circle class="ring" cx="100" cy="104" r="92" fill="none" stroke="url(#rbEdge)" stroke-width="1.5" stroke-dasharray="6 10" opacity=".6"/>
        <line x1="100" y1="34" x2="100" y2="16" stroke="#22e5ff" stroke-width="3"/>
        <circle class="antenna-light" cx="100" cy="13" r="7" fill="#ff2bd6"/>
        <rect x="18" y="80" width="14" height="40" rx="6" fill="#132650" stroke="url(#rbEdge)" stroke-width="2"/>
        <rect x="168" y="80" width="14" height="40" rx="6" fill="#132650" stroke="url(#rbEdge)" stroke-width="2"/>
        <rect x="30" y="34" width="140" height="128" rx="36" fill="url(#rbHead)" stroke="url(#rbEdge)" stroke-width="3"/>
        <rect x="44" y="54" width="112" height="84" rx="24" fill="url(#rbFace)" stroke="#22e5ff" stroke-opacity=".35"/>
        <g class="eyes">
          <ellipse class="eye" cx="76" cy="88" rx="12" ry="15" fill="#22e5ff"/>
          <ellipse class="eye" cx="124" cy="88" rx="12" ry="15" fill="#22e5ff"/>
          <circle cx="80" cy="82" r="3.5" fill="#fff" opacity=".9"/><circle cx="128" cy="82" r="3.5" fill="#fff" opacity=".9"/>
        </g>
        <g class="mouth" fill="#ff2bd6">
          <rect x="78" y="116" width="6" height="8" rx="2"/><rect x="88" y="116" width="6" height="8" rx="2"/>
          <rect x="98" y="116" width="6" height="8" rx="2"/><rect x="108" y="116" width="6" height="8" rx="2"/><rect x="118" y="116" width="6" height="8" rx="2"/>
        </g>
        <circle cx="58" cy="148" r="3" fill="#3cffa0"/><circle cx="68" cy="148" r="3" fill="#22e5ff"/><circle cx="142" cy="148" r="3" fill="#ffc53d"/>
      </g>
    </svg>`;
  };

  const robots = () => document.querySelectorAll('.robot');
  FX.mood = function (m, ms) {
    robots().forEach((r) => { r.classList.remove('happy', 'alert', 'think'); if (m) r.classList.add(m); });
    if (ms) setTimeout(() => robots().forEach((r) => r.classList.remove(m)), ms);
  };
  function blinkLoop() {
    robots().forEach((r) => { r.classList.add('blink'); setTimeout(() => r.classList.remove('blink'), 140); });
    setTimeout(blinkLoop, 2200 + Math.random() * 2600);
  }
  function look(x, y) {
    robots().forEach((r) => {
      const b = r.getBoundingClientRect(); const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
      const dx = Math.max(-1, Math.min(1, (x - cx) / 300)), dy = Math.max(-1, Math.min(1, (y - cy) / 300));
      const e = r.querySelector('.eyes'); if (e) e.style.transform = `translate(${dx * 7}px,${dy * 5}px)`;
    });
  }
  function talk() {
    robots().forEach((r) => r.querySelectorAll('.mouth rect').forEach((m) => {
      m.style.transform = `scaleY(${1 + Math.random() * 2.2})`;
      clearTimeout(m._t); m._t = setTimeout(() => (m.style.transform = ''), 160);
    }));
  }
  FX.talk = talk;

  /* Buddy assistant */
  let bubbleT;
  FX.say = function (text, ms) {
    const b = document.querySelector('#buddy .bubble'); if (!b) return;
    b.textContent = text; b.classList.add('show'); talk();
    clearTimeout(bubbleT); bubbleT = setTimeout(() => b.classList.remove('show'), ms || 3200);
  };

  /* ---------------- Keyboard reactions ---------------- */
  const measure = document.createElement('canvas').getContext('2d');
  function caretPoint(el) {
    const r = el.getBoundingClientRect();
    if (!el || !('value' in el) || el.tagName === 'SELECT') return { x: r.left + r.width / 2, y: r.top };
    const cs = getComputedStyle(el);
    measure.font = `${cs.fontSize} ${cs.fontFamily}`;
    let text = el.value.slice(0, el.selectionStart || el.value.length);
    if (el.tagName === 'TEXTAREA') text = text.split('\n').pop();
    if (el.type === 'password') text = '•'.repeat(text.length);
    const w = measure.measureText(text).width;
    return { x: Math.min(r.left + parseFloat(cs.paddingLeft) + w, r.right - 14), y: r.top + 6 };
  }
  function spawnGlyph(ch, x, y, color) {
    const g = document.createElement('div'); g.className = 'glyph';
    g.textContent = ch; g.style.left = x + 'px'; g.style.top = y + 'px'; g.style.color = color;
    g.style.setProperty('--dx', (Math.random() * 60 - 30) + 'px'); g.style.setProperty('--rot', (Math.random() * 50 - 25) + 'deg');
    document.body.appendChild(g); setTimeout(() => g.remove(), 950);
    const n = 6 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const s = document.createElement('div'); s.className = 'spark'; s.style.color = color;
      s.style.left = x + 'px'; s.style.top = y + 10 + 'px';
      const a = (Math.PI * 2 * i) / n, d = 22 + Math.random() * 26;
      s.style.setProperty('--sx', Math.cos(a) * d + 'px'); s.style.setProperty('--sy', Math.sin(a) * d + 'px');
      document.body.appendChild(s); setTimeout(() => s.remove(), 650);
    }
    pulseNet(x, y, color);
  }
  function wave(el) {
    const r = el.getBoundingClientRect(); const w = document.createElement('div'); w.className = 'wave';
    Object.assign(w.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    document.body.appendChild(w); setTimeout(() => w.remove(), 520);
  }
  function colorFor(ch) {
    if (/[0-9]/.test(ch)) return '#3cffa0';
    if (/[aeiou]/i.test(ch)) return '#22e5ff';
    if (/[^a-z0-9]/i.test(ch)) return '#ffc53d';
    return COLORS[ch.toUpperCase().charCodeAt(0) % COLORS.length];
  }
  let lastKey = 0, typed = 0;
  const cheers = ['Nice typing! ⚡', 'Processing input…', 'Data received 🤖', 'Beep boop! Looking good', 'Neural link stable ✨'];
  function react(el, key) {
    const editable = el && /INPUT|TEXTAREA/.test(el.tagName);
    const p = editable ? caretPoint(el) : { x: window.innerWidth / 2 + (Math.random() * 200 - 100), y: window.innerHeight / 2 };
    if (key === 'Backspace') {
      if (editable) { el.classList.remove('kb-shake'); void el.offsetWidth; el.classList.add('kb-shake'); }
      spawnGlyph('⌫', p.x, p.y, '#ff3b5c'); FX.blip('x', 'back'); FX.mood('alert', 200); return;
    }
    if (key === 'Enter') { spawnGlyph('⏎', p.x, p.y, '#3cffa0'); FX.blip('x', 'enter'); FX.mood('think', 600); return; }
    if (key === ' ') { if (editable) wave(el); FX.blip(' ', 'space'); talk(); return; }
    if (key.length !== 1) return;
    spawnGlyph(key.toUpperCase(), p.x, p.y, colorFor(key));
    FX.blip(key); talk(); FX.mood('happy', 250);
    if (editable) { el.classList.add('kb-hit'); clearTimeout(el._kb); el._kb = setTimeout(() => el.classList.remove('kb-hit'), 180); }
    if (++typed % 40 === 0) FX.say(cheers[Math.floor(Math.random() * cheers.length)], 1800);
  }
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Unidentified' || e.key === 'Process') return;
    lastKey = Date.now(); react(document.activeElement, e.key);
  });
  // Mobile virtual keyboards often send no usable keydown — use input events
  document.addEventListener('input', (e) => {
    if (Date.now() - lastKey < 60) return;
    const el = e.target;
    if (e.inputType === 'deleteContentBackward') return react(el, 'Backspace');
    if (e.data) react(el, e.data.slice(-1));
  });
  document.addEventListener('pointermove', (e) => look(e.clientX, e.clientY), { passive: true });
  document.addEventListener('focusin', (e) => { const r = e.target.getBoundingClientRect(); look(r.left + r.width / 2, r.top); });
  document.addEventListener('pointerdown', ctx, { once: true });

  /* ---------------- Neural network background ---------------- */
  let pulseNet = () => {};
  function initBg() {
    const c = document.getElementById('bg'); if (!c) return;
    const g = c.getContext('2d'); let W, H, nodes = [], pulses = [], dpr = Math.min(2, window.devicePixelRatio || 1);
    function resize() {
      W = c.width = innerWidth * dpr; H = c.height = innerHeight * dpr; c.style.width = innerWidth + 'px'; c.style.height = innerHeight + 'px';
      const n = Math.min(70, Math.floor((innerWidth * innerHeight) / 16000));
      nodes = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.25 * dpr, vy: (Math.random() - 0.5) * 0.25 * dpr, r: (Math.random() * 1.8 + 0.8) * dpr }));
    }
    resize(); addEventListener('resize', resize);
    const LINK = 150 * dpr;
    pulseNet = function (x, y, color) {
      let best = null, bd = 1e12;
      nodes.forEach((n) => { const d = (n.x - x * dpr) ** 2 + (n.y - y * dpr) ** 2; if (d < bd) { bd = d; best = n; } });
      if (!best) return;
      nodes.forEach((n) => { if (n !== best && (n.x - best.x) ** 2 + (n.y - best.y) ** 2 < LINK * LINK) pulses.push({ a: best, b: n, t: 0, color }); });
      best.flash = 1; best.fc = color;
    };
    setInterval(() => {
      if (document.hidden || nodes.length < 2) return;
      const a = nodes[Math.floor(Math.random() * nodes.length)];
      const near = nodes.filter((n) => n !== a && (n.x - a.x) ** 2 + (n.y - a.y) ** 2 < LINK * LINK);
      if (near.length) pulses.push({ a, b: near[Math.floor(Math.random() * near.length)], t: 0, color: '#22e5ff' });
    }, 350);
    function frame() {
      requestAnimationFrame(frame); if (document.hidden) return;
      g.clearRect(0, 0, W, H);
      for (const n of nodes) { n.x += n.vx; n.y += n.vy; if (n.x < 0 || n.x > W) n.vx *= -1; if (n.y < 0 || n.y > H) n.vy *= -1; }
      g.lineWidth = 1 * dpr;
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < LINK) { g.strokeStyle = `rgba(34,229,255,${0.16 * (1 - d / LINK)})`; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
      }
      for (const n of nodes) {
        g.fillStyle = n.flash > 0 ? n.fc : 'rgba(120,230,255,.7)';
        g.beginPath(); g.arc(n.x, n.y, n.r + (n.flash || 0) * 4 * dpr, 0, 7); g.fill();
        if (n.flash > 0) n.flash -= 0.03;
      }
      pulses = pulses.filter((p) => (p.t += 0.03) < 1);
      for (const p of pulses) {
        const x = p.a.x + (p.b.x - p.a.x) * p.t, y = p.a.y + (p.b.y - p.a.y) * p.t;
        g.fillStyle = p.color; g.shadowColor = p.color; g.shadowBlur = 10 * dpr;
        g.beginPath(); g.arc(x, y, 2.2 * dpr, 0, 7); g.fill(); g.shadowBlur = 0;
      }
    }
    frame();
  }

  /* ---------------- Boot sequence ---------------- */
  FX.boot = function (title) {
    const el = document.getElementById('boot'); if (!el) return Promise.resolve();
    let seen = false; try { seen = sessionStorage.getItem('booted') === '1'; } catch (e) {}
    if (seen) { el.remove(); return Promise.resolve(); }
    const lines = ['> POWERING NEURAL CORE ......... OK', '> LOADING VISION MODULE ........ OK', '> SYNCING EVENT DATABASE ....... OK',
      '> CALIBRATING ROBOT EMOTIONS ... OK', '> ' + (title || 'AI WORKSHOP') + ' :: ONLINE'];
    const term = el.querySelector('.term .lines'), bar = el.querySelector('.bar i');
    return new Promise((res) => {
      let i = 0, done = false;
      const finish = () => { if (done) return; done = true; el.classList.add('done'); try { sessionStorage.setItem('booted', '1'); } catch (e) {} setTimeout(() => el.remove(), 650); res(); };
      el.addEventListener('click', finish);
      (function next() {
        if (done) return;
        if (i >= lines.length) return setTimeout(finish, 350);
        const d = document.createElement('div'); d.textContent = lines[i]; term.appendChild(d);
        bar.style.width = ((i + 1) / lines.length) * 100 + '%'; i++; setTimeout(next, 260);
      })();
    });
  };

  document.addEventListener('DOMContentLoaded', () => { initBg(); blinkLoop(); });
})();
