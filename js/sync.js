/* Kovly — le carnet à distance.
   Chacun répond de son côté, quand il veut. La réponse de l'autre se dévoile quand les deux ont répondu,
   et tout reste dans le carnet pour y revenir plus tard.

   Les deux téléphones sont « reliés » la première fois qu'ils se retrouvent dans une salle (identifiant de couple).
   Envoi :  1) Supabase (table kovly_notes, voir supabase/carnet.sql) : l'autre reçoit même s'il n'est pas connecté ;
            2) sinon / en plus : directement par la salle, dès que les deux téléphones sont ouverts en même temps.
   Tout est aussi gardé sur le téléphone (hors-ligne). */
(() => {
'use strict';
const K = window.Kovly;
const { esc, store, save, toast, go, buzz } = K;

const CFG = window.KOVLY_CONFIG || {};
const SUPA = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);
const SUPA_SRC = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
const myId = localStorage.getItem('kovly:id') || (() => { const id = uuid(); localStorage.setItem('kovly:id', id); return id; })();

store.notes = store.notes || [];
store.outbox = store.outbox || [];

const partner = () => (store.couple && store.couple.partner) || 'Ton/ta partenaire';
const linked = () => !!(store.couple && store.couple.id);
const mine = () => store.notes.filter((n) => n.a === myId);
const unread = () => store.notes.filter((n) => n.a !== myId && n.k !== 'persona' && n.t > (store.notesSeen || 0)).length;

/* ---------------- Serveur (Supabase) ---------------- */
let client = null; let server = SUPA ? 'unknown' : 'off'; // unknown | ok | missing | off
function loadSupa() {
  if (window.supabase) return Promise.resolve();
  return new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = SUPA_SRC; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
}
async function db() {
  if (!SUPA || server === 'missing') return null;
  if (!client) { await loadSupa(); client = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: false } }); }
  return client;
}
const isMissing = (error) => error && (error.code === 'PGRST202' || error.code === '42883' || error.code === '42P01' || /not find|does not exist/i.test(error.message || ''));

let flushing = false;
async function flush() {
  if (flushing || !linked() || !store.outbox.length) return;
  flushing = true;
  try {
    const c = await db(); if (!c) return;
    for (const nid of [...store.outbox]) {
      const n = store.notes.find((x) => x.nid === nid);
      if (n) {
        const { error } = await c.rpc('kovly_post', { p_couple: store.couple.id, p_author: myId, p_nid: n.nid, p_kind: n.k, p_ref: n.r, p_body: n.b });
        if (isMissing(error)) { server = 'missing'; return; }
        if (error) return; // réseau : on réessaiera plus tard
        server = 'ok';
        notifyPartner(n.nid);
      }
      store.outbox = store.outbox.filter((x) => x !== nid); save();
    }
  } catch (e) { /* hors-ligne */ } finally { flushing = false; }
}

let pulling = false;
async function pull() {
  if (pulling || !linked()) return;
  pulling = true;
  try {
    const c = await db(); if (!c) return;
    const { data, error } = await c.rpc('kovly_fetch', { p_couple: store.couple.id, p_after: store.notesAfter || 0 });
    if (isMissing(error)) { server = 'missing'; return; }
    if (error || !Array.isArray(data)) return;
    server = 'ok';
    if (data.length) {
      store.notesAfter = Math.max(store.notesAfter || 0, ...data.map((d) => d.id));
      merge(data.map((d) => ({ nid: d.nid, a: d.author, k: d.kind, r: d.ref, b: d.body, t: Date.parse(d.created_at) || Date.now() })));
      save();
    }
  } catch (e) { /* hors-ligne */ } finally { pulling = false; }
}

/* ---------------- Notifications push ---------------- */
const VAPID = CFG.vapidPublicKey || '';
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function pushState() {
  if (!SUPA || !VAPID) return 'off';
  if (ios && !standalone()) return 'ios-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && store.push ? 'on' : 'ask';
}
const keyBytes = (k) => { const t = k.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((k.length + 3) % 4); return Uint8Array.from(atob(t), (c) => c.charCodeAt(0)); };
async function saveSub() {
  if (!linked() || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) });
  const c = await db(); if (!c) return false;
  const { error } = await c.rpc('kovly_push_save', { p_couple: store.couple.id, p_author: myId, p_name: store.p1 || '', p_sub: sub.toJSON() });
  return !error;
}
async function enablePush() {
  const st = pushState();
  if (st === 'ios-install') return K.modal(`<h2>D’abord, installe Kovly 📲</h2><p>Sur iPhone, les notifications ne marchent que si Kovly est sur l’écran d’accueil : dans Safari, bouton <b>Partager</b> → <b>« Sur l’écran d’accueil »</b>, puis ouvre Kovly depuis son icône et réactive les notifications.</p><button class="btn block" data-a="ok">Compris</button>`, { ok: (v, el, close) => close() });
  if (st === 'denied') return toast('Notifications bloquées : autorise-les pour Kovly dans les réglages du téléphone');
  if (st === 'unsupported' || st === 'off') return toast('Ce téléphone ne permet pas les notifications');
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return toast('Notifications non autorisées');
    store.push = true; save();
    toast((await saveSub()) ? `🔔 Tu seras prévenu·e quand ${partner()} écrit` : 'Impossible d’activer les notifications pour le moment');
  } catch (e) { toast('Impossible d’activer les notifications sur ce téléphone'); }
  refresh();
}
async function disablePush() {
  try {
    const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
    if (sub) { const c = await db(); if (c) await c.rpc('kovly_push_forget', { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
  } catch (e) {}
  store.push = false; save(); toast('Notifications désactivées'); refresh();
}
function notifyPartner(nid) {
  if (!VAPID) return;
  fetch(`${CFG.supabaseUrl}/functions/v1/kovly-push`, {
    method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json', apikey: CFG.supabaseAnonKey, Authorization: `Bearer ${CFG.supabaseAnonKey}` },
    body: JSON.stringify({ nid, from: store.p1 || '' }),
  }).catch(() => {});
}
function pushCard() {
  const st = pushState(); const p = esc(partner());
  if (st === 'off' || st === 'unsupported') return '';
  if (st === 'on') return '';
  return `<div class="push-card"><span>🔔</span><div><b>Être prévenu·e quand ${p} écrit</b>
    <small>${st === 'denied' ? 'Les notifications sont bloquées : autorise-les pour Kovly dans les réglages du téléphone.' : st === 'ios-install' ? 'Sur iPhone : ajoute d’abord Kovly à l’écran d’accueil.' : 'Une notification, même quand Kovly est fermée. Jamais le contenu de la réponse.'}</small></div>
    ${st === 'denied' ? '' : '<button class="btn small" data-a="push">Activer</button>'}</div>`;
}

/* ---------------- Notes ---------------- */
function clean(n) {
  if (!n || typeof n.nid !== 'string' || typeof n.a !== 'string' || typeof n.k !== 'string') return null;
  return { nid: n.nid.slice(0, 64), a: n.a.slice(0, 64), k: n.k.slice(0, 20), r: String(n.r || '').slice(0, 200), b: n.b && typeof n.b === 'object' ? n.b : {}, t: +n.t || Date.now() };
}
function merge(list) {
  const fresh = [];
  for (const raw of list || []) {
    const n = clean(raw); if (!n || store.notes.some((x) => x.nid === n.nid)) continue;
    store.notes.push(n); if (n.a !== myId) fresh.push(n);
  }
  if (!fresh.length) return;
  store.notes.sort((a, b) => a.t - b.t);
  for (const n of fresh.filter((x) => x.k === 'persona')) {
    const p = store.persona = store.persona || {};
    if (n.b.type) { p.partner = String(n.b.type).slice(0, 4); p.partnerP = n.b.pct || null; p.partnerName = partner(); }
  }
  save();
  const talk = fresh.filter((x) => x.k !== 'persona');
  const pers = fresh.some((x) => x.k === 'persona');
  if (talk.length || pers) {
    buzz([20, 40, 20]);
    toast(talk.length ? `📬 ${partner()} ${talk.length > 1 ? `t’a écrit ${talk.length} fois` : talk[0].k === 'ask' ? 'te pose une question' : 'a répondu'} — voir le carnet`
      : `🧬 ${partner()} a fait son test de personnalité`);
  }
  badge(); refresh();
}
function post(k, r, b) {
  const n = { nid: uuid(), a: myId, k, r, b, t: Date.now() };
  store.notes.push(n); store.outbox.push(n.nid); save();
  if (window.KovlyRoom && KovlyRoom.online()) KovlyRoom.raw({ t: 'note', n, couple: store.couple && store.couple.id });
  flush();
  return n;
}
function badge() { try { const u = unread(); if (navigator.setAppBadge) u ? navigator.setAppBadge(u) : navigator.clearAppBadge(); } catch (e) {} }

/* Rafraîchit l'écran ouvert, sauf si on est en train d'écrire. */
function refresh() {
  const a = document.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) return;
  const r = location.hash.slice(1);
  if (r === 'carnet') carnet(); else if (r === '' ) K.ROUTES['']();
  else if (r === 'perso') K.ROUTES.perso();
}

/* ---------------- Liaison des deux téléphones ---------------- */
function ensureCouple(partnerName) {
  if (!store.couple) store.couple = { id: uuid(), partner: partnerName || '' };
  else if (partnerName) store.couple.partner = partnerName;
  save(); return store.couple.id;
}
function link(id, partnerName) {
  if (!id || typeof id !== 'string') return;
  if (!store.couple || store.couple.id !== id) { store.couple = { id: id.slice(0, 64), partner: partnerName || '' }; store.notesAfter = 0; store.outbox = mine().map((n) => n.nid); }
  else if (partnerName) store.couple.partner = partnerName;
  save(); flush().then(pull);
  if (store.push && 'Notification' in window && Notification.permission === 'granted') saveSub().catch(() => {});
}

/* ---------------- Questions ---------------- */
const POOL = [
  ...Object.entries(TOPICS).flatMap(([cat, qs]) => qs.map((q) => [cat, q])),
  ...Object.entries(DEEP).flatMap(([cat, qs]) => qs.map((q) => [`🌙 ${cat}`, q])),
];
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h.toString(36); };
const dayRef = () => `day:${K.todayKey()}`;

function threads() {
  const map = new Map();
  for (const n of store.notes) {
    if (n.k !== 'ans' && n.k !== 'ask') continue;
    if (n.b && n.b.game) continue;
    const th = map.get(n.r) || { r: n.r, q: '', cat: '', t: n.t, last: n.t, mine: null, theirs: null, asker: null };
    if (n.k === 'ask') { th.q = n.b.q; th.cat = '✍️ Question perso'; th.asker = n.a; th.t = n.t; }
    else { if (!th.q) { th.q = n.b.q; th.cat = n.b.cat || ''; } if (n.a === myId) th.mine = n; else th.theirs = n; }
    th.last = Math.max(th.last, n.t);
    map.set(n.r, th);
  }
  return [...map.values()];
}

/* ---------------- Écrans ---------------- */
const when = (t) => {
  const d = new Date(t); const today = new Date(); const y = new Date(); y.setDate(today.getDate() - 1);
  const same = (a, b) => a.toDateString() === b.toDateString();
  const h = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return same(d, today) ? `aujourd’hui, ${h}` : same(d, y) ? `hier, ${h}` : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};
const nl = (s) => esc(s).replace(/\n/g, '<br>');

function card(th, isDaily) {
  const p = esc(partner());
  const askedByMe = th.asker === myId; const askedByThem = th.asker && !askedByMe;
  const locked = th.theirs && !th.mine && !askedByMe;
  return `<div class="note-card ${isDaily ? 'daily-note' : ''}">
    <div class="note-meta"><span>${isDaily ? '💬 Question du jour' : esc(th.cat || 'Question')}${askedByThem ? ` · de ${p}` : askedByMe ? ' · de toi' : ''}</span><span>${when(th.last)}</span></div>
    <p class="note-q">${esc(th.q)}</p>
    ${th.mine ? `<div class="note-ans me"><b>Toi</b>${nl(th.mine.b.text)}</div>` : ''}
    ${th.theirs ? (locked ? `<div class="note-ans locked">🔒 ${p} a répondu. Réponds pour découvrir sa réponse.</div>` : `<div class="note-ans them"><b>${p}</b>${nl(th.theirs.b.text)}</div>`)
      : (th.mine || askedByMe ? `<div class="note-wait">En attente de ${p}… ${p} verra ta ${askedByMe && !th.mine ? 'question' : 'réponse'} en ouvrant Kovly.</div>` : '')}
    ${!th.mine ? `<button class="btn small ${locked || askedByThem || isDaily ? '' : 'ghost'}" data-a="answer" data-v="${esc(th.r)}" style="margin-top:10px">${askedByMe ? 'Répondre aussi' : 'Répondre'}</button>` : ''}
  </div>`;
}

let pending = null; // question choisie, pas encore enregistrée
function carnet() {
  store.notesSeen = Date.now(); save(); badge();
  const wrap = (html, h = {}) => K.view(`${K.header('Notre carnet')}${html}`, { home: () => go(''), ...h });
  if (!linked()) {
    return wrap(`<div class="handoff" style="padding-top:10px"><div class="big">📬</div>
      <h2>Reliez vos deux téléphones</h2>
      <p>Le carnet vous permet de répondre chacun de votre côté, quand vous voulez, et de garder tout ce que vous vous êtes dit.</p>
      <p class="small muted">Il suffit de vous retrouver une fois dans une salle à deux téléphones : ensuite, plus besoin d’être connectés en même temps.</p>
      <button class="btn" data-a="room" style="margin-top:12px">📱💗📱 Relier nos téléphones</button></div>`, { room: () => go('room') });
  }
  const all = threads();
  const [dCat, dQ] = K.dailyTopic();
  const daily = all.find((t) => t.r === dayRef()) || { r: dayRef(), q: dQ, cat: dCat, t: Date.now(), last: Date.now(), mine: null, theirs: null, asker: null };
  const rest = all.filter((t) => t.r !== dayRef());
  const todo = rest.filter((t) => !t.mine && (t.theirs || (t.asker && t.asker !== myId))).sort((a, b) => b.last - a.last);
  const hist = rest.filter((t) => !todo.includes(t)).sort((a, b) => b.last - a.last);
  const off = SUPA && server === 'missing';
  const allSets = sets();
  const setsTodo = allSets.filter(setTodo).sort((a, b) => b.last - a.last);
  const setsDone = allSets.filter((g) => g.mine && !setTodo(g)).sort((a, b) => b.last - a.last);
  wrap(`
    <p class="muted" style="margin-top:0">Répondez chacun de votre côté, quand vous voulez. La réponse de ${esc(partner())} se dévoile dès que tu as répondu. Tout reste ici pour y revenir.</p>
    ${pushCard()}
    ${card(daily, true)}
    ${todo.length + setsTodo.length ? `<h2 class="section">À toi de jouer <span class="count">${todo.length + setsTodo.length}</span></h2>${setsTodo.map(setCard).join('')}${todo.map((t) => card(t)).join('')}` : ''}
    <h2 class="section">Jouer à votre rythme</h2>
    <p class="small muted" style="margin-top:-6px">${esc(partner())} n’est pas là ? Joue maintenant : elle ou il jouera la même série plus tard, et vous verrez le résultat.</p>
    <div class="async-games">${Object.entries(GAMES).map(([id, G]) => `<button class="game-tile" data-a="newset" data-v="${id}"><span class="emoji">${G.e}</span><h4>${G.name}</h4><p>${G.desc}</p></button>`).join('')}</div>
    <div class="row-btns" style="margin-top:18px">
      <button class="btn ghost" data-a="newq">🎲 Une question</button>
      <button class="btn ghost" data-a="ask">✍️ Ma question</button>
    </div>
    <h2 class="section">Ce que vous vous êtes dit</h2>
    ${hist.length + setsDone.length ? [...hist.map((t) => ({ t: t.last, h: card(t) })), ...setsDone.map((g) => ({ t: g.last, h: setCard(g) }))].sort((a, b) => b.t - a.t).map((x) => x.h).join('') : '<p class="small muted">Vos réponses et vos parties apparaîtront ici, de la plus récente à la plus ancienne.</p>'}
    ${pushState() === 'on' ? '<p class="small muted" style="text-align:center;margin-top:18px">🔔 Notifications activées · <button class="link-btn" data-a="nopush">désactiver</button></p>' : ''}
    ${off ? '<p class="small muted" style="text-align:center;margin-top:18px">Envoi direct seulement : vos réponses partent quand vos deux téléphones ont Kovly ouvert en même temps.</p>' : ''}
  `, {
    answer: (r) => {
      const th = all.find((t) => t.r === r) || (r === daily.r ? daily : null);
      if (th) answer({ r: th.r, q: th.q, cat: th.cat });
    },
    newq: () => {
      const used = new Set(all.map((t) => t.q));
      const left = POOL.filter(([, q]) => !used.has(q));
      const [cat, q] = K.pick(left.length ? left : POOL);
      answer({ r: `q:${hash(q)}`, q, cat });
    },
    ask,
    newset: newSet,
    playset: (r) => { const g = allSets.find((x) => x.r === r); if (g) playSet(g, false); },
    judgeset: (r) => { const g = allSets.find((x) => x.r === r); if (g && needJudge(g)) judgeSet(g); },
    push: enablePush,
    nopush: disablePush,
  });
  flush().then(pull);
}

function answer(item) {
  pending = item;
  const p = esc(partner());
  K.view(`${K.header('Ta réponse')}
    <div class="note-card"><div class="note-meta"><span>${esc(item.cat || '')}</span></div><p class="note-q">${esc(item.q)}</p></div>
    <textarea class="input note-input" id="ans" rows="6" maxlength="2000" placeholder="Écris ce que tu ressens, sans te censurer…"></textarea>
    <p class="small muted">${p} la découvrira en ouvrant Kovly, après y avoir répondu à son tour.</p>
    <div class="row-btns"><button class="btn ghost" data-a="back">Annuler</button><button class="btn" data-a="send">Envoyer 💌</button></div>`, {
    home: () => go('carnet'), back: () => go('carnet'),
    send: () => {
      const text = document.getElementById('ans').value.trim();
      if (!text) return toast('Écris quelque chose 🙂');
      post('ans', pending.r, { q: pending.q, cat: pending.cat || '', text });
      pending = null; buzz(20); toast(`Envoyé à ${partner()} 💌`); go('carnet');
    },
  });
  setTimeout(() => { const t = document.getElementById('ans'); if (t) t.focus(); }, 60);
}

function ask() {
  const p = esc(partner());
  K.view(`${K.header('Ta question')}
    <p class="muted" style="margin-top:0">Pose la question que tu veux à ${p}. Elle ou il pourra y répondre quand elle ou il voudra.</p>
    <textarea class="input note-input" id="askq" rows="4" maxlength="300" placeholder="ex. Quel moment de cette semaine t’a fait du bien ?"></textarea>
    <div class="row-btns"><button class="btn ghost" data-a="back">Annuler</button><button class="btn" data-a="send">Envoyer 💌</button></div>`, {
    home: () => go('carnet'), back: () => go('carnet'),
    send: () => {
      const q = document.getElementById('askq').value.trim();
      if (q.length < 3) return toast('Écris ta question 🙂');
      post('ask', `ask:${uuid()}`, { q });
      buzz(20); toast(`Question envoyée à ${partner()} 💌`); go('carnet');
    },
  });
  setTimeout(() => { const t = document.getElementById('askq'); if (t) t.focus(); }, 60);
}

/* ---------------- Jeux à votre rythme ----------------
   L'un joue une série maintenant, l'autre joue la même série quand il veut, puis le résultat s'affiche.
   (Notes « ans » avec un champ game : wyr = Tu préfères, match = Match des envies.) */
const GAMES = {
  wyr: { e: '⚖️', name: 'Tu préfères', n: 10, desc: '10 dilemmes. Vous découvrez votre taux d’accord.' },
  match: { e: '💘', name: 'Match des envies', n: 20, desc: '20 envies. Seules celles que vous partagez sont révélées.' },
  quiz: { e: '🧠', name: 'Qui me connaît ?', n: 8, desc: '8 questions : ta réponse, et ce que l’autre répondrait.' },
  aov: { e: '🎯', name: 'Action ou vérité', n: 6, desc: '6 tours. Vérité : tu écris. Action : tu la promets pour la prochaine fois.' },
};
/* Texte d'une carte Action ou vérité, adressée à la personne qui la lit. */
const aovText = (t) => String(t || '').split('|')[0].replace(/\{p\}/g, partner() || 'l’autre');
const LVS = ['doux', 'sympa', 'pimente', 'extreme'];
function sets() {
  const map = new Map();
  for (const n of store.notes) {
    if (n.k !== 'ans' || !n.b || !n.b.game || !GAMES[n.b.game]) continue;
    const g = map.get(n.r) || { r: n.r, game: n.b.game, level: n.b.level, items: n.b.items, t: n.t, last: n.t, mine: null, theirs: null, myJudge: null, theirJudge: null };
    if (n.b.judge) { if (n.a === myId) g.myJudge = n.b.judge; else g.theirJudge = n.b.judge; }
    else if (n.a === myId) g.mine = n; else g.theirs = n;
    if (!g.level && n.b.level) g.level = n.b.level;
    if (!g.items && n.b.items) g.items = n.b.items;
    g.last = Math.max(g.last, n.t); map.set(n.r, g);
  }
  return [...map.values()].filter((g) => Array.isArray(g.items) && g.items.length);
}
const lvName = (l) => (l === 'mix' ? '🎲 Mélange' : K.LV[l] ? `${K.LV[l].emoji} ${K.LV[l].name}` : '');
const desireOf = (i) => DESIRES[i] || ['doux', '💞', '…'];
/* Qui me connaît : les deux ont joué mais je n'ai pas encore noté ses suppositions. */
const needJudge = (g) => g.game === 'quiz' && g.mine && g.theirs && !g.myJudge;
const setTodo = (g) => (!g.mine && g.theirs) || needJudge(g);

function newSet(game) {
  const G = GAMES[game]; const wrap = (html, h = {}) => K.view(`${K.header(`${G.e} ${G.name}`)}${html}`, { home: () => go('carnet'), ...h });
  if (game === 'quiz') {
    const items = []; for (let i = 0; i < G.n; i++) items.push(K.draw('quiz-async', QUIZ));
    return playSet({ r: `quiz:${uuid()}`, game, level: '', items }, true);
  }
  let level = game === 'match' ? 'sympa' : 'doux';
  const pick = () => wrap(`
    <p class="muted" style="margin-top:0">${G.desc} Tu joues maintenant, ${esc(partner())} joue la même série quand elle ou il veut.</p>
    <h2 class="section">${game === 'match' ? 'Jusqu’à quel niveau ?' : 'Quel niveau ?'}</h2>
    <div class="levels">${[...LVS, ...(game !== 'match' ? ['mix'] : [])].map((id) => `<button class="level-chip ${id}${id === 'mix' ? ' wide' : ''}" data-a="lv" data-v="${id}" aria-pressed="${level === id}"><span class="e">${K.LV[id].emoji}</span><b>${K.LV[id].name}</b><span>${K.LV[id].desc}</span></button>`).join('')}</div>
    <div style="margin-top:auto;padding-top:24px"><button class="btn block" data-a="go">C’est parti</button></div>`, {
    lv: (id) => { level = id; pick(); },
    go: async () => {
      if (K.consent && !(await K.consent(level))) return;
      let items;
      if (game === 'aov') {
        items = [];
        for (let i = 0; i < G.n; i++) { const lv = level === 'mix' ? LVS[i % 4] : level; items.push([lv, K.draw(`aov-t-${lv}`, TRUTHS[lv]), K.draw(`aov-d-${lv}`, DARES[lv])]); }
        if (level === 'mix') items = K.shuffle(items);
      } else if (game === 'wyr') {
        items = [];
        for (let i = 0; i < G.n; i++) { const lv = level === 'mix' ? LVS[i % 4] : level; items.push(K.draw(`wyr-async-${lv}`, WYR[lv])); }
        if (level === 'mix') items = K.shuffle(items);
      } else {
        const allowed = LVS.slice(0, LVS.indexOf(level) + 1);
        items = K.shuffle(DESIRES.map((d, i) => i).filter((i) => allowed.includes(DESIRES[i][0]))).slice(0, G.n)
          .sort((a, b) => LVS.indexOf(DESIRES[a][0]) - LVS.indexOf(DESIRES[b][0]));
      }
      playSet({ r: `${game}:${uuid()}`, game, level, items }, true);
    },
  });
  pick();
}

function playSet(g, starter) {
  const G = GAMES[g.game]; const answers = []; let i = 0; let choice = null;
  const wrap = (html, h = {}) => K.view(`${K.header(`${G.e} ${G.name}`)}${html}`, { home: () => go('carnet'), ...h });
  const finish = () => {
    post('ans', g.r, starter ? { game: g.game, level: g.level, items: g.items, picks: answers } : { game: g.game, picks: answers });
    buzz([20, 40, 20]);
    toast(starter ? `Envoyé à ${partner()} 💌 Le résultat s’affichera quand elle ou il aura joué.` : g.game === 'quiz' ? 'Réponses dévoilées 💞 Note ses suppositions !' : 'Résultat dévoilé 💞');
    go('carnet');
  };
  const step = () => {
    const prog = `<div class="progress" style="margin:4px 0 16px"><i style="width:${(i / g.items.length) * 100}%"></i></div>`;
    if (g.game === 'wyr') {
      const [a, b] = g.items[i];
      wrap(`<div class="turn"><div class="who"><small>Question ${i + 1}/${g.items.length}</small>Tu préfères…</div><span class="score">${lvName(g.level)}</span></div>${prog}
        <button class="wyr-opt" data-a="pick" data-v="0">${esc(a)}</button><div class="wyr-or">OU</div><button class="wyr-opt" data-a="pick" data-v="1">${esc(b)}</button>`, {
        pick: (v) => { answers.push(+v); i++; i < g.items.length ? step() : finish(); },
      });
    } else if (g.game === 'aov') {
      const [lv, tr, da] = g.items[i]; const p = esc(partner());
      const head = `<div class="turn"><div class="who"><small>Tour ${i + 1}/${g.items.length}</small>Action ou vérité ?</div><span class="score">${lvName(lv)}</span></div>${prog}`;
      const next = (o) => { answers.push(o); choice = null; i++; i < g.items.length ? step() : finish(); };
      if (choice === null) {
        wrap(`${head}
          <p class="muted" style="text-align:center">Tu choisis, sans voir la carte. ${p} découvrira tes réponses après avoir joué.</p>
          <div class="row-btns"><button class="btn" data-a="c" data-v="t">💬 Vérité</button><button class="btn" data-a="c" data-v="d">⚡ Action</button></div>`,
        { c: (v) => { choice = v; step(); } });
      } else if (choice === 't') {
        wrap(`${head}
          <div class="card ${lv}"><div class="kind"><span>💬 Vérité</span></div><div class="text">${esc(aovText(tr))}</div></div>
          <textarea class="input note-input" id="aovt" maxlength="600" rows="4" placeholder="Ta réponse, en toute sincérité…"></textarea>
          <div class="row-btns"><button class="btn ghost" data-a="skip">🃏 Joker</button><button class="btn" data-a="ok">Valider</button></div>`, {
          ok: () => { const v = document.getElementById('aovt').value.trim(); if (!v) { toast('Écris ta réponse, ou prends un joker 🃏'); return; } next({ c: 't', a: v.slice(0, 600) }); },
          skip: () => next({ c: 't', j: 1 }),
        });
        setTimeout(() => { const t = document.getElementById('aovt'); if (t) t.focus(); }, 60);
      } else {
        wrap(`${head}
          <div class="card ${lv}"><div class="kind"><span>⚡ Action</span></div><div class="text">${esc(aovText(da))}</div></div>
          <p class="small muted" style="text-align:center">Vous n’êtes pas ensemble ? Promets-la : elle sera gardée dans le carnet pour la prochaine fois que vous vous voyez.</p>
          <div class="row-btns"><button class="btn ghost" data-a="skip">🃏 Joker</button><button class="btn" data-a="ok">🤝 Je promets</button></div>`, {
          ok: () => next({ c: 'd' }),
          skip: () => next({ c: 'd', j: 1 }),
        });
      }
    } else if (g.game === 'quiz') {
      const p = esc(partner()); const q = String(g.items[i] || '');
      wrap(`<div class="turn"><div class="who"><small>Question ${i + 1}/${g.items.length}</small>Qui me connaît ?</div></div>${prog}
        <div class="card neutral"><div class="text">${esc(q)}</div></div>
        <label class="small muted" for="qme">Ta vraie réponse</label>
        <input class="input" id="qme" maxlength="140" autocomplete="off" placeholder="Pour toi…">
        <label class="small muted" for="qgu" style="margin-top:10px;display:block">Et ${p}, d’après toi, répondrait…</label>
        <input class="input" id="qgu" maxlength="140" autocomplete="off" placeholder="Ta supposition sur ${p}">
        <p class="small muted" style="text-align:center">${p} ne verra rien avant d’avoir joué à son tour.</p>
        <button class="btn block" data-a="next">${i + 1 < g.items.length ? 'Question suivante' : 'Envoyer'}</button>`, {
        next: () => {
          const me = document.getElementById('qme').value.trim(); const gu = document.getElementById('qgu').value.trim();
          if (!me && !gu) { toast('Écris au moins une réponse 🙂'); return; }
          answers.push({ me: me.slice(0, 140), gu: gu.slice(0, 140) }); i++; i < g.items.length ? step() : finish();
        },
      });
      setTimeout(() => { const t = document.getElementById('qme'); if (t) t.focus(); }, 60);
    } else {
      const [lv, e, txt] = desireOf(g.items[i]);
      wrap(`<div class="turn"><div class="who"><small>Envie ${i + 1}/${g.items.length}</small>Ça te tente ?</div><span class="score">${lvName(lv)}</span></div>${prog}
        <div class="card ${lv}" style="min-height:200px;text-align:center;align-items:center;justify-content:center"><div style="font-size:46px">${e}</div><div class="text">${esc(txt)}</div></div>
        <p class="small muted" style="text-align:center">Tes « non » restent secrets : seules vos envies communes seront révélées.</p>
        <div class="row-btns" style="grid-template-columns:1fr 1fr 1fr"><button class="btn ghost" data-a="ans" data-v="0">Non</button><button class="btn ghost" data-a="ans" data-v="1">Pourquoi pas</button><button class="btn" data-a="ans" data-v="2">Oui 🔥</button></div>`, {
        ans: (v) => { answers.push(+v); i++; i < g.items.length ? step() : finish(); },
      });
    }
  };
  step();
}

/* Je note ses suppositions sur moi, une par une. */
function judgeSet(g) {
  const G = GAMES[g.game]; const p = esc(partner()); const res = []; let i = 0;
  const a = g.mine.b.picks || []; const b = g.theirs.b.picks || [];
  const step = () => {
    const x = a[i] || {}; const y = b[i] || {};
    K.view(`${K.header(`${G.e} ${G.name}`)}
      <div class="turn"><div class="who"><small>Question ${i + 1}/${g.items.length}</small>${p} te connaît ?</div></div>
      <div class="progress" style="margin:4px 0 16px"><i style="width:${(i / g.items.length) * 100}%"></i></div>
      <div class="card neutral"><div class="text">${esc(g.items[i])}</div></div>
      <div class="answer-box"><small>Ta réponse</small><p>${esc(x.me || '—')}</p></div>
      <div class="answer-box"><small>Ce que ${p} pensait</small><p>${esc(y.gu || '—')}</p></div>
      <div class="row-btns"><button class="btn ghost" data-a="j" data-v="0">✗ Raté</button><button class="btn" data-a="j" data-v="1">✓ Bien vu</button></div>`, {
      home: () => go('carnet'),
      j: (v) => {
        res.push(+v); i++;
        if (i < g.items.length) return step();
        post('ans', g.r, { game: 'quiz', judge: res }); buzz([20, 40, 20]);
        toast(`${partner()} te connaît à ${res.filter(Boolean).length}/${g.items.length} 💞`); go('carnet');
      },
    });
  };
  step();
}

function setCard(g) {
  const G = GAMES[g.game]; const p = esc(partner());
  const both = g.mine && g.theirs; const starterMe = g.mine && g.mine.b.items;
  let body = '';
  if (both) {
    const a = g.mine.b.picks || []; const b = g.theirs.b.picks || [];
    if (g.game === 'aov') {
      const a = g.mine.b.picks || []; const b = g.theirs.b.picks || [];
      const promised = [];
      const side = (who, o, it, mine) => {
        if (!o) return '';
        const [, tr, da] = it;
        if (o.c === 'd') { const txt = String(da || '').split('|')[0].replace(/\{p\}/g, mine ? partner() : (store.p1 || 'toi')); if (!o.j) promised.push(`${who} : ${txt}`); return `<div><b>${who}</b> · ⚡ ${esc(txt)}${o.j ? ' — 🃏 joker' : ' — 🤝 promis'}</div>`; }
        const txt = String(tr || '').split('|')[0].replace(/\{p\}/g, mine ? partner() : (store.p1 || 'toi'));
        return `<div><b>${who}</b> · 💬 ${esc(txt)}<br>${o.j ? '🃏 joker' : `« ${nl(o.a || '')} »`}</div>`;
      };
      const lines = g.items.map((it, k) => `<div class="note-line"><span>${side('Toi', a[k], it, true)}${side(p, b[k], it, false)}</span></div>`).join('');
      body = `<p class="note-q">${promised.length ? `${promised.length} action${promised.length > 1 ? 's' : ''} promise${promised.length > 1 ? 's' : ''} pour vos retrouvailles 🤝` : 'Vos vérités sont dévoilées 💞'}</p>
        ${promised.length ? promised.map((x) => `<div class="note-line ok"><span>⚡ ${esc(x)}</span></div>`).join('') : ''}
        <details class="note-more"><summary>Voir les réponses</summary>${lines}</details>`;
    } else if (g.game === 'quiz') {
      const a = g.mine.b.picks || []; const b = g.theirs.b.picks || [];
      const sc = (j) => (Array.isArray(j) ? j.filter(Boolean).length : null);
      const meKnow = sc(g.theirJudge); const theyKnow = sc(g.myJudge); const n = g.items.length;
      const mark = (j, k) => (Array.isArray(j) ? (j[k] ? ' ✓' : ' ✗') : '');
      body = `${meKnow !== null || theyKnow !== null ? `<p class="note-q">${meKnow !== null ? `Tu connais ${p} : ${meKnow}/${n}` : `${p} n’a pas encore noté tes suppositions`}<br>${theyKnow !== null ? `${p} te connaît : ${theyKnow}/${n}` : 'Note ses suppositions sur toi 👇'}</p>` : '<p class="note-q">Vos réponses sont dévoilées 💞</p>'}
        ${needJudge(g) ? `<button class="btn small" data-a="judgeset" data-v="${esc(g.r)}" style="margin-bottom:10px">Noter ses suppositions</button>` : ''}
        <details class="note-more"><summary>Voir les réponses</summary>${g.items.map((q, k) => { const x = a[k] || {}; const y = b[k] || {}; return `<div class="note-line"><span><b>${esc(q)}</b><br>Toi : ${esc(x.me || '—')} · ${p} pensait : ${esc(y.gu || '—')}${mark(g.myJudge, k)}<br>${p} : ${esc(y.me || '—')} · Tu pensais : ${esc(x.gu || '—')}${mark(g.theirJudge, k)}</span></div>`; }).join('')}</details>`;
    } else if (g.game === 'wyr') {
      const same = g.items.filter((x, k) => a[k] === b[k]).length;
      body = `<p class="note-q">${same}/${g.items.length} d’accord ${same >= g.items.length * 0.7 ? '💞' : same >= g.items.length * 0.4 ? '🙂' : '🔥'}</p>
        <details class="note-more"><summary>Voir le détail</summary>${g.items.map(([x, y], k) => `<div class="note-line ${a[k] === b[k] ? 'ok' : 'ko'}"><span>${esc(a[k] === b[k] ? (a[k] ? y : x) : `${a[k] ? y : x} / ${b[k] ? y : x}`)}</span><small>${a[k] === b[k] ? 'Même choix' : `Toi / ${p}`}</small></div>`).join('')}</details>`;
    } else {
      const common = g.items.map((x, k) => ({ x, k, s: Math.min(a[k] || 0, b[k] || 0), h: (a[k] === 2 && b[k] === 2) })).filter((o) => o.s >= 1);
      body = `<p class="note-q">${common.length} envie${common.length > 1 ? 's' : ''} en commun 💘</p>
        ${common.length ? common.map((o) => { const [lv, e, txt] = desireOf(o.x); return `<div class="note-line ok"><span>${e} ${esc(txt)}</span><small>${o.h ? '🔥 Tous les deux : oui' : 'Pourquoi pas'}</small></div>`; }).join('') : '<p class="small muted">Aucune envie commune cette fois. Les « non » restent secrets.</p>'}`;
    }
  } else if (g.mine) body = `<div class="note-wait">Tu as joué. En attente de ${p}… Le résultat s’affichera quand elle ou il aura joué à son tour.</div>`;
  else body = `<div class="note-ans locked">🔒 ${p} a joué ${g.items.length} ${g.game === 'match' ? 'envies' : g.game === 'aov' ? 'tours' : 'questions'}. À ton tour, puis vous découvrez le résultat.</div>
    <button class="btn small" data-a="playset" data-v="${esc(g.r)}" style="margin-top:10px">Jouer</button>`;
  return `<div class="note-card"><div class="note-meta"><span>${G.e} ${G.name}${g.level ? ` · ${lvName(g.level)}` : ''}${starterMe ? ' · lancé par toi' : ''}</span><span>${when(g.last)}</span></div>${body}</div>`;
}

/* Bandeau d'accueil */
function banner() {
  if (!linked()) return '';
  const u = unread(); const all = threads();
  const todo = all.filter((t) => !t.mine && (t.theirs || (t.asker && t.asker !== myId))).length + sets().filter(setTodo).length;
  const dailyDone = all.some((t) => t.r === dayRef() && t.mine);
  return `<button class="persona-banner carnet-banner" data-a="game" data-v="carnet">
    <span class="pb-e">📬${u ? `<i class="dot">${u}</i>` : ''}</span>
    <span class="pb-t"><span class="eyebrow">Notre carnet · à distance</span>
      <b>${u ? `${esc(partner())} t’a écrit` : todo ? `${todo} réponse${todo > 1 ? 's' : ''} t’attend${todo > 1 ? 'ent' : ''}` : dailyDone ? 'Revoir ce que vous vous êtes dit' : 'Réponds à la question du jour'}</b>
      <span class="muted small">Questions, Action ou vérité, Tu préfères, Match… chacun à son rythme.</span></span>
    <span class="pb-go">→</span></button>`;
}

/* Synchronisation régulière tant que l'app est ouverte */
const tick = () => { if (!document.hidden) flush().then(pull); };
document.addEventListener('visibilitychange', tick);
window.addEventListener('online', tick);
window.addEventListener('DOMContentLoaded', () => { badge(); setTimeout(tick, 800); if (pushState() === 'on') setTimeout(() => saveSub().catch(() => {}), 2500); });
setInterval(tick, 30000);

window.KovlySync = { newSet, hasSet: (g) => !!GAMES[g], post, merge, mine, link, ensureCouple, linked, partner, banner, unread, myId, status: () => server };
K.Sync = window.KovlySync;
K.ROUTES.carnet = carnet;
})();
