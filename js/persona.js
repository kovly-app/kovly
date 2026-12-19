/* Kovly — test de personnalité en 4 lettres (inspiré des 16 types, test ludique non officiel). */
(() => {
'use strict';
const K = window.Kovly;
const { esc, store, save, buzz, go } = K;

/* [dimension, question, réponse A (1re lettre), réponse B (2e lettre)] */
const QUESTIONS = [
  ['EI', 'Après une longue semaine, tu préfères…', 'Une soirée avec des amis', 'Une soirée tranquille, au calme'],
  ['SN', 'Dans un nouveau lieu, tu remarques d’abord…', 'Les détails concrets', 'L’ambiance et ce qu’elle évoque'],
  ['TF', 'Pour prendre une décision, tu écoutes surtout…', 'La logique', 'Ton cœur'],
  ['JP', 'Ton week-end idéal est…', 'Planifié à l’avance', 'Improvisé au feeling'],
  ['EI', 'En soirée, tu…', 'Parles avec tout le monde', 'Restes avec quelques proches'],
  ['SN', 'Pour un voyage, tu préfères…', 'Des endroits qui ont fait leurs preuves', 'L’inconnu et les découvertes'],
  ['TF', 'Pendant une dispute, tu cherches d’abord…', 'À résoudre le problème', 'À comprendre ce que l’autre ressent'],
  ['JP', 'Ta valise est prête…', 'Plusieurs jours avant', 'La veille au soir (ou le matin même)'],
  ['EI', 'Quand quelque chose te tracasse, tu…', 'En parles pour y voir clair', 'Réfléchis d’abord dans ton coin'],
  ['SN', 'En conversation, tu aimes…', 'Les faits et les anecdotes', 'Les idées et les « et si… »'],
  ['TF', 'Le compliment qui te touche le plus :', '« Tu es brillant·e »', '« Tu es tellement attentionné·e »'],
  ['JP', 'Les surprises, pour toi…', 'Oui, mais prévenu·e un peu avant', 'Plus c’est inattendu, mieux c’est'],
  ['EI', 'Ton rendez-vous idéal :', 'Un endroit animé, plein de vie', 'Un lieu calme et intime'],
  ['SN', 'Le cadeau parfait, c’est…', 'Quelque chose d’utile', 'Quelque chose de symbolique'],
  ['TF', 'Un proche se confie à toi, tu…', 'Proposes des solutions', 'Écoutes et réconfortes'],
  ['JP', 'Une liste de choses à faire, c’est…', 'Indispensable', 'Une simple suggestion'],
];
const DIMS = { EI: ['E', 'I'], SN: ['S', 'N'], TF: ['T', 'F'], JP: ['J', 'P'] };
const DIM_LABEL = { E: 'Extraverti', I: 'Introverti', S: 'Concret', N: 'Intuitif', T: 'Rationnel', F: 'Sensible', J: 'Organisé', P: 'Spontané' };

const TYPES = {
  ENFJ: ['Le Phare', '🌟', 'Tu guides et tu protèges. En amour, tu devines les besoins de l’autre avant même qu’ils soient dits.'],
  ENFP: ['L’Étincelle', '✨', 'Enthousiasme contagieux et idées folles : avec toi, aucune semaine ne ressemble à la précédente.'],
  INFJ: ['La Boussole', '🧭', 'Profondeur et intuition. Tu cherches un lien d’âme, pas une simple histoire.'],
  INFP: ['La Plume', '🪶', 'Romantisme et sincérité : tu aimes avec ton imagination et tu écris votre histoire à deux.'],
  ENTJ: ['Le Gouvernail', '⚓', 'Tu fais avancer le couple vers ses rêves, avec énergie et des projets bien concrets.'],
  ENTP: ['Le Feu d’artifice', '🎆', 'Débats, taquineries et surprises : tu séduis avec ton esprit et ta curiosité sans fin.'],
  INTJ: ['L’Échiquier', '♟️', 'Peu de mots, beaucoup de sens. Ta fidélité et ta vision à long terme sont ta façon d’aimer.'],
  INTP: ['La Lanterne', '🏮', 'Une curiosité sans fin : tu montres ton amour en partageant tes passions et tes découvertes.'],
  ESFJ: ['Le Foyer', '🏡', 'Chaleur et attention : tu crées un nid où l’on se sent attendu et aimé.'],
  ESFP: ['Le Soleil', '☀️', 'Spontanéité et joie de vivre : tu transformes chaque moment en fête.'],
  ISFJ: ['Le Cocon', '🧸', 'Tu aimes par les petits gestes : tu te souviens de tout et tu prends soin de chaque détail.'],
  ISFP: ['La Palette', '🎨', 'Sensibilité et sensualité : tu vis l’amour par les sens, la musique et la beauté du moment.'],
  ESTJ: ['La Charpente', '🏛️', 'Fiabilité et organisation : tu construis du solide, on peut compter sur toi pour tout.'],
  ESTP: ['L’Éclair', '⚡', 'Action, aventure et audace : tu vis l’amour intensément, ici et maintenant.'],
  ISTJ: ['Le Roc', '🪨', 'Une loyauté à toute épreuve. Ton amour est discret, mais inébranlable.'],
  ISTP: ['La Clé', '🗝️', 'Calme et débrouillardise : tu montres ton amour en agissant plutôt qu’en parlant.'],
};

const PAIR = {
  EI: { same: { E: 'Deux batteries qui se rechargent au contact des autres : vos soirées sont rarement calmes.', I: 'Vous partagez le goût des moments à deux, loin du bruit. Votre cocon est votre force.' },
        diff: 'L’un se ressource entouré, l’autre au calme : alternez soirées animées et soirées cocon.' },
  SN: { same: { S: 'Les pieds sur terre tous les deux : vous aimez le concret, les rituels et les vrais moments.', N: 'Deux rêveurs : vous adorez imaginer, refaire le monde et parler de « et si… ».' },
        diff: 'L’un voit les détails, l’autre la grande image : ensemble, vous ne ratez rien.' },
  TF: { same: { T: 'Vous réglez les problèmes efficacement. Pensez à vous dire aussi ce que vous ressentez.', F: 'Beaucoup d’empathie entre vous : vous vous comprenez souvent sans parler.' },
        diff: 'La tête et le cœur : écoutez d’abord ce que l’autre ressent, puis cherchez la solution ensemble.' },
  JP: { same: { J: 'Deux organisateurs : agenda partagé et projets bien ficelés. Gardez de la place pour l’imprévu.', P: 'Deux improvisateurs : la spontanéité vous réussit, un peu de planning ne fera pas de mal.' },
        diff: 'L’un planifie, l’autre improvise : offrez-vous chacun une soirée « à votre façon ».' },
};
const OVERALL = ['Les opposés qui s’attirent', 'Complémentaires', 'Le parfait équilibre', 'Très proches', 'Âmes jumelles'];

/* Réponses de +2 (tout à fait A) à -2 (tout à fait B). pct[i] = % de la 1re lettre de chaque dimension. */
function scores(ans) {
  return Object.keys(DIMS).map((d) => {
    const vals = QUESTIONS.map((q, i) => [q[0], ans[i] || 0]).filter(([k]) => k === d).map(([, v]) => v);
    return Math.round(50 + (vals.reduce((x, y) => x + y, 0) / (2 * vals.length)) * 50);
  });
}
function compute(ans) {
  const pct = scores(ans);
  return Object.keys(DIMS).map((d, i) => {
    if (pct[i] !== 50) return DIMS[d][pct[i] > 50 ? 0 : 1];
    const last = QUESTIONS.map((q, k) => [q[0], ans[k] || 0]).filter(([k, v]) => k === d && v).pop();
    return DIMS[d][last && last[1] < 0 ? 1 : 0];
  }).join('');
}
const share = (pct, i, letter) => (letter === DIMS[Object.keys(DIMS)[i]][0] ? pct[i] : 100 - pct[i]);
const balanced = (pct, i) => pct && pct[i] >= 40 && pct[i] <= 60;

function typeCard(name, type, pct) {
  const [title, e, txt] = TYPES[type];
  return `<div class="persona-card">
    <div class="eyebrow">${esc(name)}</div>
    <div class="persona-top"><span class="persona-e">${e}</span><div><div class="type-code">${type}</div><div class="type-name">${title}</div></div></div>
    <p>${txt}</p>
    ${pct ? `<div class="dim-bars">${type.split('').map((l, i) => { const d = Object.keys(DIMS)[i]; const [x, y] = DIMS[d]; return `
      <div class="dim-bar"><div class="db-top"><span class="${l === x ? 'on' : ''}">${DIM_LABEL[x]} ${pct[i]} %</span>${balanced(pct, i) ? '<em>équilibré</em>' : ''}<span class="${l === y ? 'on' : ''}">${100 - pct[i]} % ${DIM_LABEL[y]}</span></div>
      <div class="db-track"><i style="width:${pct[i]}%"></i></div></div>`; }).join('')}</div>`
    : `<div class="dims">${type.split('').map((l) => `<span>${DIM_LABEL[l]}</span>`).join('')}</div>`}
  </div>`;
}

function duoHTML(n1, t1, n2, t2, p1, p2) {
  const close = (i) => p1 && p2 && Math.abs(p1[i] - p2[i]) < 20;
  const same = [0, 1, 2, 3].filter((i) => t1[i] === t2[i] || close(i)).length;
  const lines = Object.keys(DIMS).map((d, i) => {
    let txt;
    if (t1[i] === t2[i]) txt = PAIR[d].same[t1[i]];
    else if (close(i)) txt = 'Plus proches qu’il n’y paraît : vous êtes tous les deux nuancés sur ce point, ça dépend des moments.';
    else txt = PAIR[d].diff;
    const tag = p1 && p2 ? `${t1[i]} ${share(p1, i, t1[i])}% · ${t2[i]} ${share(p2, i, t2[i])}%` : `${t1[i]} · ${t2[i]}`;
    return `<div class="list-item"><span class="lv ${t1[i] === t2[i] || close(i) ? 'sympa' : 'extreme'}">${tag}</span><span class="t">${txt}</span></div>`;
  }).join('');
  return `<div class="result-hero"><div class="eyebrow" style="justify-content:center">Votre duo</div><div class="num">${t1} <span style="font-size:.4em">&</span> ${t2}</div><h2>${OVERALL[same]}</h2>
      <p class="muted">${same} point${same > 1 ? 's' : ''} commun${same > 1 ? 's' : ''} sur 4. Aucune combinaison n’est meilleure qu’une autre.</p></div>
    <div class="list">${lines}</div>
    <div class="stack" style="margin-top:16px">${typeCard(n1, t1, p1)}${typeCard(n2, t2, p2)}</div>`;
}

/* Lance le questionnaire. st = { i, ans } garde la progression, wrap(html, handlers) affiche. */
function runTest(st, { name, wrap, done }) {
  const render = () => {
    if (st.i >= QUESTIONS.length) return done(compute(st.ans), scores(st.ans));
    const [, q, a, b] = QUESTIONS[st.i];
    wrap(`<div class="play">
      <div class="turn"><div class="who"><small>Test de personnalité</small>${esc(name)}</div><span class="score">${st.i + 1}/${QUESTIONS.length}</span></div>
      <div class="progress"><i style="width:${(st.i / QUESTIONS.length) * 100}%"></i></div>
      <div class="wyr">
        <div class="persona-q">${esc(q)}</div>
        <div class="scale">
          ${(() => { const on = (v) => `aria-pressed="${st.ans[st.i] === v}"`; return `
          <button class="scale-opt sa strong" data-a="pa" data-v="2" ${on(2)}><span class="tg">Tout à fait</span><span class="tx">${esc(a)}</span></button>
          <div class="scale-mid">
            <button class="scale-step sa" data-a="pa" data-v="1" ${on(1)}><span>↑</span>Plutôt</button>
            <button class="scale-step mid" data-a="pa" data-v="0" ${on(0)}><span>⇅</span>Ça dépend</button>
            <button class="scale-step sb" data-a="pa" data-v="-1" ${on(-1)}><span>↓</span>Plutôt</button>
          </div>
          <button class="scale-opt sb strong" data-a="pa" data-v="-2" ${on(-2)}><span class="tg">Tout à fait</span><span class="tx">${esc(b)}</span></button>`; })()}
        </div>
      </div>
      ${st.i ? '<button class="btn ghost small" data-a="pback" style="align-self:center">← Question précédente</button>' : ''}
    </div>`, {
      pa: (v) => { st.ans[st.i] = +v; st.i++; render(); },
      pback: () => { st.i = Math.max(0, st.i - 1); render(); },
    });
  };
  render();
}

const DISCLAIMER = '<p class="small muted" style="text-align:center">Test ludique inspiré des 16 types de personnalité. Sans valeur scientifique : juste de quoi mieux se connaître… et en discuter.</p>';

/* ---------- Écran du test sur un téléphone ---------- */
function persoHome() {
  store.persona = store.persona || {};
  const p = store.persona; const S = window.KovlySync;
  const linked = S && S.linked();
  const n1 = store.p1 || 'Moi';
  const n2 = linked ? S.partner() : store.p2 || 'Partenaire';
  /* À distance (ou sans partenaire sur ce téléphone) : chacun fait son test de son côté. */
  const apart = store.mode === 'two' || !store.p2 || linked;
  const has = p.me && p.partner;
  const wrap = (html, h) => K.view(`${K.header('Personnalité')}${html}`, { ...h, home: () => go('') });
  const solo = () => runTest({ i: 0, ans: [] }, { name: n1, wrap, done: (t, pc) => {
    p.me = t; p.meP = pc; save(); buzz([30, 40, 30]);
    if (linked) { S.post('persona', 'persona', { type: t, pct: pc }); K.toast(p.partner ? 'Votre duo est prêt 💞' : `Envoyé à ${n2} : votre duo s’affichera quand elle ou il aura fait son test`); }
    persoHome();
  } });
  const duo = () => runTest({ i: 0, ans: [] }, { name: n1, wrap, done: (t1, pc1) => {
    K.view(`${K.header('Personnalité')}<div class="handoff"><div class="big">📱</div><h2>Passe le téléphone<br>à ${esc(n2)}</h2><p>${esc(n1)} a terminé. Pas de triche : on ne regarde pas les réponses de l’autre !</p>
      <button class="btn" data-a="ready" style="margin-top:12px">Je suis ${esc(n2)}, c’est parti</button></div>`, {
      home: () => go(''),
      ready: () => runTest({ i: 0, ans: [] }, { name: n2, wrap, done: (t2, pc2) => { p.me = t1; p.meP = pc1; p.partner = t2; p.partnerP = pc2; p.partnerName = n2; save(); buzz([30, 40, 30]); persoHome(); } }),
    });
  } });
  K.view(`${K.header('Personnalité')}
    ${has ? duoHTML(n1, p.me, p.partnerName || n2, p.partner, p.meP, p.partnerP) : p.me ? typeCard(n1, p.me, p.meP) : `
      <div class="hero" style="padding-top:0"><div class="eyebrow">16 questions · 3 minutes</div><h1 style="font-size:44px">Quel duo<br><em>formez-vous ?</em></h1>
      <p>Chacun répond à 16 questions, avec des réponses nuancées (« plutôt », « ça dépend »…). Vous obtenez chacun votre type en 4 lettres (comme ENFJ ou ISTP), puis ce que votre combinaison dit de votre couple.</p></div>`}
    ${p.me && !p.partner && linked ? `<p class="small muted" style="text-align:center;margin-top:14px">⏳ En attente du test de ${esc(n2)}. Elle ou il peut le faire de son côté, quand elle ou il veut : votre duo s’affichera tout seul.</p>` : ''}
    <div class="stack" style="margin-top:22px">
      ${apart ? `<button class="btn block" data-a="solo">${p.me ? 'Refaire mon test' : 'Faire mon test'}</button>
        ${linked ? '' : '<p class="small muted" style="text-align:center;margin:0">Pour voir votre duo à distance, reliez vos téléphones une fois (salle à deux) : vos résultats s’échangeront tout seuls.</p>'}
        ${store.p2 ? `<button class="btn ghost block" data-a="duo">Faire le test à deux sur ce téléphone</button>` : ''}`
      : `<button class="btn block" data-a="duo">${has ? 'Refaire le test à deux' : 'Faire le test à deux'}</button>
        <button class="btn ghost block" data-a="solo">${p.me ? 'Refaire mon test seul·e' : 'Faire le test seul·e'}</button>`}
      ${linked ? '' : '<button class="btn ghost block" data-a="room">📱💗📱 Relier nos téléphones</button>'}
    </div>
    ${DISCLAIMER}`, { home: () => go(''), duo, solo, room: () => go('room') });
}

window.KovlyPersona = { QUESTIONS, TYPES, compute, typeCard, duoHTML, runTest, DISCLAIMER };
K.ROUTES.perso = persoHome;
})();
