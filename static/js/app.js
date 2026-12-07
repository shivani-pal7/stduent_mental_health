'use strict';
/* StudentMind - frontend logic. All data lives on the server (/api/*); only language and theme are kept in localStorage. */

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOCALES = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };
const COLORS = { attention: '#e5484d', fair: '#f59e0b', good: '#16a34a' };
const CDN_PDF = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { } }
};
let lang = (() => {
  const s = store.get('mc_lang'); if (s && I18N[s]) return s;
  const n = (navigator.language || 'en').slice(0, 2).toLowerCase(); return I18N[n] ? n : 'en';
})();
const t = (k, p) => {
  let s = (I18N[lang] && I18N[lang][k]) ?? I18N.en[k] ?? k;
  if (p) for (const [a, b] of Object.entries(p)) s = s.replaceAll('{' + a + '}', b);
  return s;
};
const ico = n => `<svg class="i"><use href="#i-${n}"/></svg>`;

let user = null;
let REF = { mean: {}, n: 5000, r2: 0.88 };
const cache = { rec: null, history: null, ai: {}, note: {}, nlp: {} };

function toast(msg, type = 'info') {
  const el = $('#toast'); el.textContent = msg; el.className = 'toast show ' + type;
  clearTimeout(toast._t); toast._t = setTimeout(() => el.className = 'toast', 3800);
}
const _scripts = {};
const loadScript = src => _scripts[src] ||= new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = src; s.onload = res;
  s.onerror = () => { delete _scripts[src]; rej(new Error('load')); }; document.head.appendChild(s);
});
const fmtDate = iso => new Date(iso).toLocaleString(LOCALES[lang] || 'en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const fmtDay = iso => new Date(iso).toLocaleDateString(LOCALES[lang] || 'en-IN', { dateStyle: 'medium' });
const reportNo = id => 'SM-' + String(id).padStart(6, '0');
const f1 = n => (Math.round(n * 10) / 10).toString();

/* ---------- API ---------- */
async function api(path, { method = 'GET', json } = {}) {
  const opt = { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' } };
  if (json !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(json); }
  let r;
  try { r = await fetch('/api' + path, opt); } catch { throw { code: 'network' }; }
  let j = {};
  try { j = await r.json(); } catch { }
  if (!r.ok) throw { code: j.error || 'generic', status: r.status, detail: j.detail };
  return j;
}
const errText = e => t('e_' + (e && e.code)) !== 'e_' + (e && e.code) ? t('e_' + e.code) : t('e_generic');

/* ---------- language + theme ---------- */
function applyLang() {
  document.documentElement.lang = lang;
  $$('[data-i18n]').forEach(el => el.textContent = t(el.dataset.i18n));
  $$('[data-i18n-ph]').forEach(el => el.placeholder = t(el.dataset.i18nPh));
  $('#langSel').value = lang;
  $('#year').textContent = new Date().getFullYear();
  $('#stN').textContent = (REF.n || 5000).toLocaleString(LOCALES[lang]);
  $('#stR2').textContent = REF.r2 ? Number(REF.r2).toFixed(2) : '0.88';
  setAuthMode(authMode, true);
  buildForm(true);
  renderCurrent();
}
function setTheme(th) {
  document.documentElement.dataset.theme = th; store.set('mc_theme', th);
  $('#themeBtn').innerHTML = th === 'dark' ? ico('sparkle') : ico('moon');
}

/* ---------- auth ---------- */
let authMode = 'login';          // login | signup | forgot | reset
function setAuthMode(mode, quiet) {
  authMode = mode;
  const su = mode === 'signup', fg = mode === 'forgot', rs = mode === 'reset';
  $('#authTitle').textContent = t(su ? 'signup_title' : fg ? 'forgot_title' : rs ? 'reset_title' : 'login_title');
  $('#authSub').textContent = fg ? t('forgot_sub') : rs ? t('reset_sub') : '';
  $('#nameField').classList.toggle('hidden', !su);
  $('#a_email').readOnly = rs;
  $('#otpField').classList.toggle('hidden', !rs);
  $('#resendRow').classList.toggle('hidden', !rs);
  $('#passField').classList.toggle('hidden', fg);
  $('#passLabel').textContent = t(rs ? 'l_newpass' : 'l_pass');
  $('#a_pass').autocomplete = su || rs ? 'new-password' : 'current-password';
  $('#forgotRow').classList.toggle('hidden', mode !== 'login');
  $('#agreeRow').classList.toggle('hidden', !su);
  $('#authSubmit').textContent = t(su ? 'btn_signup' : fg ? 'send_link' : rs ? 'reset_btn' : 'btn_login');
  $('#authSwitchText').textContent = t(su ? 'sw_have' : fg || rs ? 'sw_back' : 'sw_new');
  $('#authSwitch').textContent = t(su || fg || rs ? 'btn_login' : 'btn_signup');
  if (!quiet) $('#authErr').textContent = '';
}
async function handleAuth(e) {
  e.preventDefault();
  const err = $('#authErr'); err.textContent = '';
  const btn = $('#authSubmit'); btn.disabled = true;
  const email = $('#a_email').value.trim(), pass = $('#a_pass').value;
  try {
    if (authMode === 'forgot') {
      await api('/forgot', { method: 'POST', json: { email } });
      toast(t('link_sent'), 'ok'); setAuthMode('reset'); $('#a_otp').focus(); return;
    } else if (authMode === 'reset') {
      const r = await api('/reset', { method: 'POST', json: { email, otp: $('#a_otp').value.trim(), password: pass } });
      user = r.user; $('#a_otp').value = ''; updateAuthUI(); toast(t('pw_updated'), 'ok'); location.hash = '#/check';
    } else if (authMode === 'signup') {
      if (!$('#a_agree').checked) { err.textContent = t('e_agree'); return; }
      const r = await api('/register', { method: 'POST', json: { name: $('#a_name').value.trim(), email, password: pass } });
      user = r.user; updateAuthUI(); location.hash = '#/check';
    } else {
      const r = await api('/login', { method: 'POST', json: { email, password: pass } });
      user = r.user; updateAuthUI(); location.hash = session_.get('next') || '#/check'; session_.del('next');
    }
    $('#a_pass').value = ''; if (user) setAuthMode('login', true);
  } catch (x) { err.textContent = errText(x); }
  finally { btn.disabled = false; }
}
const session_ = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { } },
  del(k) { try { sessionStorage.removeItem(k); } catch { } }
};
async function logout() { try { await api('/logout', { method: 'POST' }); } catch { } user = null; cache.history = null; cache.rec = null; setAuthMode('login'); updateAuthUI(); location.hash = '#/home'; }
function updateAuthUI() {
  $('#loginBtn').classList.toggle('hidden', !!user);
  $('#userChip').classList.toggle('hidden', !user);
  $('#adminLink').classList.toggle('hidden', !(user && user.role === 'admin'));
  $('#logoutLink').classList.toggle('hidden', !user);
  if (user) { $('#userName').textContent = user.name; $('#userAvatar').textContent = user.name.trim()[0].toUpperCase(); }
}

/* ---------- router ---------- */
const PAGES = ['home', 'login', 'about', 'check', 'result', 'history', 'admin', 'privacy', 'terms', 'contact'];
const NEEDS_LOGIN = ['check', 'result', 'history', 'admin'];
let currentPage = 'home', routeParams = new URLSearchParams();
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  if (h === 'how') { setPage('home'); setTimeout(() => $('#how').scrollIntoView({ behavior: 'smooth' }), 50); return; }
  const [p, q] = h.split('?');
  const page = PAGES.includes(p) ? p : 'home';
  routeParams = new URLSearchParams(q || '');
  if (page === 'login') {
    if (user) { location.hash = '#/check'; return; }
    if (authMode === 'reset' && currentPage !== 'login') setAuthMode('login');
  }
  if (NEEDS_LOGIN.includes(page) && !user) { session_.set('next', '#/' + h); location.hash = '#/login'; return; }
  if (page === 'admin' && user.role !== 'admin') { location.hash = '#/home'; return; }
  setPage(page);
}
function setPage(page) {
  currentPage = page;
  $$('.page').forEach(s => s.classList.toggle('active', s.id === 'page-' + page));
  $$('.links a').forEach(a => a.classList.toggle('active', a.dataset.route === page));
  $('#links').classList.remove('open');
  document.title = 'StudentMind - ' + t('nav_' + (page === 'login' ? 'home' : page === 'check' ? 'check' : page === 'history' ? 'history' : page === 'about' ? 'about' : 'home'));
  window.scrollTo({ top: 0 });
  loadCurrent();
}
function loadCurrent() {
  if (currentPage === 'result') loadResult();
  else if (currentPage === 'history') loadHistory();
  else if (currentPage === 'admin') loadAdmin();
}
function renderCurrent() {
  if (currentPage === 'result' && cache.rec) renderResult(cache.rec);
  else if (currentPage === 'history' && cache.history) renderHistory(cache.history);
}

/* ---------- check form ---------- */
const COUNTRIES = ['India', 'USA', 'Canada', 'Australia', 'UK', 'Germany', 'Mexico', 'Turkey', 'France', 'Other'];
const PLATFORMS = ['Instagram', 'TikTok', 'YouTube', 'WhatsApp', 'Facebook', 'Snapchat', 'Twitter', 'LinkedIn', 'LINE', 'VKontakte', 'KakaoTalk', 'WeChat'];
const LEVELS = [['High School', 'lv_hs'], ['Undergraduate', 'lv_ug'], ['Graduate', 'lv_gr']];
const PURPOSES = [['Education', 'pu_edu'], ['Entertainment', 'pu_ent'], ['Networking', 'pu_net'], ['News', 'pu_news']];
const STRESS = [['Low', 'st_low'], ['Medium', 'st_med'], ['High', 'st_high'], ['Very High', 'st_vhigh']];
const SLIDERS = [  // key, min, max, step, default, unit-key
  ['usage', 0, 14, 0.1, 5, 'u_h'], ['unlocks', 0, 400, 5, 170, 'u_x'],
  ['study', 0, 12, 0.1, 3, 'u_h'], ['sleep', 2, 12, 0.1, 6.6, 'u_h'], ['activity', 0, 6, 0.1, 1.5, 'u_h']];
const SAMPLE = { age: 20, gender: 'Female', level: 'Undergraduate', country: 'India', platform: 'Instagram', purpose: 'Entertainment', usage: 6.5, unlocks: 210, study: 2.5, sleep: 5.8, activity: 0.5, stress: 'High' };

function seg(name, opts, sel) {
  return `<div class="seg" role="radiogroup">` + opts.map(([v, k]) =>
    `<label><input type="radio" name="f_${name}" value="${esc(v)}" ${v === sel ? 'checked' : ''}><span>${esc(t(k))}</span></label>`).join('') + `</div>`;
}
function slider(key, min, max, step, val, unit) {
  return `<div class="field"><label for="f_${key}">${esc(t('f_' + key))} <span class="range-val" id="v_${key}">${f1(val)} ${esc(t(unit))}</span></label>
    <input type="range" id="f_${key}" min="${min}" max="${max}" step="${step}" value="${val}"><div class="hint">${esc(t('h_' + key))}</div></div>`;
}
function buildForm(keep) {
  const cur = keep && $('#f_age') ? readForm(true) : null;
  const v = cur || { age: 20, gender: 'Female', level: 'Undergraduate', country: 'India', platform: 'Instagram', purpose: 'Entertainment', stress: 'Medium' };
  const sv = k => cur ? cur[k] : SLIDERS.find(s => s[0] === k)[4];
  const opt = (arr, sel, lab) => arr.map(x => `<option value="${esc(x)}" ${x === sel ? 'selected' : ''}>${esc(lab ? lab(x) : x)}</option>`).join('');
  $('#formBody').innerHTML = `
  <div class="form-sec"><h3>${ico('users')}${esc(t('s_you'))}</h3><div class="form-grid">
    <div class="field"><label for="f_age">${esc(t('f_age'))}</label><input type="number" id="f_age" min="15" max="40" step="1" value="${v.age}" inputmode="numeric"><div class="hint">${esc(t('h_age'))}</div></div>
    <div class="field"><label>${esc(t('f_gender'))}</label>${seg('gender', [['Female', 'g_f'], ['Male', 'g_m']], v.gender)}</div>
    <div class="field"><label>${esc(t('f_level'))}</label>${seg('level', LEVELS, v.level)}</div>
    <div class="field"><label for="f_country">${esc(t('f_country'))}</label><select class="f" id="f_country">${opt(COUNTRIES, v.country, c => c === 'Other' ? t('c_other') : c)}</select></div>
  </div></div>
  <div class="form-sec"><h3>${ico('phone')}${esc(t('s_phone'))}</h3><div class="form-grid">
    <div class="field"><label for="f_platform">${esc(t('f_platform'))}</label><select class="f" id="f_platform">${opt(PLATFORMS, v.platform)}</select></div>
    <div class="field"><label for="f_purpose">${esc(t('f_purpose'))}</label><select class="f" id="f_purpose">${opt(PURPOSES.map(p => p[0]), v.purpose, x => t(PURPOSES.find(p => p[0] === x)[1]))}</select></div>
    <div></div>
    ${slider('usage', ...SLIDERS[0].slice(1, 4), sv('usage'), SLIDERS[0][5])}
    ${slider('unlocks', ...SLIDERS[1].slice(1, 4), sv('unlocks'), SLIDERS[1][5])}
  </div></div>
  <div class="form-sec"><h3>${ico('heart')}${esc(t('s_life'))}</h3><div class="form-grid">
    ${slider('study', ...SLIDERS[2].slice(1, 4), sv('study'), SLIDERS[2][5])}
    ${slider('sleep', ...SLIDERS[3].slice(1, 4), sv('sleep'), SLIDERS[3][5])}
    ${slider('activity', ...SLIDERS[4].slice(1, 4), sv('activity'), SLIDERS[4][5])}
    <div class="field" style="grid-column:1/-1"><label>${esc(t('f_stress'))}</label>${seg('stress', STRESS, v.stress)}</div>
  </div></div>`;
  SLIDERS.forEach(([k, , , , , u]) => $('#f_' + k).addEventListener('input', e => { $('#v_' + k).textContent = f1(+e.target.value) + ' ' + t(u); }));
}
const radio = n => { const el = $(`input[name="f_${n}"]:checked`); return el ? el.value : ''; };
function readForm(loose) {
  const d = { age: +$('#f_age').value, gender: radio('gender'), level: radio('level'), country: $('#f_country').value,
    platform: $('#f_platform').value, purpose: $('#f_purpose').value, stress: radio('stress') };
  SLIDERS.forEach(([k]) => d[k] = +$('#f_' + k).value);
  return d;
}
function fillForm(d) {
  $('#f_age').value = d.age; $('#f_country').value = d.country; $('#f_platform').value = d.platform; $('#f_purpose').value = d.purpose;
  ['gender', 'level', 'stress'].forEach(n => { const el = $(`input[name="f_${n}"][value="${d[n]}"]`); if (el) el.checked = true; });
  SLIDERS.forEach(([k, , , , , u]) => { $('#f_' + k).value = d[k]; $('#v_' + k).textContent = f1(d[k]) + ' ' + t(u); });
}
async function handleAnalyze(e) {
  e.preventDefault();
  const d = readForm(), err = $('#checkErr'); err.textContent = '';
  if (!(d.age >= 15 && d.age <= 40)) { err.textContent = t('e_age'); return; }
  const btn = $('#btnAnalyze'); btn.disabled = true; btn.textContent = t('analyzing');
  try {
    const r = await api('/predict', { method: 'POST', json: d });
    cache.rec = r.record; cache.history = null;
    const note = $('#f_note').value.trim();
    if (note.length >= 5) cache.note[r.record.id] = note;
    $('#f_note').value = '';
    location.hash = '#/result?id=' + r.record.id;
  } catch (x) {
    if (x.code === 'login_required') { user = null; updateAuthUI(); location.hash = '#/login'; }
    else err.textContent = errText(x);
  } finally { btn.disabled = false; btn.textContent = t('btn_analyze'); }
}

/* ---------- suggestions ---------- */
function buildTips(d, level) {
  const out = [];
  const add = (kind, icon, key, p) => out.push({ kind, icon, text: t(key, p) });
  if (d.usage >= 6) add('bad', 'phone', 'tip_usage_high', { h: f1(d.usage) });
  else if (d.usage > 4) add('warn', 'phone', 'tip_usage_mid', { h: f1(d.usage) });
  else add('ok', 'check', 'tip_ok_usage');
  if (d.unlocks >= 200) add('warn', 'phone', 'tip_unlocks', { n: Math.round(d.unlocks) });
  if (d.sleep < 6.5) add('bad', 'moon2', 'tip_sleep', { h: f1(d.sleep) });
  else if (d.sleep < 7) add('warn', 'moon2', 'tip_sleep2', { h: f1(d.sleep) });
  else add('ok', 'check', 'tip_ok_sleep');
  if (d.activity < 1) add('warn', 'run', 'tip_activity', { h: f1(d.activity) });
  else add('ok', 'check', 'tip_ok_activity');
  if (d.study > 6) add('warn', 'book', 'tip_study_high', { h: f1(d.study) });
  if (d.purpose === 'Entertainment' && d.usage >= 5) add('warn', 'sparkle', 'tip_purpose');
  if (d.stress === 'High' || d.stress === 'Very High') add('bad', 'heart', 'tip_stress');
  if (level === 'attention') add('bad', 'chat', 'tip_talk');
  return out;
}
const WI_KEYS = { usage: 'wi_usage', unlocks: 'wi_unlocks', sleep: 'wi_sleep', activity: 'wi_activity', stress: 'wi_stress' };

/* ---------- result ---------- */
async function loadResult() {
  const id = +routeParams.get('id');
  if (!id) { location.hash = '#/history'; return; }
  if (cache.rec && cache.rec.id === id) { renderResult(cache.rec); return; }
  $('#resultRoot').innerHTML = '<div class="card"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>';
  try { cache.rec = (await api('/history/' + id)).record; renderResult(cache.rec); }
  catch (x) { $('#resultRoot').innerHTML = `<div class="card"><p>${esc(errText(x))}</p></div>`; }
}
function ringSVG(score, color) {
  const R = 90, C = 2 * Math.PI * R, off = C * (1 - Math.max(0, Math.min(10, score)) / 10);
  return `<div class="ring"><svg width="220" height="220" viewBox="0 0 220 220"><circle class="trk" cx="110" cy="110" r="${R}" fill="none" stroke-width="18"/>
    <circle class="val" id="ringVal" cx="110" cy="110" r="${R}" fill="none" stroke="${color}" stroke-width="18" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-off="${off}"/></svg>
    <div class="mid"><div><b style="color:${color}">${score.toFixed(1)}</b><br><span>${esc(t('out_of'))}</span></div></div></div>`;
}
function compareRows(d) {
  const m = REF.mean || {};
  const rows = [['usage', 'usage', 'Avg_Daily_Usage_Hours', 'u_h', 14], ['unlocks', 'unlocks', 'Daily_Unlocks', 'u_x', 400],
    ['sleep', 'sleep', 'Sleep_Hours_Per_Night', 'u_h', 12], ['activity', 'activity', 'Physical_Activity_Hours', 'u_h', 6], ['study', 'study', 'Study_Hours', 'u_h', 12]];
  return rows.filter(r => m[r[2]] != null).map(([k, , mk, u, max]) => {
    const you = d[k], avg = m[mk];
    return `<div class="bar-row"><span class="lab">${esc(t('f_' + k))}</span><div class="bar"><i style="width:${Math.min(100, you / max * 100)}%"></i><u style="left:${Math.min(100, avg / max * 100)}%"></u></div>
      <span class="num">${f1(you)} / ${f1(avg)}</span></div>`;
  }).join('');
}
function renderResult(rec) {
  const d = rec.data, c = COLORS[rec.level] || COLORS.fair;
  const wi = rec.whatif || { items: [], combined: null };
  const tips = buildTips(d, rec.level);
  const pct = rec.percentile;
  const outside = d.age < 18 || d.age > 24;
  $('#resultRoot').innerHTML = `
  <div class="card"><div class="res-top">${ringSVG(rec.score, c)}
    <div><span class="badge b-${rec.level}">${esc(t('lv_' + rec.level))}</span>
      <h2 style="margin-top:10px">${esc(t('res_title'))}</h2>
      <p>${esc(t('msg_' + rec.level))}</p>
      ${pct != null ? `<p><b>${esc(t('res_pct', { n: pct }))}</b></p>` : ''}
      <p class="meta">${esc(fmtDate(rec.date))} · ${esc(reportNo(rec.id))}${rec.engine === 'backup' ? ' · ' + esc(t('res_backup')) : ''}</p>
      <div class="actions no-print"><button class="btn btn-sm" id="btnPdf" type="button">${ico('down')} ${esc(t('btn_pdf'))}</button>
        <button class="btn btn-sm btn-ghost" id="btnPrint" type="button">${esc(t('btn_print'))}</button>
        <a class="btn btn-sm btn-ghost" href="#/check">${esc(t('btn_again'))}</a></div></div></div></div>
  ${outside ? `<div class="notice">${esc(t('res_age_note'))}</div>` : ''}
  <div class="card"><h3>${esc(t('cmp_title'))}</h3><div class="legend"><span>${esc(t('cmp_you'))}</span><span>│ ${esc(t('cmp_avg'))}</span></div>${compareRows(d)}</div>
  <div class="card"><h3>${ico('chart')} ${esc(t('wi_title'))}</h3><p class="muted">${esc(t('wi_sub'))}</p>
    ${wi.items.length ? wi.items.map(w => `<div class="wi"><div><b>${esc(t('fac_' + w.key))}</b><small>${esc(t(WI_KEYS[w.key]))}</small></div><span class="gain">+${w.gain.toFixed(1)}</span></div>`).join('')
      : `<p>${esc(t('wi_none'))}</p>`}
    ${wi.combined ? `<div class="combo">${ico('sparkle')}<span>${esc(t('wi_combo', { a: rec.score.toFixed(1), b: wi.combined.score.toFixed(1) }))}</span></div>` : ''}
    <p class="hint">${esc(t('wi_note'))}</p></div>
  <div class="card"><h3>${ico('check')} ${esc(t('tips_title'))}</h3><ul class="tips">${tips.map(x => `<li class="${x.kind}">${ico(x.icon)}<span>${esc(x.text)}</span></li>`).join('')}</ul></div>
  <div class="card ai-card hidden" id="nlpCard"><span class="ai-tag">${ico('chat')} NLP</span><h3 style="margin-top:10px">${esc(t('nlp_title'))}</h3><div id="nlpBody"></div></div>
  <div class="card ai-card" id="aiCard"><span class="ai-tag">${ico('sparkle')} Gemini AI</span><h3 style="margin-top:10px">${esc(t('ai_title'))}</h3><div id="aiBody"><div class="skel"></div><div class="skel" style="width:80%"></div><div class="skel" style="width:90%"></div></div></div>
  <div class="notice">${esc(t('home_disc'))} ${esc(t('foot_help'))}</div>`;
  requestAnimationFrame(() => requestAnimationFrame(() => { const r = $('#ringVal'); if (r) r.style.strokeDashoffset = r.dataset.off; }));
  $('#btnPdf').onclick = e => downloadPdf(rec, e.currentTarget);
  $('#btnPrint').onclick = () => window.print();
  loadNlp(rec);
  loadAI(rec);
}
const SENT_BADGE = { negative: 'attention', neutral: 'fair', positive: 'good' };
function showNlp(n, canRetry, rec) {
  const body = $('#nlpBody'); if (!body) return;
  if (n.error) { body.innerHTML = `<p class="muted">${esc(n.msg)}</p>` + (canRetry ? `<button class="btn btn-sm btn-ghost" id="nlpRetry" type="button">${esc(t('ai_retry'))}</button>` : ''); }
  else {
    const pct = Math.round((Math.max(-1, Math.min(1, n.sentiment)) + 1) / 2 * 100), g = n.llm;
    body.innerHTML = `
      ${n.risk ? `<div class="risk">${ico('heart')}<div><b>${esc(t('nlp_risk_t'))}</b><br>${esc(t('nlp_risk'))}</div></div>` : ''}
      <div class="sent"><span class="badge b-${SENT_BADGE[n.label] || 'fair'}">${esc(t('sent_' + n.label))}</span><div class="sbar"><i style="left:${pct}%"></i></div></div>
      <div class="sbar-lab"><span>${esc(t('nlp_low'))}</span><span>${esc(t('nlp_high'))}</span></div>
      <b>${esc(t('nlp_themes'))}</b>
      <div class="chips">${n.themes && n.themes.length ? n.themes.map(x => `<span class="chip">${esc(t('th_' + x))}</span>`).join('') : `<span class="muted">${esc(t('nlp_none'))}</span>`}</div>
      <div class="reflect"><span class="ai-tag">${ico('sparkle')} Gemini AI</span>
      ${g ? `<p>${esc(g.reflection)}</p>${g.emotions && g.emotions.length ? `<b>${esc(t('nlp_emotions'))}</b><div class="chips">${g.emotions.map(x => `<span class="chip">${esc(x)}</span>`).join('')}</div>` : ''}
        ${g.next_step ? `<div class="goal">🌱 <b>${esc(t('nlp_next'))}:</b> ${esc(g.next_step)}</div>` : ''}`
        : `<p class="muted">${esc(t('nlp_ai_unavail'))}</p>${canRetry ? `<button class="btn btn-sm btn-ghost" id="nlpRetry" type="button">${esc(t('ai_retry'))}</button>` : ''}`}
      </div><p class="hint">${esc(t('nlp_priv'))}</p>`;
  }
  const rb = $('#nlpRetry'); if (rb) rb.onclick = () => { delete cache.nlp[rec.id + lang]; loadNlp(rec); };
}
async function loadNlp(rec) {
  const card = $('#nlpCard'); if (!card) return;
  const saved = rec.data && rec.data.nlp, text = cache.note[rec.id], key = rec.id + lang;
  if (!text && !saved) { card.classList.add('hidden'); return; }
  card.classList.remove('hidden');
  if (cache.nlp[key]) { showNlp(cache.nlp[key], !!text, rec); return; }
  if (!text) { showNlp(saved, false, rec); return; }
  $('#nlpBody').innerHTML = `<p class="muted">${esc(t('nlp_reading'))}</p><div class="skel"></div><div class="skel" style="width:70%"></div>`;
  try {
    const r = (await api('/nlp', { method: 'POST', json: { id: rec.id, text, lang } })).nlp;
    cache.nlp[key] = r; rec.data.nlp = { sentiment: r.sentiment, label: r.label, themes: r.themes, risk: r.risk, llm: r.llm };
    showNlp(r, true, rec);
  } catch (x) { showNlp({ error: true, msg: errText(x) }, true, rec); }
}
async function loadAI(rec) {
  const key = rec.id + lang, body = $('#aiBody');
  const show = r => {
    if (!$('#aiBody')) return;
    $('#aiBody').innerHTML = r.error ? `<p class="muted">${esc(t('ai_unavailable'))}</p><button class="btn btn-sm btn-ghost" id="aiRetry" type="button">${esc(t('ai_retry'))}</button>`
      : `<p>${esc(r.summary || '')}</p><ul class="tips">${r.tips.map(x => `<li>${ico('sparkle')}<span>${esc(x)}</span></li>`).join('')}</ul>${r.week_goal ? `<div class="goal">🎯 <b>${esc(t('ai_goal'))}:</b> ${esc(r.week_goal)}</div>` : ''}`;
    const rb = $('#aiRetry'); if (rb) rb.onclick = () => { delete cache.ai[key]; $('#aiBody').innerHTML = '<div class="skel"></div><div class="skel"></div>'; loadAI(rec); };
  };
  if (cache.ai[key]) { show(cache.ai[key]); return; }
  try { cache.ai[key] = await api('/suggest', { method: 'POST', json: { id: rec.id, lang } }); show(cache.ai[key]); }
  catch (x) { if (body) show({ error: true }); }
}
function reportHTML(rec) {
  const d = rec.data, c = COLORS[rec.level];
  const ai = cache.ai[rec.id + lang];
  const rows = [['f_age', d.age], ['f_gender', t(d.gender === 'Male' ? 'g_m' : 'g_f')], ['f_level', t(LEVELS.find(l => l[0] === d.level)[1])], ['f_country', d.country === 'Other' ? t('c_other') : d.country],
    ['f_platform', d.platform], ['f_purpose', t(PURPOSES.find(p => p[0] === d.purpose)[1])], ['f_usage', f1(d.usage) + ' ' + t('u_h')], ['f_unlocks', d.unlocks + ' ' + t('u_x')],
    ['f_study', f1(d.study) + ' ' + t('u_h')], ['f_sleep', f1(d.sleep) + ' ' + t('u_h')], ['f_activity', f1(d.activity) + ' ' + t('u_h')], ['f_stress', t(STRESS.find(s => s[0] === d.stress)[1])]];
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#1e1b3a;padding:24px;background:#fff">
    <div style="background:linear-gradient(135deg,#5b4bdb,#8b5cf6);color:#fff;padding:18px 22px;border-radius:14px"><div style="font-size:22px;font-weight:800">StudentMind</div><div style="font-size:13px;opacity:.9">${esc(t('rep_title'))} · ${esc(reportNo(rec.id))} · ${esc(fmtDay(rec.date))}</div></div>
    <div style="text-align:center;margin:22px 0"><div style="font-size:54px;font-weight:900;color:${c}">${rec.score.toFixed(1)}<span style="font-size:20px;color:#6a6791"> / 10</span></div><div style="display:inline-block;background:${c};color:#fff;border-radius:99px;padding:5px 16px;font-weight:800">${esc(t('lv_' + rec.level))}</div><p style="max-width:560px;margin:12px auto">${esc(t('msg_' + rec.level))}</p></div>
    <table style="width:100%;border-collapse:collapse;font-size:13px">${rows.map(r => `<tr><td style="padding:6px 8px;border-bottom:1px solid #e4dffa;color:#6a6791">${esc(t(r[0]))}</td><td style="padding:6px 8px;border-bottom:1px solid #e4dffa;font-weight:700">${esc(r[1])}</td></tr>`).join('')}</table>
    <h3 style="margin:18px 0 6px">${esc(t('tips_title'))}</h3><ul style="font-size:13px;padding-left:18px">${buildTips(d, rec.level).map(x => `<li style="margin:4px 0">${esc(x.text)}</li>`).join('')}</ul>
    ${ai && !ai.error ? `<h3 style="margin:18px 0 6px">${esc(t('ai_title'))}</h3><p style="font-size:13px">${esc(ai.summary || '')}</p><ul style="font-size:13px;padding-left:18px">${ai.tips.map(x => `<li style="margin:4px 0">${esc(x)}</li>`).join('')}</ul>` : ''}
    <p style="font-size:11px;color:#6a6791;margin-top:20px;border-top:1px solid #e4dffa;padding-top:10px">${esc(t('home_disc'))} ${esc(t('foot_help'))}</p></div>`;
}
async function downloadPdf(rec, btn) {
  btn.disabled = true;
  try {
    await loadScript(CDN_PDF);
    const root = $('#reportRoot'); root.innerHTML = reportHTML(rec);
    await html2pdf().set({ margin: 8, filename: reportNo(rec.id) + '.pdf', image: { type: 'jpeg', quality: .95 }, html2canvas: { scale: 2 }, jsPDF: { unit: 'mm', format: 'a4' } }).from(root.firstElementChild).save();
    root.innerHTML = '';
  } catch { toast(t('e_pdf'), 'error'); }
  finally { btn.disabled = false; }
}

/* ---------- history ---------- */
async function loadHistory() {
  try { cache.history = (await api('/history')).records; renderHistory(cache.history); }
  catch (x) { toast(errText(x), 'error'); }
}
function trendSVG(list) {
  const pts = [...list].reverse(), W = 600, H = 150, p = 22;
  if (pts.length < 2) return `<p class="muted">${esc(t('hist_trend_need'))}</p>`;
  const x = i => p + i * (W - 2 * p) / (pts.length - 1), y = s => H - p - (s / 10) * (H - 2 * p);
  const line = pts.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r.score).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(t('hist_trend'))}">
    ${[0, 5, 10].map(g => `<line x1="${p}" x2="${W - p}" y1="${y(g)}" y2="${y(g)}" stroke="currentColor" opacity=".12"/><text x="2" y="${y(g) + 4}" font-size="11" fill="currentColor" opacity=".6">${g}</text>`).join('')}
    <path d="${line}" fill="none" stroke="#8b5cf6" stroke-width="3" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    ${pts.map((r, i) => `<circle cx="${x(i)}" cy="${y(r.score)}" r="5" fill="${COLORS[r.level]}"/>`).join('')}</svg>`;
}
function renderHistory(list) {
  $('#histEmpty').classList.toggle('hidden', list.length > 0);
  $('#histEmpty').textContent = t('hist_empty');
  $('#histChartCard').classList.toggle('hidden', list.length === 0);
  $('#histChart').innerHTML = trendSVG(list);
  $('#histBody').innerHTML = list.map(r => `<tr><td>${esc(fmtDate(r.date))}</td><td><b>${r.score.toFixed(1)}</b></td><td><span class="badge b-${r.level}" style="font-size:.78rem;padding:3px 10px">${esc(t('lv_' + r.level))}</span></td>
    <td style="white-space:nowrap"><a class="btn btn-sm btn-ghost" href="#/result?id=${r.id}">${esc(t('view'))}</a> <button class="btn btn-sm btn-ghost" data-del="${r.id}" type="button">${esc(t('del'))}</button></td></tr>`).join('');
  $('#pwBox').classList.toggle('hidden', !user);
}
async function onHistoryClick(e) {
  const b = e.target.closest('[data-del]'); if (!b) return;
  if (!confirm(t('confirm_del'))) return;
  try { await api('/history/' + b.dataset.del, { method: 'DELETE' }); cache.rec = null; loadHistory(); } catch (x) { toast(errText(x), 'error'); }
}
async function changePassword(e) {
  e.preventDefault(); const err = $('#pwErr'); err.textContent = '';
  try { await api('/change-password', { method: 'POST', json: { current: $('#pw_cur').value, password: $('#pw_new').value } }); toast(t('pw_updated'), 'ok'); $('#pwForm').reset(); }
  catch (x) { err.textContent = errText(x); }
}
async function deleteAccount() {
  if (!confirm(t('confirm_acc'))) return;
  try { await api('/account', { method: 'DELETE' }); user = null; updateAuthUI(); location.hash = '#/home'; toast(t('acc_deleted'), 'ok'); } catch (x) { toast(errText(x), 'error'); }
}

/* ---------- admin ---------- */
async function loadAdmin() {
  try { renderAdmin(await api('/admin/summary')); } catch (x) { toast(errText(x), 'error'); }
}
function renderAdmin(s) {
  $('#kUsers').textContent = s.users; $('#kChecks').textContent = s.checks; $('#kAtt').textContent = s.attention; $('#kAvg').textContent = s.checks ? s.avg.toFixed(1) : '-';
  const tot = Math.max(1, s.checks);
  $('#adminDist').innerHTML = ['attention', 'fair', 'good'].map(l => `<div class="bar-row" style="grid-template-columns:110px 1fr 40px"><span class="lab">${esc(t('lv_' + l))}</span><div class="bar"><i style="width:${s.dist[l] / tot * 100}%;background:${COLORS[l]}"></i></div><span class="num">${s.dist[l]}</span></div>`).join('');
  const mx = Math.max(1, ...s.week.map(w => w.count));
  $('#adminWeek').innerHTML = `<div class="minibars">${s.week.map(w => `<div style="height:${Math.max(3, w.count / mx * 100)}%"><span>${w.count}</span></div>`).join('')}</div><div class="minilab">${s.week.map(w => `<span>${esc(w.date.slice(5))}</span>`).join('')}</div>`;
  $('#adminUsers').innerHTML = s.user_list.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(fmtDay(u.joined))}</td><td>${u.checks}</td></tr>`).join('') || `<tr><td colspan="4" class="muted">-</td></tr>`;
  $('#adminChecks').innerHTML = s.recent.map(r => `<tr><td>${esc(fmtDate(r.date))}</td><td>${esc(r.name)}</td><td><b>${r.score.toFixed(1)}</b></td><td>${esc(t('lv_' + r.level))}</td></tr>`).join('') || `<tr><td colspan="4" class="muted">-</td></tr>`;
}

/* ---------- chat ---------- */
function addMsg(text, who) {
  const b = $('#chatBody'), m = document.createElement('div'); m.className = 'msg ' + who; m.textContent = text; b.appendChild(m); b.scrollTop = b.scrollHeight; return m;
}
async function sendChat(e) {
  e.preventDefault(); const inp = $('#chatInput'), msg = inp.value.trim(); if (!msg) return;
  inp.value = ''; addMsg(msg, 'me'); const w = addMsg('…', 'bot');
  try { w.textContent = (await api('/chat', { method: 'POST', json: { message: msg } })).reply; }
  catch (x) { w.textContent = x.code === 'too_many' ? t('e_too_many') : t('chat_err'); }
}
function toggleChat(open) {
  const box = $('#chatBox'); box.classList.toggle('open', open);
  if (open && !$('#chatBody').children.length) addMsg(t('chat_hello'), 'bot');
  if (open) setTimeout(() => $('#chatInput').focus(), 50);
}

/* ---------- init ---------- */
function bind() {
  window.addEventListener('hashchange', route);
  $('#langSel').addEventListener('change', e => { lang = e.target.value; store.set('mc_lang', lang); applyLang(); });
  $('#themeBtn').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  $('#burger').addEventListener('click', () => $('#links').classList.toggle('open'));
  $('#logoutBtn').addEventListener('click', logout);
  $('#logoutLink').addEventListener('click', e => { e.preventDefault(); logout(); });
  $('#authForm').addEventListener('submit', handleAuth);
  $('#authSwitch').addEventListener('click', e => { e.preventDefault(); setAuthMode(authMode === 'login' ? 'signup' : 'login'); });
  $('#forgotLink').addEventListener('click', e => { e.preventDefault(); setAuthMode('forgot'); });
  $('#checkForm').addEventListener('submit', handleAnalyze);
  $('#btnSample').addEventListener('click', () => fillForm(SAMPLE));
  $('#btnReset').addEventListener('click', () => { buildForm(false); $('#f_note').value = ''; $('#checkErr').textContent = ''; });
  $('#resendLink').addEventListener('click', async e => {
    e.preventDefault(); $('#authErr').textContent = '';
    try { await api('/forgot', { method: 'POST', json: { email: $('#a_email').value.trim() } }); toast(t('link_sent'), 'ok'); }
    catch (x) { $('#authErr').textContent = errText(x); }
  });
  $('#histBody').addEventListener('click', onHistoryClick);
  $('#pwForm').addEventListener('submit', changePassword);
  $('#btnDelAccount').addEventListener('click', deleteAccount);
  $('#btnExport').addEventListener('click', () => { location.href = '/api/admin/export.csv'; });
  $('#chatFab').addEventListener('click', () => toggleChat(!$('#chatBox').classList.contains('open')));
  $('#chatClose').addEventListener('click', () => toggleChat(false));
  $('#chatForm').addEventListener('submit', sendChat);
  $('#howLink').addEventListener('click', e => { e.preventDefault(); if (currentPage !== 'home') location.hash = '#/how'; else $('#how').scrollIntoView({ behavior: 'smooth' }); });
  document.addEventListener('click', e => { if (!e.target.closest('.nav')) $('#links').classList.remove('open'); });
}
async function loadConfig() {
  try {
    const c = await api('/config'); REF = Object.assign(REF, c.ref || {});
    const m = $('#contactMail'); if (c.contact) m.href = 'mailto:' + c.contact; else m.classList.add('hidden');
  } catch { $('#contactMail').classList.add('hidden'); }
}
(async function init() {
  bind();
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  buildForm(false);
  try { user = (await api('/me')).user; } catch { }
  await loadConfig();
  updateAuthUI(); applyLang(); route();
})();
