/* =========================================================
   AI WORKSHOP HUB — ADMIN PANEL
   ========================================================= */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CAT = { individual: '👤 Individual', school: '🎓 School', open: '🌐 Open', government: '🏛️ Government' };
  const P = (h, t) => `<div class="panel"><i class="corner c1"></i><i class="corner c2"></i><i class="corner c3"></i><i class="corner c4"></i>${t ? `<h2>${t}</h2>` : ''}${h}</div>`;
  let D = null, tab = 'overview', alarmOn = false, stopSiren = null, alarmFor = null, hidden = new Set(), filt = { q: '', cat: '' };
  try { alarmOn = localStorage.getItem('admin_alarm') === '1'; } catch (e) {}

  async function api(a, b) {
    const r = await fetch('/api?action=' + a, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });
    const j = await r.json(); if (r.status === 401) location.reload(); if (!j.ok) throw new Error(j.error); return j;
  }
  const days = () => (D.settings.days || '').split(',').map((d) => d.trim()).filter(Boolean);
  const fmtDay = (d) => { const x = new Date(d + 'T00:00:00'); return isNaN(x) ? d : x.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }); };
  const avg = (arr, k) => { const v = arr.map((x) => +x[k]).filter((x) => x > 0); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : '—'; };
  const stat = (n, l, c) => `<div class="stat"><b style="${c ? 'color:' + c : ''}">${n}</b><span>${l}</span></div>`;
  const teamById = (id) => D.teams.find((t) => +t.id === +id) || {};

  /* ---------- tabs ---------- */
  $$('#atabs button').forEach((b) => (b.onclick = () => { tab = b.dataset.t; $$('#atabs button').forEach((x) => x.classList.toggle('on', x === b)); render(true); FX.blip(tab); }));
  $('#logout').onclick = async () => { await api('admin_logout'); location.reload(); };
  const setAlarmBtn = () => ($('#alarmToggle').textContent = alarmOn ? '🔔 ALARM: ON' : '🔕 ALARM: OFF');
  $('#alarmToggle').onclick = () => { alarmOn = !alarmOn; FX.unlockAudio(); try { localStorage.setItem('admin_alarm', alarmOn ? '1' : '0'); } catch (e) {} setAlarmBtn(); if (!alarmOn) stopAlarm(); };
  setAlarmBtn();

  async function load() {
    try { D = await api('admin_data'); render(false); checkSos(); } catch (e) { console.warn(e); }
  }

  function render(force) {
    if (!D) return;
    const openT = D.issues.filter((i) => i.status !== 'resolved').length, openS = D.emergencies.filter((e) => e.status === 'open').length;
    $('#nT').textContent = openT; $('#nT').classList.toggle('hidden', !openT);
    $('#nS').textContent = openS; $('#nS').classList.toggle('hidden', !openS);
    const c = $('#content');
    // don't wipe what admin is typing
    if (!force && (tab === 'settings' || tab === 'qr' || tab === 'booths' || c.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) return;
    c.innerHTML = ({ overview, teams, attendance, feedback, tickets, sos, booths, settings, qr })[tab]();
    bind[tab] && bind[tab]();
  }

  /* ---------- OVERVIEW ---------- */
  function overview() {
    const ds = days(), att = D.attendance;
    const members = D.teams.reduce((a, t) => a + (+t.members || 0), 0);
    const perDay = ds.map((d, i) => { const a = att.filter((x) => x.day === d); return stat(`${a.length}<small style="font-size:14px;color:var(--muted)"> teams / ${a.reduce((s, x) => s + +x.present_count, 0)} ppl</small>`, `DAY ${i + 1} • ${fmtDay(d)} PRESENT`, 'var(--green)'); }).join('');
    const cats = Object.keys(CAT).map((k) => { const n = D.teams.filter((t) => t.category === k).length; const pct = D.teams.length ? (n / D.teams.length) * 100 : 0; return `<div class="bar-row"><span>${CAT[k]}</span><div class="b"><i style="width:${pct}%"></i></div><b>${n}</b></div>`; }).join('');
    const vols = D.live.volunteers.map((v) => `<span class="chip ok">🟢 ${esc(v.name)}</span>`).join(' ') || '<span class="muted">No volunteer console online ⚠️ — open /volunteer on a volunteer phone</span>';
    const recent = [
      ...D.issues.slice(0, 6).map((i) => ({ t: i.created_at, h: `🛠️ <b>${esc(i.team_name)}</b> — ${esc(i.type)}: ${esc(i.message)}` })),
      ...D.emergencies.slice(0, 4).map((e) => ({ t: e.created_at, h: `<span style="color:var(--red)">🚨 SOS</span> <b>${esc(e.team_name)}</b> — ${esc(e.message)} (${esc(e.status)})` })),
      ...D.feedback.slice(0, 6).map((f) => ({ t: f.created_at, h: `💬 <b>${esc(f.team_name)}</b> sent feedback` })),
      ...D.attendance.slice(0, 6).map((a) => ({ t: a.checked_at, h: `🛰️ <b>${esc(teamById(a.team_id).name)}</b> checked in (${a.present_count} present)` })),
    ].sort((a, b) => (a.t < b.t ? 1 : -1)).slice(0, 12).map((x) => `<div class="ticket" style="margin-top:6px"><span class="muted mono" style="font-size:12px">${esc(x.t.slice(5, 16))}</span> ${x.h}</div>`).join('');
    return `<div class="stats">
        ${stat(D.teams.length, 'TEAMS REGISTERED')}${stat(members, 'TOTAL MEMBERS')}${perDay}
        ${stat(D.issues.filter((i) => i.status !== 'resolved').length, 'OPEN TICKETS', 'var(--amber)')}
        ${stat(D.emergencies.filter((e) => e.status !== 'resolved').length, 'ACTIVE SOS', 'var(--red)')}
        ${stat(D.feedback.length, 'FEEDBACK')}
      </div>
      <div class="grid2">
        ${P(cats, '<span class="ic">🧬</span> CATEGORIES')}
        ${P(`<div class="stats" style="margin:0">${stat(avg(D.feedback, 'accom_rating') + '/5', 'ACCOMMODATION')}${stat(avg(D.feedback, 'food_rating') + '/5', 'FOOD')}${stat(avg(D.feedback, 'overall_rating') + '/5', 'OVERALL')}</div>`, '<span class="ic">⭐</span> SATISFACTION')}
      </div>
      ${P(vols, '<span class="ic">🛡️</span> VOLUNTEERS ON DUTY')}
      ${P(recent || '<p class="muted">No activity yet.</p>', '<span class="ic">📡</span> LIVE ACTIVITY')}`;
  }

  /* ---------- TEAMS ---------- */
  function teams() {
    const ds = days(); const att = new Set(D.attendance.map((a) => a.team_id + '|' + a.day));
    const list = D.teams.filter((t) => (!filt.cat || t.category === filt.cat) && (!filt.q || (t.name + t.code + t.institution + t.leader + t.phone + t.booth + t.district).toLowerCase().includes(filt.q.toLowerCase())));
    const rows = list.map((t) => `<tr>
      <td class="mono" style="color:var(--amber)">${esc(t.code)}</td>
      <td><b>${esc(t.name)}</b> ${t.phone ? '' : '<span class="chip warn" style="font-size:9px">NOT REGISTERED YET</span>'}<div class="muted" style="font-size:13px">${esc(t.institution)}${t.district ? ' • ' + esc(t.district) : ''}</div>${t.member_names ? `<details><summary class="muted" style="font-size:12px;cursor:pointer">members</summary><div class="pre" style="font-size:13px">${esc(t.member_names)}</div></details>` : ''}</td>
      <td><select data-cat="${t.id}">${t.category ? '' : '<option value="" selected>— not set —</option>'}${Object.keys(CAT).map((k) => `<option value="${k}" ${k === t.category ? 'selected' : ''}>${CAT[k]}</option>`).join('')}</select></td>
      <td>${esc(t.leader)}<div><a href="tel:${esc(t.phone)}">${esc(t.phone)}</a></div></td>
      <td style="text-align:center">${esc(t.members)}</td>
      <td><input value="${esc(t.booth)}" data-booth="${t.id}" style="width:80px" placeholder="TBA"></td>
      <td class="mono" style="font-size:13px">${t.wifi_user ? esc(t.wifi_user) : '<span class="muted">—</span>'}</td>
      ${ds.map((d) => `<td><button class="tog ${att.has(t.id + '|' + d) ? 'on' : ''}" data-att="${t.id}|${d}" title="${d}">${att.has(t.id + '|' + d) ? '✔' : '·'}</button></td>`).join('')}
      <td style="white-space:nowrap"><button class="btn sm" data-qr="${t.id}" title="Team QR">QR</button> <button class="btn red sm" data-del="${t.id}" title="Delete">✖</button></td></tr>`).join('');
    return P(`<div class="toolbar"><input id="q" placeholder="🔍 Search name, code, phone, booth…" value="${esc(filt.q)}">
        <select id="fc"><option value="">All categories</option>${Object.keys(CAT).map((k) => `<option value="${k}" ${filt.cat === k ? 'selected' : ''}>${CAT[k]}</option>`).join('')}</select>
        <a class="btn ghost sm" href="/api?action=export&what=teams">⬇ CSV</a><button class="btn violet sm" id="dedupe">🧹 Remove duplicates</button></div>
      <div class="muted" style="margin-bottom:8px">${list.length} team(s) • tap ✔ boxes to mark attendance manually • edit booth and press Enter</div>
      <div class="table-wrap"><table><thead><tr><th>CODE</th><th>TEAM</th><th>CATEGORY</th><th>LEADER</th><th>MEM</th><th>BOOTH</th><th>WIFI</th>${ds.map((d, i) => `<th>D${i + 1}</th>`).join('')}<th></th></tr></thead><tbody>${rows || '<tr><td colspan="10" class="muted">No teams yet</td></tr>'}</tbody></table></div>`, '<span class="ic">👥</span> TEAMS');
  }
  const bind = {};
  bind.teams = () => {
    $('#dedupe').onclick = async () => {
      if (!confirm('Remove extra copies of the same team? Only empty copies (not registered at the desk, no attendance) are deleted.')) return;
      const j = await api('admin_dedupe'); FX.chime(); FX.toast(j.removed + ' duplicate(s) removed'); await load(); render(true);
    };
    $('#q').oninput = (e) => { filt.q = e.target.value; const pos = e.target.selectionStart; render(true); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); };
    $('#fc').onchange = (e) => { filt.cat = e.target.value; render(true); };
    $$('[data-booth]').forEach((i) => { const save = async () => { await api('admin_team_save', { id: i.dataset.booth, booth: i.value }); FX.toast('Booth saved'); i.blur(); load(); }; i.onkeydown = (e) => e.key === 'Enter' && save(); i.onchange = save; });
    $$('[data-cat]').forEach((s) => (s.onchange = async () => { await api('admin_team_save', { id: s.dataset.cat, category: s.value }); FX.toast('Category updated'); s.blur(); load(); }));
    $$('[data-att]').forEach((b) => (b.onclick = async () => { const [id, day] = b.dataset.att.split('|'); await api('admin_attend', { team_id: id, day, remove: b.classList.contains('on') ? 1 : 0, present_count: teamById(id).members }); load(); }));
    $$('[data-qr]').forEach((b) => (b.onclick = async () => {
      const j = await api('admin_team_token', { id: b.dataset.qr }); const q = qrcode(0, 'M'); q.addData(j.base_url + '?t=' + j.token); q.make();
      $('#mQr').innerHTML = q.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); const sv = $('#mQr svg'); if (sv) { sv.style.width = '100%'; sv.style.height = '100%'; }
      $('#mName').textContent = j.name; $('#mCode').textContent = j.code; $('#mBooth').textContent = j.booth || 'TBA'; $('#qrModal').style.display = 'flex';
    }));
    $$('[data-del]').forEach((b) => (b.onclick = async () => { const t = teamById(b.dataset.del); if (confirm(`Delete team "${t.name}" and all its data?`)) { await api('admin_team_delete', { id: t.id }); load(); } }));
  };

  /* ---------- ATTENDANCE ---------- */
  function attendance() {
    return days().map((d, i) => {
      const rows = D.attendance.filter((a) => a.day === d).map((a) => ({ ...a, t: teamById(a.team_id) }));
      const absent = D.teams.filter((t) => !rows.find((r) => +r.team_id === +t.id));
      const byCat = Object.keys(CAT).map((k) => { const r = rows.filter((x) => x.t.category === k); return `<div class="bar-row"><span>${CAT[k]}</span><div class="b"><i style="width:${rows.length ? (r.length / rows.length) * 100 : 0}%"></i></div><b>${r.length}</b></div>`; }).join('');
      return P(`<div class="stats">${stat(rows.length, 'TEAMS PRESENT', 'var(--green)')}${stat(rows.reduce((s, x) => s + +x.present_count, 0), 'PEOPLE PRESENT')}${stat(absent.length, 'NOT ARRIVED', 'var(--amber)')}</div>${byCat}
        <div class="table-wrap mt"><table><thead><tr><th colspan="6" style="color:var(--green)">✅ ARRIVED</th></tr><tr><th>TIME</th><th>CODE</th><th>TEAM</th><th>CATEGORY</th><th>BOOTH</th><th>PRESENT</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td class="mono">${esc(r.checked_at.slice(11, 16))}</td><td class="mono">${esc(r.t.code)}</td><td>${esc(r.t.name)}</td><td>${CAT[r.t.category] || ''}</td><td>${esc(r.t.booth)}</td><td>${esc(r.present_count)} / ${esc(r.t.members)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nobody yet</td></tr>'}
        </tbody></table></div>
        ${absent.length ? `<details class="mt" open><summary style="cursor:pointer;color:var(--amber);font-family:var(--head);font-size:12px;letter-spacing:.12em">❌ NOT ARRIVED (${absent.length})</summary><div class="mt">${absent.map((t) => `<span class="chip warn" style="margin:3px">${esc(t.code)} ${esc(t.name)}${t.phone ? ` • <a href="tel:${esc(t.phone)}">${esc(t.phone)}</a>` : ''}</span>`).join('')}</div></details>` : ''}`,
        `<span class="ic">🛰️</span> DAY ${i + 1} — ${fmtDay(d)}`);
    }).join('') + `<a class="btn ghost sm" href="/api?action=export&what=attendance">⬇ Export attendance CSV</a>`;
  }

  /* ---------- FEEDBACK ---------- */
  function feedback() {
    const cell = (v, l) => (+v ? `<span class="chip ${v <= 2 ? 'bad' : v == 3 ? 'warn' : 'ok'}">${l} ${'★'.repeat(v)}${'☆'.repeat(5 - v)}</span>` : '');
    const list = D.feedback.map((f) => `<div class="fb"><div class="row" style="justify-content:space-between"><b>${esc(f.team_name)} <span class="mono muted">${esc(f.team_code)}</span></b><span class="muted mono" style="font-size:12px">${esc(f.created_at)}</span></div>
      <div class="r">${cell(f.accom_rating, '🛏️')}${cell(f.food_rating, '🍱')}${cell(f.overall_rating, '⭐')}</div>
      ${f.accom_note ? `<div><b class="muted">Accommodation:</b> ${esc(f.accom_note)}</div>` : ''}
      ${f.food_note ? `<div><b class="muted">Food:</b> ${esc(f.food_note)}</div>` : ''}
      ${f.problems ? `<div style="color:var(--amber)"><b>Problems:</b> ${esc(f.problems)}</div>` : ''}
      ${f.comments ? `<div><b class="muted">Suggestions:</b> ${esc(f.comments)}</div>` : ''}</div>`).join('');
    return `<div class="stats">${stat(D.feedback.length, 'RESPONSES')}${stat(avg(D.feedback, 'accom_rating'), 'ACCOMMODATION AVG')}${stat(avg(D.feedback, 'food_rating'), 'FOOD AVG')}${stat(avg(D.feedback, 'overall_rating'), 'OVERALL AVG')}${stat(D.feedback.filter((f) => f.problems).length, 'REPORTED PROBLEMS', 'var(--amber)')}</div>`
      + P(`<a class="btn ghost sm" href="/api?action=export&what=feedback">⬇ CSV</a><div class="mt">${list || '<p class="muted">No feedback yet.</p>'}</div>`, '<span class="ic">💬</span> ALL FEEDBACK');
  }

  /* ---------- TICKETS ---------- */
  function tickets() {
    const rows = D.issues.map((i) => `<tr><td class="mono">#${i.id}<div class="muted" style="font-size:12px">${esc(i.created_at.slice(5, 16))}</div></td>
      <td><b>${esc(i.team_name)}</b><div class="muted">${esc(i.team_code)} • Booth ${esc(i.booth)} • <a href="tel:${esc(i.phone)}">${esc(i.phone)}</a></div></td>
      <td>${esc(i.type)}</td><td style="max-width:320px">${esc(i.message)}</td>
      <td><select data-st="${i.id}">${['open', 'in_progress', 'resolved'].map((s) => `<option ${s === i.status ? 'selected' : ''} value="${s}">${s.replace('_', ' ')}</option>`).join('')}</select><div class="muted" style="font-size:12px">${esc(i.handled_by || '')}</div></td>
      <td><input data-note="${i.id}" value="${esc(i.admin_note || '')}" placeholder="Reply to team…"></td>
      <td><button class="btn sm" data-save="${i.id}">SAVE</button></td></tr>`).join('');
    return P(`<a class="btn ghost sm" href="/api?action=export&what=issues">⬇ CSV</a><div class="table-wrap mt"><table><thead><tr><th>#</th><th>TEAM</th><th>TYPE</th><th>MESSAGE</th><th>STATUS</th><th>NOTE (team sees this)</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="muted">No tickets</td></tr>'}</tbody></table></div>`, '<span class="ic">🛠️</span> COMMAND CENTER TICKETS');
  }
  bind.tickets = () => $$('[data-save]').forEach((b) => (b.onclick = async () => {
    const id = b.dataset.save; await api('admin_issue', { id, status: $(`[data-st="${id}"]`).value, admin_note: $(`[data-note="${id}"]`).value }); FX.toast('Ticket #' + id + ' updated'); FX.chime(); document.activeElement.blur(); load();
  }));

  /* ---------- SOS ---------- */
  function sos() {
    const list = D.emergencies.map((e) => `<div class="ticket" style="border-color:${e.status === 'open' ? 'var(--red)' : e.status === 'acknowledged' ? 'var(--amber)' : 'var(--line)'}">
      <div class="h"><span>🚨 #${e.id} • ${esc(e.team_name)} (${esc(e.team_code)}) • Booth ${esc(e.booth)}</span><span class="chip ${e.status === 'open' ? 'bad' : e.status === 'acknowledged' ? 'warn' : 'ok'}">${e.status === 'open' ? '🔔 RINGING ' + esc(e.assigned_to || 'nobody online!') : esc(e.status.toUpperCase()) + (e.acked_by ? ' • ' + esc(e.acked_by) : '')}</span></div>
      <p style="font-size:18px">${esc(e.message)}</p><div class="muted">${esc(e.location)} • 👤 ${esc(e.leader)} • <a href="tel:${esc(e.phone)}">${esc(e.phone)}</a> • ${esc(e.created_at)}</div>
      ${e.status !== 'resolved' ? `<div class="row mt">${e.status === 'open' ? `<button class="btn sm" data-sos="${e.id}|acknowledged">ACKNOWLEDGE</button><button class="btn violet sm" data-re="${e.id}">🎲 Ring another volunteer</button>` : ''}<button class="btn green sm" data-sos="${e.id}|resolved">RESOLVED</button></div>` : ''}</div>`).join('');
    return P(`<p class="muted">Each SOS rings ONE random volunteer. If nobody answers in ${esc(D.settings.sos_timeout || 45)}s it jumps to another. Volunteers online: ${D.live.volunteers.map((v) => esc(v.name)).join(', ') || '<b style="color:var(--red)">none!</b>'}</p><a class="btn ghost sm mt" href="/api?action=export&what=emergencies">⬇ CSV</a>${list || '<p class="muted mt">No SOS calls. 🙏</p>'}`, '<span class="ic">🚨</span> EMERGENCY LOG');
  }
  bind.sos = () => {
    $$('[data-sos]').forEach((b) => (b.onclick = async () => { const [id, status] = b.dataset.sos.split('|'); await api('admin_sos', { id, status }); load(); }));
    $$('[data-re]').forEach((b) => (b.onclick = async () => { await api('admin_sos_reassign', { id: b.dataset.re }); FX.toast('Re-dispatched to a random volunteer'); load(); }));
  };

  /* ---------- BOOTHS & WIFI ---------- */
  function booths() {
    const free = D.vouchers.filter((v) => !v.team_id).length, waiting = D.teams.filter((t) => !t.wifi_user).length;
    const vrows = D.vouchers.map((v) => `<tr><td class="mono">${esc(v.username)}</td><td class="mono">${esc(v.password)}</td>
      <td>${v.team_id ? `<b>${esc(v.team_name)}</b> <span class="muted mono">${esc(v.team_code)}</span>` : '<span class="chip ok">FREE</span>'}</td>
      <td>${v.team_id ? `<button class="btn ghost sm" data-rel="${v.id}">Release</button>` : ''} <button class="btn red sm" data-vdel="${v.id}">✖</button></td></tr>`).join('');
    const unmatched = D.teams.filter((t) => !t.booth);
    return P(`<p class="muted">The 40 teams from your list are already loaded. Paste more names here (one per line, optionally <span class="mono">Team name | school</span>) — names already in the list are skipped.</p>
        <textarea id="rt" rows="4" placeholder="New Team Name&#10;Another Team | open"></textarea>
        <div class="row mt"><button class="btn" id="rtAdd">➕ Add teams</button><span class="muted">${D.teams.length} team(s) in the list • ${D.teams.filter((t) => t.phone).length} registered at desk</span></div>`, '<span class="ic">📃</span> TEAM LIST')
      + P(`<p class="muted">Paste your booth allocation — one team per line: <span class="mono">Team name | Booth</span>. Teams get their booth automatically when they register with that name (spaces/caps don't matter). Existing teams are updated now.</p>
        <textarea id="bm" rows="10" placeholder="Quantum Questers | B-07&#10;Neural Ninjas | A-03">${esc(D.settings.booth_text || '')}</textarea>
        <div class="row mt"><button class="btn" id="bmSave">💾 Save &amp; apply booths</button><span class="muted">${D.booth_map.length} booth(s) in list</span></div>
        ${unmatched.length ? `<details class="mt"><summary style="color:var(--amber);cursor:pointer">${unmatched.length} registered team(s) without a booth — name didn't match the list</summary><div class="mt">${unmatched.map((t) => `<span class="chip warn" style="margin:3px">${esc(t.code)} ${esc(t.name)}</span>`).join('')}</div><p class="muted">Fix the name in the list, or type the booth in the Teams tab.</p></details>` : ''}`,
        '<span class="ic">📍</span> BOOTH ALLOCATION')
      + P(`<p class="muted">Mode: <b>${D.settings.wifi_mode === 'voucher' ? 'Per-team login (each team gets its own)' : 'One shared password'}</b> — change in Settings. Create the logins on your router/hotspot first (with the device limit), then paste them here — one per line: <span class="mono">username | password</span> (or just a voucher code). Each team gets the next free one automatically.</p>
        <div class="stats mt">${stat(D.vouchers.length, 'LOGINS LOADED')}${stat(free, 'FREE', 'var(--green)')}${stat(waiting, 'TEAMS WAITING', waiting ? 'var(--amber)' : '')}</div>
        <textarea id="vt" rows="6" placeholder="team01 | x7k2p9&#10;team02 | m4q8r1"></textarea>
        <div class="row mt"><button class="btn" id="vAdd">➕ Add logins</button></div>
        <div class="table-wrap mt"><table><thead><tr><th>USERNAME / CODE</th><th>PASSWORD</th><th>ASSIGNED TO</th><th></th></tr></thead><tbody>${vrows || '<tr><td colspan="4" class="muted">No logins loaded yet</td></tr>'}</tbody></table></div>`,
        '<span class="ic">📶</span> PER-TEAM WIFI LOGINS');
  }
  bind.booths = () => {
    $('#rtAdd').onclick = async () => { const j = await api('admin_roster', { text: $('#rt').value }); FX.chime(); FX.toast(j.added + ' team(s) added'); await load(); render(true); };
    $('#bmSave').onclick = async () => { const text = $('#bm').value; const j = await api('admin_booths', { text }); FX.chime(); FX.toast(`${j.saved} booths saved • ${j.applied} teams updated`); await load(); render(true); };
    $('#vAdd').onclick = async () => { const j = await api('admin_vouchers_add', { text: $('#vt').value }); FX.chime(); FX.toast(j.added + ' logins added'); await load(); render(true); };
    $$('[data-rel]').forEach((b) => (b.onclick = async () => { if (confirm('Take this login back from the team? (They will get the next free one.)')) { await api('admin_voucher_release', { id: b.dataset.rel }); await load(); render(true); } }));
    $$('[data-vdel]').forEach((b) => (b.onclick = async () => { if (confirm('Delete this login?')) { await api('admin_voucher_release', { id: b.dataset.vdel, delete: 1 }); await load(); render(true); } }));
  };

  /* ---------- SETTINGS ---------- */
  function settings() {
    const s = D.settings, f = (k, l, ta, ph) => `<label>${l}</label>${ta ? `<textarea name="${k}" rows="${ta}" placeholder="${ph || ''}">${esc(s[k])}</textarea>` : `<input name="${k}" value="${esc(s[k])}" placeholder="${ph || ''}">`}`;
    return P(`<form id="sf">
      <div class="grid2"><div>${f('event_name', 'Event name')}</div><div>${f('event_tagline', 'Tagline')}</div>
      <div>${f('days', 'Workshop days (YYYY-MM-DD, comma separated)', 0, '2026-12-16,2026-12-17')}</div>
      <div><label>Who registers teams?</label><select name="self_register"><option value="0" ${s.self_register !== '1' ? 'selected' : ''}>Volunteers at the desk (/desk) → team gets its own QR</option><option value="1" ${s.self_register === '1' ? 'selected' : ''}>Teams register themselves on the portal</option></select></div>
      <div><label>Test mode (allow check-in on any day)</label><select name="test_mode"><option value="0" ${s.test_mode !== '1' ? 'selected' : ''}>OFF — only on the actual day</option><option value="1" ${s.test_mode === '1' ? 'selected' : ''}>ON — for testing</option></select></div>
      <div>${f('wifi_ssid', 'WiFi name (SSID)')}</div><div>${f('wifi_pass', 'Shared WiFi password (shared mode only)')}</div>
      <div><label>WiFi mode</label><select name="wifi_mode"><option value="voucher" ${s.wifi_mode === 'voucher' ? 'selected' : ''}>Per-team login (limited)</option><option value="shared" ${s.wifi_mode !== 'voucher' ? 'selected' : ''}>One shared password</option></select></div>
      <div>${f('wifi_devices', 'Devices allowed per team (shown to teams)')}</div>
      <div>${f('wifi_login_url', 'Hotspot login page URL (optional)', 0, 'http://10.5.50.1/login')}</div>
      <div>${f('sos_timeout', 'SOS: seconds before ringing another volunteer')}</div></div>
      ${f('wifi_note', 'WiFi note')}
      ${f('announcement', 'Announcement ticker (top scrolling text)')}
      ${f('chief_sec', "Reporting at Chief Secretary's Office", 4)}
      ${f('meals', 'Meals — one per line:  Day | Time | Meal | Place   (Day must look like "Dec 16")', 8)}
      ${f('accommodation', 'Accommodation info', 4)}
      ${f('helplines', 'Command center numbers — one per line:  Name | Role | Phone', 6)}
      <div class="grid2"><div>${f('volunteer_pin', 'Volunteer console PIN')}</div><div>${f('public_url', 'Public URL for QR (leave empty = auto)', 0, 'http://192.168.1.10/ai-workshop-hub/')}</div></div>
      <button class="btn block mt">💾 Save settings</button></form>`, '<span class="ic">⚙️</span> EVENT SETTINGS');
  }
  bind.settings = () => ($('#sf').onsubmit = async (e) => { e.preventDefault(); const j = await api('admin_settings', Object.fromEntries(new FormData(e.target))); D.settings = j.settings; FX.chime(); FX.toast('Settings saved — teams see it instantly'); });

  /* ---------- QR ---------- */
  function baseUrl() {
    if (D.settings.public_url) return D.settings.public_url.replace(/\/?$/, '/');
    if (/localhost|127\.0\.0\.1/.test(location.hostname) && D.server_addr) return 'http://' + D.server_addr + '/';
    return location.origin + '/';
  }
  function qr() {
    const url = baseUrl(), local = /localhost|127\.0\.0\.1/.test(url), auto = !D.settings.public_url && /localhost|127\.0\.0\.1/.test(location.hostname);
    return `${local ? P(`<p style="color:var(--amber)">⚠️ No WiFi network found on this laptop — connect it to the event WiFi, or set <b>Public URL</b> in Settings.</p>`) : ''}
      ${auto ? P(`<p class="muted">ℹ️ QR uses this laptop's WiFi IP automatically. If the laptop's IP changes (new WiFi), reprint — or set a fixed <b>Public URL</b> in Settings.</p>`) : ''}
      ${P(`<div class="row" style="margin-bottom:14px"><span class="mono" style="flex:1">${esc(url)}</span><button class="btn sm" onclick="window.print()">🖨️ Print poster</button></div>
      <div id="poster"><div class="poster"><h1>${esc(D.settings.event_name)}</h1><p style="letter-spacing:.2em;font-family:var(--head);font-size:12px">${esc(D.settings.event_tagline)}</p>
        <div class="q" id="bigQr"></div>
        <p><b>TEAM PORTAL</b></p><p style="font-size:15px">Registered? Scan <b>your team's own QR</b> from the desk. Lost it? Scan this and log in with your team code.</p><p>✅ Daily check-in &nbsp;•&nbsp; 📶 WiFi &nbsp;•&nbsp; 🏛️ Reporting &nbsp;•&nbsp; 🍱 Meals &nbsp;•&nbsp; 🛏️ Accommodation &nbsp;•&nbsp; 💬 Feedback &nbsp;•&nbsp; 🚨 Help / SOS</p>
        <p style="font-size:14px;color:#555;margin-top:10px">${esc(url)}</p></div></div>`, '<span class="ic">🔳</span> GENERAL PORTAL QR (info poster / lost team QR)')}
      ${P(`<p class="muted">Volunteers register teams here and hand out each team's own QR. Same PIN as the volunteer console.</p><div class="row mt"><div style="background:#fff;padding:10px;border-radius:12px;width:180px;height:180px" id="deskQr"></div><span class="mono">${esc(url)}desk</span></div>`, '<span class="ic">📝</span> REGISTRATION DESK')}
      ${P(`<p class="muted">Volunteers open this on their phone and keep it on (screen on, volume up). PIN: <b class="mono">${esc(D.settings.volunteer_pin)}</b></p><div class="row mt"><div style="background:#fff;padding:10px;border-radius:12px;width:180px;height:180px" id="volQr"></div><span class="mono">${esc(url)}volunteer</span></div>`, '<span class="ic">🛡️</span> VOLUNTEER CONSOLE')}`;
  }
  bind.qr = () => {
    const mk = (el, txt) => { const q = qrcode(0, 'H'); q.addData(txt); q.make(); el.innerHTML = q.createSvgTag({ cellSize: 8, margin: 0, scalable: true }); const s = el.querySelector('svg'); if (s) { s.style.width = '100%'; s.style.height = '100%'; } };
    mk($('#bigQr'), baseUrl()); mk($('#volQr'), baseUrl() + 'volunteer'); mk($('#deskQr'), baseUrl() + 'desk');
  };

  /* ---------- SOS alarm on admin screen ---------- */
  function checkSos() {
    const open = D.emergencies.filter((e) => e.status === 'open' && !hidden.has(e.id));
    if (!open.length) { if (alarmFor) stopAlarm(); return; }
    const e = open[0];
    if (alarmFor !== e.id) {
      alarmFor = e.id;
      $('#alarmInfo').innerHTML = `<b>${esc(e.team_name)}</b> (${esc(e.team_code)})<br>📍 Booth <b>${esc(e.booth)}</b><br>👤 ${esc(e.leader)} • <a href="tel:${esc(e.phone)}">${esc(e.phone)}</a><br><span style="color:var(--amber)">"${esc(e.message)}"</span><br><small>🔔 Ringing volunteer: <b>${esc(e.assigned_to || 'NOBODY ONLINE')}</b></small>`;
      $('#alarm').classList.add('on');
      if (alarmOn && !stopSiren) stopSiren = FX.siren();
    }
  }
  function stopAlarm() { if (stopSiren) { stopSiren(); stopSiren = null; } $('#alarm').classList.remove('on'); alarmFor = null; }
  $('#alarmAck').onclick = async () => { if (alarmFor) await api('admin_sos', { id: alarmFor, status: 'acknowledged' }); stopAlarm(); load(); };
  $('#alarmHide').onclick = () => { hidden.add(alarmFor); stopAlarm(); };

  load(); setInterval(() => !document.hidden && load(), 4000);
})();
