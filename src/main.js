import { createClient } from '@supabase/supabase-js';
import { Chess } from 'chess.js';
import { Chessground } from 'chessground';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';
import './style.css';

const sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
const $ = (s) => document.querySelector(s);
const app = $('#app');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const colorName = (c) => (c === 'w' ? 'white' : 'black');
const dests = (ch) => {
  const m = new Map();
  for (const v of ch.moves({ verbose: true })) {
    if (!m.has(v.from)) m.set(v.from, []);
    m.get(v.from).push(v.to);
  }
  return m;
};

// Turns a SAN list into labelled moves ("1.", "1…") starting from any FEN.
function numbered(fen, moves) {
  const parts = fen.split(' ');
  let turn = parts[1] || 'w', num = Number(parts[5]) || 1;
  return moves.map((san, i) => {
    const white = turn === 'w';
    const prefix = white ? `${num}.` : (i === 0 ? `${num}…` : '');
    if (!white) num++;
    turn = white ? 'b' : 'w';
    return { san, prefix, idx: i + 1 };
  });
}

function renderRoute() {
  const route = location.hash.replace(/^#/, '').replace(/\/$/, '') || '/';
  if (route === '/student-login') studentLogin();
  else if (route === '/student-register' || route.startsWith('/student-register/')) studentRegister(route.split('/')[2] || '');
  else if (route === '/teacher-login') teacherLogin();
  else if (route === '/profile') profile();
  else if (route === '/student') student();
  else if (route === '/teacher') teacher();
  else landing();
}
window.addEventListener('hashchange', renderRoute);
renderRoute();

async function currentRole() {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data, error } = await sb.from('user_roles').select('role').eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  return data?.role || null;
}

function landing() {
  app.innerHTML = `<main class="auth-card"><h1>Chess Classroom</h1><p>Choose your login portal.</p>
    <a class="portal-link" href="#/student-login">Student login</a>
    <a class="portal-link" href="#/student-register">Create a student account</a>
    <a class="portal-link teacher-link" href="#/teacher-login">Teacher login</a></main>`;
}

/* ---------------- Engine (Stockfish in a web worker) ---------------- */
// Eight levels, Level 1 (easiest) to Level 8 (strongest). Low levels combine
// Stockfish's Skill Level with a shallow search depth and short thinking time.
const ENGINE_LEVELS = [
  { level: 1, name: 'Beginner',    skill: 0,  depth: 1,    time: 50 },
  { level: 2, name: 'Novice',      skill: 2,  depth: 2,    time: 100 },
  { level: 3, name: 'Casual',      skill: 5,  depth: 3,    time: 150 },
  { level: 4, name: 'Club',        skill: 8,  depth: 5,    time: 250 },
  { level: 5, name: 'Strong club', skill: 11, depth: 8,    time: 400 },
  { level: 6, name: 'Advanced',    skill: 14, depth: 12,   time: 600 },
  { level: 7, name: 'Expert',      skill: 17, depth: 16,   time: 800 },
  { level: 8, name: 'Maximum',     skill: 20, depth: null, time: 1500 }
];
let sf;
function bestMove(fen, level) {
  const L = ENGINE_LEVELS[Math.min(8, Math.max(1, Number(level) || 4)) - 1];
  if (!sf) { sf = new Worker(import.meta.env.BASE_URL + 'stockfish.js'); sf.postMessage('uci'); }
  return new Promise((resolve) => {
    const on = (e) => {
      const m = /^bestmove (\S+)/.exec(String(e.data));
      if (m) { sf.removeEventListener('message', on); resolve(m[1]); }
    };
    sf.addEventListener('message', on);
    sf.postMessage(`setoption name Skill Level value ${L.skill}`);
    sf.postMessage(`position fen ${fen}`);
    sf.postMessage(`go ${L.depth ? `depth ${L.depth} ` : ''}movetime ${L.time}`);
  });
}

// Recovery links are processed by Supabase Auth before the password form is shown.
let recoveryMode = false;
sb.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') {
    recoveryMode = true;
    setTimeout(() => passwordRecovery(), 0);
  }
});
function passwordRecovery() {
  app.innerHTML = `<main class="auth-card"><h1>Set new password</h1><form id="reset-form"><label>New password <input id="new-password" type="password" minlength="8" required autocomplete="new-password"></label><label>Confirm password <input id="confirm-password" type="password" minlength="8" required autocomplete="new-password"></label><button>Save password</button><p id="reset-message" role="status"></p></form></main>`;
  $('#reset-form').onsubmit = async (e) => {
    e.preventDefault(); const password = $('#new-password').value;
    if (password !== $('#confirm-password').value) { $('#reset-message').textContent = 'Passwords do not match.'; return; }
    const { error } = await sb.auth.updateUser({ password });
    if (error) { $('#reset-message').textContent = error.message; return; }
    recoveryMode = false; await sb.auth.signOut(); location.hash = '/'; landing();
  };
}
async function profile() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.hash = '/'; return; }
  const { data: account, error } = await sb.from('user_roles').select('username,role,approved').eq('user_id', session.user.id).maybeSingle();
  if (error || !account) { app.textContent = 'Could not load profile.'; return; }
  const back = account.role === 'teacher' ? '/teacher' : '/student';
  app.innerHTML = `<main class="profile-page"><button id="profile-back">← Back</button><h1>My profile</h1>
    <section><h2>Account details</h2><p>Username: <strong>${esc(account.username)}</strong></p><p>Email: ${esc(session.user.email || '')}</p><p>Role: ${esc(account.role)}</p>
    <button id="password-email">Change password via email</button><p id="profile-message" role="status"></p></section>
    ${account.role === 'student' ? '<section><h2>My progress</h2><div id="profile-progress">Loading…</div></section>' : ''}</main>`;
  $('#profile-back').onclick = () => { location.hash = back; };
  $('#password-email').onclick = async () => {
    const b = $('#password-email'); b.disabled = true;
    const { error } = await sb.auth.resetPasswordForEmail(session.user.email, { redirectTo: location.origin + location.pathname });
    $('#profile-message').textContent = error ? error.message : 'Check your email for a password reset link.';
    b.disabled = false;
  };
  if (account.role !== 'student') return;
  const [ex, sub, done] = await Promise.all([
    sb.from('exercises').select('id,title,section,subsection_id').order('created_at'),
    sb.from('subsections').select('id,name,section').order('created_at'),
    sb.from('exercise_completions').select('exercise_id').eq('user_id', session.user.id)
  ]);
  const box = $('#profile-progress');
  if (!box) return;
  if (ex.error || sub.error || done.error) { box.textContent = 'Could not load progress. Check the v38 migration.'; return; }
  const completed = new Set(done.data.map(x => x.exercise_id));
  const progress = (items) => {
    const n = items.filter(x => completed.has(x.id)).length;
    return `<div class="progress-line"><progress value="${n}" max="${items.length || 1}"></progress><span>${n} / ${items.length} completed</span></div>`;
  };
  box.innerHTML = `<h3>Overall</h3>${progress(ex.data)}${[['opening','Opening'],['middlegame','Middlegame'],['endgame','Endgame'],['checkmate','Checkmate']].map(([key,label]) => {
    const items = ex.data.filter(x => (x.section || 'opening') === key);
    return `<article class="section-progress"><h3>${label}</h3>${progress(items)}${groupBySubsection(items, sub.data, key).filter(g => g.items.length).map(g => `<h4>${esc(g.sub?.name || 'General')}</h4>${progress(g.items)}<ul>${g.items.map(x => `<li>${completed.has(x.id) ? '✓' : '○'} ${esc(x.title)}</li>`).join('')}</ul>`).join('')}</article>`;
  }).join('')}`;
}

/* ---------------- Student ---------------- */
async function student() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return studentLogin();
  let role;
  try { role = await currentRole(); } catch (e) { app.textContent = 'Could not verify account permissions: ' + e.message; return; }
  if (role !== 'student') { app.innerHTML = `<h1>Access denied</h1><p>This account is not authorised for the student portal.</p><a href="#/teacher-login">Teacher login</a> <button id="switch-login">Sign out</button>`; $('#switch-login').onclick = async () => { await sb.auth.signOut(); location.hash = '/student-login'; }; return; }
  const email = session.user.email || '';
  const { data: account } = await sb.from('user_roles').select('approved, username').eq('user_id', session.user.id).maybeSingle();
  const studentName = account?.username || session.user.user_metadata?.username || session.user.user_metadata?.full_name || email.split('@')[0] || 'Student';
  if (account?.approved === false) {
    app.innerHTML = `<main class="auth-card"><h1>Waiting for approval</h1><p>Your teacher needs to approve ${esc(email)} before you can practise.</p><button id="check-approval">Check again</button> <button id="switch-login">Sign out</button></main>`;
    $('#check-approval').onclick = student;
    $('#switch-login').onclick = async () => { await sb.auth.signOut(); location.hash = '/student-login'; };
    return;
  }
  app.innerHTML = `<h1>Chess practice</h1>
    <p>Signed in as <strong>${esc(studentName)}</strong> <span class="muted">(${esc(email)})</span> <button id="profile-link">My profile</button> <button id="student-out">Sign out</button></p>
    <div id="list">Loading…</div>`;
  $('#profile-link').onclick = () => { location.hash = '/profile'; };
  $('#student-out').onclick = async () => { await sb.auth.signOut(); location.hash = '/student-login'; };
  const { data, error } = await sb.from('exercises').select('*').order('created_at');
  const list = $('#list');
  if (error) return (list.textContent = error.message);
  if (!data.length) { list.textContent = 'No exercises yet.'; return; }
  const sections = [['opening', 'Opening'], ['middlegame', 'Middlegame'], ['endgame', 'Endgame'], ['checkmate', 'Checkmate']];
  const varsByEx = {};
  const { data: vdata } = await sb.from('variations').select('*').order('created_at');
  (vdata || []).forEach((v) => (varsByEx[v.exercise_id] ||= []).push(v));
  const { data: subData } = await sb.from('subsections').select('*').order('created_at');
  const subs = subData || [];
  let selectedSection = 'opening';
  list.innerHTML = `<nav class="section-tabs" aria-label="Exercise sections">${sections.map(([key, label]) => `<button type="button" class="section-tab" data-section="${key}">${label}</button>`).join('')}</nav><section class="exercise-section" id="section-exercises"><div class="exercise-grid" id="student-exercise-grid"></div></section>`;
  const renderSection = () => {
    list.querySelectorAll('.section-tab').forEach((b) => b.classList.toggle('active', b.dataset.section === selectedSection));
    const heading = $('#section-exercises');
    const exercises = data.filter((ex) => (ex.section || 'opening') === selectedSection);
    heading.querySelector('h2')?.remove();
    heading.insertAdjacentHTML('afterbegin', `<h2>${sections.find(([key]) => key === selectedSection)[1]}</h2>`);
    const grid = $('#student-exercise-grid');
    grid.innerHTML = '';
    if (!exercises.length) grid.insertAdjacentHTML('beforeend', '<p class="muted">No exercises in this section yet.</p>');
    groupBySubsection(exercises, subs, selectedSection).forEach(({ sub, items }) => {
      if (!items.length) return;
      if (sub !== undefined) grid.insertAdjacentHTML('beforeend', `<h3 class="subsection-title">${esc(sub?.name || 'General')}</h3>`);
      items.forEach((ex) => {
      const row = document.createElement('div');
      row.className = 'exercise-row';
      row.innerHTML = `<b>${esc(ex.title)}</b><span class="exercise-side-label">You play ${esc(ex.student_color || 'white')}</span>`;
      const modes = selectedSection === 'opening' ? [['Study line', 'study']] : [['Study line', 'study'], ['Play both sides', 'self']];
      if (selectedSection !== 'opening') modes.splice(1, 0, ['Play vs engine', 'engine']);
      modes.forEach(([modeLabel, mode]) => {
        const b = document.createElement('button');
        b.textContent = modeLabel;
        b.onclick = () => {
          if (mode === 'engine') engineSetup(ex, studentName, session.user.id);
          else if (selectedSection === 'opening' && mode === 'study') openingMode(ex, varsByEx[ex.id] || [], studentName, session.user.id);
          else play(ex, studentName, mode, 4, session.user.id, varsByEx[ex.id] || []);
        };
        row.append(b);
      });
      const vars = varsByEx[ex.id] || [];
      if (vars.length && selectedSection !== 'opening') {
        const vb = document.createElement('button');
        vb.textContent = `Variations (${vars.length})`;
        vb.onclick = () => variationViewer(ex, vars, studentName, session.user.id);
        row.append(vb);
      }
      // Attempt history is enabled for Middlegame, Endgame and Checkmate exercises.
      if (['middlegame', 'endgame', 'checkmate'].includes(ex.section)) {
        const past = document.createElement('button');
        past.textContent = 'My attempts';
        past.onclick = () => myAttempts(ex, session.user.id);
        row.append(past);
      }
      grid.append(row);
      });
    });
  };
  list.querySelectorAll('.section-tab').forEach((b) => { b.onclick = () => { selectedSection = b.dataset.section; renderSection(); }; });
  renderSection();
}

async function myAttempts(ex, userId) {
  app.innerHTML = `<p><button id="back">Back</button></p><h2>My attempts: ${esc(ex.title)}</h2>
    <p class="muted">Choose an attempt on the right. Select any move to review its position on the board.</p>
    <div class="my-attempt-layout">
      <section class="my-attempt-board-panel">
        <div id="my-board" class="board small"></div>
        <div class="var-controls"><button id="my-start" title="Start">⏮</button><button id="my-prev" title="Back">◀</button><button id="my-next" title="Forward">▶</button><button id="my-end" title="End">⏭</button></div>
        <p id="my-position-label" class="muted">Select an attempt to begin.</p>
      </section>
      <aside class="my-attempt-sidebar">
        <h3>Saved attempts</h3>
        <div id="my-attempt-picker">Loading…</div>
        <div class="my-attempt-detail"><h3>Move history</h3><div id="my-list">Select an attempt.</div></div>
      </aside>
    </div>`;
  $('#back').onclick = student;
  const view = Chessground($('#my-board'), { fen: ex.fen, viewOnly: true, orientation: ex.board_orientation || ex.student_color || 'white' });
  const picker = $('#my-attempt-picker');
  const box = $('#my-list');
  const { data, error } = await sb.from('moves').select('*').eq('exercise_id', ex.id).eq('user_id', userId).order('created_at').order('id');
  if (!box.isConnected) return;
  if (error) { picker.textContent = 'Could not load your attempts: ' + error.message; return; }
  const grouped = new Map();
  (data || []).forEach((row) => {
    if (!row.attempt_id) return;
    if (!grouped.has(row.attempt_id)) grouped.set(row.attempt_id, []);
    grouped.get(row.attempt_id).push(row);
  });
  const attempts = [...grouped.entries()].map(([id, rows]) => ({
    id,
    rows: rows.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
    moves: rows.filter((r) => r.action !== 'undo'),
    undos: rows.filter((r) => r.action === 'undo')
  })).reverse();
  if (!attempts.length) { picker.textContent = 'No saved attempts yet.'; box.textContent = 'Complete an exercise to save your first attempt.'; return; }

  let selected = 0, cursor = -1;
  const selectedAttempt = () => attempts[selected];
  const show = (index) => {
    const a = selectedAttempt();
    cursor = Math.max(-1, Math.min(a.moves.length - 1, index));
    view.set({ fen: cursor < 0 ? ex.fen : a.moves[cursor].fen_after });
    $('#my-position-label').textContent = cursor < 0 ? 'Starting position' : `Position after move ${a.moves[cursor].ply || cursor + 1}`;
    box.querySelectorAll('[data-move-index]').forEach((b) => b.classList.toggle('selected-move', Number(b.dataset.moveIndex) === cursor));
  };
  const render = () => {
    picker.innerHTML = attempts.map((a, i) => `<button type="button" class="my-attempt-choice ${i === selected ? 'active' : ''}" data-attempt-index="${i}"><b>Attempt ${attempts.length - i}</b><small>${new Date(a.rows[0].created_at).toLocaleString()}</small><span>${a.moves.length} move(s) · ${a.undos.length} takeback(s)</span></button>`).join('');
    const a = selectedAttempt();
    const eventRows = a.rows.map((row) => {
      if (row.action === 'undo') {
        const target = a.moves.find((m) => m.move_key && m.move_key === row.target_move_key);
        const ply = Number.isInteger(Number(target?.ply)) ? Number(target.ply) : Math.max(0, Number(row.ply) - 1);
        const moveNo = Math.floor(ply / 2) + 1;
        const side = ply % 2 === 0 ? 'White' : 'Black';
        return `<div class="my-undo-event"><b>↶ Move taken back</b><span>${side} move ${moveNo}${target?.san ? `: <strong>${esc(target.san)}</strong>` : ''} was removed from the board.</span></div>`;
      }
      const i = a.moves.indexOf(row);
      const ply = Number.isInteger(Number(row.ply)) ? Number(row.ply) : i;
      const moveNo = Math.floor(ply / 2) + 1;
      const side = ply % 2 === 0 ? 'White' : 'Black';
      return `<button type="button" class="my-history-move" data-move-index="${i}"><b>${moveNo}${side === 'White' ? '.' : '...'}</b> ${esc(row.san)}${row.engine ? ' <small>(engine)</small>' : ''}</button>`;
    });
    box.innerHTML = eventRows.join('') || '<p>No moves were recorded in this attempt.</p>';
    box.querySelectorAll('[data-move-index]').forEach((b) => b.onclick = () => show(Number(b.dataset.moveIndex)));
    show(Math.min(cursor, a.moves.length - 1));
    picker.querySelectorAll('[data-attempt-index]').forEach((b) => b.onclick = () => {
      selected = Number(b.dataset.attemptIndex); cursor = -1; render();
    });
  };
  $('#my-start').onclick = () => show(-1);
  $('#my-prev').onclick = () => show(cursor - 1);
  $('#my-next').onclick = () => show(cursor + 1);
  $('#my-end').onclick = () => show(Infinity);
  render();
}

function studentRegister(registrationToken = '') {
  if (!registrationToken) {
    app.innerHTML = `<main class="auth-card"><h1>Student registration</h1><p>Please use the registration link shared by your teacher. Each teacher has a separate registration link.</p><p><a href="#/student-login">Student sign in</a></p></main>`;
    return;
  }
  app.innerHTML = `<main class="auth-card">
    <p class="auth-eyebrow">CHESS CLASSROOM</p>
    <h1>Create your student account</h1>
    <p>Choose a username and register with your email. Your teacher will need to approve your account before you can practise. Use your email and password to sign in.</p>
    <form id="student-register-form">
      <label>Username<input id="register-username" type="text" minlength="3" maxlength="24" pattern="[A-Za-z0-9_]+" autocomplete="username" placeholder="3–24 letters, numbers or underscores" required></label>
      <label>Email address<input id="register-email" type="email" autocomplete="email" placeholder="you@example.com" required></label>
      <label>Password<input id="register-password" type="password" minlength="8" autocomplete="new-password" placeholder="At least 8 characters" required></label>
      <label>Confirm password<input id="register-confirm" type="password" minlength="8" autocomplete="new-password" placeholder="Enter your password again" required></label>
      <button id="student-register" type="submit">Create account</button>
    </form>
    <p id="register-message" role="status" aria-live="polite"></p>
    <p class="auth-links"><a href="#/student-login">Already have an account? Sign in</a></p>
    <p class="auth-links"><a href="#/">Back to home</a></p>
  </main>`;

  $('#student-register-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const username = $('#register-username').value.trim().toLowerCase();
    const email = $('#register-email').value.trim();
    const password = $('#register-password').value;
    const confirm = $('#register-confirm').value;
    const button = $('#student-register');
    const message = $('#register-message');
    if (!/^[a-z0-9_]{3,24}$/.test(username)) { message.textContent = 'Username must be 3–24 characters using letters, numbers or underscores.'; return; }
    if (password.length < 8) { message.textContent = 'Your password must contain at least 8 characters.'; return; }
    if (password !== confirm) { message.textContent = 'The passwords do not match.'; return; }

    button.disabled = true;
    message.textContent = 'Creating your account…';
    const { data, error } = await sb.auth.signUp({
      email,
      password,
      options: { data: { username, registration_token: registrationToken } }
    });
    button.disabled = false;
    if (error) {
      message.textContent = error.message;
      return;
    }
    if (data.session) {
      try {
        const role = await currentRole();
        if (role !== 'student') {
          await sb.auth.signOut();
          message.textContent = 'Your account was created, but student access could not be verified. Please contact your teacher.';
          return;
        }
        message.textContent = 'Account created successfully. Opening your classroom…';
        location.hash = '/student';
      } catch (e) {
        message.textContent = 'Account created, but we could not verify your role. Please sign in after contacting your teacher.';
      }
    } else {
      message.textContent = 'Registration successful. Check your email for a confirmation link, then return to Student Login to sign in.';
    }
  });
}

// Username sign-in is handled server-side so email addresses are not exposed.
async function signInIdentifier(identifier, password) {
  const value = identifier.trim();
  if (value.includes('@')) return sb.auth.signInWithPassword({ email: value, password });
  const { data, error } = await sb.functions.invoke('username-login', { body: { username: value, password } });
  if (error || !data?.access_token || !data?.refresh_token) return { error: error || new Error('Sign in failed') };
  return sb.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
}

function studentLogin() {
  app.innerHTML = `<main class="auth-card"><h1>Student sign in</h1>
    <p>Use your username or email and password.</p>
    <label>Username or email<br><input id="student-email" type="text" autocomplete="username" placeholder="Student username or email"></label><br>
    <label>Password<br><input id="student-password" type="password" autocomplete="current-password" placeholder="Password"></label><br>
    <button id="student-login">Sign in</button><p id="student-error" role="alert"></p><p><a href="#/student-register">New student? Create an account</a></p><p><a href="#/teacher-login">Teacher login</a> · <a href="#/">Home</a></p></main>`;
  $('#student-login').onclick = async () => {
    const button = $('#student-login');
    button.disabled = true;
    $('#student-error').textContent = 'Signing in…';
    const { error } = await signInIdentifier($('#student-email').value, $('#student-password').value);
    button.disabled = false;
    if (error) $('#student-error').textContent = 'Sign in failed. Check your username or email and password.';
    else {
      try { const role = await currentRole(); if (role !== 'student') { await sb.auth.signOut(); $('#student-error').textContent = 'This account is not assigned a student role. Contact your teacher.'; } else location.hash = '/student'; }
      catch (e) { await sb.auth.signOut(); $('#student-error').textContent = 'Could not verify account role: ' + e.message; }
    }
  };
}

function engineSetup(ex, name, userId) {
  const side = ex.student_color === 'black' ? 'black' : 'white';
  app.innerHTML = `<button id="back">← Back</button><h2>Play vs engine</h2>
    <p>${esc(ex.title)} — you play ${side}. Choose the engine level: Level 1 is the easiest, Level 8 is the strongest.</p>
    <div class="engine-levels">${ENGINE_LEVELS.map((l) => `<button type="button" class="engine-level" data-level="${l.level}"><b>Level ${l.level}</b><span>${l.name}</span></button>`).join('')}</div>`;
  $('#back').onclick = student;
  app.querySelectorAll('.engine-level').forEach((b) => { b.onclick = () => play(ex, name, 'engine', Number(b.dataset.level), userId); });
}

function openingMode(ex, vars, name, userId) {
  app.innerHTML = `<button id="back">← Back</button><h2>${esc(ex.title)}</h2><p>Choose how to practise the opening.</p><button id="one-side">Play one side</button> <button id="two-sides">Play two sides</button>`;
  $('#back').onclick = student;
  $('#one-side').onclick = () => variationViewer(ex, vars, name, userId, 'study');
  $('#two-sides').onclick = () => variationViewer(ex, vars, name, userId, 'self');
}

function variationViewer(ex, vars, name, userId, mode = 'study') {
  const side = ex.student_color === 'black' ? 'black' : 'white';
  const options = [];
  if (ex.solution?.length) options.push({ name: 'Main line', moves: ex.solution });
  vars.forEach((v) => options.push({ name: v.name, moves: v.moves || [] }));
  // Group each branch by its first divergence from the main line. Full saved
  // move lists include nested continuations, so every line remains selectable.
  const groups = new Map();
  const main = ex.solution || [];
  options.forEach((o, i) => {
    if (!i) return;
    let d = 0; while (d < o.moves.length && d < main.length && o.moves[d] === main[d]) d++;
    const key = JSON.stringify(o.moves.slice(0, Math.min(d + 1, o.moves.length)));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  });
  const groupedOptions = `<option value="0">Main line</option>` + [...groups.values()].map((indices, g) => `<optgroup label="Variation ${g + 1}">${indices.map((i, n) => `<option value="${i}">Line ${n + 1}</option>`).join('')}</optgroup>`).join('');
  let current = options[0], pos = 0, ch = new Chess(ex.fen);
  app.innerHTML = `<button id="back">← Back</button><h2>${esc(ex.title)} — variations</h2>
    <div class="student-game-layout">
      <div class="board-wrap"><div id="board" class="board"></div></div>
      <aside class="student-game-sidebar">
        <label>Variation <select id="vsel">${groupedOptions}</select></label>
        <div class="var-controls"><button type="button" id="vstart" title="Start">⏮</button><button type="button" id="vprev" title="Back">◀</button><button type="button" id="vnext" title="Forward">▶</button><button type="button" id="vend" title="End">⏭</button></div>
        <div id="vmoves" class="var-moves"></div>
        <button type="button" id="vplay">Practise this line</button>
      </aside>
    </div>`;
  const cg = Chessground($('#board'), { fen: ex.fen, orientation: ex.board_orientation || side, viewOnly: true });
  function renderMoves() {
    const box = $('#vmoves');
    box.innerHTML = numbered(ex.fen, current.moves).map((m) => `${m.prefix ? `<span class="mn">${m.prefix}</span>` : ''}<button type="button" class="vm ${m.idx === pos ? 'active' : ''}" data-pos="${m.idx}">${esc(m.san)}</button>`).join('');
    box.querySelectorAll('.vm').forEach((b) => { b.onclick = () => go(Number(b.dataset.pos)); });
  }
  function go(p) {
    pos = Math.max(0, Math.min(current.moves.length, p));
    ch = new Chess(ex.fen);
    let last;
    for (let i = 0; i < pos; i++) {
      try { const m = ch.move(current.moves[i]); last = [m.from, m.to]; } catch { pos = i; break; }
    }
    cg.set({ fen: ch.fen(), lastMove: last, check: ch.isCheck() });
    renderMoves();
  }
  $('#back').onclick = () => (ex.section || 'opening') === 'opening' ? openingMode(ex, vars, name, userId) : student();
  $('#vsel').onchange = (e) => { current = options[Number(e.target.value)]; go(0); };
  $('#vstart').onclick = () => go(0);
  $('#vprev').onclick = () => go(pos - 1);
  $('#vnext').onclick = () => go(pos + 1);
  $('#vend').onclick = () => go(current.moves.length);
  $('#vplay').onclick = () => play({ ...ex, title: `${ex.title} — ${current.name}`, solution: current.moves }, name, mode, 4, userId, vars);
  go(0);
}

function play(ex, name, mode, skill, userId, savedVariations = []) {
  const vsEngine = mode === 'engine';
  const selfPlay = mode === 'self';
  const ch = new Chess(ex.fen), me = ex.student_color === 'black' ? 'b' : 'w';
  const openingStudy = (ex.section || 'opening') === 'opening' && !vsEngine;
  // Keep the original main line when switching between study lines.
  const mainStudyMoves = ex.studyMainMoves || ex.solution || [];
  const openingOptions = openingStudy ? [{ name: 'Main line', moves: mainStudyMoves },
    ...savedVariations.map(v => ({ name: v.name, moves: v.moves || [] }))] : [];
  // Group lines by their closest earlier branch. PGN variations are stored as
  // complete move lists, so shared prefixes recover the branch relationships.
  const lineGroups = [];
  if (openingStudy) {
    const parents = openingOptions.map((v, i) => {
      if (!i) return -1;
      let parent = 0, best = -1;
      for (let j = 0; j < i; j++) {
        const a = v.moves, b = openingOptions[j].moves;
        let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++;
        if (n > best) { best = n; parent = j; }
      }
      return parent;
    });
    const rootOf = i => { while (parents[i] > 0) i = parents[i]; return i; };
    for (let i = 1; i < openingOptions.length; i++) {
      const root = rootOf(i);
      let group = lineGroups.find(g => g.root === root);
      if (!group) { group = { root, indices: [] }; lineGroups.push(group); }
      group.indices.push(i);
    }
  }
  const attempt = crypto.randomUUID();
  // In Play both sides mode, the student controls both colours but still follows the saved study line.
  const sol = vsEngine ? [] : ex.solution || [];
  let busy = false, ply = 0, autoTimer = null;
  // Keep each actual board move so Take Back can restore a complete turn.
  const history = [];

  app.innerHTML = `<button id="back">← Back</button><h2>${esc(ex.title)}</h2>
    <p>${selfPlay ? 'Play both White and Black yourself.' : `You play ${colorName(me)}${vsEngine ? ` against the engine (Level ${skill})` : ''}.`}</p>
    <div class="student-game-layout">
      <div class="board-wrap"><div id="board" class="board"></div><div id="promotion-picker" class="promotion-picker" hidden></div></div>
      <aside class="student-game-sidebar">
        ${openingStudy ? `<div class="opening-study-options">
          <button type="button" id="study-mode" ${!selfPlay ? 'disabled' : ''}>Study line</button>
          <button type="button" id="both-sides" ${selfPlay ? 'disabled' : ''}>Play both sides</button>
          <label>Variation <select id="study-variation"><option value="0" ${!(ex.studyVariationIndex || 0) ? 'selected' : ''}>Main line</option>${lineGroups.map((group, g) => `<optgroup label="Variation ${g + 1}">${group.indices.map((i, n) => `<option value="${i}" ${i === (ex.studyVariationIndex || 0) ? 'selected' : ''}>Line ${n + 1}</option>`).join('')}</optgroup>`).join('')}</select></label>
          <p id="study-current-line" aria-live="polite"></p>
        </div>` : ''}
        <p id="msg" aria-live="polite"></p>
        <div class="var-controls"><button type="button" id="pl-start" title="Start">⏮</button><button type="button" id="pl-prev" title="Back">◀</button><button type="button" id="pl-next" title="Forward">▶</button><button type="button" id="pl-end" title="End">⏭</button></div>
        <section class="student-moves"><h3>Moves</h3><div id="move-list">No moves yet.</div><button id="return-current" hidden>Return to current position</button></section>
        <div class="student-game-actions">
          <button id="takeback" disabled>↶ Take Back</button>
          <button id="retry">Retry</button>
          ${!vsEngine && !selfPlay ? '<button id="hint" type="button">Hint</button>' : ''}
        </div>
        <p id="hint-msg" class="hint-message" aria-live="polite"></p>
      </aside>
    </div>`;
  $('#back').onclick = student;
  if (openingStudy) {
    const switchLine = (index, nextMode) => {
      const line = openingOptions[index];
      if (!line) return;
      if (autoTimer) clearTimeout(autoTimer);
      play({ ...ex, solution: line.moves, studyMainMoves: mainStudyMoves, studyVariationIndex: index }, name, nextMode, skill, userId, savedVariations);
    };
    const currentIndex = ex.studyVariationIndex || 0;
    const currentGroup = lineGroups.findIndex(g => g.indices.includes(currentIndex));
    $('#study-current-line').textContent = currentIndex === 0 ? 'Studying: Main line' : currentGroup >= 0 ? `Studying: Variation ${currentGroup + 1} — Line ${lineGroups[currentGroup].indices.indexOf(currentIndex) + 1}` : 'Studying: Main line';
    const selected = () => Number($('#study-variation').value);
    $('#study-mode').onclick = () => switchLine(selected(), 'study');
    $('#both-sides').onclick = () => switchLine(selected(), 'self');
    $('#study-variation').onchange = () => switchLine(selected(), mode);
  }
  if ($('#hint')) $('#hint').onclick = () => {
    const expected = sol[ply];
    if (!expected) { $('#hint-msg').textContent = 'No further hint is available for this line.'; return; }
    $('#hint-msg').textContent = `Hint: the next move is ${expected}.`;
  };
  $('#retry').onclick = () => {
    if (confirm(record ? 'Start a new attempt? Your previous attempt will be kept for your teacher.' : 'Start a new attempt? Opening attempts are not saved.')) {
      play(ex, name, mode, skill, userId, savedVariations);
    }
  };

  const msg = (t) => ($('#msg').textContent = t);
  const undoCount = () => {
    if (vsEngine) return 2;
    if (selfPlay) return 1;
    return history.length && history[history.length - 1].isAuto ? 2 : 1;
  };
  const updateButtons = () => {
    $('#takeback').disabled = busy || history.length < undoCount();
  };

  // Save attempt history for Middlegame, Endgame and Checkmate exercises. Opening is intentionally excluded.
  const record = ['middlegame', 'endgame', 'checkmate'].includes(ex.section);

  // Move rows are immutable. Undo is recorded as a separate event that points
  // to the move being reversed, preserving the complete attempt history.
  async function logMove(p, san, fen, correct, isAuto = false) {
    const moveKey = crypto.randomUUID();
    if (!record) return moveKey;
    const row = {
      attempt_id: attempt, exercise_id: ex.id, user_id: userId, student: name, ply: p,
      san, fen_after: fen, correct, engine: isAuto,
      action: 'move', move_key: moveKey
    };
    const { error } = await sb.from('moves').insert(row);
    if (error) {
      msg('Could not save your move: ' + error.message);
      return null;
    }
    return moveKey;
  }

  async function recordUndo(entry) {
    if (!record) return;
    const { error } = await sb.from('moves').insert({
      attempt_id: attempt, exercise_id: ex.id, user_id: userId, student: name,
      ply: history.length, san: 'UNDO', fen_after: ch.fen(),
      correct: null, engine: false, action: 'undo',
      target_move_key: entry.moveId
    });
    if (error) msg('Board updated, but the take-back event could not be saved: ' + error.message);
  }

  const cg = Chessground($('#board'), {
    fen: ch.fen(), orientation: ex.board_orientation || colorName(me),
    movable: { free: false, events: { after: (from, to) => { void onMove(from, to); } } }
  });

  let shown = null; // null = live position, otherwise number of moves shown
  function showAt(n) {
    n = Math.max(0, Math.min(history.length, n));
    if (n === history.length) {
      const m = history.at(-1)?.move;
      sync(m ? [m.from, m.to] : undefined);
      msg('Back to the current position.');
      return;
    }
    shown = n;
    const m = n ? history[n - 1].move : null;
    const pos = new Chess(m ? m.after : ex.fen);
    cg.set({ fen: pos.fen(), turnColor: colorName(pos.turn()), check: pos.isCheck(), lastMove: m ? [m.from, m.to] : [], movable: { color: undefined, dests: new Map() } });
    $('#return-current').hidden = false;
    msg(m ? `Viewing position after ${Math.floor((n - 1) / 2) + 1}${(n - 1) % 2 ? '…' : '.'} ${m.san}.` : 'Viewing the starting position.');
  }
  $('#pl-start').onclick = () => showAt(0);
  $('#pl-prev').onclick = () => showAt((shown ?? history.length) - 1);
  $('#pl-next').onclick = () => { if (shown !== null) showAt(shown + 1); };
  $('#pl-end').onclick = () => { if (shown !== null) showAt(history.length); };

  const sync = (last) => {
    shown = null;
    $('#return-current').hidden = true;
    const mine = (selfPlay || ch.turn() === me) && !ch.isGameOver() && !busy;
    cg.set({
      fen: ch.fen(), turnColor: colorName(ch.turn()), check: ch.isCheck(),
      lastMove: last,
      movable: { color: mine ? colorName(ch.turn()) : undefined, dests: mine ? dests(ch) : new Map() }
    });
    updateButtons();
    renderStudentMoves();
  };

  function renderStudentMoves() {
    const box = $('#move-list');
    if (!box) return;
    const moves = history.filter((entry) => entry.move);
    if (!moves.length) { box.textContent = 'No moves yet.'; return; }
    const rows = [];
    for (let i = 0; i < moves.length; i += 2) {
      const number = Math.floor(i / 2) + 1;
      const button = (entry, idx) => entry
        ? `<button class="student-move-button" data-index="${idx}">${esc(entry.move.san)}</button>` : '<span></span>';
      rows.push(`<div class="student-move-row"><b>${number}.</b>${button(moves[i], i)}${button(moves[i + 1], i + 1)}</div>`);
    }
    box.innerHTML = rows.join('');
    box.querySelectorAll('.student-move-button').forEach((b) => {
      b.onclick = () => showAt(Number(b.dataset.index) + 1);
    });
  }

  $('#return-current').onclick = () => {
    $('#return-current').hidden = true;
    sync(history.length ? [history[history.length - 1].move.from, history[history.length - 1].move.to] : undefined);
    msg('Back to the current position.');
  };

  async function undoTurn(messageAfterUndo = null) {
    const count = undoCount();
    if (busy || history.length < count) return;
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }

    // In engine mode, remove the engine reply and the player's preceding move.
    // In study mode, also remove an automatic study reply when one exists.
    const removed = [];
    for (let i = 0; i < count; i++) {
      const entry = history.pop();
      ch.undo();
      removed.push(entry);
    }
    ply = history.length;
    sync();
    for (const entry of removed) await recordUndo(entry);
    msg(messageAfterUndo || (selfPlay ? 'Last move taken back. Continue with the side to move.' : 'Your turn has been restored. Make your move again.'));
    sync();
  }

  $('#takeback').onclick = () => { void undoTurn(); };

  async function complete() {
    const { error } = await sb.from('exercise_completions').upsert({ user_id: userId, exercise_id: ex.id }, { onConflict: 'user_id,exercise_id', ignoreDuplicates: true });
    if (error) msg('Completed, but progress could not be saved: ' + error.message);
  }
  const end = () => {
    msg(ch.isCheckmate() ? (ch.turn() === me ? 'Checkmate — you lost.' : 'Checkmate — you win!') : 'Game over — draw.');
    if (!selfPlay && vsEngine && ch.isCheckmate() && ch.turn() !== me) void complete();
  };

  async function engineReply() {
    busy = true; sync(); msg('Engine is thinking…');
    try {
      const uci = await bestMove(ch.fen(), skill);
      const r = ch.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      const id = await logMove(ply, r.san, ch.fen(), null, true);
      history.push({ move: { ...r, after: ch.fen() }, moveId: id, isAuto: true });
      ply = history.length;
      busy = false; sync([r.from, r.to]);
      if (ch.isGameOver()) end(); else msg('Your move.');
    } catch (e) {
      busy = false; sync();
      msg('Engine move failed: ' + e.message);
    }
  }

  function choosePromotion(square, side) {
    return new Promise((resolve) => {
      const picker = $('#promotion-picker');
      const board = $('#board');
      const file = square.charCodeAt(0) - 97;
      const rank = Number(square[1]);
      const orientation = ex.board_orientation || colorName(me);
      const col = orientation === 'white' ? file : 7 - file;
      const row = orientation === 'white' ? 8 - rank : rank - 1;
      const size = board.clientWidth / 8;
      picker.innerHTML = '';
      const symbols = side === 'w' ? { q: '♕', r: '♖', b: '♗', n: '♘' } : { q: '♛', r: '♜', b: '♝', n: '♞' };
      ['q', 'r', 'b', 'n'].forEach((piece) => {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'promotion-piece';
        button.textContent = symbols[piece]; button.title = ({ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' })[piece];
        button.onclick = () => { picker.hidden = true; resolve(piece); };
        picker.append(button);
      });
      picker.style.left = `${Math.max(0, Math.min(board.clientWidth - size, col * size))}px`;
      picker.style.top = `${Math.max(0, row * size - size)}px`;
      picker.hidden = false;
      const cancel = (event) => {
        if (event.key === 'Escape') { picker.hidden = true; document.removeEventListener('keydown', cancel); resolve(null); }
      };
      document.addEventListener('keydown', cancel, { once: true });
    });
  }

  async function playStudyReply() {
    if (busy || selfPlay || vsEngine || ch.turn() === me || ply >= sol.length) return;
    busy = true; sync(); msg('Study line reply…');
    autoTimer = setTimeout(async () => {
      autoTimer = null;
      try {
        const r = ch.move(sol[ply]);
        const autoId = await logMove(ply, r.san, ch.fen(), true, true);
        history.push({ move: { ...r, after: ch.fen() }, moveId: autoId, isAuto: true });
        ply = history.length;
        busy = false; sync([r.from, r.to]);
        if (ply >= sol.length) { msg('Line complete — well done!'); void complete(); }
        else msg('Your turn.');
      } catch {
        busy = false; sync(); msg('Could not play the next study move.');
      }
    }, 500);
  }

  async function onMove(from, to) {
    if (busy) return sync();
    let promotion;
    if (ch.get(from)?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      busy = true; sync();
      promotion = await choosePromotion(to, ch.turn());
      if (!promotion) { busy = false; return sync(); }
      busy = false;
    }
    let mv;
    try { mv = ch.move({ from, to, promotion }); } catch { return sync(); }

    busy = true; sync([from, to]);
    const ok = sol.length ? mv.san === sol[ply] : null;
    const id = await logMove(ply, mv.san, ch.fen(), ok, false);
    history.push({ move: { ...mv, after: ch.fen() }, moveId: id, isAuto: false });
    ply = history.length;
    busy = false; sync([from, to]);

    if (ok === false) {
      if ((ex.section || 'opening') === 'opening') {
        msg('Incorrect move. Taking it back so you can try again…');
        autoTimer = setTimeout(() => {
          autoTimer = null;
          void undoTurn('Incorrect move. The move has been taken back. Try again or use Hint.');
        }, 900);
      } else {
        msg('Not the study move. Use Take Back to try another move.');
      }
      return;
    }
    if (ch.isGameOver()) return end();
    if (vsEngine) return engineReply();
    if (selfPlay) {
      if (ok === true && ply >= sol.length) { msg('Study line complete — well done!'); void complete(); return; }
      msg(sol.length ? `Correct. Continue with ${ch.turn() === 'w' ? 'White' : 'Black'}.` : (ch.turn() === 'w' ? 'Your turn — White.' : 'Your turn — Black.'));
      return;
    }

    if (ok === true && ply >= sol.length) { msg('Line complete — well done!'); void complete(); return; }
    if (ok === true) {
      msg('Correct!');
      playStudyReply();
    } else {
      msg('Your move has been recorded.');
    }
  }

  sync();
  if (vsEngine && ch.turn() !== me) void engineReply();
  else if (!vsEngine && !selfPlay && ch.turn() !== me) playStudyReply();
}

/* ---------------- Teacher ---------------- */
function teacherLogin() {
  app.innerHTML = `<main class="auth-card"><h1>Teacher sign in</h1><p>Use your teacher account credentials.</p>
    <label>Username or email<br><input id="teacher-email" type="text" autocomplete="username" placeholder="Teacher username or email"></label><br>
    <label>Password<br><input id="teacher-password" type="password" autocomplete="current-password" placeholder="Password"></label><br>
    <button id="teacher-login">Sign in</button><p id="teacher-error" role="alert"></p>
    <p><a href="#/student-login">Student login</a> · <a href="#/">Home</a></p></main>`;
  $('#teacher-login').onclick = async () => {
    const button = $('#teacher-login'); button.disabled = true; $('#teacher-error').textContent = 'Signing in…';
    const { error } = await signInIdentifier($('#teacher-email').value, $('#teacher-password').value);
    button.disabled = false;
    if (error) { $('#teacher-error').textContent = 'Sign in failed. Check your username or email and password.'; return; }
    try { const role = await currentRole(); if (role !== 'teacher') { await sb.auth.signOut(); $('#teacher-error').textContent = 'This account is not assigned a teacher role.'; } else location.hash = '/teacher'; }
    catch (e) { await sb.auth.signOut(); $('#teacher-error').textContent = 'Could not verify account role: ' + e.message; }
  };
}

// Reads one PGN chapter: starting position, main line and every variation
// (including nested ones). Each variation is returned as a full move list from
// the starting position, so students can practise it like any other line.
function parseChapter(pgn) {
  const tags = {};
  for (const m of pgn.matchAll(/\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/g)) tags[m[1]] = m[2];
  const fen = tags.FEN || new Chess().fen();
  try { new Chess(fen); } catch { return null; }

  const movetext = pgn.split('\n').filter((l) => !/^\s*\[/.test(l)).join('\n')
    .replace(/\{[^}]*\}/g, ' ')
    .split('\n').map((l) => l.replace(/;.*$/, '')).join(' ');
  const tokens = [];
  for (const raw of movetext.match(/\(|\)|[^\s()]+/g) || []) {
    if (raw === '(' || raw === ')') { tokens.push(raw); continue; }
    const t = raw.replace(/^\d*\.+/, '').replace(/[!?]+$/, '');
    if (!t || /^\$\d+$/.test(t) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) continue;
    tokens.push(t);
  }

  // "( ... )" is an alternative to the move just before it.
  let i = 0;
  const raws = [];
  const seq = (prefix) => {
    const line = prefix.slice();
    while (i < tokens.length) {
      const t = tokens[i++];
      if (t === ')') break;
      if (t === '(') { const slot = raws.length; raws.push(null); raws[slot] = seq(line.slice(0, -1)); continue; }
      line.push(t);
    }
    return line;
  };
  const main = seq([]);

  const normalise = (line) => {
    const c = new Chess(fen), out = [];
    for (const san of line) { try { out.push(c.move(san).san); } catch { break; } }
    return out;
  };
  const mainN = normalise(main);
  const kept = [];
  raws.forEach((line) => {
    const v = normalise(line || []);
    if (!v.length) return;
    if (v.every((m, k) => m === mainN[k])) return;                 // same as (part of) the main line
    if (kept.some((x) => x.length === v.length && x.every((m, k) => m === v[k]))) return;
    kept.push(v);
  });
  const variations = kept.map((moves, n) => {
    let d = 0;
    while (d < moves.length && moves[d] === mainN[d]) d++;
    const at = Math.min(d, moves.length - 1);
    const parts = fen.split(' ');
    let turn = parts[1] || 'w', num = Number(parts[5]) || 1;
    for (let k = 0; k < at; k++) { if (turn === 'b') num++; turn = turn === 'w' ? 'b' : 'w'; }
    return { name: `Variation ${n + 1} (${num}${turn === 'w' ? '.' : '…'}${moves[at]})`.slice(0, 60), moves };
  });
  const orientationTag = Object.entries(tags).find(([k]) => /^(orientation|boardorientation)$/i.test(k))?.[1]?.toLowerCase();
  const student_color = fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const orientation = ['white', 'black'].includes(orientationTag) ? orientationTag : student_color;
  return { title: tags.ChapterName || tags.Event || 'Chapter', fen, student_color, orientation, solution: mainN, variations };
}

let chan;
let teacherSelectedSection = 'opening';
let teacherSubsections = [];
const SECTIONS = [['opening', 'Opening'], ['middlegame', 'Middlegame'], ['endgame', 'Endgame'], ['checkmate', 'Checkmate']];

// Splits one section's exercises by subsection. `sub` is undefined when the section has none.
function groupBySubsection(exercises, subs, section) {
  const own = subs.filter((s) => s.section === section);
  if (!own.length) return [{ sub: undefined, items: exercises }];
  const ids = new Set(own.map((s) => s.id));
  return [
    ...own.map((sub) => ({ sub, items: exercises.filter((ex) => ex.subsection_id === sub.id) })),
    { sub: null, items: exercises.filter((ex) => !ids.has(ex.subsection_id)) },
  ];
}

function fillImportSubsections() {
  const select = $('#exercise-subsection');
  const previous = select.value;
  select.innerHTML = '<option value="">General (no subsection)</option>' + teacherSubsections
    .filter((s) => s.section === $('#exercise-section').value)
    .map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  if ([...select.options].some((o) => o.value === previous)) select.value = previous;
}
const SETUP_PIECES = [
  ['white','king','♔'],['white','queen','♕'],['white','rook','♖'],['white','bishop','♗'],['white','knight','♘'],['white','pawn','♙'],
  ['black','king','♚'],['black','queen','♛'],['black','rook','♜'],['black','bishop','♝'],['black','knight','♞'],['black','pawn','♟']
];
function openPositionEditor(existing = null) {
  const host = $('#position-editor-host'); if (!host) return;
  let board = Array(64).fill(null);
  if (existing) {
    const ranks = existing.fen.split(' ')[0].split('/');
    ranks.forEach((rank, r) => { let f=0; for (const ch of rank) { if (/\d/.test(ch)) f += Number(ch); else { const found=SETUP_PIECES.find(x => x[2] === ({K:'♔',Q:'♕',R:'♖',B:'♗',N:'♘',P:'♙',k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'}[ch])); if (found) board[r*8+f] = {color:found[0],role:found[1]}; f++; } } });
  }
  let selected = {color:'white',role:'queen'}, orientation = existing?.board_orientation || 'white';
  const fenOf = () => {
    const ranks=[]; for(let r=0;r<8;r++){let empty=0,line='';for(let f=0;f<8;f++){const p=board[r*8+f];if(!p){empty++;continue;}if(empty){line+=empty;empty=0;}line+=({white:{king:'K',queen:'Q',rook:'R',bishop:'B',knight:'N',pawn:'P'},black:{king:'k',queen:'q',rook:'r',bishop:'b',knight:'n',pawn:'p'}})[p.color][p.role];}if(empty)line+=empty;ranks.push(line);}return `${ranks.join('/')} ${$('#setup-turn').value} - - 0 1`;
  };
  const render = () => {
    const squares = orientation === 'white' ? [...Array(64).keys()] : [...Array(64).keys()].reverse();
    $('#setup-board').innerHTML = squares.map(i => {const r=Math.floor(i/8),f=i%8,p=board[i],sym=p?SETUP_PIECES.find(x=>x[0]===p.color&&x[1]===p.role)[2]:'';return `<button type="button" class="setup-square ${(r+f)%2?'dark':'light'}" data-square="${i}" aria-label="${'abcdefgh'[f]}${8-r}">${sym}</button>`;}).join('');
    $('#setup-board').querySelectorAll('[data-square]').forEach(b=>b.onclick=()=>{
      const i=Number(b.dataset.square), current=board[i];
      if(selected.role==='empty') board[i]=null;
      else if(current && current.color===selected.color && current.role===selected.role) board[i]=null;
      else board[i]={...selected};
      render();
    });
    $('#setup-board').querySelectorAll('.setup-square').forEach(b=>b.title=`${'abcdefgh'[Number(b.dataset.square)%8]}${8-Math.floor(Number(b.dataset.square)/8)}`);
  };
  const pieceRow = color => SETUP_PIECES.filter(p=>p[0]===color).map(p=>`<button type="button" class="setup-piece" data-color="${p[0]}" data-role="${p[1]}" title="${p[0]} ${p[1]}">${p[2]}</button>`).join('');
  host.innerHTML = `<section class="position-editor"><div class="position-editor-head"><h3>${existing?'Edit starting position':'Set up a new position'}</h3><button type="button" id="close-position-editor">Close</button></div><div class="position-editor-layout"><div><div id="setup-board" class="setup-board"></div><div class="setup-board-tools"><button type="button" id="setup-clear">Clear board</button><button type="button" id="setup-start">Starting position</button><button type="button" id="setup-flip">Flip board</button></div></div><div class="setup-controls"><label>Choose a piece</label><div id="setup-piece-palette" class="setup-piece-palette"><div class="setup-piece-row" aria-label="White pieces">${pieceRow('white')}</div><div class="setup-piece-row" aria-label="Black pieces">${pieceRow('black')}</div><div class="setup-piece-row setup-trash-row"><button type="button" class="setup-piece setup-trash" data-role="empty" title="Remove piece from square" aria-label="Remove piece">🗑</button></div></div><label>Section <select id="setup-section">${SECTIONS.map(([key,name])=>`<option value="${key}">${name}</option>`).join('')}</select></label><label>Subsection <select id="setup-subsection"><option value="">General (no subsection)</option></select></label><label>Position title <input id="setup-title" maxlength="120" value="${esc(existing?.title || '')}" placeholder="e.g. Back-rank checkmate"></label><label>Side to move <select id="setup-turn"><option value="w">White</option><option value="b">Black</option></select></label><label>Student plays <select id="setup-student"><option value="white">White</option><option value="black">Black</option></select></label><label>Board orientation <select id="setup-orientation"><option value="white">White at bottom</option><option value="black">Black at bottom</option></select></label><p class="muted">Select a white or black piece, then click a square to place it. Click the same piece on its square to remove it, or use the trash button.</p><button type="button" id="save-position">${existing?'Save position changes':'Add exercise'}</button><span id="setup-message" class="muted"></span></div></div></section>`;
  $('#setup-student').value=existing?.student_color || 'white'; $('#setup-orientation').value=orientation;
  $('#setup-section').value=existing?.section || 'middlegame';
  const fillSetupSubs=()=>{const sec=$('#setup-section').value,sub=$('#setup-subsection');sub.innerHTML='<option value="">General (no subsection)</option>'+teacherSubsections.filter(x=>x.section===sec).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');};
  fillSetupSubs(); if(existing?.subsection_id) $('#setup-subsection').value=existing.subsection_id;
  $('#setup-section').onchange=fillSetupSubs;
  if(existing){const turn=existing.fen.split(' ')[1]||'w';$('#setup-turn').value=turn;}
  host.scrollIntoView({behavior:'smooth',block:'start'}); render();
  host.querySelectorAll('.setup-piece').forEach(b=>b.onclick=()=>{selected=b.dataset.role==='empty'?{role:'empty'}:{color:b.dataset.color,role:b.dataset.role};host.querySelectorAll('.setup-piece').forEach(x=>x.classList.toggle('selected',x===b));});
  $('#setup-piece-palette .setup-piece[data-color="white"][data-role="queen"]')?.classList.add('selected');
  $('#setup-clear').onclick=()=>{board=Array(64).fill(null);render();};
  $('#setup-start').onclick=()=>{const start=new Chess();const ranks=start.fen().split(' ')[0].split('/');board=Array(64).fill(null);ranks.forEach((rank,r)=>{let f=0;for(const ch of rank){if(/\d/.test(ch))f+=Number(ch);else{const map={K:['white','king'],Q:['white','queen'],R:['white','rook'],B:['white','bishop'],N:['white','knight'],P:['white','pawn'],k:['black','king'],q:['black','queen'],r:['black','rook'],b:['black','bishop'],n:['black','knight'],p:['black','pawn']};board[r*8+f]={color:map[ch][0],role:map[ch][1]};f++;}}});$('#setup-turn').value='w';render();};
  $('#setup-flip').onclick=()=>{orientation=orientation==='white'?'black':'white';$('#setup-orientation').value=orientation;render();};
  $('#setup-orientation').onchange=()=>{orientation=$('#setup-orientation').value;render();};
  $('#close-position-editor').onclick=()=>{host.innerHTML='';};
  $('#save-position').onclick=async()=>{
    const message=$('#setup-message'),title=$('#setup-title').value.trim(); if(!title){message.textContent='Enter a position title.';return;}
    const fen=fenOf();try{new Chess(fen);}catch(e){message.textContent=`Invalid chess position: ${e.message}`;return;}
    const section=$('#setup-section').value;const subsection=$('#setup-subsection').value || null;
    const payload={title,fen,student_color:$('#setup-student').value,board_orientation:orientation,section,subsection_id:subsection};
    const button=$('#save-position');button.disabled=true;message.textContent='Saving…';
    const result=existing?await sb.from('exercises').update(payload).eq('id',existing.id):await sb.from('exercises').insert(payload);
    button.disabled=false;if(result.error){message.textContent=`Could not save: ${result.error.message}`;return;}
    host.innerHTML='';if($('#imsg'))$('#imsg').textContent=existing?'Position updated.':'Position added.';listExercises();
  };
}

async function teacher() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return teacherLogin();
  let role;
  try { role = await currentRole(); } catch (e) { app.textContent = 'Could not verify account permissions: ' + e.message; return; }
  if (role !== 'teacher') {
    app.innerHTML = `<h1>Access denied</h1><p>This account is not authorised for the teacher portal.</p><a href="#/student-login">Student login</a> <button id="teacher-switch">Sign out</button>`;
    $('#teacher-switch').onclick = async () => { await sb.auth.signOut(); location.hash = '/teacher-login'; };
    return;
  }
  app.innerHTML = `<header class="teacher-header"><h1>Teacher</h1><div><button id="profile-link">My profile</button> <button id="out">Sign out</button></div></header>
    <nav class="teacher-tabs" aria-label="Teacher dashboard tabs">
      <button type="button" class="teacher-tab active" data-teacher-tab="classes">Class Management</button>
      <button type="button" class="teacher-tab" data-teacher-tab="students">Student Accounts</button>
      <button type="button" class="teacher-tab" data-teacher-tab="import">Import PGN</button>
      <button type="button" class="teacher-tab" data-teacher-tab="exercises">Exercises</button>
    </nav>
    <section class="teacher-tab-panel active" id="teacher-tab-classes">
      <h2>Class management</h2><div id="class-manager">Loading…</div>
    </section>
    <section class="teacher-tab-panel" id="teacher-tab-students">
      <h2>Student registration link</h2><div id="teacher-registration-link"><button id="create-registration-link" type="button">Generate my student registration link</button><p class="muted">Students who register through this link will automatically belong to your account.</p></div>
      <h2>Student accounts</h2><div id="students">Loading…</div>
    </section>
    <section class="teacher-tab-panel" id="teacher-tab-import">
      <h2>Import from a Lichess study</h2>
      <label>Section <select id="exercise-section"><option value="opening">Opening</option><option value="middlegame">Middlegame</option><option value="endgame">Endgame</option><option value="checkmate">Checkmate</option></select></label>
      <label>Subsection <select id="exercise-subsection"></select></label><br>
      <input id="url" placeholder="https://lichess.org/study/XXXXXXXX"><br>
      <textarea id="pgn" placeholder="…or paste PGN here (needed for private studies)"></textarea><br>
      <button id="preview-import" type="button">Preview positions</button> <button id="imp">Import</button> <span id="imsg"></span><div id="import-preview"></div>
      <hr class="section-divider">
      <h2>Add position manually</h2>
      <p class="muted">Set up a chess position directly on the board without importing a PGN.</p>
      <button id="manual-position" type="button">＋ Add position manually</button><div id="position-editor-host"></div>
    </section>
    <section class="teacher-tab-panel" id="teacher-tab-exercises">
      <h2>Exercises</h2><div id="exs"></div><div id="res"></div>
    </section>`;
  app.querySelectorAll('[data-teacher-tab]').forEach(button => {
    button.onclick = () => {
      const target = button.dataset.teacherTab;
      app.querySelectorAll('[data-teacher-tab]').forEach(tab => tab.classList.toggle('active', tab === button));
      app.querySelectorAll('.teacher-tab-panel').forEach(panel => panel.classList.toggle('active', panel.id === `teacher-tab-${target}`));
    };
  });
  $('#profile-link').onclick = () => { location.hash = '/profile'; };
  $('#out').onclick = async () => { await sb.auth.signOut(); location.hash = '/teacher-login'; };
  $('#create-registration-link').onclick = async () => {
    const button = $('#create-registration-link'); button.disabled = true; button.textContent = 'Generating…';
    const { data, error } = await sb.rpc('get_teacher_registration_token');
    button.disabled = false; button.textContent = 'Generate my student registration link';
    if (error || !data) { alert('Could not create registration link: ' + (error?.message || 'No link returned')); return; }
    const link = `${location.origin}${location.pathname}#/student-register/${data}`;
    $('#teacher-registration-link').innerHTML = `<p>Share this link with your students:</p><input id="teacher-registration-url" readonly value="${esc(link)}"><button id="copy-registration-link" type="button">Copy link</button><p class="muted">Only students registering through this link will be assigned to your account.</p>`;
    $('#copy-registration-link').onclick = async () => { try { await navigator.clipboard.writeText(link); $('#copy-registration-link').textContent = 'Copied'; } catch { $('#teacher-registration-url').select(); document.execCommand('copy'); $('#copy-registration-link').textContent = 'Copied'; } };
  };
  $('#exercise-section').onchange = fillImportSubsections;
  $('#manual-position').onclick = () => openPositionEditor();
  listClasses();
  listStudents();
  let previewChapters = null, previewSource = '';
  const sourceKey = () => JSON.stringify([$('#url').value.trim(), $('#pgn').value.trim()]);
  const loadImport = async () => {
    const key = sourceKey();
    if (previewChapters && previewSource === key) return previewChapters;
    let text = $('#pgn').value.trim();
    if (!text) {
      const id = $('#url').value.match(/study\/([A-Za-z0-9]{8})/)?.[1];
      if (!id) throw new Error('No study ID found in the URL');
      const r = await fetch(`https://lichess.org/api/study/${id}.pgn`);
      if (!r.ok) throw new Error(`Lichess returned ${r.status} (private study? paste the PGN instead)`);
      text = await r.text();
    }
    const chapters = text.trim().split(/\n\s*\n(?=\[Event )/).map(parseChapter).filter(Boolean).map(c => ({ ...c, id: crypto.randomUUID() }));
    if (!chapters.length) throw new Error('No readable chapters found');
    previewChapters = chapters; previewSource = key;
    return chapters;
  };
  const showPreview = chapters => {
    const panel = $('#import-preview'); panel.innerHTML = '';
    chapters.forEach(c => {
      const row = document.createElement('div'); row.className = 'import-position-preview';
      row.innerHTML = `<b>${esc(c.title)}</b><p>Side to move: ${c.fen.split(' ')[1] === 'b' ? 'Black' : 'White'}</p><div class="board small"></div><label>Board orientation <select class="preview-orientation"><option value="white">White at bottom</option><option value="black">Black at bottom</option></select></label> <button type="button" class="preview-flip">Flip board</button><label>Student plays <select class="preview-side"><option value="white">White</option><option value="black">Black</option></select></label>`;
      panel.append(row);
      const board = Chessground(row.querySelector('.board'), { fen: c.fen, orientation: c.orientation, viewOnly: true });
      const orientation = row.querySelector('.preview-orientation'), side = row.querySelector('.preview-side');
      orientation.value = c.orientation; side.value = c.student_color;
      orientation.onchange = () => { c.orientation = orientation.value; board.set({ orientation: c.orientation }); };
      side.onchange = () => { c.student_color = side.value; };
      row.querySelector('.preview-flip').onclick = () => { orientation.value = orientation.value === 'white' ? 'black' : 'white'; orientation.onchange(); };
    });
  };
  $('#preview-import').onclick = async () => {
    const msg = $('#imsg'); msg.textContent = 'Loading…';
    try { showPreview(await loadImport()); msg.textContent = 'Review the positions before importing.'; }
    catch (e) { msg.textContent = e.message; }
  };
  $('#imp').onclick = async () => {
    const imsg = $('#imsg'); imsg.textContent = 'Importing…';
    try {
      const parsed = await loadImport();
      const section = $('#exercise-section').value;
      const subsection = $('#exercise-subsection').value;
      const extra = subsection ? { section, subsection_id: subsection } : { section };
      const { error } = await sb.from('exercises').insert(parsed.map(({ variations, orientation, ...row }) => ({ ...row, board_orientation: orientation, ...extra })));
      if (error) throw error;
      const varRows = parsed.flatMap((c) => c.variations.map((v) => ({ exercise_id: c.id, name: v.name, moves: v.moves })));
      let note = '';
      if (varRows.length) {
        const { error: vError } = await sb.from('variations').insert(varRows);
        note = vError
          ? ` The variations could not be saved (${vError.message}). Has the variations SQL migration been run?`
          : ` Saved ${varRows.length} variation(s).`;
      }
      imsg.textContent = `Imported ${parsed.length} chapter(s).${note}`; listExercises();
    } catch (e) { imsg.textContent = e.message; }
  };
  listExercises();
}

async function listClasses() {
  const box = $('#class-manager');
  if (!box) return;
  const [{ data: classes, error: classError }, { data: students, error: studentError }] = await Promise.all([
    sb.from('chess_classes').select('*').order('name'),
    sb.rpc('list_students')
  ]);
  if (!box.isConnected) return;
  if (classError || studentError) {
    box.innerHTML = `<p class="muted">Class management needs the new database migration. ${esc(classError?.message || studentError?.message || '')}</p>`;
    return;
  }
  const { data: roles, error: roleError } = await sb.from('user_roles').select('user_id, username, class_id').eq('role', 'student');
  if (roleError) { box.textContent = roleError.message; return; }
  const roleById = Object.fromEntries((roles || []).map(r => [r.user_id, r]));
  box.innerHTML = `<div class="class-create"><input id="class-name" maxlength="60" placeholder="New class name"><button id="create-class">Create class</button></div>
    <div class="class-list">${(classes || []).map(c => `<div class="class-card class-card-clickable" data-class="${c.id}" role="button" tabindex="0" aria-label="View students in ${esc(c.name)}"><div><b>${esc(c.name)}</b> <span class="muted">${(students || []).filter(st => roleById[st.user_id]?.class_id === c.id).length} students</span><span class="class-open-hint">View students →</span></div><div class="class-actions"><button data-rename="${c.id}">Rename</button><button data-delete="${c.id}">Delete</button></div></div>`).join('') || '<p class="muted">No classes created yet.</p>'}</div><div id="class-detail" aria-live="polite"></div>`;
  const showClass = (classId) => {
    const c = classes.find(x => x.id === classId); if (!c) return;
    const members = (students || []).filter(st => roleById[st.user_id]?.class_id === c.id);
    const detail = $('#class-detail');
    detail.innerHTML = `<div class="class-detail-heading"><h3>${esc(c.name)}</h3><span class="muted">${members.length} students</span></div>${members.length ? `<div class="class-student-list">${members.map(st => `<div class="class-student-item"><b>${esc(roleById[st.user_id]?.username || st.full_name || st.email)}</b><span class="muted">${esc(st.email || '')}</span></div>`).join('')}</div>` : '<p class="muted">No students are assigned to this class yet. Assign students from the Student Accounts tab.</p>'}`;
    detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  box.querySelectorAll('[data-class]').forEach(card => {
    card.onclick = (event) => { if (event.target.closest('button')) return; showClass(card.dataset.class); };
    card.onkeydown = (event) => { if ((event.key === 'Enter' || event.key === ' ') && !event.target.closest('button')) { event.preventDefault(); showClass(card.dataset.class); } };
  });
  $('#create-class').onclick = async () => {
    const name = $('#class-name').value.trim(); if (!name) return $('#class-name').focus();
    const { error } = await sb.from('chess_classes').insert({ name });
    if (error) alert('Could not create class: ' + error.message); else listClasses();
  };
  box.querySelectorAll('[data-rename]').forEach(b => b.onclick = async (event) => { event.stopPropagation();
    const c = classes.find(x => x.id === b.dataset.rename); const name = prompt('Rename class', c.name)?.trim();
    if (!name) return; const { error } = await sb.from('chess_classes').update({ name }).eq('id', c.id);
    if (error) alert(error.message); else listClasses();
  });
  box.querySelectorAll('[data-delete]').forEach(b => b.onclick = async (event) => { event.stopPropagation();
    const c = classes.find(x => x.id === b.dataset.delete);
    if (!confirm(`Delete class "${c.name}"? Students will become unassigned. Exercise visibility rules for this class will also be removed.`)) return;
    const { error: visibilityError } = await sb.from('exercise_visibility').delete().eq('target_type', 'class').eq('target_id', c.id);
    if (visibilityError) { alert('Could not remove class visibility rules: ' + visibilityError.message); return; }
    const { error } = await sb.from('chess_classes').delete().eq('id', c.id);
    if (error) alert(error.message); else { listClasses(); listStudents(); listExercises(); }
  });
  // Keep the latest class and membership data for the student assignment selectors.
  window.__chessClasses = classes || [];
  window.__chessStudentRoles = roleById;
}

async function listStudents() {
  const box = $('#students');
  const { data, error } = await sb.rpc('list_students');
  if (!box.isConnected) return;
  if (error) { box.innerHTML = `<p class="muted">Approval is not set up (${esc(error.message)}). Run supabase-student-approval-migration.sql.</p>`; return; }
  const [{ data: roles }, { data: classes }] = await Promise.all([
    sb.from('user_roles').select('user_id, username, class_id').eq('role', 'student'),
    sb.from('chess_classes').select('id, name').order('name')
  ]);
  const roleById = Object.fromEntries((roles || []).map(r => [r.user_id, r]));
  const classOptions = `<option value="">Unassigned</option>` + (classes || []).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  const waiting = data.filter((st) => !st.approved).length;
  box.innerHTML = `<p>${waiting} waiting for approval <button id="refresh-students">Refresh</button></p>`
    + data.map((st) => { const r = roleById[st.user_id] || {}; return `<div class="exercise-row student-account-row" data-id="${st.user_id}"><div class="student-account-info"><b>${esc(r.username || st.full_name || st.email)}</b><span class="exercise-side-label">${esc(st.email)}</span></div><label class="student-class-select-label">Class <select data-class-select><option value="">Unassigned</option>${(classes || []).map(c => `<option value="${c.id}" ${r.class_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>${st.approved ? '<button data-act="revoke">Remove access</button>' : '<button data-act="approve">Approve</button><button data-act="reject">Reject</button>'}</div>`; }).join('');
  $('#refresh-students').onclick = () => { listClasses(); listStudents(); };
  box.querySelectorAll('[data-class-select]').forEach(select => select.onchange = async () => {
    const id = select.closest('[data-id]').dataset.id; select.disabled = true;
    const { error } = await sb.from('user_roles').update({ class_id: select.value || null }).eq('user_id', id);
    select.disabled = false;
    if (error) { alert('Could not assign class: ' + error.message); listStudents(); }
    else listClasses();
  });
  box.querySelectorAll('button[data-act]').forEach((b) => {
    b.onclick = async () => {
      const id = b.closest('[data-id]').dataset.id, act = b.dataset.act;
      if (act === 'reject' && !confirm('Reject and delete this account?')) return;
      if (act === 'revoke' && !confirm('Remove this student’s access?')) return;
      b.disabled = true;
      const { error: actError } = act === 'reject'
        ? await sb.rpc('reject_student', { student_id: id })
        : await sb.rpc('set_student_approval', { student_id: id, is_approved: act === 'approve' });
      if (actError) alert('Could not update the student: ' + actError.message);
      listStudents();
    };
  });
}

async function listExercises() {
  const [{ data }, { data: subData, error: subError }] = await Promise.all([
    sb.from('exercises').select('*').order('created_at'),
    sb.from('subsections').select('*').order('created_at'),
  ]);
  const box = $('#exs');
  teacherSubsections = subData || [];
  fillImportSubsections();
  const section = teacherSelectedSection;
  const label = SECTIONS.find(([key]) => key === section)[1];
  box.innerHTML = `<nav class="section-tabs teacher-section-tabs" aria-label="Exercise sections">${SECTIONS.map(([key, name]) => `<button type="button" class="section-tab ${section === key ? 'active' : ''}" data-section="${key}">${name}</button>`).join('')}</nav>
    <section class="exercise-section"><h2>${label}</h2>
    ${subError ? `<p class="muted">Subsections are unavailable (${esc(subError.message)}). Run supabase-subsections-migration.sql.</p>` : `<div class="subsection-add"><input id="new-sub" maxlength="60" placeholder="New subsection in ${label}"><button id="add-sub">Add subsection</button></div>`}
    <div class="teacher-exercise-grid" id="teacher-exercise-grid"></div></section>`;
  box.querySelectorAll('.section-tab').forEach((button) => {
    button.onclick = () => { teacherSelectedSection = button.dataset.section; listExercises(); };
  });
  const addButton = $('#add-sub');
  if (addButton) addButton.onclick = async () => {
    const name = $('#new-sub').value.trim();
    if (!name) return $('#new-sub').focus();
    addButton.disabled = true;
    const { error } = await sb.from('subsections').insert({ section, name });
    if (error) { alert('Could not add the subsection: ' + error.message); addButton.disabled = false; }
    else listExercises();
  };
  const grid = $('#teacher-exercise-grid');
  const exercises = (data || []).filter((ex) => (ex.section || 'opening') === section);
  const groups = groupBySubsection(exercises, teacherSubsections, section);
  if (!exercises.length && groups.length === 1) {
    grid.innerHTML = '<p class="muted">No exercises in this section yet.</p>';
    return;
  }
  // One dropdown moves an exercise to any section or subsection.
  const places = SECTIONS.map(([key, name]) => `<option value="${key}|">${name}</option>` + teacherSubsections
    .filter((s) => s.section === key)
    .map((s) => `<option value="${key}|${s.id}">${name} › ${esc(s.name)}</option>`).join('')).join('');

  groups.forEach(({ sub, items }) => {
    if (sub !== undefined) {
      const head = document.createElement('div');
      head.className = 'subsection-head';
      head.innerHTML = `<h3 class="subsection-title">${esc(sub?.name || 'General')}</h3>${sub ? '<button class="r">Rename</button><button class="x">Remove</button>' : ''}`;
      if (sub) {
        head.querySelector('.r').onclick = async () => {
          const name = prompt('New subsection name', sub.name)?.trim().slice(0, 60);
          if (!name) return;
          const { error } = await sb.from('subsections').update({ name }).eq('id', sub.id);
          if (error) alert('Could not rename: ' + error.message); else listExercises();
        };
        head.querySelector('.x').onclick = async () => {
          if (!confirm(`Remove "${sub.name}"? Its exercises are kept and move to General.`)) return;
          const { error } = await sb.from('subsections').delete().eq('id', sub.id);
          if (error) alert('Could not remove: ' + error.message); else listExercises();
        };
      }
      grid.append(head);
      if (!items.length) grid.insertAdjacentHTML('beforeend', '<p class="muted">No exercises here yet.</p>');
    }
    items.forEach((ex) => {
      const row = document.createElement('div');
      row.className = 'exercise-row teacher-row';
      row.innerHTML = `<b>${esc(ex.title)}</b><select class="exercise-section-select" aria-label="Location of ${esc(ex.title)}">${places}</select><select class="exercise-side-select" aria-label="Student plays as for ${esc(ex.title)}"><option value="white">Student: White</option><option value="black">Student: Black</option></select><select class="exercise-orientation-select" aria-label="Board orientation"><option value="white">Board: White</option><option value="black">Board: Black</option></select><button class="o">Attempts</button><button class="v">Variations</button><button class="edit-position">Edit position</button><button class="visibility-btn">Visibility</button><button class="d">Delete</button>`;
      const placeSelect = row.querySelector('.exercise-section-select');
      const sideSelect = row.querySelector('.exercise-side-select');
      sideSelect.value = ex.student_color || 'white';
      sideSelect.onchange = async () => {
        sideSelect.disabled = true;
        const { error } = await sb.from('exercises').update({ student_color: sideSelect.value }).eq('id', ex.id);
        sideSelect.disabled = false;
        if (error) { alert('Could not update the student side: ' + error.message); sideSelect.value = ex.student_color || 'white'; }
        else ex.student_color = sideSelect.value;
      };
      const orientationSelect = row.querySelector('.exercise-orientation-select');
      orientationSelect.value = ex.board_orientation || ex.student_color || 'white';
      orientationSelect.onchange = async () => {
        orientationSelect.disabled = true;
        const { error } = await sb.from('exercises').update({ board_orientation: orientationSelect.value }).eq('id', ex.id);
        orientationSelect.disabled = false;
        if (error) { alert('Could not update board orientation: ' + error.message); orientationSelect.value = ex.board_orientation || ex.student_color || 'white'; }
        else ex.board_orientation = orientationSelect.value;
      };
      const current = `${section}|${sub?.id || ''}`;
      placeSelect.value = current;
      placeSelect.onchange = async () => {
        placeSelect.disabled = true;
        const [newSection, subId] = placeSelect.value.split('|');
        const change = subError ? { section: newSection } : { section: newSection, subsection_id: subId || null };
        const { error } = await sb.from('exercises').update(change).eq('id', ex.id);
        if (error) { alert('Could not move the exercise: ' + error.message); placeSelect.value = current; placeSelect.disabled = false; }
        else listExercises();
      };
      if (section === 'opening') row.querySelector('.edit-position').remove();
      else row.querySelector('.edit-position').onclick = () => openPositionEditor(ex);
      row.querySelector('.visibility-btn').onclick = () => manageExerciseVisibility(ex, row);
      if (section === 'opening') row.querySelector('.o').remove();
      else row.querySelector('.o').onclick = () => results(ex);
      row.querySelector('.v').onclick = () => variationEditor(ex);
      row.querySelector('.d').onclick = async () => {
        if (confirm(`Delete "${ex.title}" and all its attempts?`)) { await sb.from('exercises').delete().eq('id', ex.id); listExercises(); }
      };
      grid.append(row);
    });
  });
}


async function manageExerciseVisibility(ex, row) {
  // The panel is inserted after the exercise row, so check its next sibling.
  const existing = row.nextElementSibling;
  if (existing?.classList.contains('visibility-panel')) { existing.remove(); return; }
  const panel = document.createElement('div'); panel.className = 'visibility-panel'; panel.textContent = 'Loading visibility settings…'; row.after(panel);
  const [{ data: classes, error: ce }, { data: students, error: se }, { data: allowed, error: he }, { data: roles }] = await Promise.all([
    sb.from('chess_classes').select('*').order('name'),
    sb.rpc('list_students'),
    sb.from('exercise_visibility').select('*').eq('exercise_id', ex.id),
    sb.from('user_roles').select('user_id, username, class_id').eq('role', 'student')
  ]);
  if (ce || se || he) { panel.textContent = `Could not load visibility settings: ${ce?.message || se?.message || he?.message}`; return; }
  const roleMap = Object.fromEntries((roles || []).map(r => [r.user_id, r]));
  const isAllowed = (kind, id) => (allowed || []).some(v => v.target_type === kind && v.target_id === id);
  panel.innerHTML = `<h4>Show “${esc(ex.title)}” to</h4><p class="muted">Exercises are hidden from all students by default. Select the classes or individual students who can access this exercise.</p>
    <div class="visibility-targets"><div><b>Classes</b>${(classes || []).map(c => `<label><input type="checkbox" data-kind="class" data-id="${c.id}" ${isAllowed('class',c.id)?'checked':''}> ${esc(c.name)}</label>`).join('') || '<span class="muted">No classes</span>'}</div>
    <div><b>Individual students</b>${(students || []).map(st => `<label><input type="checkbox" data-kind="student" data-id="${st.user_id}" ${isAllowed('student',st.user_id)?'checked':''}> ${esc(roleMap[st.user_id]?.username || st.full_name || st.email)}</label>`).join('')}</div></div>
    <small class="muted">Tick a box to allow access; untick it to remove access.</small>`;
  panel.querySelectorAll('input[type=checkbox]').forEach(input => input.onchange = async () => {
    input.disabled = true;
    const payload = { exercise_id: ex.id, target_type: input.dataset.kind, target_id: input.dataset.id };
    const result = input.checked
      ? await sb.from('exercise_visibility').upsert(payload, { onConflict: 'exercise_id,target_type,target_id' })
      : await sb.from('exercise_visibility').delete().eq('exercise_id', ex.id).eq('target_type', input.dataset.kind).eq('target_id', input.dataset.id);
    input.disabled = false;
    if (result.error) { alert('Could not update visibility: ' + result.error.message); input.checked = !input.checked; }
  });
}

let watchedStudent = '';
async function results(ex) {
  $('#res').innerHTML = `<h2>${esc(ex.title)} — student attempts</h2><label>Watch student <select id="watch-student"></select></label> <button type="button" id="del-student" hidden></button><div class="row"><div><div id="vb" class="board small"></div><div class="var-controls"><button type="button" id="at-start" title="Start">⏮</button><button type="button" id="at-prev" title="Back">◀</button><button type="button" id="at-next" title="Forward">▶</button><button type="button" id="at-end" title="End">⏭</button></div></div><div id="att">Loading…</div></div>`;
  const view = Chessground($('#vb'), { fen: ex.fen, orientation: ex.board_orientation || ex.student_color || 'white', viewOnly: true });
  const rows = [];
  const picker = $('#watch-student');
  // Show the chosen student's latest position on the board.
  let cursor = null; // { id: attempt id, i: move index, -1 = start }
  const movesOf = (id) => rows.filter((r) => r.attempt_id === id && r.action !== 'undo');
  const latestId = () => rows.filter((r) => !watchedStudent || r.student === watchedStudent).at(-1)?.attempt_id;
  const showMove = (id, i) => {
    const moves = movesOf(id);
    i = Math.max(-1, Math.min(moves.length - 1, i));
    cursor = { id, i };
    view.set({ fen: i < 0 ? ex.fen : moves[i].fen_after });
  };
  const step = (to) => {
    const id = cursor?.id || latestId();
    if (!id) return;
    const end = movesOf(id).length - 1;
    showMove(id, to(cursor ? cursor.i : end, end));
  };
  $('#at-start').onclick = () => step(() => -1);
  $('#at-prev').onclick = () => step((i) => i - 1);
  $('#at-next').onclick = () => step((i) => i + 1);
  $('#at-end').onclick = () => step((i, end) => end);
  // Deletes matching rows of this exercise, then removes them from the screen.
  const remove = async (column, value, question) => {
    if (!confirm(question)) return;
    const { data: gone, error } = await sb.from('moves').delete().eq('exercise_id', ex.id).eq(column, value).select('attempt_id');
    if (error || !gone?.length) return alert('Could not delete: ' + (error?.message || 'nothing was removed. Has supabase-delete-attempts-migration.sql been run?'));
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i][column] === value) rows.splice(i, 1);
    cursor = null;
    view.set({ fen: ex.fen });
    draw(); follow();
  };
  $('#del-student').onclick = () => remove('student', watchedStudent, `Delete all attempts by ${watchedStudent} on "${ex.title}"? This cannot be undone.`);
  const follow = () => {
    if (!watchedStudent) return;
    cursor = null;
    const last = rows.filter((r) => r.student === watchedStudent).at(-1);
    view.set({ fen: last?.fen_after || ex.fen });
  };
  const draw = () => {
    const names = [...new Set([...rows.map((r) => r.student), watchedStudent].filter(Boolean))].sort((x, y) => x.localeCompare(y));
    picker.innerHTML = '<option value="">All students</option>' + names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    picker.value = watchedStudent;
    const delAll = $('#del-student');
    delAll.hidden = !rows.some((r) => r.student === watchedStudent);
    delAll.textContent = `Delete all of ${watchedStudent}’s attempts here`;
    const g = {};
    rows.filter((r) => !watchedStudent || r.student === watchedStudent).forEach((r) => (g[r.attempt_id] ||= []).push(r));
    $('#att').innerHTML = Object.values(g).reverse().map((a) => {
      a.sort((x, y) => new Date(x.created_at) - new Date(y.created_at));
      const moves = a.filter((m) => m.action !== 'undo');
      const undos = a.filter((m) => m.action === 'undo');
      const moveRows = [];
      for (let i = 0; i < moves.length; i += 2) {
        const number = Math.floor(i / 2) + 1;
        const button = (m) => m ? `<button class="mv ${m.engine ? 'eng' : m.correct === false ? 'bad' : m.correct ? 'good' : ''}" data-id="${esc(m.attempt_id)}" data-i="${moves.indexOf(m)}">${esc(m.san)}</button>` : '<span></span>';
        moveRows.push(`<div class="teacher-move-row"><b>${number}.</b>${button(moves[i])}${button(moves[i + 1])}</div>`);
      }
      const undoDetails = undos.map((u) => {
        const target = moves.find((m) => m.move_key && m.move_key === u.target_move_key);
        if (!target) return '<div class="undo-event">↶ A move was taken back (move details unavailable).</div>';
        const ply = Number.isInteger(Number(target.ply)) ? Number(target.ply) : 0;
        const moveNo = Math.floor(ply / 2) + 1;
        const side = ply % 2 === 0 ? 'White' : 'Black';
        return `<div class="undo-event">↶ Move removed: ${side} move ${moveNo} — <b>${esc(target.san)}</b></div>`;
      }).join('');
      return `<div class="att"><b>${esc(a[0].student)}</b> <small>${new Date(a[0].created_at).toLocaleString()}</small> <button type="button" class="del-att" data-id="${esc(a[0].attempt_id)}">Delete attempt</button><div class="teacher-move-list">${moveRows.join('')}</div>${undoDetails}</div>`;
    }).join('') || (watchedStudent ? 'No attempts from this student on this exercise yet.' : 'No attempts yet.');
    document.querySelectorAll('.del-att').forEach((b) => (b.onclick = () => remove('attempt_id', b.dataset.id, 'Delete this attempt? This cannot be undone.')));
    document.querySelectorAll('.mv').forEach((b) => (b.onclick = () => showMove(b.dataset.id, Number(b.dataset.i))));
  };
  picker.onchange = () => { watchedStudent = picker.value; cursor = null; view.set({ fen: ex.fen }); draw(); follow(); };
  const { data } = await sb.from('moves').select('*').eq('exercise_id', ex.id).order('created_at');
  rows.push(...(data || [])); draw(); follow();
  if (chan) sb.removeChannel(chan);
  chan = sb.channel('moves-' + ex.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'moves', filter: `exercise_id=eq.${ex.id}` }, (p) => { rows.push(p.new); draw(); if (p.new.student === watchedStudent) follow(); })
    .subscribe();
}

/* ---------------- Teacher: variation editor ---------------- */
async function variationEditor(ex) {
  if (chan) { sb.removeChannel(chan); chan = null; }
  let ch = new Chess(ex.fen), line = [], pos = 0, editingId = null;
  $('#res').innerHTML = `<h2>${esc(ex.title)} — variations</h2>
    <div class="row">
      <div class="board-wrap"><div id="vb" class="board"></div></div>
      <div class="var-editor">
        <p class="muted">Play moves on the board for either side. Step back along the line (◀) and play a different move to start a new branch.</p>
        <div id="ve-moves" class="var-moves"></div>
        <div class="var-controls"><button type="button" id="ve-start" title="Start">⏮</button><button type="button" id="ve-prev" title="Back">◀</button><button type="button" id="ve-next" title="Forward">▶</button><button type="button" id="ve-end" title="End">⏭</button></div>
        <div><button type="button" id="ve-main">Load main line</button> <button type="button" id="ve-clear">Clear</button></div>
        <label>Name<br><input id="ve-name" maxlength="60" placeholder="e.g. Black plays 3…Bb4"></label>
        <div><button type="button" id="ve-save">Save variation</button> <button type="button" id="ve-cancel" hidden>Cancel editing</button></div>
        <p id="ve-msg" role="status"></p>
        <details class="ve-import"><summary>Add variations from a PGN</summary>
          <textarea id="ve-pgn" placeholder="Paste the study's PGN here. Its variations are added to this exercise."></textarea>
          <button type="button" id="ve-pgn-btn">Add variations from PGN</button>
        </details>
      </div>
    </div>
    <h3>Saved variations</h3><div id="ve-list">Loading…</div>`;
  $('#res').scrollIntoView({ behavior: 'smooth', block: 'start' });
  const msg = (t) => ($('#ve-msg').textContent = t);
  const cg = Chessground($('#vb'), {
    fen: ex.fen, orientation: ex.board_orientation || (ex.student_color === 'black' ? 'black' : 'white'),
    movable: { free: false, events: { after: (from, to) => onMove(from, to) } }
  });

  function renderMoves() {
    const box = $('#ve-moves');
    box.innerHTML = line.length ? numbered(ex.fen, line).map((m) => `${m.prefix ? `<span class="mn">${m.prefix}</span>` : ''}<button type="button" class="vm ${m.idx === pos ? 'active' : ''}" data-pos="${m.idx}">${esc(m.san)}</button>`).join('') : '<span class="muted">No moves yet.</span>';
    box.querySelectorAll('.vm').forEach((b) => { b.onclick = () => go(Number(b.dataset.pos)); });
  }
  function show(last) {
    const over = ch.isGameOver();
    cg.set({ fen: ch.fen(), turnColor: colorName(ch.turn()), check: ch.isCheck(), lastMove: last,
      movable: { color: over ? undefined : colorName(ch.turn()), dests: over ? new Map() : dests(ch) } });
    renderMoves();
  }
  function go(p) {
    pos = Math.max(0, Math.min(line.length, p));
    ch = new Chess(ex.fen);
    let last;
    for (let i = 0; i < pos; i++) {
      try { const m = ch.move(line[i]); last = [m.from, m.to]; } catch { line = line.slice(0, i); pos = i; break; }
    }
    show(last);
  }
  function onMove(from, to) {
    let promotion;
    if (ch.get(from)?.type === 'p' && (to[1] === '8' || to[1] === '1')) promotion = (prompt('Promote to q, r, b or n?', 'q') || 'q')[0].toLowerCase();
    let mv;
    try { mv = ch.move({ from, to, promotion }); } catch { return show(); }
    if (line[pos] === mv.san) pos++;
    else {
      if (pos < line.length) msg('New branch started — the old continuation was replaced.');
      line = line.slice(0, pos); line.push(mv.san); pos = line.length;
    }
    show([from, to]);
  }
  function resetEditing() {
    editingId = null; line = []; $('#ve-name').value = ''; $('#ve-cancel').hidden = true; go(0);
  }

  $('#ve-start').onclick = () => go(0);
  $('#ve-prev').onclick = () => go(pos - 1);
  $('#ve-next').onclick = () => go(pos + 1);
  $('#ve-end').onclick = () => go(line.length);
  $('#ve-main').onclick = () => { line = (ex.solution || []).slice(); go(0); msg('Main line loaded. Step to where you want to branch, then play a different move.'); };
  $('#ve-clear').onclick = () => { resetEditing(); msg(''); };
  $('#ve-cancel').onclick = () => { resetEditing(); msg('Editing cancelled.'); };
  $('#ve-save').onclick = async () => {
    const name = $('#ve-name').value.trim();
    if (!name) return msg('Give the variation a name.');
    if (!line.length) return msg('Play at least one move first.');
    const btn = $('#ve-save'); btn.disabled = true; msg('Saving…');
    const payload = { name, moves: line, updated_at: new Date().toISOString() };
    const { error } = editingId
      ? await sb.from('variations').update(payload).eq('id', editingId)
      : await sb.from('variations').insert({ ...payload, exercise_id: ex.id });
    btn.disabled = false;
    if (error) return msg('Could not save: ' + error.message);
    resetEditing(); msg('Variation saved.'); loadList();
  };

  $('#ve-pgn-btn').onclick = async () => {
    const text = $('#ve-pgn').value.trim();
    if (!text) return msg('Paste a PGN first.');
    const chapters = text.split(/\n\s*\n(?=\[Event )/).map(parseChapter).filter(Boolean);
    const chap = chapters.find((c) => c.fen === ex.fen);
    if (!chap) return msg("No chapter in that PGN starts from this exercise's position.");
    const { data: existing, error: readError } = await sb.from('variations').select('moves').eq('exercise_id', ex.id);
    if (readError) return msg('Could not read saved variations: ' + readError.message);
    const have = new Set((existing || []).map((v) => v.moves.join(' ')));
    have.add((ex.solution || []).join(' '));
    const fresh = chap.variations.filter((v) => !have.has(v.moves.join(' ')));
    if (!fresh.length) return msg('No new variations found in that PGN.');
    const { error } = await sb.from('variations').insert(fresh.map((v) => ({ ...v, exercise_id: ex.id })));
    if (error) return msg('Could not save: ' + error.message);
    $('#ve-pgn').value = ''; msg(`Added ${fresh.length} variation(s).`); loadList();
  };

  async function loadList() {
    const box = $('#ve-list');
    const { data, error } = await sb.from('variations').select('*').eq('exercise_id', ex.id).order('created_at');
    if (error) { box.textContent = 'Could not load variations: ' + error.message + ' (has the variations SQL migration been run?)'; return; }
    if (!data.length) { box.innerHTML = '<p class="muted">No saved variations yet.</p>'; return; }
    box.innerHTML = '';
    data.forEach((v) => {
      const item = document.createElement('div');
      item.className = 'var-item';
      const text = numbered(ex.fen, v.moves).map((m) => `${m.prefix} ${m.san}`.trim()).join(' ');
      item.innerHTML = `<b>${esc(v.name)}</b><span class="var-text">${esc(text)}</span><button type="button" class="e">Edit</button><button type="button" class="d">Delete</button>`;
      item.querySelector('.e').onclick = () => {
        editingId = v.id; line = v.moves.slice(); $('#ve-name').value = v.name; $('#ve-cancel').hidden = false;
        go(line.length); msg(`Editing "${v.name}".`);
      };
      item.querySelector('.d').onclick = async () => {
        if (!confirm(`Delete variation "${v.name}"?`)) return;
        const { error: delError } = await sb.from('variations').delete().eq('id', v.id);
        if (delError) return msg('Could not delete: ' + delError.message);
        if (editingId === v.id) resetEditing();
        loadList();
      };
      box.append(item);
    });
  }
  renderMoves();
  loadList();
}
