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

if (location.hash === '#teacher') teacher(); else student();

/* ---------------- Student ---------------- */
async function student() {
  app.innerHTML = `<h1>Chess practice</h1><label>Your name <input id="name" maxlength="40"></label><div id="list">Loading…</div>`;
  $('#name').value = localStorage.getItem('name') || '';
  const { data, error } = await sb.from('exercises').select('*').order('created_at');
  const list = $('#list');
  if (error) return (list.textContent = error.message);
  list.innerHTML = data.length ? '' : 'No exercises yet.';
  data.forEach((ex) => {
    const b = document.createElement('button');
    b.textContent = ex.title;
    b.onclick = () => {
      const n = $('#name').value.trim();
      if (!n) return $('#name').focus();
      localStorage.setItem('name', n);
      play(ex, n);
    };
    list.append(b);
  });
}

function play(ex, name) {
  const ch = new Chess(ex.fen), me = ch.turn(), attempt = crypto.randomUUID(), sol = ex.solution || [];
  let ply = 0, busy = false;
  app.innerHTML = `<button id="back">← Back</button><h2>${esc(ex.title)}</h2><p>You play ${colorName(me)}.</p><div id="board" class="board"></div><p id="msg"></p>`;
  $('#back').onclick = student;
  const msg = (t) => ($('#msg').textContent = t);
  const cg = Chessground($('#board'), { fen: ch.fen(), orientation: colorName(me), movable: { free: false, events: { after: onMove } } });
  const sync = (last) => {
    const mine = ch.turn() === me && !ch.isGameOver() && !busy;
    cg.set({ fen: ch.fen(), turnColor: colorName(ch.turn()), check: ch.inCheck(), lastMove: last,
      movable: { color: mine ? colorName(me) : undefined, dests: mine ? dests(ch) : new Map() } });
  };
  sync();
  function onMove(from, to) {
    let promotion;
    if (ch.get(from).type === 'p' && (to[1] === '8' || to[1] === '1'))
      promotion = (prompt('Promote to q, r, b or n?', 'q') || 'q')[0].toLowerCase();
    let mv;
    try { mv = ch.move({ from, to, promotion }); } catch { return sync(); }
    const ok = sol.length ? mv.san === sol[ply] : null;
    sb.from('moves').insert({ attempt_id: attempt, exercise_id: ex.id, student: name, ply, san: mv.san, fen_after: ch.fen(), correct: ok });
    ply++;
    if (ok === false) {
      busy = true; sync([from, to]); msg('Not the study move — try again.');
      setTimeout(() => { ch.undo(); ply--; busy = false; sync(); }, 1000);
      return;
    }
    sync([from, to]);
    if (ch.isGameOver()) return msg(ch.isCheckmate() ? 'Checkmate!' : 'Game over.');
    if (ok === true && ply >= sol.length) return msg('Line complete — well done!');
    if (ok === true) {
      msg('Correct!'); busy = true; sync([from, to]);
      setTimeout(() => {
        const r = ch.move(sol[ply++]); busy = false; sync([r.from, r.to]);
        if (ply >= sol.length) msg('Line complete — well done!');
      }, 500);
    } else msg('');
  }
}

/* ---------------- Teacher ---------------- */
function login() {
  app.innerHTML = `<h1>Teacher sign in</h1><input id="em" type="email" placeholder="Email"><br><input id="pw" type="password" placeholder="Password"><br><button id="go">Sign in</button><p id="err"></p>`;
  $('#go').onclick = async () => {
    const { error } = await sb.auth.signInWithPassword({ email: $('#em').value, password: $('#pw').value });
    if (error) $('#err').textContent = error.message; else teacher();
  };
}

function parseChapter(pgn) {
  const c = new Chess();
  try { c.loadPgn(pgn); } catch { return null; }
  const h = c.header();
  return { title: h.ChapterName || h.Event || 'Chapter', fen: h.FEN || new Chess().fen(), solution: c.history() };
}

let chan;
async function teacher() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return login();
  app.innerHTML = `<h1>Teacher</h1><button id="out">Sign out</button>
    <h2>Import from a Lichess study</h2>
    <input id="url" placeholder="https://lichess.org/study/XXXXXXXX"><br>
    <textarea id="pgn" placeholder="…or paste PGN here (needed for private studies)"></textarea><br>
    <button id="imp">Import</button> <span id="imsg"></span>
    <h2>Exercises</h2><div id="exs"></div><div id="res"></div>`;
  $('#out').onclick = async () => { await sb.auth.signOut(); login(); };
  $('#imp').onclick = async () => {
    const imsg = $('#imsg'); imsg.textContent = 'Importing…';
    try {
      let text = $('#pgn').value.trim();
      if (!text) {
        const id = $('#url').value.match(/study\/([A-Za-z0-9]{8})/)?.[1];
        if (!id) throw new Error('No study ID found in the URL');
        const r = await fetch(`https://lichess.org/api/study/${id}.pgn`);
        if (!r.ok) throw new Error(`Lichess returned ${r.status} (private study? paste the PGN instead)`);
        text = await r.text();
      }
      const rows = text.trim().split(/\n\s*\n(?=\[Event )/).map(parseChapter).filter(Boolean);
      if (!rows.length) throw new Error('No readable chapters found');
      const { error } = await sb.from('exercises').insert(rows);
      if (error) throw error;
      imsg.textContent = `Imported ${rows.length} chapter(s).`; listExercises();
    } catch (e) { imsg.textContent = e.message; }
  };
  listExercises();
}

async function listExercises() {
  const { data } = await sb.from('exercises').select('*').order('created_at');
  const box = $('#exs'); box.innerHTML = '';
  (data || []).forEach((ex) => {
    const row = document.createElement('div');
    row.innerHTML = `<button class="o">${esc(ex.title)}</button><button class="d">Delete</button>`;
    row.querySelector('.o').onclick = () => results(ex);
    row.querySelector('.d').onclick = async () => {
      if (confirm(`Delete "${ex.title}" and all its attempts?`)) { await sb.from('exercises').delete().eq('id', ex.id); listExercises(); }
    };
    box.append(row);
  });
}

async function results(ex) {
  $('#res').innerHTML = `<h2>${esc(ex.title)} — student attempts</h2><div class="row"><div id="vb" class="board small"></div><div id="att">Loading…</div></div>`;
  const view = Chessground($('#vb'), { fen: ex.fen, viewOnly: true });
  const rows = [];
  const draw = () => {
    const g = {};
    rows.forEach((r) => (g[r.attempt_id] ||= []).push(r));
    $('#att').innerHTML = Object.values(g).reverse().map((a) => {
      a.sort((x, y) => x.ply - y.ply);
      return `<div class="att"><b>${esc(a[0].student)}</b> <small>${new Date(a[0].created_at).toLocaleString()}</small><div>${
        a.map((m) => `<button class="mv ${m.correct === false ? 'bad' : m.correct ? 'good' : ''}" data-fen="${esc(m.fen_after)}">${esc(m.san)}</button>`).join('')}</div></div>`;
    }).join('') || 'No attempts yet.';
    document.querySelectorAll('.mv').forEach((b) => (b.onclick = () => view.set({ fen: b.dataset.fen })));
  };
  const { data } = await sb.from('moves').select('*').eq('exercise_id', ex.id).order('created_at');
  rows.push(...(data || [])); draw();
  if (chan) sb.removeChannel(chan);
  chan = sb.channel('moves-' + ex.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'moves', filter: `exercise_id=eq.${ex.id}` }, (p) => { rows.push(p.new); draw(); })
    .subscribe();
}
