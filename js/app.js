/* Kovly — application (vanilla JS, sans dépendance). */
(() => {
'use strict';

/* ================= Outils ================= */
const app = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const LV = Object.fromEntries(LEVELS.map((l) => [l.id, l]));
const LV_IDS = LEVELS.map((l) => l.id);
/* Mélange : 3 cartes de chaque niveau, tirées dans le désordre (paquet de 12, puis on recommence). */
LV.mix = { id: 'mix', name: 'Mélange', emoji: '🎲', desc: '3 cartes de chaque niveau, dans le désordre.' };
const PLAY_IDS = [...LV_IDS, 'mix'];
const mixBags = {};
function pickLv(key, level) {
  if (level !== 'mix') return level;
  if (!mixBags[key] || !mixBags[key].length) mixBags[key] = shuffle(LV_IDS.flatMap((l) => [l, l, l]));
  return mixBags[key].pop();
}
const mixPos = (key) => 12 - ((mixBags[key] || []).length);
const lvBadge = (lv, level, key) => `${LV[lv].emoji} ${LV[lv].name}${level === 'mix' ? ` · 🎲 ${mixPos(key)}/12` : ''}`;
const levelPills = (cur) => `<div class="pills" style="justify-content:center">${PLAY_IDS.map((id) => `<button class="pill" data-a="lv" data-v="${id}" aria-pressed="${id === cur}">${LV[id].emoji} ${LV[id].name}</button>`).join('')}</div>`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
/* « de Hugo » mais « d’Alex » */
const deName = (n) => (/^[aeiouyhàâäéèêëîïôöûùü]/i.test(n) ? 'd’' : 'de ') + `<b>${esc(n)}</b>`;
/* Tirage des dés : une action, une zone qui lui correspond, une durée adaptée (0 = une fois). */
function rollDice(lv) { const act = pick(DICE[lv]); return { a: act.a, z: pick(act.z), d: act.d.length ? pick(act.d) : 0 }; }
const diceSentence = (r, other) => `${esc(r.a)} ${esc(r.z)} ${deName(other)}${r.d ? ` pendant ${r.d} secondes` : ''}.`;
const buzz = (ms = 12) => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };
const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/* ================= Stockage local ================= */
const KEY = 'kovly:v1';
const store = Object.assign({
  adult: false, p1: '', p2: '', pin: null,
  custom: { truth: {}, dare: {} },
  daily: { last: null, streak: 0 },
  lastMatch: null,
}, JSON.parse(localStorage.getItem(KEY) || '{}'));
const save = () => localStorage.setItem(KEY, JSON.stringify(store));
const P = () => [store.p1 || 'Joueur 1', store.p2 || 'Joueur 2'];

/* Remplace {p} par le prénom du partenaire ; extrait le minuteur "|60". */
function fill(raw, partner) {
  const [txt, t] = String(raw).split('|');
  return { text: esc(txt).replaceAll('{p}', `<b>${esc(partner)}</b>`), time: t ? parseInt(t, 10) : 0 };
}

/* Paquets sans répétition jusqu'à épuisement. */
const decks = {};
function draw(key, source) {
  if (!decks[key] || !decks[key].length) decks[key] = shuffle(source);
  return decks[key].pop();
}
const truths = (lv) => TRUTHS[lv].concat(store.custom.truth[lv] || []);
const dares = (lv) => DARES[lv].concat(store.custom.dare[lv] || []);

/* ================= Rendu & navigation ================= */
let cleanup = [];
function view(html, handlers = {}, level = null) {
  cleanup.forEach((f) => f()); cleanup = [];
  document.body.dataset.level = level || '';
  /* Même écran redessiné (choix d'un niveau, carte suivante…) : on garde la position.
     Nouvel écran : on remonte en haut. */
  const key = location.hash + '|' + ((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '');
  const y = window.scrollY; const same = key === lastViewKey; lastViewKey = key;
  app.innerHTML = `<section class="screen">${html}</section>`;
  app.querySelectorAll('[data-a]').forEach((el) => {
    el.addEventListener('click', (e) => { buzz(); const fn = handlers[el.dataset.a]; if (fn) fn(el.dataset.v, el, e); });
  });
  window.scrollTo(0, same ? y : 0);
}
let lastViewKey = '';
const header = (title) => `
  <div class="topbar">
    <div class="back-title"><button class="icon-btn" data-a="home" aria-label="Retour">←</button><h1>${title}</h1></div>
  </div>`;
const homeH = { home: () => go('') };
function go(route) { if (location.hash.slice(1) === route) router(); else location.hash = route; }
window.addEventListener('hashchange', () => router());

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2200);
}

function modal(html, handlers = {}, opts = {}) {
  modalRoot.innerHTML = `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  const back = modalRoot.firstElementChild;
  const close = () => { modalRoot.innerHTML = ''; };
  if (opts.dismiss !== false) back.addEventListener('click', (e) => { if (e.target === back) close(); });
  back.querySelectorAll('[data-a]').forEach((el) => el.addEventListener('click', () => { buzz(); handlers[el.dataset.a] && handlers[el.dataset.a](el.dataset.v, el, close); }));
  return { el: back, close };
}

/* ================= Consentement ================= */
const consented = new Set();
function consent(level) {
  if (level === 'mix') level = 'extreme';
  if (level !== 'pimente' && level !== 'extreme') return Promise.resolve(true);
  if (consented.has(level)) return Promise.resolve(true);
  const [a, b] = P();
  return new Promise((resolve) => {
    const ok = [false, false];
    const m = modal(`
      <h2>${LV[level].emoji} On passe en mode ${LV[level].name} ?</h2>
      <p>Chacun confirme de son côté. Vous pouvez toujours jouer un joker ou dire stop : le jeu s'arrête dès que l'un de vous le veut.</p>
      <div class="consent-btns">
        <button data-a="ok" data-v="0" aria-pressed="false">✋ ${esc(a)}<br><span class="small muted">je suis partant·e</span></button>
        <button data-a="ok" data-v="1" aria-pressed="false">✋ ${esc(b)}<br><span class="small muted">je suis partant·e</span></button>
      </div>
      <div class="stack">
        <button class="btn block" data-a="go" disabled>C'est parti</button>
        <button class="btn ghost block" data-a="no">Rester plus doux</button>
      </div>`, {
      ok: (v, el) => { ok[v] = !ok[v]; el.setAttribute('aria-pressed', ok[v]); m.el.querySelector('[data-a=go]').disabled = !(ok[0] && ok[1]); },
      go: (v, el, close) => { consented.add(level); if (level === 'extreme') consented.add('pimente'); close(); resolve(true); },
      no: (v, el, close) => { close(); resolve(false); },
    }, { dismiss: false });
  });
}

/* ================= Minuteur ================= */
let audioCtx;
function ding() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.18].forEach((d, i) => {
      const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
      o.frequency.value = i ? 1046 : 784; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, audioCtx.currentTime + d);
      g.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + d + 0.5);
      o.connect(g).connect(audioCtx.destination); o.start(audioCtx.currentTime + d); o.stop(audioCtx.currentTime + d + 0.55);
    });
  } catch (e) {}
}
const timerHTML = (sec) => sec ? `<div class="timer" id="timer" data-s="${sec}"><button data-a="timer" aria-label="Lancer le minuteur">▶︎</button><span class="t">${fmt(sec)}</span><span class="small">minuteur</span></div>` : '';
function startTimer() {
  const box = document.getElementById('timer'); if (!box || box.dataset.run) return;
  box.dataset.run = '1';
  let s = parseInt(box.dataset.s, 10); const t = box.querySelector('.t'); box.querySelector('button').textContent = '⏳';
  const iv = setInterval(() => {
    s -= 1; t.textContent = fmt(Math.max(0, s));
    if (s <= 0) { clearInterval(iv); box.classList.add('done'); box.querySelector('button').textContent = '✓'; buzz([80, 60, 80]); ding(); }
  }, 1000);
  cleanup.push(() => clearInterval(iv));
}

/* ================= Sélecteur de niveau ================= */
function levelPicker({ title, intro, levels = LV_IDS, multi = false, mix = !multi, initial, cta = 'Jouer', onStart }) {
  if (mix) levels = [...levels, 'mix'];
  let sel = initial || (multi ? [levels[0]] : levels[0]);
  const isOn = (id) => (multi ? sel.includes(id) : sel === id);
  const render = () => view(`
    ${header(title)}
    <p class="muted" style="margin-top:0">${intro}</p>
    <h2 class="section">${multi ? 'Niveaux inclus' : 'Choisis votre niveau'}</h2>
    <div class="levels">
      ${levels.map((id) => `<button class="level-chip ${id}${id === 'mix' ? ' wide' : ''}" data-a="lv" data-v="${id}" aria-pressed="${isOn(id)}">
        <span class="e">${LV[id].emoji}</span><b>${LV[id].name}</b><span>${LV[id].desc}</span></button>`).join('')}
    </div>
    <div style="margin-top:auto;padding-top:24px"><button class="btn block" data-a="start" ${multi && !sel.length ? 'disabled' : ''}>${cta}</button></div>
  `, {
    ...homeH,
    lv: (id) => {
      if (multi) sel = sel.includes(id) ? sel.filter((x) => x !== id) : LV_IDS.filter((x) => sel.includes(x) || x === id);
      else sel = id;
      render();
    },
    start: async () => {
      const hottest = multi ? sel[sel.length - 1] : sel;
      if (await consent(hottest)) onStart(sel);
    },
  }, multi || sel === 'mix' ? null : sel);
  render();
}

/* ================= Accueil ================= */
const GAMES = [
  { id: 'aov', e: '🎯', name: 'Action ou vérité', desc: 'Le classique, en 4 niveaux, avec minuteur et jokers.', badge: '320 cartes' },
  { id: 'match', e: '💘', name: 'Match des envies', desc: 'Chacun swipe en secret. Seules vos envies communes sont révélées.', badge: 'Nouveau', isNew: true },
  { id: 'wyr', e: '⚖️', name: 'Tu préfères', desc: 'Votez en secret, découvrez votre taux d’accord.', badge: 'Compatibilité' },
  { id: 'dice', e: '🎲', name: 'Dés coquins', desc: 'Action + zone + durée. Le hasard décide.', badge: '4 niveaux' },
  { id: 'nhie', e: '🙊', name: 'Je n’ai jamais', desc: 'Confessions à deux, du mignon à l’inavouable.', badge: 'Confessions' },
  { id: 'quiz', e: '🧠', name: 'Qui me connaît ?', desc: 'L’un répond en secret, l’autre devine.', badge: 'Duel' },
  { id: 'topics', e: '🗞️', name: 'De tout et de rien', desc: 'Actu, voyage, argent, famille, rêves… 20 thèmes pour parler.', badge: '127 sujets', isNew: true },
  { id: 'deep', e: '🌙', name: 'Conversations', desc: 'Des questions profondes pour se (re)découvrir.', badge: 'Sans écran' },
  { id: 'perso', e: '🧬', name: 'Personnalité', desc: 'Vos types en 4 lettres et votre compatibilité.', badge: '16 types', isNew: true },
  { id: 'custom', e: '✍️', name: 'Vos cartes', desc: 'Écrivez vos propres actions et vérités.', badge: 'Perso' },
];

/* Même contenu du jour sur les deux téléphones (tiré de la date). */
function daySeed(salt) { let h = 2166136261; for (const c of todayKey() + salt) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; }
const ALL_TOPICS = Object.entries(TOPICS).flatMap(([cat, qs]) => qs.map((q) => [cat, q]));
const dailyTopic = () => ALL_TOPICS[daySeed('topic') % ALL_TOPICS.length];
const dailyMission = (spicy) => (spicy ? SPICY_MISSIONS : MISSIONS)[daySeed(spicy ? 'spicy' : 'mission') % (spicy ? SPICY_MISSIONS : MISSIONS).length];
let spicyDaily = false;

/* Interrupteur Ensemble / À distance. Si vos téléphones sont reliés par une salle,
   le changement s'applique aux deux en même temps. */
function modeBar() {
  const KR = window.KovlyRoom; const linked = KR && KR.linked();
  const cur = store.mode === 'two' ? 'two' : 'one';
  return `<div class="mode-switch" role="group" aria-label="Mode de jeu">
      <button data-a="setmode" data-v="one" aria-pressed="${cur === 'one'}">👫 Ensemble</button>
      <button data-a="setmode" data-v="two" aria-pressed="${cur === 'two'}">📱💗📱 À distance</button>
    </div>
    <p class="mode-note">${linked ? `<i class="${KR.online() ? 'on' : ''}"></i>Relié à ${esc(KR.partner())} · le changement s’applique à vos deux téléphones` : cur === 'one' ? 'Côte à côte, sur ce téléphone.' : 'Chacun sur son téléphone, reliés par une salle.'}</p>`;
}
function setMode(v) {
  const KR = window.KovlyRoom;
  if (KR && KR.linked()) return KR.setMode(v);
  store.mode = v; save();
  if (v === 'two') go('room'); else home();
}

function home() {
  const done = store.daily.last === todayKey();
  const duoBlock = `
    <div class="duo">
      <div class="tag">À distance ce soir ?</div>
      <h3>Jouez sur <em>deux téléphones</em></h3>
      <p class="muted">Chacun sur son écran, synchronisés en direct. Sans compte.</p>
      ${window.KovlyRoom && KovlyRoom.active() ? `<button class="btn block" data-a="room">↩︎ Revenir à la salle ${esc(KovlyRoom.code())}</button>` : `
      <div class="row-btns"><button class="btn light" data-a="room">Créer une salle</button><button class="btn ghost" data-a="join">Rejoindre</button></div>`}
      <div class="steps">
        <div><b>1</b><span>📱</span>Créez une salle</div>
        <div><b>2</b><span class="code-mini">K7M2QX</span>Envoyez le code</div>
        <div><b>3</b><span>📱 💗 📱</span>Jouez ensemble</div>
      </div>
    </div>`;
  const pe = store.persona || {};
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  view(`
    <div class="topbar">
      <div class="brand"><img class="logo" src="icons/logo.png" alt="">Kovly</div>
      <button class="icon-btn" data-a="settings" aria-label="Réglages">⚙︎</button>
    </div>
    <div class="hero">
      <div class="eyebrow">Jeux pour couples · 18+</div>
      <h1>Jouez à deux,<br><em>montez en température.</em></h1>
      <p>${store.p1 && store.p2 && store.mode !== 'two' ? `${esc(store.p1)} & ${esc(store.p2)}, ` : store.p1 ? `${esc(store.p1)}, ` : ''}des jeux pour couples du plus doux au plus fou. Gratuit, hors-ligne, rien ne quitte votre téléphone.</p>
      <div class="heat-scale">
        <span style="background:var(--doux-a)"></span><span style="background:var(--sympa-a)"></span>
        <span style="background:var(--pimente-a)"></span><span style="background:var(--extreme-a)"></span>
      </div>
      <div class="heat-labels"><span>🌸 Doux</span><span>😏 Sympa</span><span>🌶️ Pimenté</span><span>🔥 Extrême</span></div>
    </div>
    ${modeBar()}
    ${store.mode === 'two' ? duoBlock : ''}

    <button class="feature" data-a="game" data-v="montee">
      <div class="tag">La soirée guidée</div>
      <h3>La <em>Montée</em></h3>
      <p>Un mélange de tous les jeux qui monte en température, carte après carte, jusqu’au niveau que vous choisissez.</p>
      <span class="go">Commencer la soirée →</span>
    </button>

    <div class="daily">
      <div class="row"><span class="label">Aujourd’hui, à deux</span><span class="streak">${store.daily.streak ? `🔥 ${store.daily.streak} jour${store.daily.streak > 1 ? 's' : ''}` : ''}</span></div>
      <div class="daily-item"><span class="k">💬 Le sujet du jour · ${esc(dailyTopic()[0])}</span><p>${esc(dailyTopic()[1])}</p></div>
      <div class="daily-item"><span class="k">${spicyDaily ? '🌶️ La mission pimentée' : '✨ La mission du jour'}</span><p>${esc(dailyMission(spicyDaily))}</p></div>
      <div class="row-btns" style="margin-top:4px">
        <button class="btn small ghost" data-a="spicy">${spicyDaily ? '🌸 Version douce' : '🌶️ Version pimentée'}</button>
        ${done ? '<span class="small muted" style="align-self:center;text-align:center">Fait aujourd’hui ✓</span>' : '<button class="btn small" data-a="daily">On l’a fait ✓</button>'}
      </div>
      ${window.KovlySync ? `<button class="btn small ghost block" data-a="game" data-v="carnet" style="margin-top:10px">✍️ Y répondre chacun de son côté</button>` : ''}
      <p class="small muted" style="font-family:var(--body);font-size:12px;margin:10px 0 0">Le même sujet s’affiche sur vos deux téléphones, même à distance. Nouveau chaque jour.</p>
    </div>

    ${window.KovlySync ? KovlySync.banner() : ''}

    ${store.mode !== 'two' ? duoBlock : ''}

    <button class="persona-banner" data-a="game" data-v="perso">
      <span class="pb-e">${pe.me ? (KovlyPersona.TYPES[pe.me] || [])[1] || '🧬' : '🧬'}</span>
      <span class="pb-t"><span class="eyebrow">Test de personnalité</span>
        <b>${pe.me && pe.partner ? `Votre duo : ${pe.me} & ${pe.partner}` : pe.me ? `Tu es ${pe.me} · ${esc(KovlyPersona.TYPES[pe.me][0])}` : 'Quel duo formez-vous ?'}</b>
        <span class="muted small">${pe.me && pe.partner ? 'Revoir ce que dit votre combinaison' : '16 questions, vos 4 lettres (ENFJ, ISTP…) et votre compatibilité'}</span></span>
      <span class="pb-go">→</span>
    </button>

    <h2 class="section">Les jeux</h2>
    <div class="grid">
      ${GAMES.map((g) => `<button class="game-tile" data-a="game" data-v="${g.id}">
        <span class="emoji">${g.e}</span><h4>${g.name}</h4><p>${g.desc}</p>
        <span class="badge ${g.isNew ? 'new' : ''}">${g.badge}</span></button>`).join('')}
    </div>

    ${standalone ? '' : `<div class="install-banner">
      <span style="font-size:28px">📲</span>
      <div class="txt"><b>Installer Kovly</b><span class="muted">Sur votre écran d’accueil, même sans connexion.</span></div>
      <button class="btn small" data-a="install">Installer</button></div>`}

    <div class="footer">Réservé aux adultes (18+). Le consentement, c’est à chaque carte :<br>un joker ou un « stop » suffit, sans justification.</div>
  `, {
    settings: () => go('settings'),
    game: (id) => go(id),
    install: () => install(),
    spicy: () => { spicyDaily = !spicyDaily; home(); },
    setmode: setMode,
    room: () => go('room'),
    join: () => go('join'),
    daily: () => {
      const y = new Date(); y.setDate(y.getDate() - 1);
      store.daily.streak = store.daily.last === todayKey(y) ? store.daily.streak + 1 : 1;
      store.daily.last = todayKey(); save(); buzz(30); toast('Bravo, défi relevé 💞'); home();
    },
  });
}

/* ================= Action ou vérité ================= */
function aov() {
  levelPicker({
    title: 'Action ou vérité', intro: 'Chacun son tour. Relevez le défi pour marquer un point, ou utilisez un des 3 jokers.',
    onStart: (level) => {
      const s = { level, turn: 0, scores: [0, 0], jokers: [3, 3], card: null };
      const names = P();
      const render = () => {
        const me = names[s.turn], other = names[1 - s.turn];
        const scores = `<div class="scores">${names.map((n, i) => `<span class="score ${i === s.turn ? 'active' : ''}">${esc(n)} · ${s.scores[i]}</span>`).join('')}</div>`;
        let body;
        if (!s.card) {
          body = `
            <div class="card neutral" style="min-height:220px;text-align:center;align-items:center">
              <div class="kind" style="justify-content:center">${LV[s.level].emoji} ${LV[s.level].name}</div>
              <div class="text">${esc(me)}, action ou vérité ?</div>
            </div>
            <div class="choice-big">
              <button data-a="draw" data-v="truth"><span class="e">💬</span>Vérité</button>
              <button data-a="draw" data-v="dare"><span class="e">⚡</span>Action</button>
            </div>
            <button class="btn ghost block" data-a="draw" data-v="rand">🎲 Le hasard choisit</button>`;
        } else {
          const c = fill(s.card.raw, other);
          body = `
            <div class="card ${s.card.lv}">
              <div class="kind"><span>${s.card.type === 'truth' ? '💬 Vérité' : '⚡ Action'}</span><span>${lvBadge(s.card.lv, s.level, 'aov')}</span></div>
              <div class="text">${c.text}</div>
              ${timerHTML(c.time)}
            </div>
            <div class="row-btns">
              <button class="btn ghost" data-a="joker" ${s.jokers[s.turn] ? '' : 'disabled'}>🃏 Joker (${s.jokers[s.turn]})</button>
              <button class="btn" data-a="done">Relevé ✓</button>
            </div>`;
        }
        view(`${header('Action ou vérité')}
          <div class="play">
            <div class="turn"><div class="who"><small>C’est au tour de</small>${esc(me)}</div>${scores}</div>
            ${body}
            ${levelPills(s.level)}
          </div>`, {
          ...homeH,
          draw: (t) => {
            const type = t === 'rand' ? pick(['truth', 'dare']) : t;
            const lv = pickLv('aov', s.level);
            s.card = { type, lv, raw: draw(`${type}-${lv}`, type === 'truth' ? truths(lv) : dares(lv)) };
            render();
          },
          done: () => { s.scores[s.turn]++; s.card = null; s.turn = 1 - s.turn; render(); },
          joker: () => { s.jokers[s.turn]--; s.card = null; s.turn = 1 - s.turn; toast('Joker joué, sans justification 🃏'); render(); },
          timer: startTimer,
          lv: async (id) => { if (await consent(id)) { s.level = level = id; s.card = null; } render(); },
        }, s.card ? s.card.lv : s.level === 'mix' ? null : s.level);
      };
      render();
    },
  });
}

/* ================= Tu préfères ================= */
function wyr() {
  levelPicker({
    title: 'Tu préfères', intro: 'Chacun vote en secret, puis on révèle. Êtes-vous sur la même longueur d’onde ?',
    onStart: (level) => {
      const names = P();
      const s = { phase: 0, picks: [null, null], agree: 0, total: 0 };
      const nextQ = () => { s.lv = pickLv('wyr', level); s.q = draw(`wyr-${s.lv}`, WYR[s.lv]); };
      nextQ();
      const render = () => {
        const [a, b] = s.q;
        let top, opts, foot = '';
        if (s.phase < 2) {
          top = `<div class="turn"><div class="who"><small>Vote secret</small>${esc(names[s.phase])}, tu préfères…</div><span class="score">${s.total ? Math.round((s.agree / s.total) * 100) + '% d’accord' : '—'}</span></div>
            <div class="pills" style="justify-content:center"><span class="lv ${s.lv}">${lvBadge(s.lv, level, 'wyr')}</span></div>`;
          opts = `<button class="wyr-opt" data-a="pick" data-v="0">${esc(a)}</button><div class="wyr-or">OU</div><button class="wyr-opt" data-a="pick" data-v="1">${esc(b)}</button>`;
          if (s.phase === 1) foot = `<p class="small muted" style="text-align:center">${esc(names[0])} a voté. ${esc(names[1])}, à toi — sans regarder !</p>`;
        } else {
          const same = s.picks[0] === s.picks[1];
          const who = (i) => names.filter((n, k) => s.picks[k] === i).map(esc).join(' & ');
          top = `<div class="result-hero" style="padding:0"><h2>${same ? '💞 Même choix !' : '🔥 Désaccord… débattez !'}</h2><p class="muted" style="margin:0">Taux d’accord : ${Math.round((s.agree / s.total) * 100)}% sur ${s.total} question${s.total > 1 ? 's' : ''}</p></div>`;
          opts = `<div class="wyr-opt ${s.picks.includes(0) ? (same ? 'pick-a' : 'pick-a') : ''}">${esc(a)}<span class="who">${who(0) || '—'}</span></div><div class="wyr-or">OU</div>
                  <div class="wyr-opt ${s.picks.includes(1) ? 'pick-b' : ''}">${esc(b)}<span class="who">${who(1) || '—'}</span></div>`;
          foot = `<button class="btn block" data-a="next">Question suivante</button>`;
        }
        view(`${header('Tu préfères')}<div class="play">${top}<div class="wyr">${opts}</div>${foot}</div>`, {
          ...homeH,
          pick: (v) => {
            s.picks[s.phase] = +v; s.phase++;
            if (s.phase === 2) { s.total++; if (s.picks[0] === s.picks[1]) { s.agree++; buzz([30, 40, 30]); } }
            render();
          },
          next: () => { s.phase = 0; s.picks = [null, null]; nextQ(); render(); },
        }, s.lv);
      };
      render();
    },
  });
}

/* ================= Je n'ai jamais ================= */
function nhie() {
  levelPicker({
    title: 'Je n’ai jamais', intro: 'Lisez la phrase. Celui ou celle qui l’a déjà fait lève la main… et raconte.',
    onStart: (level) => {
      const names = P();
      const s = { did: [false, false], count: [0, 0] };
      const nextQ = () => { s.lv = pickLv('nhie', level); s.q = draw(`nhie-${s.lv}`, NHIE[s.lv]); };
      nextQ();
      const render = () => {
        const c = fill(s.q, names[1]);
        view(`${header('Je n’ai jamais')}
          <div class="play">
            <div class="turn"><div class="who"><small>Aveux</small>Qui l’a déjà fait ?</div>
              <div class="scores">${names.map((n, i) => `<span class="score">${esc(n)} · ${s.count[i]}</span>`).join('')}</div></div>
            <div class="card ${s.lv}">
              <div class="kind"><span>🙊 Je n’ai jamais…</span><span>${lvBadge(s.lv, level, 'nhie')}</span></div>
              <div class="text">…${c.text}</div>
              ${s.did[0] && s.did[1] ? '<div class="sub">Tous les deux ? Alors racontez chacun votre version 😏</div>' : s.did[0] || s.did[1] ? '<div class="sub">Une main levée = une histoire à raconter.</div>' : ''}
            </div>
            <div class="consent-btns" style="margin:0">
              ${names.map((n, i) => `<button data-a="did" data-v="${i}" aria-pressed="${s.did[i]}">🙋 ${esc(n)}<br><span class="small muted">moi, si !</span></button>`).join('')}
            </div>
            <button class="btn block" data-a="next">Suivante</button>
          </div>`, {
          ...homeH,
          did: (i) => { s.did[i] = !s.did[i]; render(); },
          next: () => { s.did.forEach((d, i) => { if (d) s.count[i]++; }); s.did = [false, false]; nextQ(); render(); },
        }, s.lv);
      };
      render();
    },
  });
}

/* ================= Match des envies ================= */
function handoff(name, msg, onReady) {
  view(`${header('Match des envies')}
    <div class="handoff">
      <div class="big">📱</div>
      <h2>Passe le téléphone<br>à ${esc(name)}</h2>
      <p>${msg}</p>
      <button class="btn" data-a="ready" style="margin-top:12px">Je suis ${esc(name)}, c’est parti</button>
    </div>`, { ...homeH, ready: onReady });
}

function match() {
  const names = P();
  const start = (levels) => {
    // Mélangé, mais du plus doux au plus osé.
    const items = shuffle(DESIRES.filter((d) => levels.includes(d[0]))).sort((a, b) => LV_IDS.indexOf(a[0]) - LV_IDS.indexOf(b[0]));
    const answers = [{}, {}];
    const swipe = (who, done) => {
      let i = 0;
      const render = () => {
        if (i >= items.length) return done();
        const it = items[i], nx = items[i + 1];
        view(`${header('Match des envies')}
          <div class="play">
            <div class="turn"><div class="who"><small>Réponses secrètes de</small>${esc(names[who])}</div><span class="score">${i + 1}/${items.length}</span></div>
            <div class="progress"><i style="width:${(i / items.length) * 100}%"></i></div>
            <div class="swipe-wrap">
              ${nx ? `<div class="swipe-card behind ${nx[0]}"><div class="e">${nx[1]}</div></div>` : ''}
              <div class="swipe-card ${it[0]}" id="sc">
                <span class="stamp yes">ENVIE</span><span class="stamp no">BOF</span>
                <div class="e">${it[1]}</div><div class="text">${esc(it[2])}</div>
                <span class="lv ${it[0]}" style="background:rgba(255,255,255,.3);color:inherit;padding:4px 10px;border-radius:99px;font-weight:800;font-size:12px">${LV[it[0]].emoji} ${LV[it[0]].name}</span>
              </div>
            </div>
            <div class="swipe-actions">
              <button data-a="ans" data-v="0"><span class="e">🙅</span>Non</button>
              <button data-a="ans" data-v="1"><span class="e">🤔</span>Peut-être</button>
              <button data-a="ans" data-v="2"><span class="e">😍</span>Envie !</button>
            </div>
            <p class="small muted" style="text-align:center;margin:0">Glissez à droite pour « envie », à gauche pour « non ». ${esc(names[1 - who])} ne verra que vos points communs.</p>
          </div>`, { ...homeH, ans: (v) => answer(+v) }, it[0]);
        bindSwipe(document.getElementById('sc'), (dir) => answer(dir > 0 ? 2 : 0));
      };
      const answer = (v) => {
        answers[who][items[i][2]] = v;
        const card = document.getElementById('sc');
        if (card) { card.style.transform = `translateX(${v === 2 ? 120 : v === 0 ? -120 : 0}%) rotate(${v === 2 ? 14 : v === 0 ? -14 : 0}deg) ${v === 1 ? 'translateY(-40px) scale(.9)' : ''}`; card.style.opacity = '0'; }
        i++; setTimeout(render, 220);
      };
      render();
    };
    handoff(names[0], `${esc(names[1])}, ne regarde pas ! Réponds honnêtement : rien ne sera montré sauf ce que vous voulez tous les deux.`, () =>
      swipe(0, () => handoff(names[1], `${esc(names[0])} a terminé. À ton tour, en toute honnêteté.`, () =>
        swipe(1, () => {
          const both = [], maybe = [];
          items.forEach((it) => {
            const a = answers[0][it[2]], b = answers[1][it[2]];
            if (a === 2 && b === 2) both.push(it);
            else if (a >= 1 && b >= 1) maybe.push(it);
          });
          store.lastMatch = { date: todayKey(), both, maybe }; save();
          showMatches(both, maybe, items.length);
        }))));
  };
  levelPicker({
    title: 'Match des envies', multi: true, initial: ['doux', 'sympa', 'pimente'], cta: 'Commencer',
    intro: 'Chacun répond en secret à une liste d’envies. À la fin, seules celles que vous partagez apparaissent. Zéro malaise, zéro jugement.',
    onStart: start,
  });
}

function showMatches(both, maybe, total) {
  const item = (it) => `<div class="match-item"><span class="e">${it[1]}</span><span class="t">${esc(it[2])}</span><span class="lv ${it[0]}">${LV[it[0]].name}</span></div>`;
  view(`${header('Vos matchs')}
    <div class="result-hero"><div class="num">${both.length}</div><h2>${both.length ? 'envie' + (both.length > 1 ? 's' : '') + ' en commun 💘' : 'Pas encore de match commun'}</h2>
      <p class="muted">${total ? `sur ${total} propositions. ` : ''}Les réponses « non » restent secrètes, pour toujours.</p></div>
    ${both.length ? `<h2 class="section">😍 Vous en avez tous les deux envie</h2><div class="match-list">${both.map(item).join('')}</div>` : ''}
    ${maybe.length ? `<h2 class="section">🤔 À explorer ensemble</h2><p class="muted small" style="margin-top:-6px">Au moins un « peut-être » : parlez-en tranquillement.</p><div class="match-list">${maybe.map(item).join('')}</div>` : ''}
    <div class="stack" style="margin-top:24px"><button class="btn block" data-a="again">Rejouer</button><button class="btn ghost block" data-a="home">Retour à l’accueil</button></div>
  `, { ...homeH, again: () => match() });
}

function bindSwipe(el, onSwipe) {
  if (!el) return;
  let x0 = null, dx = 0;
  const yes = el.querySelector('.stamp.yes'), no = el.querySelector('.stamp.no');
  el.addEventListener('pointerdown', (e) => { x0 = e.clientX; dx = 0; el.style.transition = 'none'; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (x0 === null) return; dx = e.clientX - x0;
    el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
    yes.style.opacity = Math.max(0, dx / 100); no.style.opacity = Math.max(0, -dx / 100);
  });
  const end = () => {
    if (x0 === null) return; x0 = null; el.style.transition = '';
    if (Math.abs(dx) > 90) { buzz(20); onSwipe(Math.sign(dx)); }
    else { el.style.transform = ''; yes.style.opacity = 0; no.style.opacity = 0; }
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}

/* ================= Qui me connaît le mieux ? ================= */
function quiz() {
  const names = P();
  const ROUND = 10;
  const s = { n: 0, subject: 0, phase: 'secret', answer: '', guess: '', scores: [0, 0], q: draw('quiz', QUIZ) };
  const render = () => {
    if (s.n >= ROUND) {
      const [a, b] = s.scores; const win = a === b ? null : a > b ? 0 : 1;
      return view(`${header('Qui me connaît ?')}
        <div class="result-hero"><div class="num">${a} – ${b}</div>
          <h2>${win === null ? 'Égalité parfaite 💞' : `${esc(names[win])} connaît le mieux l’autre 🏆`}</h2>
          <p class="muted">${esc(names[0])} : ${a} bonne${a > 1 ? 's' : ''} réponse${a > 1 ? 's' : ''} · ${esc(names[1])} : ${b}</p></div>
        <div class="stack" style="margin-top:auto"><button class="btn block" data-a="again">Nouvelle manche</button><button class="btn ghost block" data-a="home">Accueil</button></div>`,
      { ...homeH, again: () => quiz() });
    }
    const subj = names[s.subject], guesser = names[1 - s.subject];
    const qtxt = esc(s.q);
    let body;
    if (s.phase === 'secret') {
      body = `<div class="card neutral"><div class="kind"><span>Question ${s.n + 1}/${ROUND}</span><span>🤫 en secret</span></div><div class="text">${qtxt}</div>
          <div class="sub">${esc(subj)}, écris ta vraie réponse. ${esc(guesser)} ne regarde pas !</div></div>
        <input class="input" id="in" type="password" autocomplete="off" placeholder="Ta réponse (masquée)">
        <button class="btn block" data-a="lock">Valider et passer à ${esc(guesser)}</button>`;
    } else if (s.phase === 'guess') {
      body = `<div class="card sympa"><div class="kind"><span>Question ${s.n + 1}/${ROUND}</span><span>🧠 à deviner</span></div>
          <div class="text">${esc(guesser)}, d’après toi, ${esc(subj)} répond quoi ?</div><div class="sub">« ${qtxt} »</div></div>
        <input class="input" id="in" autocomplete="off" placeholder="Ta supposition">
        <button class="btn block" data-a="reveal">Révéler</button>`;
    } else {
      body = `<div class="answer-box"><small>La réponse de ${esc(subj)}</small><p>${esc(s.answer || '—')}</p></div>
        <div class="answer-box"><small>La supposition de ${esc(guesser)}</small><p>${esc(s.guess || '(dite à voix haute)')}</p></div>
        <p class="muted" style="text-align:center;margin:4px 0">${esc(subj)}, tu juges :</p>
        <div class="row-btns"><button class="btn ghost" data-a="judge" data-v="0">✗ Raté</button><button class="btn" data-a="judge" data-v="1">✓ Bien vu</button></div>`;
    }
    view(`${header('Qui me connaît ?')}
      <div class="play">
        <div class="turn"><div class="who"><small>On parle de</small>${esc(subj)}</div>
          <div class="scores">${names.map((n, i) => `<span class="score ${i !== s.subject ? 'active' : ''}">${esc(n)} · ${s.scores[i]}</span>`).join('')}</div></div>
        <div class="progress"><i style="width:${(s.n / ROUND) * 100}%"></i></div>
        ${body}
      </div>`, {
      ...homeH,
      lock: () => { s.answer = document.getElementById('in').value.trim(); s.phase = 'guess'; render(); },
      reveal: () => { s.guess = document.getElementById('in').value.trim(); s.phase = 'reveal'; render(); },
      judge: (v) => {
        if (+v) { s.scores[1 - s.subject]++; buzz([30, 40, 30]); }
        s.n++; s.subject = 1 - s.subject; s.phase = 'secret'; s.answer = s.guess = ''; s.q = draw('quiz', QUIZ); render();
      },
    });
    const inp = document.getElementById('in'); if (inp) inp.focus();
  };
  render();
}

/* ================= Dés coquins ================= */
function dice() {
  levelPicker({
    title: 'Dés coquins', intro: 'Trois dés : une action, une zone, une durée. Vous lancez, vous obéissez.',
    onStart: (level) => {
      const names = P();
      const s = { level, turn: 0, res: null };
      const render = (rolling = false) => {
        const other = names[1 - s.turn];
        const r = s.res; const lvNow = r ? r[3] : s.level;
        const dur = r ? (r[2] ? `${r[2]} s` : '1 fois') : '?';
        const zone = r ? esc(r[1]) : '?';
        view(`${header('Dés coquins')}
          <div class="play">
            <div class="turn"><div class="who"><small>Lanceur</small>${esc(names[s.turn])}</div><span class="score">${r ? lvBadge(lvNow, s.level, 'dice') : `${LV[s.level].emoji} ${LV[s.level].name}`}</span></div>
            <div class="dice-row">
              <div class="die ${rolling ? 'rolling' : ''}"><div><small>Action</small>${r ? esc(r[0]) : '?'}</div></div>
              <div class="die ${rolling ? 'rolling' : ''}" style="animation-delay:.08s"><div><small>Zone</small>${zone}</div></div>
              <div class="die ${rolling ? 'rolling' : ''}" style="animation-delay:.16s"><div><small>Durée</small>${dur}</div></div>
            </div>
            <div class="card ${lvNow === 'mix' ? 'neutral' : lvNow}" style="min-height:200px">
              <div class="dice-sentence">${r ? diceSentence({ a: r[0], z: r[1], d: r[2] }, other) : `${esc(names[s.turn])}, lance les dés !`}</div>
              ${r && r[2] ? timerHTML(r[2]) : ''}
            </div>
            <div class="row-btns">
              ${r ? '<button class="btn ghost" data-a="pass">Au suivant →</button>' : ''}
              <button class="btn" data-a="roll">🎲 ${r ? 'Relancer' : 'Lancer'}</button>
            </div>
            ${levelPills(s.level)}
          </div>`, {
          ...homeH,
          roll: () => { const lv = pickLv('dice', s.level); const d = rollDice(lv); s.res = [d.a, d.z, d.d, lv]; buzz([10, 30, 10, 30, 10]); render(true); },
          pass: () => { s.turn = 1 - s.turn; s.res = null; render(); },
          timer: startTimer,
          lv: async (id) => { if (await consent(id)) { s.level = id; s.res = null; } render(); },
        }, lvNow === 'mix' ? null : lvNow);
      };
      render();
    },
  });
}

/* ================= Conversations ================= */
function deep() {
  const themes = Object.keys(DEEP);
  const s = { theme: themes[0], q: null };
  const next = () => { s.q = draw(`deep-${s.theme}`, DEEP[s.theme]); render(); };
  const render = () => view(`${header('Conversations')}
    <div class="play">
      <div class="pills">${themes.map((t) => `<button class="pill" data-a="th" data-v="${t}" aria-pressed="${t === s.theme}">${t}</button>`).join('')}</div>
      <div class="card neutral" style="min-height:360px">
        <div class="kind"><span>🌙 ${s.theme}</span><span>posez le téléphone</span></div>
        <div class="text">${esc(s.q)}</div>
        <div class="sub muted">Répondez chacun votre tour. Écoutez sans interrompre, puis échangez.</div>
      </div>
      <button class="btn block" data-a="next">Question suivante</button>
    </div>`, { ...homeH, th: (t) => { s.theme = t; next(); }, next });
  next();
}

/* ================= De tout et de rien ================= */
function topics() {
  const cats = ['Tout', ...Object.keys(TOPICS)];
  const s = { cat: 'Tout', q: null };
  const next = () => { s.q = s.cat === 'Tout' ? draw('topics-all', ALL_TOPICS) : [s.cat, draw(`topics-${s.cat}`, TOPICS[s.cat])]; render(); };
  const render = () => view(`${header('De tout et de rien')}
    <div class="play">
      <div class="pills scroll-x">${cats.map((t) => `<button class="pill" data-a="cat" data-v="${esc(t)}" aria-pressed="${t === s.cat}">${esc(t)}</button>`).join('')}</div>
      <div class="card sympa" style="min-height:320px">
        <div class="kind"><span>🗞️ ${esc(s.q[0])}</span><span>à deux</span></div>
        <div class="text">${esc(s.q[1])}</div>
        <div class="sub">Chacun répond, puis on rebondit. Pas de bonne ou de mauvaise réponse.</div>
      </div>
      <button class="btn block" data-a="next">Autre sujet</button>
    </div>`, { ...homeH, cat: (t) => { s.cat = t; next(); }, next });
  next();
}

/* ================= La Montée (soirée guidée) ================= */
function montee() {
  const s = { len: 20, cap: 'pimente' };
  const lens = [[12, 'Courte', '≈ 15 min'], [20, 'Normale', '≈ 30 min'], [30, 'Longue', '≈ 50 min']];
  const caps = ['sympa', 'pimente', 'extreme'];
  const setup = () => view(`${header('La Montée')}
    <p class="muted" style="margin-top:0">Une soirée guidée qui mélange tous les jeux et monte en température progressivement : on commence par se parler, on finit… là où vous l’avez décidé.</p>
    <h2 class="section">Durée</h2>
    <div class="pills">${lens.map(([n, l, d]) => `<button class="pill" data-a="len" data-v="${n}" aria-pressed="${s.len === n}">${l} · ${d}</button>`).join('')}</div>
    <h2 class="section">Jusqu’où monter ?</h2>
    <div class="levels">${caps.map((id) => `<button class="level-chip ${id}" data-a="cap" data-v="${id}" aria-pressed="${s.cap === id}"><span class="e">${LV[id].emoji}</span><b>${LV[id].name}</b><span>${LV[id].desc}</span></button>`).join('')}</div>
    <div style="margin-top:auto;padding-top:24px"><button class="btn block" data-a="start">Lancer la soirée 🕯️</button></div>
  `, {
    ...homeH,
    len: (n) => { s.len = +n; setup(); },
    cap: (c) => { s.cap = c; setup(); },
    start: () => run(buildMontee(s.len, s.cap)),
  });
  setup();
}

function buildMontee(len, cap) {
  const lvls = LV_IDS.slice(0, LV_IDS.indexOf(cap) + 1);
  const kinds = { doux: ['deep', 'truth', 'dare', 'wyr'], sympa: ['truth', 'dare', 'wyr', 'dice'], pimente: ['truth', 'dare', 'dare', 'dice', 'wyr'], extreme: ['truth', 'dare', 'dare', 'dice'] };
  const seq = [];
  for (let i = 0; i < len; i++) {
    const lv = lvls[Math.min(lvls.length - 1, Math.floor((i / len) * lvls.length))];
    let k = pick(kinds[lv]);
    if (seq.length && seq[seq.length - 1].k === k && k !== 'dare') k = 'dare';
    seq.push({ lv, k });
  }
  return seq;
}

function run(seq) {
  const names = P();
  let i = 0, shownLevel = null;
  const step = async () => {
    if (i >= seq.length) {
      return view(`${header('La Montée')}
        <div class="handoff"><div class="big">🕯️</div><h2>Fin de la montée</h2>
        <p>Vous avez traversé ${seq.length} cartes ensemble. La suite de la soirée vous appartient… 💞</p>
        <button class="btn" data-a="home" style="margin-top:12px">Retour à l’accueil</button></div>`, homeH, seq[seq.length - 1].lv);
    }
    const { lv, k } = seq[i];
    if (lv !== shownLevel) {
      if (!(await consent(lv))) { // on reste au niveau précédent
        seq.forEach((x, j) => { if (j >= i && LV_IDS.indexOf(x.lv) >= LV_IDS.indexOf(lv)) x.lv = shownLevel || 'doux'; });
        return step();
      }
      if (shownLevel) {
        const lu = document.createElement('div'); lu.className = 'levelup';
        lu.innerHTML = `<div>${LV[lv].emoji}<br>On passe en ${LV[lv].name}</div>`; document.body.appendChild(lu);
        setTimeout(() => lu.remove(), 1700); buzz([40, 60, 40]);
      }
      shownLevel = lv;
    }
    const me = names[i % 2], other = names[(i + 1) % 2];
    let kind, text, time = 0;
    if (k === 'deep') { kind = '🌙 À cœur ouvert'; text = esc(draw('deep-all', Object.values(DEEP).flat())); }
    else if (k === 'truth') { kind = '💬 Vérité'; ({ text, time } = fill(draw(`truth-${lv}`, truths(lv)), other)); }
    else if (k === 'dare') { kind = '⚡ Action'; ({ text, time } = fill(draw(`dare-${lv}`, dares(lv)), other)); }
    else if (k === 'wyr') { kind = '⚖️ Tu préfères'; const q = draw(`wyr-${lv}`, WYR[lv]); text = `${esc(q[0])} <span style="opacity:.6">ou</span> ${esc(q[1])} ?<div class="sub" style="font-family:var(--body);margin-top:10px">Répondez en même temps : 3, 2, 1…</div>`; }
    else { kind = '🎲 Dés'; const r = rollDice(lv); text = diceSentence(r, other); time = r.d; }
    const bars = seq.map((x, j) => `<i class="${j <= i ? 'on ' + x.lv : ''}"></i>`).join('');
    view(`${header('La Montée')}
      <div class="play">
        <div class="thermo" aria-label="Progression">${bars}</div>
        <div class="turn"><div class="who"><small>Carte ${i + 1}/${seq.length}</small>${k === 'wyr' || k === 'deep' ? 'Tous les deux' : 'Pour ' + esc(me)}</div><span class="score">${LV[lv].emoji} ${LV[lv].name}</span></div>
        <div class="card ${lv}"><div class="kind"><span>${kind}</span></div><div class="text">${text}</div>${timerHTML(time)}</div>
        <div class="row-btns"><button class="btn ghost" data-a="skip">🃏 Passer</button><button class="btn" data-a="next">Suivante →</button></div>
        <button class="btn ghost small" data-a="stop" style="align-self:center">⏸ Stop / pause</button>
      </div>`, {
      ...homeH, timer: startTimer,
      next: () => { i++; step(); },
      skip: () => { i++; step(); },
      stop: () => modal(`<h2>Pause 🤍</h2><p>On s’arrête quand on veut, sans explication. Prenez un verre d’eau, un câlin, ou arrêtez là.</p>
        <div class="stack"><button class="btn block" data-a="resume">Reprendre</button><button class="btn ghost block" data-a="quit">Terminer la soirée</button></div>`,
        { resume: (v, el, close) => close(), quit: (v, el, close) => { close(); go(''); } }),
    }, lv);
  };
  step();
}

/* ================= Vos cartes ================= */
function custom() {
  const s = { type: 'dare', level: 'sympa' };
  const render = () => {
    const all = [];
    ['truth', 'dare'].forEach((t) => LV_IDS.forEach((l) => (store.custom[t][l] || []).forEach((txt, idx) => all.push({ t, l, txt, idx }))));
    view(`${header('Vos cartes')}
      <p class="muted" style="margin-top:0">Ajoutez vos propres actions et vérités : elles se mélangent aux cartes d’« Action ou vérité » et de « La Montée ». Écrivez <b>{p}</b> pour le prénom du partenaire.</p>
      <div class="stack">
        <div class="pills">
          <button class="pill" data-a="type" data-v="truth" aria-pressed="${s.type === 'truth'}">💬 Vérité</button>
          <button class="pill" data-a="type" data-v="dare" aria-pressed="${s.type === 'dare'}">⚡ Action</button>
        </div>
        <div class="pills">${LV_IDS.map((id) => `<button class="pill" data-a="lv" data-v="${id}" aria-pressed="${s.level === id}">${LV[id].emoji} ${LV[id].name}</button>`).join('')}</div>
        <textarea class="input" id="txt" maxlength="220" placeholder="Ex. : Fais à {p} le massage de son choix pendant 2 minutes."></textarea>
        <button class="btn block" data-a="add">Ajouter la carte</button>
      </div>
      <h2 class="section">Vos ${all.length} carte${all.length > 1 ? 's' : ''}</h2>
      <div class="list">${all.length ? all.map((c) => `<div class="list-item"><span class="lv ${c.l}">${c.t === 'truth' ? '💬' : '⚡'} ${LV[c.l].name}</span><span class="t">${esc(c.txt)}</span><button class="icon-btn" data-a="del" data-v="${c.t}:${c.l}:${c.idx}" aria-label="Supprimer">✕</button></div>`).join('') : '<p class="muted small">Aucune carte pour l’instant.</p>'}</div>
    `, {
      ...homeH,
      type: (t) => { s.type = t; keep(render); },
      lv: (l) => { s.level = l; keep(render); },
      add: () => {
        const v = document.getElementById('txt').value.trim(); if (!v) return toast('Écrivez votre carte d’abord');
        (store.custom[s.type][s.level] = store.custom[s.type][s.level] || []).push(v); save();
        delete decks[`${s.type}-${s.level}`]; toast('Carte ajoutée ✓'); render();
      },
      del: (v) => { const [t, l, idx] = v.split(':'); store.custom[t][l].splice(+idx, 1); save(); delete decks[`${t}-${l}`]; render(); },
    });
  };
  const keep = (fn) => { const v = document.getElementById('txt').value; fn(); document.getElementById('txt').value = v; };
  render();
}

/* ================= Réglages ================= */
async function hash(pin) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('kovly:' + pin));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function settings() {
  view(`${header('Réglages')}
    <div class="stack">
      <div class="field"><label for="p1">Ton prénom</label><input class="input" id="p1" maxlength="20" value="${esc(store.p1)}"></div>
      <div class="field"><label>Mode de jeu par défaut</label><div class="pills">
        <button class="pill" data-a="mode" data-v="one" aria-pressed="${store.mode !== 'two'}">📱 Un téléphone</button>
        <button class="pill" data-a="mode" data-v="two" aria-pressed="${store.mode === 'two'}">📱💗📱 Deux téléphones</button></div></div>
      <div class="field"><label for="p2">Prénom de ton/ta partenaire</label><input class="input" id="p2" maxlength="20" value="${esc(store.p2)}"></div>
      <button class="btn block" data-a="names">Enregistrer les prénoms</button>
    </div>
    <h2 class="section">Discrétion</h2>
    <div class="list">
      <div class="list-item"><span class="t"><b>Code de verrouillage</b><br><span class="muted">${store.pin ? 'Activé : un code est demandé à l’ouverture.' : 'Protégez l’app par un code à 4 chiffres.'}</span></span>
        <button class="btn small ${store.pin ? 'ghost' : ''}" data-a="pin">${store.pin ? 'Retirer' : 'Activer'}</button></div>
      <div class="list-item"><span class="t"><b>Vos données</b><br><span class="muted">Tout reste sur ce téléphone. Aucun compte, aucun serveur, aucune pub.</span></span></div>
    </div>
    <h2 class="section">Application</h2>
    <div class="stack">
      <button class="btn ghost block" data-a="install">📲 Installer sur l’écran d’accueil</button>
      ${store.lastMatch ? '<button class="btn ghost block" data-a="matches">💘 Revoir nos derniers matchs</button>' : ''}
      <button class="btn ghost block" data-a="reset" style="color:#ff8ca1">Tout effacer</button>
    </div>
    <div class="footer">Kovly · jeux pour couples adultes et consentants.<br>Fonctionne hors-ligne une fois installé.</div>
  `, {
    ...homeH,
    mode: (v) => { store.mode = v; save(); settings(); },
    names: () => { store.p1 = document.getElementById('p1').value.trim(); store.p2 = document.getElementById('p2').value.trim(); save(); toast('Prénoms enregistrés ✓'); },
    pin: () => { if (store.pin) { store.pin = null; save(); toast('Code retiré'); settings(); } else pinPad('Choisissez un code', async (c) => pinPad('Confirmez le code', async (c2) => { if (c !== c2) { toast('Les codes ne correspondent pas'); return settings(); } store.pin = await hash(c); save(); sessionStorage.setItem('kovly:unlocked', '1'); toast('Code activé 🔒'); settings(); })); },
    install: () => install(),
    matches: () => showMatches(store.lastMatch.both, store.lastMatch.maybe, 0),
    reset: () => modal(`<h2>Tout effacer ?</h2><p>Prénoms, cartes perso, série et code seront supprimés de ce téléphone. C’est définitif.</p>
      <div class="stack"><button class="btn block" data-a="yes">Oui, tout effacer</button><button class="btn ghost block" data-a="no">Annuler</button></div>`,
      { yes: (v, el, close) => { localStorage.removeItem(KEY); close(); location.hash = ''; location.reload(); }, no: (v, el, close) => close() }),
  });
}

function pinPad(title, onDone, { error = false, sub = '' } = {}) {
  let code = '';
  const render = () => {
    view(`<div class="lock">
      <div class="brand"><img class="logo" src="icons/logo.png" alt="">Kovly</div>
      <h2 style="font-family:var(--display);margin:0">${title}</h2>${sub ? `<p class="muted" style="margin:0">${sub}</p>` : ''}
      <div class="pin-dots ${error ? 'err' : ''}">${[0, 1, 2, 3].map((k) => `<i class="${k < code.length ? 'on' : ''}"></i>`).join('')}</div>
      <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map((k) => k === '' ? '<span></span>' : `<button data-a="k" data-v="${k}">${k}</button>`).join('')}</div>
    </div>`, {
      k: (k) => {
        error = false;
        if (k === '⌫') code = code.slice(0, -1); else if (code.length < 4) code += k;
        render();
        if (code.length === 4) setTimeout(() => onDone(code), 120);
      },
    });
  };
  render();
}

function lockScreen() {
  const attempt = (err) => pinPad('Entrez votre code', async (c) => {
    if ((await hash(c)) === store.pin) { sessionStorage.setItem('kovly:unlocked', '1'); router(); }
    else { buzz([60, 40, 60]); attempt(true); }
  }, { error: err, sub: err ? 'Code incorrect' : '' });
  attempt(false);
}

/* ================= Accueil première fois ================= */
const ob = { step: 'mode', mode: null };
function onboarding() {
  const pending = location.hash.slice(1);
  const joining = pending.startsWith('join=');
  if (joining && ob.step === 'mode') { ob.mode = 'two'; ob.step = 'names'; }
  const brand = '<div class="topbar"><div class="brand"><img class="logo" src="icons/logo.png" alt="">Kovly</div></div>';
  const age = (both) => `<label class="list-item" style="cursor:pointer"><input type="checkbox" id="adult" style="width:22px;height:22px;flex:none">
      <span class="t">${both ? 'Nous avons tous les deux <b>18 ans ou plus</b> et nous jouons de façon consentie.' : 'J’ai <b>18 ans ou plus</b> et je joue de façon consentie.'}</span></label>`;
  const checkAge = () => { if (!document.getElementById('adult').checked) { toast('Kovly est réservé aux adultes (18+)'); return false; } return true; };

  if (ob.step === 'mode') {
    return view(`${brand}
      <div class="hero"><div class="eyebrow">Bienvenue sur Kovly</div><h1>Jouez à deux,<br><em>où que vous soyez.</em></h1>
        <p>Des jeux pour couples, du plus tendre au plus osé. Gratuit, sans compte, sans pub.</p></div>
      <h2 class="section">Comment jouez-vous ?</h2>
      <div class="stack">
        <button class="mode-card" data-a="mode" data-v="one"><span class="ico">📱</span>
          <span class="mc-t"><b>Ensemble, sur un téléphone</b><span>Vous êtes côte à côte et vous vous passez l’écran.</span></span><span class="arrow">→</span></button>
        <button class="mode-card" data-a="mode" data-v="two"><span class="ico ico-2">📱💗📱</span>
          <span class="mc-t"><b>À distance, sur deux téléphones</b><span>Chacun sur son écran, reliés par un code. Parfait en appel vidéo.</span></span><span class="arrow">→</span></button>
      </div>
      <p class="small muted" style="text-align:center;margin-top:18px">Vous pourrez passer de l’un à l’autre à tout moment.</p>`,
    { mode: (v) => { ob.mode = v; ob.step = 'names'; onboarding(); } });
  }

  if (ob.step === 'names') {
    const two = ob.mode === 'two';
    return view(`<div class="topbar"><div class="back-title"><button class="icon-btn" data-a="back" aria-label="Retour">←</button></div></div>
      <div class="hero" style="padding-top:0"><div class="eyebrow">${two ? (joining ? 'Invitation reçue' : 'À distance') : 'Sur un téléphone'}</div>
        <h1 style="font-size:clamp(40px,11vw,52px)">${two ? 'Et toi,<br><em>comment t’appelles-tu ?</em>' : 'Faisons<br><em>connaissance.</em>'}</h1>
        <p>${two ? (joining ? 'Ton/ta partenaire t’attend dans sa salle. Entre ton prénom et c’est parti.' : 'Ton/ta partenaire entrera son prénom sur son propre téléphone.') : 'Vos prénoms personnalisent les cartes (« Embrasse Hugo dans le cou… »).'}</p></div>
      <div class="stack" style="margin-top:22px">
        <div class="field"><label for="p1">Ton prénom</label><input class="input" id="p1" maxlength="20" placeholder="ex. Léa" value="${esc(store.p1)}" autocomplete="given-name"></div>
        ${two ? '' : `<div class="field"><label for="p2">Le prénom de ton/ta partenaire</label><input class="input" id="p2" maxlength="20" placeholder="ex. Hugo" value="${esc(store.p2)}"></div>`}
        ${age(!two)}
      </div>
      <div style="margin-top:auto;padding-top:24px"><button class="btn block" data-a="go">${two ? (joining ? 'Rejoindre la salle' : 'Continuer') : 'Continuer'}</button></div>`, {
      back: () => { ob.step = 'mode'; if (joining) location.hash = ''; onboarding(); },
      go: () => {
        const n1 = document.getElementById('p1').value.trim();
        if (!n1) return toast('Entre ton prénom');
        if (!checkAge()) return;
        store.p1 = n1; if (!two) store.p2 = document.getElementById('p2').value.trim();
        store.mode = ob.mode; store.adult = true; save();
        if (joining) return go(pending);
        if (two) return go('room');
        ob.step = 'perso'; onboarding();
      },
    });
  }

  // Étape finale (un téléphone) : proposer le test de personnalité
  view(`${brand}
    <div class="handoff">
      <div class="big">🧬</div>
      <div class="eyebrow">Pour bien commencer</div>
      <h2>Quel duo<br><em style="color:var(--or-clair)">formez-vous ?</em></h2>
      <p>16 questions chacun, 3 minutes. Découvrez vos types en 4 lettres (ENFJ, ISTP…) et ce que votre combinaison dit de votre couple.</p>
      <div class="stack" style="width:100%;margin-top:10px">
        <button class="btn block" data-a="test">Faire le test à deux</button>
        <button class="btn ghost block" data-a="skip">Plus tard, on joue</button>
      </div>
    </div>`, { test: () => go('perso'), skip: () => go('') });
}

/* Les jeux à un téléphone ont besoin du prénom du/de la partenaire. */
const NEEDS_P2 = ['aov', 'wyr', 'nhie', 'match', 'quiz', 'dice', 'montee'];
function askPartner(then, game) {
  const S = window.KovlySync;
  if (S && S.linked()) {
    const p = esc(S.partner());
    return modal(`<h2>${p} n’est pas à côté de toi ?</h2><p>Choisis comment jouer :</p>
      <div class="stack">
        <button class="btn block" data-a="async">📬 À votre rythme</button>
        <p class="small muted" style="margin:-4px 0 6px;text-align:center">Tu joues maintenant, ${p} plus tard. Puis vous voyez le résultat.</p>
        <button class="btn ghost block" data-a="room">📱💗📱 En direct, chacun son téléphone</button>
        <button class="btn ghost block" data-a="same">👫 Ensemble, sur ce téléphone</button></div>`, {
      async: (v, el, close) => { close(); if (S.hasSet && S.hasSet(game)) { history.pushState(null, '', '#carnet'); S.newSet(game); } else go('carnet'); },
      room: (v, el, close) => { close(); go('room'); },
      same: (v, el, close) => { store.p2 = S.partner(); save(); close(); then(); },
    });
  }
  modal(`<h2>Avec qui joues-tu ?</h2><p>Pour jouer sur ce téléphone, entre le prénom de ton/ta partenaire. À distance ? Utilisez plutôt une salle à deux téléphones.</p>
    <div class="stack"><input class="input" id="pp" maxlength="20" placeholder="ex. Hugo">
      <button class="btn block" data-a="ok">Jouer ensemble</button><button class="btn ghost block" data-a="room">📱💗📱 Jouer à distance</button></div>`, {
    ok: (v, el, close) => { const n = document.getElementById('pp').value.trim(); if (!n) return toast('Entre un prénom'); store.p2 = n; save(); close(); then(); },
    room: (v, el, close) => { close(); go('room'); },
  });
  setTimeout(() => { const i = document.getElementById('pp'); if (i) i.focus(); }, 50);
}

/* ================= Installation PWA ================= */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; });
window.addEventListener('appinstalled', () => toast('Kovly est installée 🎉'));
async function install() {
  if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  modal(`<h2>Installer Kovly 📲</h2>
    ${ios ? `<p>Sur iPhone / iPad, dans <b>Safari</b> :</p><ol class="muted" style="padding-left:20px;margin-top:0"><li>Touchez le bouton <b>Partager</b> (carré avec une flèche).</li><li>Choisissez <b>« Sur l’écran d’accueil »</b>.</li><li>Touchez <b>Ajouter</b>.</li></ol>`
    : `<p>Dans le menu de votre navigateur (⋮), choisissez <b>« Installer l’application »</b> ou <b>« Ajouter à l’écran d’accueil »</b>.</p>`}
    <button class="btn block" data-a="ok">Compris</button>`, { ok: (v, el, close) => close() });
}

/* ================= Routeur ================= */
const ROUTES = { '': home, aov, wyr, nhie, match, quiz, dice, deep, topics, montee, custom, settings };
function router() {
  modalRoot.innerHTML = '';
  if (store.pin && !sessionStorage.getItem('kovly:unlocked')) return lockScreen();
  if (!store.adult) return onboarding();
  const r = location.hash.slice(1);
  if (r.startsWith('join=') && ROUTES.join) return ROUTES.join(r.slice(5));
  if (NEEDS_P2.includes(r) && (!store.p2 || (store.mode === 'two' && window.KovlySync && KovlySync.linked() && !sessionStorage.getItem('kovly:same')))) {
    // On reste sur l'accueil, à la même position, et on affiche le choix par-dessus.
    history.replaceState(null, '', location.pathname + location.search); home();
    return askPartner(() => { sessionStorage.setItem('kovly:same', '1'); go(r); }, r);
  }
  (ROUTES[r] || home)();
}

/* API partagée avec le mode deux téléphones (room.js). */
/* Numéro de version : doit être identique à KOVLY_BUILD dans index.html. */
const BUILD = 21;
window.Kovly = { consent, build: BUILD, dailyTopic, pickLv, lvBadge, PLAY_IDS, view, header, esc, fill, draw, truths, dares, LV, LV_IDS, P, store, save, buzz, toast, modal, go, startTimer, timerHTML, shuffle, pick, bindSwipe, todayKey, ROUTES };
document.addEventListener('DOMContentLoaded', router);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
})();
