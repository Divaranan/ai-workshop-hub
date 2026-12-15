/* =========================================================
   AI WORKSHOP HUB — PARTICIPANT APP
   ========================================================= */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CAT = { individual: '👤 INDIVIDUAL', school: '🎓 SCHOOL', open: '🌐 OPEN', government: '🏛️ GOVERNMENT' };
  const corners = '<i class="corner c1"></i><i class="corner c2"></i><i class="corner c3"></i><i class="corner c4"></i>';

  let token = null, S = window.EVENT || {}, D = null, view = 'home', lastSosStatus = {}, lastIssueStatus = {};
  try { token = localStorage.getItem('team_token'); } catch (e) {}
  // Team QR from the registration desk: /?t=<token>  → log this phone in as that team
  (function () {
    const t = new URLSearchParams(location.search).get('t');
    if (t && /^[a-f0-9]{20,}$/i.test(t)) { token = t; try { localStorage.setItem('team_token', t); } catch (e) {} }
    if (t) history.replaceState(null, '', location.pathname);
  })();
  if (S.self_register !== '1') {
    $('#regPanel').classList.add('hidden'); $('#loginPanel').classList.remove('hidden'); $('#deskNote').classList.remove('hidden');
    const tr = $('#toReg'); if (tr) tr.parentElement.classList.add('hidden');
  }

  async function api(action, body) {
    const r = await fetch('/api?action=' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ token }, body || {})) });
    let j; try { j = await r.json(); } catch (e) { throw new Error('Server not reachable'); }
    if (!j.ok) { if (r.status === 401 && action !== 'login') logout(true); throw new Error(j.error || 'Error'); }
    return j;
  }

  /* ---------- helpers ---------- */
  const days = () => (S.days || '').split(',').map((d) => d.trim()).filter(Boolean);
  const fmtDay = (d) => { const x = new Date(d + 'T00:00:00'); return isNaN(x) ? d : x.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }).toUpperCase(); };
  const parseLines = (txt) => (txt || '').split('\n').map((l) => l.split('|').map((p) => p.trim())).filter((p) => p[0]);
  const telOf = (n) => 'tel:' + String(n).replace(/[^0-9+]/g, '');

  /* ---------- AUTH ---------- */
  let cat = '';
  $$('#catPick button').forEach((b) => b.addEventListener('click', () => {
    cat = b.dataset.v; $$('#catPick button').forEach((x) => x.classList.toggle('on', x === b)); FX.blip(cat); FX.mood('happy', 400);
    $('#instLabel').textContent = { individual: 'Institution (optional)', school: 'School name', open: 'Organization / University', government: 'Department / Office' }[cat];
    FX.say({ individual: 'Solo builder! Respect 🤖', school: 'Future engineers incoming 🎓', open: 'Open category — anything goes 🌐', government: 'Gov innovators online 🏛️' }[cat]);
  }));
  $$('.stepper button').forEach((b) => b.addEventListener('click', () => {
    const i = b.parentElement.querySelector('input'); i.value = Math.max(1, Math.min(30, (+i.value || 1) + +b.dataset.step)); FX.blip(String(i.value));
  }));
  $('#toLogin').onclick = (e) => { e.preventDefault(); $('#regPanel').classList.add('hidden'); $('#loginPanel').classList.remove('hidden'); };
  $('#toReg').onclick = (e) => { e.preventDefault(); $('#loginPanel').classList.add('hidden'); $('#regPanel').classList.remove('hidden'); };

  $('#regForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!cat) { FX.toast('Pick your category first', true); FX.mood('alert', 600); return; }
    const f = Object.fromEntries(new FormData(e.target)); f.category = cat;
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true; FX.mood('think');
    try { const j = await api('register', f); login(j); FX.chime(); FX.say('Team activated! Your code is ' + j.team.code, 5000); }
    catch (err) { FX.toast(err.message, true); FX.mood('alert', 800); }
    btn.disabled = false;
  });
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault(); FX.mood('think');
    try { const j = await api('login', Object.fromEntries(new FormData(e.target))); login(j); FX.chime(); FX.say('Welcome back, ' + j.team.name + '!'); }
    catch (err) { FX.toast(err.message, true); FX.mood('alert', 800); }
  });

  function login(j) {
    token = j.token; try { localStorage.setItem('team_token', token); } catch (e) {}
    apply(j); $('#auth').classList.add('hidden'); $('#app').classList.remove('hidden'); $('#tabs').classList.remove('hidden'); $('#logoutBtn').classList.remove('hidden');
    show('home');
  }
  function logout(silent) {
    token = null; D = null; try { localStorage.removeItem('team_token'); } catch (e) {}
    $('#auth').classList.remove('hidden'); $('#app').classList.add('hidden'); $('#tabs').classList.add('hidden'); $('#logoutBtn').classList.add('hidden');
    if (silent) FX.toast('Please log in again', true);
  }
  $('#logoutBtn').onclick = () => { if (confirm('Log out from this phone? (You can log in again with your team code.)')) logout(); };
  $('#muteBtn').onclick = () => { const m = FX.toggleMute(); $('#muteBtn').textContent = m ? '🔇 FX' : '🔊 FX'; };
  $('#muteBtn').textContent = FX.isMuted() ? '🔇 FX' : '🔊 FX';

  /* ---------- state ---------- */
  function apply(j) {
    D = j; S = j.settings || S;
    $('#ticker span').textContent = (S.announcement || 'Welcome!') + '   ✦   Booth ' + (j.team.booth || 'to be announced') + '   ✦   WiFi: ' + (S.wifi_ssid || '—');
    // notify changes
    (j.emergencies || []).forEach((e) => {
      if (lastSosStatus[e.id] && lastSosStatus[e.id] !== e.status && e.status !== 'open') { FX.chime(); FX.toast('🚑 ' + (e.acked_by || 'A volunteer') + ' is responding to your SOS'); FX.say('Help is on the way!', 5000); }
      lastSosStatus[e.id] = e.status;
    });
    (j.issues || []).forEach((i) => {
      if (lastIssueStatus[i.id] && lastIssueStatus[i.id] !== i.status) { FX.chime(); FX.toast('Ticket #' + i.id + ' → ' + i.status.replace('_', ' ').toUpperCase()); }
      lastIssueStatus[i.id] = i.status;
    });
    const open = (j.issues || []).filter((i) => i.status !== 'resolved').length;
    $('#helpBadge').textContent = open; $('#helpBadge').classList.toggle('hidden', !open);
    renderAll();
  }
  function renderAll() { if (!D) return; const ck = $('#ckBox'); if (!(ck && !ck.classList.contains('hidden'))) renderHome(); renderInfo(); renderHelp(); if (!$('#v-feedback').dataset.built) renderFeedback(); }

  function show(v) {
    view = v;
    ['home', 'info', 'feedback', 'help'].forEach((x) => $('#v-' + x).classList.toggle('hidden', x !== v));
    $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    window.scrollTo({ top: $('#app').offsetTop - 20, behavior: 'smooth' });
    FX.blip(v);
  }
  $$('#tabs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.v)));

  /* ---------- HOME ---------- */
  function renderHome() {
    const t = D.team, att = {}; (D.attendance || []).forEach((a) => (att[a.day] = a));
    const today = D.today, test = S.test_mode === '1';
    const dayCards = days().map((d, i) => {
      const a = att[d]; const can = test || d === today;
      return `<div class="day ${a ? 'done' : ''}">
        <div class="d">DAY ${i + 1} • ${fmtDay(d)}</div>
        <div class="s">${a ? '✔ Checked in — ' + a.present_count + ' present' : can ? '⏳ Not checked in yet' : d < today ? '✖ Missed' : '🔒 Opens on ' + fmtDay(d)}</div>
        ${a ? `<div class="muted" style="font-size:13px">at ${esc(a.checked_at.slice(11, 16))}</div>` : ''}
        ${can ? `<button class="btn ${a ? 'ghost' : 'green'} sm mt" data-checkin="${d}">${a ? 'Update count' : '✅ Check in now'}</button>` : ''}
      </div>`;
    }).join('');
    const nm = nextMeal();
    $('#v-home').innerHTML = `
      <div class="panel">${corners}
        <div class="idcard">
          <div>
            <span class="chip ${esc(t.category)}">${CAT[t.category] || esc(t.category)}</span>
            <div class="name mt">${esc(t.name)}</div>
            <div class="muted">${esc(t.institution || '')}${t.district ? ' • ' + esc(t.district) : ''}</div>
            <dl class="kv">
              <dt>TEAM CODE</dt><dd class="code-big">${esc(t.code)}</dd>
              <dt>LEADER</dt><dd>${esc(t.leader)} • ${esc(t.phone)}</dd>
              <dt>MEMBERS</dt><dd>${esc(t.members)}</dd>
            </dl>
          </div>
          <div class="booth"><small>BOOTH</small><b>${t.booth ? esc(t.booth) : 'TBA'}</b><small>${t.booth ? 'YOUR STATION' : 'ANNOUNCED SOON'}</small></div>
        </div>
        <p class="muted mt" style="font-size:14px">💾 Save your team code <b class="mono">${esc(t.code)}</b> — other members can log in with it + last 4 digits of the leader's phone.</p>
      </div>

      <div class="panel">${corners}
        <h2><span class="ic">🛰️</span> DAILY ATTENDANCE</h2>
        <div class="days">${dayCards}</div>
        <div id="ckBox" class="hidden mt">
          <label>How many members are present now?</label>
          <div class="row"><div class="stepper"><button type="button" data-st="-1">−</button><input id="ckCount" type="number" min="1" max="30" value="${esc(t.members)}"><button type="button" data-st="1">+</button></div>
          <button class="btn green" id="ckGo">Confirm check-in</button></div>
        </div>
      </div>

      <div class="grid3">
        <div class="panel" style="cursor:pointer" data-go="info">${corners}<h2><span class="ic">🏛️</span> REPORT AT</h2><div class="pre" style="font-size:15px">${esc((S.chief_sec || '').split('\n')[0])}</div></div>
        <div class="panel" style="cursor:pointer" data-go="info">${corners}<h2><span class="ic">📶</span> WIFI</h2><div class="mono" style="color:#fff">${esc(S.wifi_ssid)}</div><div class="muted">${voucher() ? (t.wifi_user ? 'your team login ready — tap' : 'login pending — tap') : 'tap for password & QR'}</div></div>
        <div class="panel" style="cursor:pointer" data-go="info">${corners}<h2><span class="ic">🍱</span> NEXT MEAL</h2>${nm ? `<div style="color:#fff;font-size:18px">${esc(nm[2])}</div><div class="muted">${esc(nm[0])} • ${esc(nm[1])} • ${esc(nm[3] || '')}</div>` : '<div class="muted">See schedule</div>'}</div>
      </div>`;
    let ckDay = null;
    $$('[data-checkin]', $('#v-home')).forEach((b) => (b.onclick = () => { ckDay = b.dataset.checkin; $('#ckBox').classList.remove('hidden'); $('#ckCount').focus(); }));
    $$('[data-st]', $('#v-home')).forEach((b) => (b.onclick = () => { const i = $('#ckCount'); i.value = Math.max(1, Math.min(30, (+i.value || 1) + +b.dataset.st)); FX.blip(i.value); }));
    $$('[data-go]', $('#v-home')).forEach((p) => (p.onclick = () => show(p.dataset.go)));
    const go = $('#ckGo');
    if (go) go.onclick = async () => {
      FX.mood('think');
      try { const j = await api('attend', { day: ckDay, present_count: $('#ckCount').value }); $('#ckBox').classList.add('hidden'); apply(j); FX.chime(); FX.say('Attendance logged ✅ Have a great build day!', 4000); FX.toast('Checked in for ' + fmtDay(ckDay)); }
      catch (e) { FX.toast(e.message, true); FX.mood('alert', 800); }
    };
  }

  function nextMeal() {
    const meals = parseLines(S.meals); const now = new Date();
    const label = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); // "Dec 16"
    const hm = now.toTimeString().slice(0, 5);
    return meals.find((m) => m[0].toLowerCase() === label.toLowerCase() && (m[1] || '') >= hm) || null;
  }

  /* ---------- INFO ---------- */
  function renderInfo() {
    const meals = parseLines(S.meals); const nm = nextMeal(); let lastDay = '';
    const tl = meals.map((m) => {
      const head = m[0] !== lastDay ? `<li style="list-style:none;margin-left:-22px"><div class="daylabel">${esc(m[0])}</div></li>` : ''; lastDay = m[0];
      return head + `<li class="${nm === m ? 'now' : ''}"><div class="t">${esc(m[1] || '')}</div><div class="m">${esc(m[2] || '')}${nm === m ? ' <span class="chip ok">NEXT</span>' : ''}</div><div class="p">📍 ${esc(m[3] || '')}</div></li>`;
    }).join('');
    $('#v-info').innerHTML = `
      <div class="panel" style="border-color:rgba(255,197,61,.5)">${corners}
        <h2 style="color:var(--amber)"><span class="ic">🏛️</span> REPORTING — CHIEF SECRETARY'S OFFICE</h2>
        <div class="pre" style="font-size:17px">${esc(S.chief_sec)}</div>
        <p class="muted mt">Your booth: <b class="mono" style="color:var(--cyan)">${esc(D.team.booth || 'to be announced')}</b> • Team code <b class="mono" style="color:var(--amber)">${esc(D.team.code)}</b></p>
      </div>
      ${wifiCard()}
      <div class="grid2">
        <div class="panel">${corners}<h2><span class="ic">🍱</span> MEALS SCHEDULE</h2><ul class="timeline">${tl || '<li>Schedule coming soon</li>'}</ul></div>
        <div class="panel">${corners}<h2><span class="ic">🛏️</span> ACCOMMODATION</h2><div class="pre">${esc(S.accommodation)}</div>
          <button class="btn ghost sm mt" data-go="help">Problem with room? Report it →</button></div>
      </div>`;
    if (!voucher()) try {
      const q = qrcode(0, 'M'); const e = (s) => String(s || '').replace(/([\\;,:"])/g, '\\$1');
      q.addData(`WIFI:T:WPA;S:${e(S.wifi_ssid)};P:${e(S.wifi_pass)};;`); q.make(); $('#wifiQr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    } catch (e) {}
    $$('[data-copy]', $('#v-info')).forEach((b) => (b.onclick = () => { navigator.clipboard?.writeText(b.dataset.copy); FX.toast('Copied: ' + b.dataset.copy); FX.blip('c'); }));
    $$('[data-go]', $('#v-info')).forEach((b) => (b.onclick = () => show(b.dataset.go)));
  }

  function voucher() { return S.wifi_mode === 'voucher'; }
  function copyRow(label, val) { return `<label>${label}</label><div class="copy"><span class="mono">${esc(val)}</span><button class="btn ghost sm" data-copy="${esc(val)}">COPY</button></div>`; }
  function wifiCard() {
    const t = D.team, dev = S.wifi_devices || '2';
    if (!voucher()) return `<div class="panel">${corners}<h2><span class="ic">📶</span> SHARED WIFI</h2>
      <div class="wifi"><div>${copyRow('Network (SSID)', S.wifi_ssid)}${copyRow('Password', S.wifi_pass)}
      <p class="muted mt" style="font-size:14px">${esc(S.wifi_note || '')}</p></div>
      <div><div class="qr" id="wifiQr"></div><div class="muted" style="font-size:12px;text-align:center;margin-top:4px">Scan to join</div></div></div></div>`;
    const body = t.wifi_user
      ? `${copyRow('Username / Code', t.wifi_user)}${t.wifi_pass ? copyRow('Password', t.wifi_pass) : ''}
         <div class="row mt"><span class="chip warn">📱 MAX ${esc(dev)} DEVICE${dev === '1' ? '' : 'S'} FOR YOUR TEAM</span><span class="chip">🔒 FOR ${esc(t.code)} ONLY</span></div>`
      : `<p style="color:var(--amber)">⏳ Your team's WiFi login isn't ready yet. It will appear here automatically — or visit the Tech Support desk.</p>`;
    return `<div class="panel">${corners}<h2><span class="ic">📶</span> YOUR TEAM WIFI</h2>
      <label>Step 1 — connect to network</label><div class="copy"><span class="mono">${esc(S.wifi_ssid)}</span><button class="btn ghost sm" data-copy="${esc(S.wifi_ssid)}">COPY</button></div>
      <label>Step 2 — log in on the WiFi page${S.wifi_login_url ? ` (<a href="${esc(S.wifi_login_url)}" target="_blank">${esc(S.wifi_login_url)}</a>)` : ''}</label>
      ${body}
      <p class="muted mt" style="font-size:14px">Don't share your login with other teams — when your device limit is full, extra devices can't connect. ${esc(S.wifi_note || '')}</p></div>`;
  }

  /* ---------- FEEDBACK ---------- */
  function cells(name, label) {
    return `<label>${label}</label><div class="cells" data-name="${name}" data-v="0">${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-i="${i}">${i}</button>`).join('')}</div>
      <div class="cells-label"><span>Bad</span><span>Excellent</span></div>`;
  }
  function renderFeedback() {
    const v = $('#v-feedback'); v.dataset.built = '1';
    v.innerHTML = `
      <div class="panel">${corners}
        <h2><span class="ic">💬</span> TELL US HOW IT'S GOING</h2>
        <p class="muted">Your answers go straight to the organizing team. Be honest — we fix things fast.</p>
        <form id="fbForm">
          <div class="grid2">
            <div>${cells('accom_rating', '🛏️ Was the accommodation OK?')}<label>Accommodation — any problems?</label><textarea name="accom_note" placeholder="Room, water, fans, bathrooms, safety…"></textarea></div>
            <div>${cells('food_rating', '🍱 Did you get food properly?')}<label>Food — comments</label><textarea name="food_note" placeholder="On time? Enough? Quality?"></textarea></div>
          </div>
          <label>⚠️ What problems did you face?</label><textarea name="problems" placeholder="Travel, WiFi, power, equipment, schedule, anything…"></textarea>
          ${cells('overall_rating', '⭐ Overall workshop experience')}
          <label>Suggestions for us</label><textarea name="comments"></textarea>
          <button class="btn violet block mt" type="submit">📡 Transmit feedback</button>
        </form>
        <p class="muted mt" id="fbCount"></p>
      </div>`;
    $$('.cells', v).forEach((c) => $$('button', c).forEach((b) => (b.onclick = () => {
      const n = +b.dataset.i; c.dataset.v = n; $$('button', c).forEach((x) => x.classList.toggle('on', +x.dataset.i <= n));
      FX.blip(String(n)); FX.mood(n <= 2 ? 'alert' : 'happy', 500);
      FX.say(n <= 2 ? 'Sorry about that 😟 tell us what went wrong' : n >= 4 ? 'Awesome! 🤖💚' : 'Noted. How can we improve?', 2200);
    })));
    $('#fbForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target)); $$('.cells', v).forEach((c) => (f[c.dataset.name] = +c.dataset.v));
      if (!f.accom_rating && !f.food_rating && !f.overall_rating && !f.problems && !f.comments) { FX.toast('Please rate or write something first', true); return; }
      try { const j = await api('feedback', f); e.target.reset(); $$('.cells', v).forEach((c) => { c.dataset.v = 0; $$('button', c).forEach((x) => x.classList.remove('on')); }); apply(j); FX.chime(); FX.toast('Feedback transmitted — thank you!'); FX.say('Feedback received. Thank you! 🙏', 4000); }
      catch (err) { FX.toast(err.message, true); }
    });
    updateFbCount();
  }
  function updateFbCount() { const c = $('#fbCount'); if (c && D) c.textContent = D.feedback.length ? `✔ Your team has sent ${D.feedback.length} feedback response(s). You can send more anytime.` : ''; }

  /* ---------- HELP / COMMAND CENTER ---------- */
  const TYPES = ['🛏️ Accommodation', '🍱 Food / Meals', '📶 WiFi / Network', '🔌 Power / Equipment', '🩺 Medical (non-urgent)', '🚌 Transport', '🧭 Booth / Venue', '❓ Other'];
  let issueType = TYPES[0], helpBuilt = false;
  function renderHelp() {
    const v = $('#v-help');
    if (!helpBuilt) {
      helpBuilt = true;
      const calls = parseLines(S.helplines).map((h) => `<a class="call" href="${telOf(h[2] || h[1])}"><span class="ph">📞</span><span><b>${esc(h[0])}</b><small>${esc(h[1] || '')} • ${esc(h[2] || '')}</small></span></a>`).join('');
      v.innerHTML = `
        <div class="panel" style="border-color:rgba(255,59,92,.5)">${corners}
          <h2 style="color:var(--red)"><span class="ic">🚨</span> EMERGENCY SOS</h2>
          <div class="sos-zone">
            <p class="muted">Only for real emergencies — injury, fire, safety, someone missing. A volunteer's phone will ring an alarm immediately.</p>
            <input id="sosMsg" class="mt" placeholder="What's happening? (optional — speak fast, we'll call you)">
            <button class="sos-btn" id="sosBtn"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="301.6" stroke-dashoffset="301.6" id="sosRing"/></svg><div>SOS<small>HOLD 2 SEC</small></div></button>
            <div class="sos-state" id="sosState"></div>
          </div>
        </div>
        <div class="panel">${corners}<h2><span class="ic">🎧</span> COMMAND CENTER — CALL US</h2><div class="cc-grid">${calls}</div></div>
        <div class="panel">${corners}
          <h2><span class="ic">🛠️</span> REPORT AN ISSUE</h2>
          <div class="types" id="types">${TYPES.map((t, i) => `<button type="button" class="${i ? '' : 'on'}">${t}</button>`).join('')}</div>
          <label>Describe the issue</label><textarea id="issueMsg" placeholder="e.g. No water in room B-12, fan not working at booth C-03…"></textarea>
          <button class="btn violet block mt" id="issueGo">📨 Send to command center</button>
        </div>
        <div class="panel">${corners}<h2><span class="ic">📋</span> MY TICKETS</h2><div id="tickets"></div></div>`;
      $$('#types button').forEach((b) => (b.onclick = () => { issueType = b.textContent; $$('#types button').forEach((x) => x.classList.toggle('on', x === b)); FX.blip(issueType[2]); }));
      $('#issueGo').onclick = async () => {
        const m = $('#issueMsg').value.trim(); if (!m) { FX.toast('Please describe the issue', true); return; }
        try { const j = await api('issue', { type: issueType, message: m }); $('#issueMsg').value = ''; apply(j); FX.chime(); FX.toast('Ticket sent — a volunteer will contact you'); FX.say('Ticket received 🛠️ Our crew is on it.', 4000); }
        catch (e) { FX.toast(e.message, true); }
      };
      setupSos();
    }
    const tickets = (D.issues || []).map((i) => {
      const cls = i.status === 'resolved' ? 'ok' : i.status === 'in_progress' ? 'warn' : 'bad';
      return `<div class="ticket"><div class="h"><span>#${i.id} • ${esc(i.type)}</span><span class="chip ${cls}">${esc(i.status.replace('_', ' ').toUpperCase())}</span></div>
        <p>${esc(i.message)}</p>${i.handled_by ? `<div class="note">👷 ${esc(i.handled_by)}${i.admin_note ? ' — ' + esc(i.admin_note) : ''}</div>` : ''}<div class="muted" style="font-size:12px">${esc(i.created_at)}</div></div>`;
    }).join('');
    $('#tickets').innerHTML = tickets || '<p class="muted">No tickets yet. All systems nominal ✨</p>';
    const last = (D.emergencies || [])[0];
    const st = $('#sosState');
    if (last && last.status !== 'resolved') st.innerHTML = last.status === 'open'
      ? '<span style="color:var(--amber)">📡 SOS SENT — alerting volunteers… stay where you are</span>'
      : `<span style="color:var(--green)">🚑 ${esc(last.acked_by || 'Volunteer')} IS COMING TO YOU</span>`;
    else st.textContent = '';
  }

  function setupSos() {
    const btn = $('#sosBtn'), ring = $('#sosRing'); let t0 = 0, raf = 0, sent = false;
    const HOLD = 2000, L = 301.6;
    const reset = () => { cancelAnimationFrame(raf); ring.style.strokeDashoffset = L; t0 = 0; };
    const tick = () => {
      const p = Math.min(1, (performance.now() - t0) / HOLD); ring.style.strokeDashoffset = L * (1 - p);
      if (navigator.vibrate && Math.random() < 0.15) navigator.vibrate(20);
      if (p >= 1) return fire(); raf = requestAnimationFrame(tick);
    };
    const fire = async () => {
      reset(); if (sent) return; sent = true; FX.mood('alert'); navigator.vibrate && navigator.vibrate([200, 100, 200]);
      try { const j = await api('sos', { message: $('#sosMsg').value.trim() || 'EMERGENCY — immediate help needed', location: 'Booth ' + (D.team.booth || '') }); $('#sosMsg').value = ''; apply(j); FX.toast('🚨 SOS SENT — volunteers alerted. Also call the coordinator if you can.'); FX.say('Alarm triggered. Stay calm, help is coming.', 6000); }
      catch (e) { FX.toast(e.message, true); }
      setTimeout(() => (sent = false), 5000);
    };
    btn.addEventListener('pointerdown', (e) => { e.preventDefault(); FX.unlockAudio(); t0 = performance.now(); raf = requestAnimationFrame(tick); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, () => { if (t0) reset(); }));
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /* ---------- boot ---------- */
  $('#heroBot').innerHTML = FX.robotSVG();
  $('#buddyBot').innerHTML = FX.robotSVG();
  $('#ticker span').textContent = S.announcement || '';
  FX.boot(S.event_name).then(async () => {
    if (token) {
      try { login(await api('me')); FX.say('Welcome back! 🤖'); } catch (e) { logout(); }
    } else FX.say(S.self_register === '1' ? 'Hi! I\'m NEXA, your event bot. Register your team to begin 🚀' : 'Hi! Scan your team QR from the registration desk 📱', 5000);
  });
  setInterval(async () => { if (token && !document.hidden) { try { const j = await api('me'); apply(j); updateFbCount(); } catch (e) {} } }, 12000);
})();
