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
  wrap(`
    <p class="muted" style="margin-top:0">Répondez chacun de votre côté, quand vous voulez. La réponse de ${esc(partner())} se dévoile dès que tu as répondu. Tout reste ici pour y revenir.</p>
    ${pushCard()}
    ${card(daily, true)}
    ${todo.length ? `<h2 class="section">À toi de répondre <span class="count">${todo.length}</span></h2>${todo.map((t) => card(t)).join('')}` : ''}
    <div class="row-btns" style="margin-top:18px">
      <button class="btn ghost" data-a="newq">🎲 Une question</button>
      <button class="btn ghost" data-a="ask">✍️ Ma question</button>
    </div>
    <h2 class="section">Ce que vous vous êtes dit</h2>
    ${hist.length ? hist.map((t) => card(t)).join('') : '<p class="small muted">Vos réponses apparaîtront ici, de la plus récente à la plus ancienne.</p>'}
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

/* Bandeau d'accueil */
function banner() {
  if (!linked()) return '';
  const u = unread(); const all = threads();
  const todo = all.filter((t) => !t.mine && (t.theirs || (t.asker && t.asker !== myId))).length;
  const dailyDone = all.some((t) => t.r === dayRef() && t.mine);
  return `<button class="persona-banner carnet-banner" data-a="game" data-v="carnet">
    <span class="pb-e">📬${u ? `<i class="dot">${u}</i>` : ''}</span>
    <span class="pb-t"><span class="eyebrow">Notre carnet · à distance</span>
      <b>${u ? `${esc(partner())} t’a écrit` : todo ? `${todo} réponse${todo > 1 ? 's' : ''} t’attend${todo > 1 ? 'ent' : ''}` : dailyDone ? 'Revoir ce que vous vous êtes dit' : 'Réponds à la question du jour'}</b>
      <span class="muted small">Chacun répond de son côté, tout est gardé.</span></span>
    <span class="pb-go">→</span></button>`;
}

/* Synchronisation régulière tant que l'app est ouverte */
const tick = () => { if (!document.hidden) flush().then(pull); };
document.addEventListener('visibilitychange', tick);
window.addEventListener('online', tick);
window.addEventListener('DOMContentLoaded', () => { badge(); setTimeout(tick, 800); if (pushState() === 'on') setTimeout(() => saveSub().catch(() => {}), 2500); });
setInterval(tick, 30000);

window.KovlySync = { post, merge, mine, link, ensureCouple, linked, partner, banner, unread, myId, status: () => server };
K.Sync = window.KovlySync;
K.ROUTES.carnet = carnet;
})();
