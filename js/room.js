/* Kovly — mode deux téléphones.
   Transport : Supabase Realtime (Broadcast, WebSocket) si js/config.js est rempli, sinon PeerJS (WebRTC).
   Le téléphone qui crée la salle (hôte) tient l'état du jeu et l'envoie à l'autre à chaque changement.
   Les réponses secrètes restent sur l'hôte et ne sont envoyées qu'au moment de la révélation. */
(() => {
'use strict';
const K = window.Kovly;
const { esc, LV, LV_IDS, store, buzz, toast, modal, go } = K;

const CFG = window.KOVLY_CONFIG || {};
const SUPA = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);
const SUPA_SRC = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
const PEER_SRC = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
const PREFIX = 'kovly-salle-';
const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/* Identifiant stable : si l'app est fermée puis rouverte, l'autre téléphone nous reconnaît. */
const myId = localStorage.getItem('kovly:id') || (() => { const id = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('kovly:id', id); return id; })();
/* La salle est sauvegardée sur le téléphone : quitter l'app (pour envoyer le lien, répondre à un message…)
   ne la ferme pas. Au retour, on se reconnecte tout seul. */
const SAVE_KEY = 'kovly:room';
const SAVE_TTL = 12 * 3600 * 1000;
function saveRoom() {
  if (!R) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ code: R.code, host: R.host, me: R.me, names: R.names, s: R.s, priv: R.priv, local: R.local, partnerId: R.partnerId, mixCount: R.mixCount || {}, at: Date.now() })); } catch (e) {}
}
function savedRoom() {
  try { const d = JSON.parse(localStorage.getItem(SAVE_KEY)); if (d && d.code && Date.now() - d.at < SAVE_TTL) return d; } catch (e) {}
  localStorage.removeItem(SAVE_KEY); return null;
}
const forgetRoom = () => localStorage.removeItem(SAVE_KEY);
const myName = () => store.p1 || 'Moi';

let R = null; // { T, host, me, code, names, s, priv, local, online, partnerId }

window.KovlyRoom = {
  active: () => !!R || !!savedRoom(), code: () => (R ? R.code : (savedRoom() || {}).code || ''), transport: () => (SUPA ? 'supabase' : 'peerjs'),
  /* Relié : la salle existe et les deux téléphones se sont déjà rencontrés. */
  linked: () => !!(R && R.s && R.names[0] && R.names[1]),
  partner: () => (R ? R.names[1 - R.me] : ''),
  online: () => !!(R && R.online),
  setMode: (v) => send({ k: 'mode', v }),
  raw: (m) => { if (R && R.T) try { R.T.send(m); } catch (e) {} },
};

/* ---------------- Connexion ----------------
   Supabase Realtime (WebSocket, port 443 : passe sur toutes les 4G et Wi-Fi) si js/config.js est rempli,
   sinon PeerJS (WebRTC direct) en secours. */
const scripts = {};
function loadScript(src) {
  return scripts[src] = scripts[src] || new Promise((res, rej) => {
    const sc = document.createElement('script'); sc.src = src; sc.onload = res;
    sc.onerror = () => { delete scripts[src]; rej(new Error('Impossible de charger le module de connexion. Vérifiez votre connexion Internet.')); };
    document.head.appendChild(sc);
  });
}
const genCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPH[b % ALPH.length]).join('');

async function openTransport(code, host) {
  if (SUPA) {
    await loadScript(SUPA_SRC);
    const client = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: false } });
    const ch = client.channel(`kovly-${code}`, { config: { broadcast: { self: false }, presence: { key: myId } } });
    const T = { alive: true, ready: false, send: (m) => ch.send({ type: 'broadcast', event: 'm', payload: { ...m, from: myId } }),
      close: () => { T.alive = false; try { client.removeChannel(ch); client.realtime.disconnect(); } catch (e) {} } };
    R.T = T;
    ch.on('broadcast', { event: 'm' }, ({ payload }) => { if (T.alive) onMsg(payload); });
    ch.on('presence', { event: 'leave' }, ({ key }) => { if (T.alive && R && key === R.partnerId) partnerLeft(); });
    ch.subscribe((status) => {
      if (!T.alive || !R) return;
      if (status === 'SUBSCRIBED') { T.ready = true; ch.track({ host }); connected(); }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') { T.ready = false; R.online = false; softRender(); reconnectSoon(3000); }
    });
    return;
  }
  await loadScript(PEER_SRC);
  await new Promise((resolve, reject) => {
    const peer = host ? new Peer(PREFIX + code) : new Peer();
    let conn = null;
    R.T = { send: (m) => { if (conn && conn.open) conn.send({ ...m, from: myId }); }, close: () => { try { peer.destroy(); } catch (e) {} } };
    const wireConn = (c) => {
      c.on('open', () => { conn = c; connected(); });
      c.on('data', onMsg);
      c.on('close', () => { if (conn === c) { conn = null; partnerLeft(); } });
    };
    peer.on('open', () => { resolve(); if (!host) wireConn(peer.connect(PREFIX + code, { reliable: true })); });
    peer.on('connection', (c) => {
      if (conn && conn.open) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); }); return; }
      wireConn(c);
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id') return reject(Object.assign(new Error('taken'), { taken: true }));
      if (e.type === 'peer-unavailable') return fail('Code introuvable. Vérifiez-le avec votre partenaire.');
      if (!R || !R.online) fail('Connexion impossible. Vérifiez votre Internet et réessayez.');
    });
  });
}

function connected() {
  if (!R) return;
  if (R.host) { R.T.send({ t: 'here' }); if (R.partnerId) sync(); }
  else R.T.send({ t: 'hello', name: myName() });
}

/* Reconnexion : au retour dans l'app, quand le réseau revient, ou si le canal tombe. */
let reTimer = null; let hiddenAt = 0;
function reconnectSoon(ms = 0) {
  clearTimeout(reTimer);
  reTimer = setTimeout(async () => {
    if (!R) return;
    const old = R.T; R.T = null; R.online = false; R.notesSent = false;
    if (old) try { old.close(); } catch (e) {}
    try { await openTransport(R.code, R.host); } catch (e) { reconnectSoon(5000); }
  }, ms);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (R && (Date.now() - hiddenAt > 2000 || !R.T || !R.T.ready)) reconnectSoon(0);
});
window.addEventListener('online', () => { if (R) reconnectSoon(0); });
/* Tant que l'invité n'a pas de nouvelles de l'hôte, il redit bonjour régulièrement. */
setInterval(() => { if (R && !R.host && R.T && (!R.online || !R.s)) try { R.T.send({ t: 'hello', name: myName() }); } catch (e) {} }, 4000);

function onMsg(m) {
  if (!R || !m) return;
  /* Carnet : notes échangées directement quand les deux téléphones sont ouverts. */
  if (m.t === 'note' || m.t === 'notes') {
    if (!K.Sync || !store.couple || m.couple !== store.couple.id) return;
    K.Sync.merge(m.t === 'note' ? [m.n] : m.list);
    if (m.want) R.T.send({ t: 'notes', list: K.Sync.mine(), couple: store.couple.id });
    return;
  }
  if (R.host) {
    if (m.t === 'hello') {
      if (R.partnerId && R.partnerId !== m.from && R.online) { R.T.send({ t: 'full', to: m.from }); return; }
      const first = !R.names[1];
      R.partnerId = m.from; R.names[1] = String(m.name || 'Partenaire').slice(0, 20); R.online = true;
      if (first) { buzz([30, 40, 30]); toast(`${R.names[1]} a rejoint la salle 💞`); }
      sync();
    } else if (m.from !== R.partnerId) return;
    else if (m.t === 'act') apply(1, m.a);
    else if (m.t === 'bye') partnerLeft();
    return;
  }
  if (m.to && m.to !== myId) return;
  if (m.t === 'here') { R.T.send({ t: 'hello', name: myName() }); return; }
  if (m.t === 'full') return fail('Cette salle est déjà complète (2 joueurs maximum).');
  if (m.t === 'bye') { const who = R.names[0] || 'Votre partenaire'; closeRoom(); forgetRoom(); return ended(`${who} a fermé la salle.`); }
  if (m.t === 'state') {
    const first = !R.s;
    const same = !first && JSON.stringify(m.s) === JSON.stringify(R.s) && JSON.stringify(m.names) === JSON.stringify(R.names);
    const wasOnline = R.online;
    R.partnerId = m.from; R.s = m.s; R.names = m.names; R.online = true;
    if (m.couple && K.Sync) {
      K.Sync.link(m.couple, R.names[0]);
      if (!R.notesSent) { R.notesSent = true; R.T.send({ t: 'notes', list: K.Sync.mine(), couple: m.couple, want: true }); }
    }
    if (same) { if (!wasOnline) softRender(); return; }
    if (first) { buzz([30, 40, 30]); if (location.hash !== '#room') location.hash = 'room'; }
    render();
  }
}

function partnerLeft() {
  if (!R) return;
  R.notesSent = false;
  R.online = false;
  softRender();
}

function busy(msg) {
  K.view(`${K.header('Deux téléphones')}<div class="handoff"><div class="big">📡</div><h2>${msg}</h2><p>Connexion de vos deux téléphones…</p></div>`, { home: leave });
}
function closeRoom() { if (R) { const T = R.T; R = null; if (T) try { T.close(); } catch (e) {} } }
function fail(msg) {
  closeRoom(); forgetRoom();
  K.view(`${K.header('Deux téléphones')}<div class="handoff"><div class="big">😕</div><h2>Oups</h2><p>${esc(msg)}</p>
    <div class="row-btns" style="width:100%;margin-top:12px"><button class="btn ghost" data-a="home">Accueil</button><button class="btn" data-a="retry">Réessayer</button></div></div>`,
  { home: () => go(''), retry: () => roomHome() });
}
function ended(msg) {
  K.view(`${K.header('Deux téléphones')}<div class="handoff"><div class="big">🌙</div><h2>Partie terminée</h2><p>${esc(msg)}</p>
    <button class="btn" data-a="home" style="margin-top:12px">Retour à l’accueil</button></div>`, { home: () => go('') });
}

async function createRoom() {
  busy('Création de la salle…');
  const code = genCode();
  R = { T: null, host: true, me: 0, code, names: [myName(), null], s: { game: 'lobby', sel: { game: 'aov', level: 'doux' }, allowed: ['doux', 'sympa'] }, priv: {}, local: {}, online: false, partnerId: null, mixCount: {} };
  try { await openTransport(code, true); } catch (e) { if (e.taken) { closeRoom(); return createRoom(); } return fail(e.message); }
  if (R) render();
}

async function joinRoom(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) return joinForm('Le code fait 6 caractères.');
  if (R && R.code === code) return render();
  if (R) leaveSilently();
  const sv = savedRoom();
  if (sv && sv.code === code) return resumeRoom(sv);
  R = { T: null, host: false, me: 1, code, names: [null, myName()], s: null, priv: {}, local: {}, online: false, partnerId: null, since: Date.now() };
  saveRoom(); render();
  try { await openTransport(code, false); } catch (e) { return fail(e.message); }
}

async function resumeRoom(sv) {
  R = { ...sv, T: null, online: false, since: Date.now() };
  render();
  try { await openTransport(R.code, R.host); } catch (e) { reconnectSoon(5000); }
}

function send(a) {
  if (R.host) return apply(0, a);
  if (!R.online) toast('Connexion perdue… reconnexion en cours');
  R.T.send({ t: 'act', a });
}
function sync() {
  if (R.partnerId) {
    const couple = K.Sync ? K.Sync.ensureCouple(R.names[1]) : null;
    R.T.send({ t: 'state', s: R.s, names: R.names, to: R.partnerId, couple });
  }
  render();
}

function leaveSilently() { forgetRoom(); if (!R) return; try { R.T && R.T.send({ t: 'bye' }); } catch (e) {} const T = R.T; R = null; setTimeout(() => { try { T && T.close(); } catch (e) {} }, 300); }
function leave() {
  modal(`<h2>Quitter la salle ?</h2><p>La partie s’arrête sur les deux téléphones.</p>
    <div class="stack"><button class="btn block" data-a="yes">Quitter</button><button class="btn ghost block" data-a="no">Rester</button></div>`,
  { yes: (v, el, close) => { close(); leaveSilently(); go(''); }, no: (v, el, close) => close() });
}

/* ---------------- Logique de jeu (exécutée par l'hôte) ---------------- */
const SPICY = (lv) => lv === 'pimente' || lv === 'extreme' || lv === 'mix';
const upTo = (lv) => (lv === 'mix' ? LV_IDS : LV_IDS.slice(0, LV_IDS.indexOf(lv) + 1));
const mixTag = (o, level) => `${LV[o.lv].emoji} ${LV[o.lv].name}${level === 'mix' ? ` · 🎲 ${o.pos}/12` : ''}`;
function nextWyr(s) { const lv = K.pickLv('room-wyr', s.level); s.wyr.lv = lv; s.wyr.pos = posOf('room-wyr', s.level); s.wyr.q = K.draw(`wyr-${lv}`, WYR[lv]); }
const posOf = (key, level) => (level === 'mix' ? (R.mixCount[key] = ((R.mixCount[key] || 0) % 12) + 1) : 0);

function startGame(game, level) {
  const s = R.s; s.game = game; s.level = level; R.priv = {};
  if (game === 'aov') s.aov = { turn: 0, scores: [0, 0], jokers: [3, 3], card: null };
  if (game === 'wyr') { s.wyr = { voted: [false, false], picks: null, agree: 0, total: 0 }; nextWyr(s); R.priv.wyr = [null, null]; }
  if (game === 'match') {
    const lv = upTo(level);
    const idx = K.shuffle(DESIRES.map((d, i) => i).filter((i) => lv.includes(DESIRES[i][0]))).sort((a, b) => LV_IDS.indexOf(DESIRES[a][0]) - LV_IDS.indexOf(DESIRES[b][0]));
    s.match = { items: idx, prog: [0, 0], done: [false, false], result: null }; R.priv.match = [null, null];
  }
  if (game === 'quiz') { s.quiz = { n: 0, subject: 0, q: K.draw('quiz', QUIZ), sent: [false, false], reveal: null, scores: [0, 0] }; R.priv.quiz = [null, null]; }
  if (game === 'perso') s.perso = { types: [null, null], pct: [null, null], prog: [0, 0] };
  if (game === 'topics') s.topics = { q: K.draw('topics-room', Object.entries(TOPICS).flatMap(([c, qs]) => qs.map((q) => [c, q]))) };
  // remet à zéro l'état local des deux côtés
  s.round = (s.round || 0) + 1;
}

function apply(from, a) {
  const s = R.s; if (!a) return;
  switch (a.k) {
    case 'sel': if (a.game) s.sel.game = a.game; if (a.level) s.sel.level = a.level; break;
    case 'start': {
      const { game, level } = s.sel;
      if (SPICY(level) && !s.allowed.includes(level)) s.consent = { level, ok: [false, false], then: { game, level } };
      else startGame(game, level);
      break;
    }
    case 'consent': {
      const c = s.consent; if (!c) break;
      if (!a.v) { s.consent = null; break; }
      c.ok[from] = true;
      if (c.ok[0] && c.ok[1]) {
        s.allowed.push(c.level); if (c.level === 'extreme' || c.level === 'mix') s.allowed.push('pimente', 'extreme', 'mix');
        s.consent = null;
        if (c.then.game) startGame(c.then.game, c.then.level); else if (s.game === 'aov') { s.level = c.level; s.aov.card = null; }
      }
      break;
    }
    case 'lobby': s.game = 'lobby'; s.consent = null; break;
    // Action ou vérité
    case 'aovLevel':
      if (SPICY(a.v) && !s.allowed.includes(a.v)) s.consent = { level: a.v, ok: [false, false], then: {} };
      else { s.level = a.v; s.aov.card = null; }
      break;
    case 'draw': {
      const g = s.aov; if (from !== g.turn) break;
      const type = a.v === 'rand' ? K.pick(['truth', 'dare']) : a.v;
      const lv = K.pickLv('room-aov', s.level);
      g.card = { type, lv, pos: posOf('room-aov', s.level), raw: K.draw(`${type}-${lv}`, type === 'truth' ? K.truths(lv) : K.dares(lv)) };
      break;
    }
    case 'done': case 'joker': {
      const g = s.aov; if (from !== g.turn || !g.card) break;
      if (a.k === 'done') g.scores[g.turn]++; else if (g.jokers[g.turn] > 0) g.jokers[g.turn]--; else break;
      g.card = null; g.turn = 1 - g.turn; break;
    }
    // Tu préfères
    case 'vote': {
      const g = s.wyr; if (g.voted[from]) break;
      R.priv.wyr[from] = +a.v; g.voted[from] = true;
      if (g.voted[0] && g.voted[1]) { g.picks = R.priv.wyr.slice(); g.total++; if (g.picks[0] === g.picks[1]) g.agree++; }
      break;
    }
    case 'wyrNext': nextWyr(s); s.wyr.voted = [false, false]; s.wyr.picks = null; R.priv.wyr = [null, null]; break;
    // Match des envies
    case 'mprog': s.match.prog[from] = +a.v || 0; break;
    case 'mdone': {
      const g = s.match; R.priv.match[from] = a.answers || {}; g.done[from] = true; g.prog[from] = g.items.length;
      if (g.done[0] && g.done[1]) {
        const [A, B] = R.priv.match; const both = [], maybe = [];
        g.items.forEach((i) => { const x = A[i], y = B[i]; if (x === 2 && y === 2) both.push(i); else if (x >= 1 && y >= 1) maybe.push(i); });
        g.result = { both, maybe };
      }
      break;
    }
    // Qui me connaît ?
    case 'qsend': {
      const g = s.quiz; if (g.sent[from] || g.reveal) break;
      R.priv.quiz[from] = String(a.v || '').slice(0, 200); g.sent[from] = true;
      if (g.sent[0] && g.sent[1]) g.reveal = { answer: R.priv.quiz[g.subject], guess: R.priv.quiz[1 - g.subject] };
      break;
    }
    case 'judge': {
      const g = s.quiz; if (from !== g.subject || !g.reveal) break;
      if (a.v) g.scores[1 - g.subject]++;
      g.n++; g.subject = 1 - g.subject; g.q = K.draw('quiz', QUIZ); g.sent = [false, false]; g.reveal = null; R.priv.quiz = [null, null];
      break;
    }
    case 'ptype': s.perso.types[from] = /^[EI][SN][TF][JP]$/.test(a.v) ? a.v : null; s.perso.pct[from] = Array.isArray(a.p) && a.p.length === 4 ? a.p.map((x) => Math.max(0, Math.min(100, +x || 0))) : null; break;
    case 'pprog': s.perso.prog[from] = +a.v || 0; break;
    case 'topicNext': s.topics.q = K.draw('topics-room', Object.entries(TOPICS).flatMap(([c, qs]) => qs.map((q) => [c, q]))); break;
    case 'react': R.s.react = { from, e: a.v, id: Date.now() }; break;
    case 'mode': s.mode = a.v === 'one' ? 'one' : 'two'; s.modeBy = from; break;
  }
  sync();
}

/* ---------------- Rendu ---------------- */
const ROOM_GAMES = [
  ['aov', '🎯', 'Action ou vérité', 'Le défi s’affiche sur les deux écrans.'],
  ['wyr', '⚖️', 'Tu préfères', 'Chacun vote sur son téléphone, révélation simultanée.'],
  ['match', '💘', 'Match des envies', 'Chacun swipe chez soi, seuls les matchs apparaissent.'],
  ['quiz', '🧠', 'Qui me connaît ?', 'L’un répond, l’autre devine, en même temps.'],
  ['perso', '🧬', 'Personnalité', 'Chacun fait le test chez soi, puis votre duo s’affiche.'],
  ['topics', '🗞️', 'De tout et de rien', 'Un sujet de conversation partagé, idéal en appel vidéo.'],
];

function roomHeader(title) {
  return `<div class="topbar">
    <div class="back-title"><button class="icon-btn" data-a="out" aria-label="Retour à l’accueil (la salle reste ouverte)">←</button><h1>${title}</h1></div>
    <span class="room-pill ${R.online ? '' : 'off'}"><i></i>${esc(R.code)}</span>
  </div>`;
}
const other = () => R.names[1 - R.me] || 'Partenaire';
const reactBar = () => `<div class="pills" style="justify-content:center">${['❤️', '😂', '🔥', '😳', '🥰'].map((e) => `<button class="pill" data-a="react" data-v="${e}" aria-label="Envoyer ${e}">${e}</button>`).join('')}</div>`;

let lastReact = 0;
/* Interrupteur Ensemble / À distance : partagé par les deux téléphones. */
function applyMode(mode, changed) {
  const route = location.hash.replace(/^#/, '');
  store.mode = mode;
  if (mode === 'one') { if (!store.p1) store.p1 = R.names[R.me]; store.p2 = R.names[1 - R.me]; }
  K.save();
  if (changed) {
    const by = R.s.modeBy === R.me ? '' : `${R.names[R.s.modeBy] || 'Votre partenaire'} : `;
    toast(mode === 'one' ? `${by}mode Ensemble 👫 — un seul téléphone suffit` : `${by}mode À distance 📱💗📱`);
    buzz([20, 30, 20]);
  }
  if (mode === 'one') { if (route === 'room' || route === '' || route.startsWith('join=')) go(''); }
  else if (changed && route !== 'room') location.hash = 'room';
}

function render() {
  if (!R) return;
  saveRoom();
  if (R.s) {
    const mode = R.s.mode || 'two';
    if (R.lastMode !== mode) { const changed = R.lastMode !== undefined; R.lastMode = mode; applyMode(mode, changed); }
    if (mode === 'one') return; // la salle reste connectée en arrière-plan
  }
  // Ailleurs dans l'app (carnet, réglages…) : la salle vit en arrière-plan sans prendre l'écran.
  if (!/^#(room|join=)/.test(location.hash)) return;
  const ae = document.activeElement;
  const focusId = ae && ae.id && /^(INPUT|TEXTAREA)$/.test(ae.tagName) ? ae.id : null;
  const caret = focusId ? [ae.selectionStart, ae.selectionEnd] : null;
  const vals = {}; document.querySelectorAll('#app input[id], #app textarea[id]').forEach((el) => { vals[el.id] = el.value; });
  const s = R.s;
  if (R.host && !R.names[1]) waiting();
  else if (!s) guestWaiting();
  else if (s.consent) consentView();
  else ({ lobby, aov, wyr, match, quiz, topics, perso }[s.game] || lobby)();
  Object.entries(vals).forEach(([id, v]) => { const el = document.getElementById(id); if (el && !el.value) el.value = v; });
  if (focusId) { const el = document.getElementById(focusId); if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(caret[0], caret[1]); } catch (e) {} } }
  if (s && s.react && s.react.id !== lastReact) {
    if (lastReact && s.react.from !== R.me) floatEmoji(s.react.e);
    lastReact = s.react.id;
  }
}

/* Connexion qui va et vient : on met juste à jour les voyants, sans redessiner l'écran
   (sinon le clavier se ferme et ce qu'on écrit disparaît). */
function softRender() {
  if (!R) return;
  const pill = document.querySelector('.room-pill');
  if (!pill || !R.s || (R.s.mode || 'two') === 'one') return /^#(room|join=)/.test(location.hash) ? render() : undefined;
  pill.classList.toggle('off', !R.online);
  const heart = document.querySelector('.players .heart'); if (heart) heart.textContent = R.online ? '💗' : '…';
  const st = document.querySelectorAll('.players .pl small')[1 - R.me]; if (st && R.me === 0) st.textContent = R.online ? 'connecté·e' : 'déconnecté·e';
  const startBtn = document.querySelector('[data-a=start]'); if (startBtn && R.s.game === 'lobby') startBtn.disabled = !R.online;
}

function floatEmoji(e) {
  buzz(20);
  const d = document.createElement('div'); d.className = 'levelup'; d.innerHTML = `<div style="font-size:90px">${e}</div>`;
  document.body.appendChild(d); setTimeout(() => d.remove(), 1600);
}

function view(html, handlers = {}, level) {
  K.view(html, { leave, out: () => go(''), react: (v) => send({ k: 'react', v }), lobby: () => send({ k: 'lobby' }), setmode: (v) => send({ k: 'mode', v }), async: () => go('carnet'), ...handlers }, level);
}

function shareLink() { return `${location.origin}${location.pathname}#join=${R.code}`; }
async function share() {
  const url = shareLink(); const text = `Rejoins-moi sur Kovly 💞 Code de la salle : ${R.code}`;
  if (navigator.share) { try { await navigator.share({ title: 'Kovly', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copy(`${text}\n${url}`, 'Lien copié ✓');
}
function copy(t, msg) { navigator.clipboard ? navigator.clipboard.writeText(t).then(() => toast(msg), () => toast(t)) : toast(t); }

function waiting() {
  view(`${roomHeader('Votre salle')}
    <p class="muted" style="margin-top:0">Envoyez ce code à votre partenaire. Dès qu’il ou elle rejoint, vous jouez chacun sur votre téléphone.</p>
    <div class="big-code" aria-label="Code de la salle">${esc(R.code)}</div>
    <div class="row-btns" style="margin-top:12px">
      <button class="btn" data-a="share">📤 Partager le lien</button>
      <button class="btn ghost" data-a="copy">⧉ Copier le code</button>
    </div>
    <div class="wait" style="margin-top:20px">En attente de votre partenaire…</div>
    <p class="small muted" style="text-align:center;margin-top:10px">Vous pouvez quitter l’app pour envoyer le lien : la salle reste ouverte et se reconnecte à votre retour.</p>
    <div class="steps" style="margin-top:20px">
      <div><b>1</b><span>📤</span>Envoyez le lien ou le code</div>
      <div><b>2</b><span>📲</span>Il ou elle ouvre Kovly → « Rejoindre »</div>
      <div><b>3</b><span>💗</span>Vous êtes connectés</div>
    </div>`, { share, copy: () => copy(R.code, 'Code copié ✓') });
}

function guestWaiting() {
  const long = Date.now() - (R.since || Date.now()) > 10000;
  view(`${roomHeader('Salle ' + esc(R.code))}
    <div class="handoff"><div class="big">📡</div>
      <h2>${long ? 'En attente de votre partenaire…' : 'Connexion à la salle…'}</h2>
      <p>${long ? 'Votre partenaire a peut-être quitté Kovly un instant. Dès qu’il ou elle revient dans l’app, vous serez connectés automatiquement.' : 'Connexion de vos deux téléphones…'}</p>
      ${long ? '<p class="small muted">Si rien ne se passe, vérifiez le code avec votre partenaire.</p>' : ''}
    </div>`, {});
  if (!long) setTimeout(() => { if (R && !R.s) render(); }, 10500);
}

function modeSwitch(cur) {
  return `<div class="mode-switch" role="group" aria-label="Mode de jeu">
    <button data-a="setmode" data-v="one" aria-pressed="${cur === 'one'}">👫 Ensemble</button>
    <button data-a="setmode" data-v="two" aria-pressed="${cur === 'two'}">📱💗📱 À distance</button>
  </div>`;
}

function lobby() {
  const s = R.s; const sel = s.sel;
  view(`${roomHeader('Salle à deux')}
    <div class="players">
      <div class="pl"><span>📱</span>${esc(R.names[0])}<small>${R.me === 0 ? 'vous' : 'hôte'}</small></div>
      <div class="heart">${R.online ? '💗' : '…'}</div>
      <div class="pl"><span>📱</span>${esc(R.names[1] || '…')}<small>${R.me === 1 ? 'vous' : R.online ? 'connecté·e' : 'déconnecté·e'}</small></div>
    </div>
    ${modeSwitch('two')}
    ${R.online ? '' : `<div class="push-card"><span>📬</span><div><b>${esc(other())} n’est pas connecté·e ?</b><small>Jouez chacun à votre rythme : tu joues maintenant, ${esc(other())} plus tard, puis vous voyez le résultat.</small></div><button class="btn small" data-a="async">Jouer</button></div>`}
    <h2 class="section">Choisissez un jeu</h2>
    <div class="stack">${ROOM_GAMES.map(([id, e, n, d]) => `<button class="game-opt" data-a="g" data-v="${id}" aria-pressed="${sel.game === id}"><span class="e">${e}</span><span><b>${n}</b><span class="d">${d}</span></span></button>`).join('')}</div>
    ${['topics', 'quiz', 'perso'].includes(sel.game) ? '' : `<h2 class="section">${sel.game === 'match' ? 'Jusqu’à quel niveau ?' : 'Niveau'}</h2>
    <div class="levels">${(sel.game === 'match' ? LV_IDS : K.PLAY_IDS).map((id) => `<button class="level-chip ${id}${id === 'mix' ? ' wide' : ''}" data-a="l" data-v="${id}" aria-pressed="${sel.level === id}"><span class="e">${LV[id].emoji}</span><b>${LV[id].name}</b><span>${LV[id].desc}</span></button>`).join('')}</div>`}
    <p class="small muted" style="text-align:center">Vos deux écrans voient les mêmes choix. N’importe qui peut lancer.</p>
    <div style="margin-top:auto;padding-top:12px"><button class="btn block" data-a="start" ${R.online ? '' : 'disabled'}>Lancer la partie</button></div>
  `, {
    g: (v) => send({ k: 'sel', game: v }),
    l: (v) => send({ k: 'sel', level: v }),
    start: () => send({ k: 'start' }),
  }, ['topics', 'quiz', 'perso'].includes(sel.game) ? null : sel.level);
  const box = document.querySelector('.screen');
  if (box && !box.querySelector('.leave-link')) box.insertAdjacentHTML('beforeend', '<p style="text-align:center;margin-top:18px"><button class="link-btn leave-link" data-a="leave">Quitter la salle</button></p>');
  const ll = box && box.querySelector('.leave-link'); if (ll) ll.addEventListener('click', () => leave());
}

function consentView() {
  const c = R.s.consent; const mine = c.ok[R.me], theirs = c.ok[1 - R.me];
  view(`${roomHeader('Consentement')}
    <div class="handoff">
      <div class="big">${LV[c.level].emoji}</div>
      <h2>On passe en mode ${LV[c.level].name} ?</h2>
      <p>Chacun confirme sur son propre téléphone. Un « non » suffit, sans justification.</p>
      <div class="consent-btns" style="width:100%">
        <button aria-pressed="${mine}" ${mine ? 'disabled' : ''} data-a="yes">✋ ${esc(R.names[R.me])}<br><span class="small muted">${mine ? 'partant·e ✓' : 'je suis partant·e'}</span></button>
        <button aria-pressed="${theirs}" disabled>✋ ${esc(other())}<br><span class="small muted">${theirs ? 'partant·e ✓' : 'en attente…'}</span></button>
      </div>
      <button class="btn ghost block" data-a="no">Rester plus doux</button>
    </div>`, { yes: () => send({ k: 'consent', v: true }), no: () => send({ k: 'consent', v: false }) }, c.level);
}

function aov() {
  const s = R.s, g = s.aov; const turnName = R.names[g.turn], partner = R.names[1 - g.turn];
  const mine = g.turn === R.me;
  const scores = `<div class="scores">${R.names.map((n, i) => `<span class="score ${i === g.turn ? 'active' : ''}">${esc(n)} · ${g.scores[i]}</span>`).join('')}</div>`;
  let body;
  if (!g.card) {
    body = mine ? `
      <div class="card neutral" style="min-height:200px;text-align:center;align-items:center"><div class="kind" style="justify-content:center">${LV[s.level].emoji} ${LV[s.level].name}</div><div class="text">Action ou vérité ?</div></div>
      <div class="choice-big"><button data-a="draw" data-v="truth"><span class="e">💬</span>Vérité</button><button data-a="draw" data-v="dare"><span class="e">⚡</span>Action</button></div>
      <button class="btn ghost block" data-a="draw" data-v="rand">🎲 Le hasard choisit</button>`
      : `<div class="card neutral" style="min-height:200px;text-align:center;align-items:center"><div class="text">${esc(turnName)} choisit…</div><div class="sub">Action ou vérité ?</div></div>`;
  } else {
    const c = K.fill(g.card.raw, partner);
    body = `<div class="card ${g.card.lv || s.level}">
        <div class="kind"><span>${g.card.type === 'truth' ? '💬 Vérité' : '⚡ Action'} · pour ${esc(turnName)}</span><span>${g.card.lv ? mixTag(g.card, s.level) : LV[s.level].emoji}</span></div>
        <div class="text">${c.text}</div>${K.timerHTML(c.time)}</div>
      ${mine ? `<div class="row-btns"><button class="btn ghost" data-a="joker" ${g.jokers[g.turn] ? '' : 'disabled'}>🃏 Joker (${g.jokers[g.turn]})</button><button class="btn" data-a="done">Relevé ✓</button></div>`
        : `<div class="wait">${esc(turnName)} relève le défi…</div>`}`;
  }
  view(`${roomHeader('Action ou vérité')}
    <div class="play">
      <div class="turn"><div class="who"><small>${mine ? 'À toi de jouer' : 'Au tour de'}</small>${esc(mine ? R.names[R.me] : turnName)}</div>${scores}</div>
      ${body}
      ${reactBar()}
      <div class="pills" style="justify-content:center">${K.PLAY_IDS.map((id) => `<button class="pill" data-a="lv" data-v="${id}" aria-pressed="${id === s.level}">${LV[id].emoji} ${LV[id].name}</button>`).join('')}</div>
      <button class="btn ghost small" data-a="lobby" style="align-self:center">☰ Changer de jeu</button>
    </div>`, {
    draw: (v) => send({ k: 'draw', v }), done: () => send({ k: 'done' }), joker: () => send({ k: 'joker' }),
    lv: (v) => send({ k: 'aovLevel', v }), timer: K.startTimer,
  }, g.card && g.card.lv ? g.card.lv : s.level === 'mix' ? null : s.level);
}

function wyr() {
  const s = R.s, g = s.wyr; const [a, b] = g.q;
  let body;
  if (!g.picks) {
    const voted = g.voted[R.me]; const pickL = R.local.wyrQ === a ? R.local.wyr : null;
    body = `<div class="turn"><div class="who"><small>Vote secret</small>Tu préfères…</div><span class="score">${g.total ? Math.round((g.agree / g.total) * 100) + '% d’accord' : '—'}</span></div>
      ${g.lv ? `<div class="pills" style="justify-content:center"><span class="lv ${g.lv}">${mixTag(g, s.level)}</span></div>` : ''}
      <div class="wyr">
        <button class="wyr-opt ${pickL === 0 ? 'pick-a' : ''}" data-a="vote" data-v="0" ${voted ? 'disabled' : ''}>${esc(a)}</button>
        <div class="wyr-or">OU</div>
        <button class="wyr-opt ${pickL === 1 ? 'pick-b' : ''}" data-a="vote" data-v="1" ${voted ? 'disabled' : ''}>${esc(b)}</button>
      </div>
      <div class="wait">${voted ? `En attente du vote de ${esc(other())}…` : g.voted[1 - R.me] ? `${esc(other())} a voté. À toi !` : 'Votez chacun de votre côté'}</div>`;
  } else {
    const same = g.picks[0] === g.picks[1];
    const who = (i) => R.names.filter((n, k) => g.picks[k] === i).map(esc).join(' & ') || '—';
    body = `<div class="result-hero" style="padding:0"><h2>${same ? '💞 Même choix !' : '🔥 Désaccord… débattez !'}</h2><p class="muted" style="margin:0">Taux d’accord : ${Math.round((g.agree / g.total) * 100)}% sur ${g.total}</p></div>
      <div class="wyr"><div class="wyr-opt ${g.picks.includes(0) ? 'pick-a' : ''}">${esc(a)}<span class="who">${who(0)}</span></div><div class="wyr-or">OU</div>
      <div class="wyr-opt ${g.picks.includes(1) ? 'pick-b' : ''}">${esc(b)}<span class="who">${who(1)}</span></div></div>
      <button class="btn block" data-a="next">Question suivante</button>`;
  }
  view(`${roomHeader('Tu préfères')}<div class="play">${body}${reactBar()}<button class="btn ghost small" data-a="lobby" style="align-self:center">☰ Changer de jeu</button></div>`, {
    vote: (v) => { R.local.wyr = +v; R.local.wyrQ = a; send({ k: 'vote', v }); },
    next: () => send({ k: 'wyrNext' }),
  }, g.lv || (s.level === 'mix' ? null : s.level));
}

function match() {
  const s = R.s, g = s.match;
  if (R.local.matchRound !== s.round) R.local = { ...R.local, matchRound: s.round, mi: 0, ans: {} };
  const L = R.local;
  if (g.result) {
    const item = (i) => { const it = DESIRES[i]; return `<div class="match-item"><span class="e">${it[1]}</span><span class="t">${esc(it[2])}</span><span class="lv ${it[0]}">${LV[it[0]].name}</span></div>`; };
    const { both, maybe } = g.result;
    store.lastMatch = { date: K.todayKey(), both: both.map((i) => DESIRES[i]), maybe: maybe.map((i) => DESIRES[i]) }; K.save();
    return view(`${roomHeader('Vos matchs')}
      <div class="result-hero"><div class="num">${both.length}</div><h2>${both.length ? `envie${both.length > 1 ? 's' : ''} en commun 💘` : 'Pas encore de match commun'}</h2><p class="muted">Les « non » restent secrets, pour toujours.</p></div>
      ${both.length ? `<h2 class="section">😍 Vous en avez tous les deux envie</h2><div class="match-list">${both.map(item).join('')}</div>` : ''}
      ${maybe.length ? `<h2 class="section">🤔 À explorer ensemble</h2><div class="match-list">${maybe.map(item).join('')}</div>` : ''}
      ${reactBar()}
      <div class="stack" style="margin-top:20px"><button class="btn block" data-a="lobby">☰ Retour au salon</button></div>`, {}, s.level);
  }
  if (g.done[R.me] || L.mi >= g.items.length) {
    return view(`${roomHeader('Match des envies')}
      <div class="handoff"><div class="big">💌</div><h2>Réponses envoyées</h2>
      <p>${esc(other())} en est à ${g.prog[1 - R.me]}/${g.items.length}. Les résultats apparaîtront en même temps sur vos deux écrans.</p>
      <div class="progress" style="width:100%"><i style="width:${(g.prog[1 - R.me] / g.items.length) * 100}%"></i></div></div>${reactBar()}`, {}, s.level);
  }
  const it = DESIRES[g.items[L.mi]], nx = g.items[L.mi + 1] !== undefined ? DESIRES[g.items[L.mi + 1]] : null;
  view(`${roomHeader('Match des envies')}
    <div class="play">
      <div class="turn"><div class="who"><small>Vos réponses secrètes</small>${esc(R.names[R.me])}</div><span class="score">${L.mi + 1}/${g.items.length}</span></div>
      <div class="progress"><i style="width:${(L.mi / g.items.length) * 100}%"></i></div>
      <p class="small muted" style="margin:0">${esc(other())} : ${g.prog[1 - R.me]}/${g.items.length}</p>
      <div class="swipe-wrap">
        ${nx ? `<div class="swipe-card behind ${nx[0]}"><div class="e">${nx[1]}</div></div>` : ''}
        <div class="swipe-card ${it[0]}" id="sc"><span class="stamp yes">ENVIE</span><span class="stamp no">BOF</span>
          <div class="e">${it[1]}</div><div class="text">${esc(it[2])}</div></div>
      </div>
      <div class="swipe-actions">
        <button data-a="ans" data-v="0"><span class="e">🙅</span>Non</button>
        <button data-a="ans" data-v="1"><span class="e">🤔</span>Peut-être</button>
        <button data-a="ans" data-v="2"><span class="e">😍</span>Envie !</button>
      </div>
    </div>`, { ans: (v) => answer(+v) }, it[0]);
  K.bindSwipe(document.getElementById('sc'), (dir) => answer(dir > 0 ? 2 : 0));
  function answer(v) {
    L.ans[g.items[L.mi]] = v; L.mi++;
    const card = document.getElementById('sc');
    if (card) { card.style.transform = `translateX(${v === 2 ? 120 : v === 0 ? -120 : 0}%) rotate(${v === 2 ? 14 : v === 0 ? -14 : 0}deg)`; card.style.opacity = '0'; }
    setTimeout(() => { if (L.mi >= g.items.length) { send({ k: 'mdone', answers: L.ans }); render(); } else { render(); if (L.mi % 3 === 0) send({ k: 'mprog', v: L.mi }); } }, 220);
  }
}

function quiz() {
  const s = R.s, g = s.quiz; const ROUND = 10;
  const subjName = R.names[g.subject], guessName = R.names[1 - g.subject]; const iAmSubject = R.me === g.subject;
  let body;
  if (g.n >= ROUND) {
    const [a, b] = g.scores; const win = a === b ? null : a > b ? 0 : 1;
    body = `<div class="result-hero"><div class="num">${a} – ${b}</div><h2>${win === null ? 'Égalité parfaite 💞' : `${esc(R.names[win])} connaît le mieux l’autre 🏆`}</h2></div>
      <button class="btn block" data-a="again">Nouvelle manche</button>`;
  } else if (!g.reveal) {
    const sent = g.sent[R.me];
    body = `<div class="progress"><i style="width:${(g.n / ROUND) * 100}%"></i></div>
      <div class="card ${iAmSubject ? 'neutral' : 'sympa'}"><div class="kind"><span>Question ${g.n + 1}/${ROUND}</span><span>${iAmSubject ? '🤫 sur toi' : '🧠 à deviner'}</span></div>
        <div class="text">${iAmSubject ? esc(g.q) : `D’après toi, ${esc(subjName)} répond quoi ?`}</div>
        ${iAmSubject ? `<div class="sub">Écris ta vraie réponse. ${esc(guessName)} essaie de deviner en même temps.</div>` : `<div class="sub">« ${esc(g.q)} »</div>`}</div>
      ${sent ? `<div class="wait">${g.sent[1 - R.me] ? 'Révélation…' : `En attente de ${esc(other())}…`}</div>`
        : `<input class="input" id="in" autocomplete="off" maxlength="200" placeholder="${iAmSubject ? 'Ta réponse' : 'Ta supposition'}"><button class="btn block" data-a="sendq">Envoyer</button>`}`;
  } else {
    body = `<div class="answer-box"><small>La réponse de ${esc(subjName)}</small><p>${esc(g.reveal.answer || '—')}</p></div>
      <div class="answer-box"><small>La supposition de ${esc(guessName)}</small><p>${esc(g.reveal.guess || '—')}</p></div>
      ${iAmSubject ? `<p class="muted" style="text-align:center;margin:4px 0">Tu juges :</p><div class="row-btns"><button class="btn ghost" data-a="judge" data-v="0">✗ Raté</button><button class="btn" data-a="judge" data-v="1">✓ Bien vu</button></div>`
        : `<div class="wait">${esc(subjName)} juge ta réponse…</div>`}`;
  }
  view(`${roomHeader('Qui me connaît ?')}
    <div class="play">
      <div class="turn"><div class="who"><small>On parle de</small>${esc(subjName)}</div><div class="scores">${R.names.map((n, i) => `<span class="score">${esc(n)} · ${g.scores[i]}</span>`).join('')}</div></div>
      ${body}${reactBar()}
      <button class="btn ghost small" data-a="lobby" style="align-self:center">☰ Changer de jeu</button>
    </div>`, {
    sendq: () => { const v = document.getElementById('in').value.trim(); if (!v) return toast('Écris quelque chose d’abord'); document.getElementById('in').value = ''; send({ k: 'qsend', v }); },
    judge: (v) => send({ k: 'judge', v: +v }),
    again: () => { send({ k: 'sel', game: 'quiz' }); send({ k: 'start' }); },
  });
}

function topics() {
  const q = R.s.topics.q;
  view(`${roomHeader('De tout et de rien')}
    <div class="play">
      <div class="card sympa" style="min-height:320px"><div class="kind"><span>🗞️ ${esc(q[0])}</span><span>sur vos 2 écrans</span></div>
        <div class="text">${esc(q[1])}</div><div class="sub">Parfait en appel vidéo : chacun répond, puis on rebondit.</div></div>
      <button class="btn block" data-a="next">Autre sujet</button>
      ${reactBar()}
      <button class="btn ghost small" data-a="lobby" style="align-self:center">☰ Changer de jeu</button>
    </div>`, { next: () => send({ k: 'topicNext' }) });
}

function perso() {
  const P = window.KovlyPersona; const g = R.s.perso;
  if (R.local.persoRound !== R.s.round) R.local.persoTest = { i: 0, ans: [] }, R.local.persoRound = R.s.round;
  const mine = g.types[R.me], theirs = g.types[1 - R.me];
  if (!mine) {
    const st = R.local.persoTest; const before = st.i;
    return P.runTest(st, {
      name: R.names[R.me],
      wrap: (html, h) => { view(`${roomHeader('Personnalité')}${html}<p class="small muted" style="text-align:center">${esc(other())} : ${g.prog[1 - R.me]}/${P.QUESTIONS.length}</p>`, h); if (st.i !== before && st.i % 4 === 0) send({ k: 'pprog', v: st.i }); },
      done: (t, pc) => send({ k: 'ptype', v: t, p: pc }),
    });
  }
  if (!theirs) {
    return view(`${roomHeader('Personnalité')}${P.typeCard(R.names[R.me], mine, g.pct[R.me])}
      <div class="wait" style="margin-top:16px">${esc(other())} répond encore (${g.prog[1 - R.me]}/${P.QUESTIONS.length})…</div>${reactBar()}`);
  }
  store.persona = { me: mine, meP: g.pct[R.me], partner: theirs, partnerP: g.pct[1 - R.me], partnerName: other() }; K.save();
  view(`${roomHeader('Votre duo')}${P.duoHTML(R.names[R.me], mine, other(), theirs, g.pct[R.me], g.pct[1 - R.me])}${reactBar()}
    <div class="stack" style="margin-top:20px"><button class="btn block" data-a="lobby">☰ Retour au salon</button></div>${P.DISCLAIMER}`);
}

/* ---------------- Écrans d'entrée ---------------- */
function roomHome() {
  if (R) return render();
  const sv = savedRoom(); if (sv) return resumeRoom(sv);
  K.view(`${K.header('Deux téléphones')}
    <div class="duo" style="margin-top:0">
      <div class="tag">À distance ce soir ?</div>
      <h3>Jouez sur <em>deux téléphones</em></h3>
      <p class="muted">Chacun sur son écran, synchronisés en direct. Sans compte, sans inscription : un code suffit.</p>
      <div class="stack"><button class="btn light block" data-a="create">Créer une salle</button><button class="btn ghost block" data-a="join">Rejoindre avec un code</button></div>
      <div class="steps">
        <div><b>1</b><span>📱</span>Créez une salle</div>
        <div><b>2</b><span class="code-mini">K7M2QX</span>Envoyez le code</div>
        <div><b>3</b><span>📱 💗 📱</span>Jouez ensemble</div>
      </div>
    </div>
    <p class="small muted" style="text-align:center;margin-top:16px">Nécessite une connexion Internet sur les deux téléphones.</p>`,
  { home: () => go(''), create: createRoom, join: () => joinForm() });
}

function joinForm(err = '') {
  if (R) return render();
  K.view(`${K.header('Rejoindre une salle')}
    <p class="muted" style="margin-top:0">Entrez le code à 6 caractères que votre partenaire vous a envoyé.</p>
    <input class="input code-input" id="code" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="K7M2QX">
    ${err ? `<p class="small" style="color:#ff8ca1">${esc(err)}</p>` : ''}
    <div style="margin-top:16px"><button class="btn block" data-a="go">Rejoindre</button></div>`,
  { home: () => go(''), go: () => joinRoom(document.getElementById('code').value) });
  const c = document.getElementById('code');
  c.focus(); c.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(c.value); });
}

K.ROUTES.room = roomHome;
/* L'app a été fermée avec une salle ouverte : on y retourne directement. */
{
  const sv = savedRoom();
  if (sv && (!sv.s || (sv.s.mode !== 'one' && sv.s.game && sv.s.game !== 'lobby'))) { if (!location.hash || location.hash === '#') location.hash = 'room'; }
  else if (sv) window.addEventListener('DOMContentLoaded', () => setTimeout(() => { if (!R) resumeRoom(sv); }, 0));
}
K.ROUTES.join = (code) => (code ? joinRoom(code) : joinForm());
})();
