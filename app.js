import { firebaseConfig } from "./config.js";

/* ───────────── Réglages ───────────── */

const DEMO = !firebaseConfig?.apiKey || firebaseConfig.apiKey.startsWith("A_REMPLIR");
const FIREBASE_VERSION = "10.14.1";
const LS_FAMILLE = "noel.famille"; // famille affichée en ce moment
const LS_FAMILLES = "noel.familles"; // toutes les familles rejointes sur cet appareil : [{ f, nom }]
const LS_MOI = "noel.moi"; // ancien format (une seule famille)
const TITRE_DEFAUT = "Listes de Noël";
const cleMoi = (f = S.famille) => `noel.moi.${f}`;
const lireFamilles = () => JSON.parse(localStorage.getItem(LS_FAMILLES) || "[]");
function memoriserFamille(f, nom) {
  const l = lireFamilles().filter((x) => x.f !== f);
  const ancien = lireFamilles().find((x) => x.f === f);
  l.push({ f, nom: nom || ancien?.nom || TITRE_DEFAUT });
  localStorage.setItem(LS_FAMILLES, JSON.stringify(l));
}
function oublierFamille(f) {
  localStorage.setItem(LS_FAMILLES, JSON.stringify(lireFamilles().filter((x) => x.f !== f)));
  localStorage.removeItem(cleMoi(f));
}
const EMOJIS = ["🎅", "🤶", "🧑‍🎄", "⛄", "🦌", "🎄", "⭐", "🍪", "🧦", "🔔", "🐻", "🐱", "🐶", "🦊", "🐧", "🦄"];

const $top = document.getElementById("top");
const $app = document.getElementById("app");
const $dlg = document.getElementById("dlg");
const $toast = document.getElementById("toast");

const S = { famille: null, nomFamille: TITRE_DEFAUT, moi: null, membres: {}, cadeaux: {}, charge: false, vue: "accueil", personne: null };
let api = null;
let desabonner = null;

/* ───────────── Outils ───────────── */

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function lienSur(u) {
  u = (u || "").trim();
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) u = "https://" + u;
  try {
    const x = new URL(u);
    return x.protocol === "http:" || x.protocol === "https:" ? x.href : "";
  } catch {
    return "";
  }
}
const domaine = (u) => {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "lien"; }
};
const prenom = (id) => S.membres[id]?.nom || "Quelqu'un";
const avecEmoji = (id) => (S.membres[id] ? `${S.membres[id].emoji || "🎁"} ${S.membres[id].nom}` : "Quelqu'un");
const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

let toastTimer;
function toast(msg) {
  $toast.textContent = msg;
  $toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.remove("show"), 2600);
}

async function empreinte(code) {
  const data = new TextEncoder().encode("liste-noel-famille|" + code.trim().toLowerCase());
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ───────────── Stockage : Firebase ou démo ───────────── */

async function backendFirebase() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const { initializeApp } = await import(`${base}/firebase-app.js`);
  const fb = await import(`${base}/firebase-database.js`);
  const db = fb.getDatabase(initializeApp(firebaseConfig));
  const r = (p) => fb.ref(db, p);
  return {
    async meta(f) { return (await fb.get(r(`familles/${f}/meta`))).val(); },
    async creer(f, nom) { await fb.set(r(`familles/${f}/meta`), { creeLe: Date.now(), nom: nom || null }); },
    abonner(f, cb, err) { return fb.onValue(r(`familles/${f}`), (s) => cb(s.val() || {}), err); },
    async ajouterMembre(f, m) { const k = fb.push(r(`familles/${f}/membres`)); await fb.set(k, m); return k.key; },
    async ajouterCadeau(f, c) { await fb.set(fb.push(r(`familles/${f}/cadeaux`)), c); },
    async modifierCadeau(f, id, champs) { await fb.update(r(`familles/${f}/cadeaux/${id}`), champs); },
    async supprimerCadeau(f, id) { await fb.remove(r(`familles/${f}/cadeaux/${id}`)); },
    async reserver(f, id, moi) {
      const res = await fb.runTransaction(r(`familles/${f}/cadeaux/${id}/reservePar`), (actuel) => (actuel ? undefined : moi));
      return res.committed;
    },
  };
}

function backendDemo() {
  const CLE = "noel.demo";
  const lire = () => JSON.parse(localStorage.getItem(CLE) || "{}");
  const ecouteurs = new Set();
  const ecrire = (tout) => { localStorage.setItem(CLE, JSON.stringify(tout)); ecouteurs.forEach((f) => f()); };
  const nouvelId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const fam = (tout, f) => (tout[f] ||= {});
  const nettoyer = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
  return {
    async meta(f) { return lire()[f]?.meta || null; },
    async creer(f, nom) { const t = lire(); fam(t, f).meta = nettoyer({ creeLe: Date.now(), nom }); ecrire(t); },
    abonner(f, cb) {
      const g = () => cb(lire()[f] || {});
      ecouteurs.add(g);
      window.addEventListener("storage", g);
      setTimeout(g, 0);
      return () => { ecouteurs.delete(g); window.removeEventListener("storage", g); };
    },
    async ajouterMembre(f, m) { const t = lire(); const k = nouvelId(); (fam(t, f).membres ||= {})[k] = m; ecrire(t); return k; },
    async ajouterCadeau(f, c) { const t = lire(); (fam(t, f).cadeaux ||= {})[nouvelId()] = nettoyer(c); ecrire(t); },
    async modifierCadeau(f, id, champs) {
      const t = lire(); const c = t[f]?.cadeaux?.[id]; if (!c) return;
      Object.entries(champs).forEach(([k, v]) => (v === null ? delete c[k] : (c[k] = v)));
      ecrire(t);
    },
    async supprimerCadeau(f, id) { const t = lire(); delete t[f]?.cadeaux?.[id]; ecrire(t); },
    async reserver(f, id, moi) {
      const t = lire(); const c = t[f]?.cadeaux?.[id];
      if (!c || c.reservePar) return false;
      c.reservePar = moi; ecrire(t); return true;
    },
  };
}

/* ───────────── Données dérivées ───────────── */

const tousCadeaux = () =>
  Object.entries(S.cadeaux || {})
    .map(([id, c]) => ({ id, ...c }))
    .sort((a, b) => (a.cree || 0) - (b.cree || 0));

// Ma liste : seulement ce que j'ai ajouté moi-même (les idées secrètes des autres restent cachées)
const maListe = () => tousCadeaux().filter((c) => c.pour === S.moi && c.ajoutePar === S.moi && !c.supprime);
const mesReservations = () => tousCadeaux().filter((c) => c.reservePar === S.moi && c.pour !== S.moi);
const autresMembres = () =>
  Object.entries(S.membres)
    .filter(([id]) => id !== S.moi)
    .map(([id, m]) => ({ id, ...m }))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));

/* ───────────── Démarrage ───────────── */

async function demarrer() {
  try {
    api = DEMO ? backendDemo() : await backendFirebase();
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="card erreur"><h2>Oups 😕</h2><p>Impossible de charger l'application. Vérifie ta connexion Internet puis recharge la page.</p></div>`;
    return;
  }
  S.famille = localStorage.getItem(LS_FAMILLE);
  // Ancien format (une seule famille) → nouveau format (plusieurs familles)
  if (S.famille && localStorage.getItem(LS_MOI)) {
    localStorage.setItem(cleMoi(), localStorage.getItem(LS_MOI));
    localStorage.removeItem(LS_MOI);
  }
  if (S.famille && !lireFamilles().some((x) => x.f === S.famille)) memoriserFamille(S.famille);
  if (S.famille) {
    try {
      const meta = await api.meta(S.famille);
      if (!meta) { oublierFamille(S.famille); localStorage.removeItem(LS_FAMILLE); S.famille = null; }
    } catch (e) { console.error(e); }
  }
  if (!S.famille || location.hash === "#creer") return ecranCode();
  ouvrirFamille(S.famille);
}

function ouvrirFamille(f) {
  desabonner?.();
  S.famille = f;
  localStorage.setItem(LS_FAMILLE, f);
  S.moi = localStorage.getItem(cleMoi(f));
  S.nomFamille = lireFamilles().find((x) => x.f === f)?.nom || TITRE_DEFAUT;
  S.membres = {};
  S.cadeaux = {};
  S.charge = false;
  $app.innerHTML = `<p class="loading">Chargement… 🎄</p>`;
  desabonner = api.abonner(
    f,
    (data) => {
      const nom = data.meta?.nom || TITRE_DEFAUT;
      if (nom !== S.nomFamille) { S.nomFamille = nom; memoriserFamille(f, nom); }
      S.membres = data.membres || {};
      S.cadeaux = data.cadeaux || {};
      const premier = !S.charge;
      S.charge = true;
      const doitChoisir = !S.moi || !S.membres[S.moi];
      if (premier || (doitChoisir && S.vue !== "qui")) router();
      else rafraichir();
    },
    (err) => {
      console.error(err);
      toast("Connexion perdue… réessaie dans un instant");
    }
  );
}

window.addEventListener("hashchange", () => {
  if (location.hash === "#creer") return ecranCode();
  if (S.famille && S.charge) router();
});

/* ───────────── Navigation ───────────── */

function router() {
  const h = location.hash.slice(1);
  if (!S.moi || !S.membres[S.moi]) S.vue = "qui";
  else if (h === "/achats" || h === "/a-offrir") S.vue = "achats";
  else S.vue = "accueil";
  rendre();
  window.scrollTo(0, 0);
}

function rendre() {
  const v = VUES[S.vue];
  $app.innerHTML = `${v.haut?.() || ""}<div id="dyn">${v.corps()}</div>${v.bas?.() || ""}`;
  rendreBarre();
}

function rafraichir() {
  const d = document.getElementById("dyn");
  if (!d) return rendre();
  d.innerHTML = VUES[S.vue].corps();
  rendreBarre();
}

function rendreBarre() {
  document.title = `${S.nomFamille} 🎄`;
  const moi = S.moi && S.membres[S.moi];
  $top.innerHTML = `
    <a href="#/" class="logo">🎄 <span>${esc(S.nomFamille)}</span></a>
    ${moi ? `<button class="moi" data-action="changer" title="Changer de personne">${esc(avecEmoji(S.moi))} <small>changer</small></button>` : ""}
    ${DEMO ? `<div class="demo">Mode démo : les données restent sur cet appareil. Configurez Firebase pour partager (voir README).</div>` : ""}`;
}

const retour = `<a href="#/" class="retour">← Retour</a>`;

/* ───────────── Écran : code familial ───────────── */

function ecranCode() {
  const creation = location.hash === "#creer";
  const dejaUne = lireFamilles().length > 0;
  desabonner?.();
  desabonner = null;
  S.charge = false;
  document.title = `${TITRE_DEFAUT} 🎄`;
  $top.innerHTML = `<span class="logo">🎄 <span>${TITRE_DEFAUT}</span></span>
    ${DEMO ? `<div class="demo">Mode démo : n'importe quel code fonctionne.</div>` : ""}`;
  $app.innerHTML = `
    ${dejaUne ? `<button class="retour lien-btn" data-action="familles">← Mes familles</button>` : ""}
    <div class="card accueil-code">
      <div class="grand-emoji">🎁</div>
      <h1>${creation ? "Créer l'espace d'une famille" : dejaUne ? "Rejoindre une autre famille" : "Bienvenue !"}</h1>
      <p>${creation
        ? "Donne un nom à cette famille et choisis son code. Tous ceux qui le connaissent pourront voir et remplir les listes."
        : "Entre le code de la famille pour accéder à ses listes de Noël."}</p>
      <form data-form="code" data-creer="${creation ? 1 : 0}" autocomplete="off">
        ${creation ? `<input name="nom" type="text" maxlength="60" required placeholder="Nom (ex : Liste de Noël Dupont)" aria-label="Nom de la famille">` : ""}
        <input name="code" type="text" inputmode="text" autocapitalize="off" spellcheck="false"
               placeholder="Code familial" required aria-label="Code familial">
        <button class="btn btn-primaire" type="submit">${creation ? "Créer l'espace" : "Entrer"}</button>
        <p class="message" aria-live="polite"></p>
      </form>
    </div>`;
  $app.querySelector("input").focus();
}

async function validerCode(form) {
  const code = form.code.value.trim();
  const msg = form.querySelector(".message");
  const creer = form.dataset.creer === "1";
  const nom = form.nom?.value.trim().slice(0, 60) || null;
  if (!code) return;
  if (creer && code.length < 6) { msg.textContent = "Choisis un code d'au moins 6 caractères."; return; }
  form.querySelector("button").disabled = true;
  msg.textContent = "Vérification…";
  try {
    const f = await empreinte(code);
    let meta = await api.meta(f);
    if (meta && creer) {
      msg.textContent = "Ce code est déjà utilisé par une famille. Choisis-en un autre.";
      form.querySelector("button").disabled = false;
      return;
    }
    if (!meta && (creer || DEMO)) { await api.creer(f, nom); meta = { nom }; }
    if (!meta) {
      msg.textContent = "Code incorrect. Vérifie avec la famille 🙂";
      form.querySelector("button").disabled = false;
      return;
    }
    memoriserFamille(f, meta.nom);
    if (creer) history.replaceState(null, "", location.pathname);
    ouvrirFamille(f);
  } catch (e) {
    console.error(e);
    msg.textContent = "Impossible de se connecter. Vérifie ta connexion Internet.";
    form.querySelector("button").disabled = false;
  }
}

/* ───────────── Formulaire cadeau (partagé) ───────────── */

function champsCadeau(c = {}) {
  return `
    <label>Le cadeau <span class="req">*</span>
      <input name="titre" maxlength="120" required placeholder="Ex : Un pull tout doux, taille M" value="${esc(c.titre)}">
    </label>
    <div class="champ-liens">
      <div class="lab">Exemples <span class="opt">(liens vers des sites, facultatif)</span></div>
      <div class="liens-liste">${liensDe(c).map(rangLien).join("")}</div>
      <button type="button" class="plus-lien" data-action="ajouter-lien"><b>＋</b>Ajouter un lien</button>
    </div>
    <label>Précisions <span class="opt">(couleur, taille…)</span>
      <textarea name="note" maxlength="300" rows="2" placeholder="Ex : taille M, en bleu ou en vert">${esc(c.note)}</textarea>
    </label>`;
}

function lireCadeau(form) {
  return {
    titre: form.titre.value.trim().slice(0, 120),
    liens: liensDuChamp([...form.querySelectorAll('input[name="lien"]')].map((i) => i.value).join(" ")),
    lien: null, // ancien champ (un seul lien), remplacé par « liens »
    note: form.note.value.trim().slice(0, 300) || null,
  };
}

// Champ « une idée par ligne »
function champRapide(texteBouton) {
  const exemple = [
    "Un pull bleu, taille M",
    "Un livre de cuisine italienne",
    "Une bougie parfumée",
  ].join("&#10;");
  return `
    <label>Écris tes idées, <u>une par ligne</u> :
      <textarea name="idees" rows="5" enterkeyhint="enter" placeholder="${exemple}"></textarea>
    </label>
    <p class="astuce">💡 Ensuite, touche ✏️ sur une idée pour ajouter des liens d'exemples ou des précisions.</p>
    <div class="ligne">
      <button class="btn btn-leger" value="annuler" formnovalidate>Annuler</button>
      <button class="btn btn-primaire" type="submit">${texteBouton}</button>
    </div>`;
}

const RE_LIEN = /https?:\/\/\S+|www\.\S+/gi;
const MAX_LIENS = 10;

// Les liens d'un cadeau (compatible avec l'ancien champ « lien » unique)
function liensDe(c) {
  const l = c?.liens ? Object.values(c.liens) : c?.lien ? [c.lien] : [];
  return l.filter(Boolean);
}

function extraireLiens(texte) {
  const l = (texte.match(RE_LIEN) || []).map(lienSur).filter(Boolean);
  return [...new Set(l)].slice(0, MAX_LIENS);
}

// Champ « liens » de la fenêtre de modification : un lien par ligne, « https:// » facultatif
function liensDuChamp(texte) {
  const l = texte.split(/\s+/).filter((x) => /\.[a-z]{2,}/i.test(x)).map(lienSur).filter(Boolean);
  const uniques = [...new Set(l)].slice(0, MAX_LIENS);
  return uniques.length ? uniques : null;
}

function rangLien(u = "") {
  return `
    <div class="rang-lien">
      <input name="lien" type="text" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false"
        placeholder="Colle un lien ici…" value="${esc(u)}" aria-label="Lien">
      <button type="button" class="x" data-action="retirer-lien" aria-label="Enlever ce lien">✕</button>
    </div>`;
}

// Affiche les liens : « fnac.com ↗ · amazon.fr ↗ » (numérotés si même site)
function liensHtml(c) {
  const vus = {};
  return liensDe(c).map((u) => {
    const d = domaine(u);
    vus[d] = (vus[d] || 0) + 1;
    return `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(d)}${vus[d] > 1 ? " " + vus[d] : ""} ↗</a>`;
  });
}

// Transforme le texte « une idée par ligne » en cadeaux.
// Une ligne qui ne contient que des liens est rattachée à l'idée du dessus.
function analyserTexte(texte) {
  const idees = [];
  for (const brute of texte.split(/\r?\n/)) {
    let t = brute.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, "").trim();
    if (!t) continue;
    const liens = extraireLiens(t);
    t = t.replace(RE_LIEN, " ");
    t = t.replace(/\(\s*\)/g, " ").replace(/\s{2,}/g, " ").replace(/^[\s\-–—:,~]+|[\s\-–—:,~(]+$/g, "").trim();
    const precedente = idees[idees.length - 1];
    if (!t && precedente && liens.length) {
      precedente.liens = [...new Set([...precedente.liens, ...liens])].slice(0, MAX_LIENS);
      continue;
    }
    if (!t && liens.length) t = "Idée : " + domaine(liens[0]);
    if (!t) continue;
    idees.push({ titre: t.slice(0, 120), liens, note: null });
  }
  return idees.slice(0, 50).map((c) => ({ ...c, liens: c.liens.length ? c.liens : null }));
}

function carteCadeau(c, actions) {
  return `
    <li class="cadeau ${c.achete ? "fait" : ""} ${c.supprime ? "retire" : ""}">
      <div class="cadeau-infos">
        <div class="cadeau-titre">${esc(c.titre)}</div>
        <div class="cadeau-meta">
          ${liensHtml(c).join("")}
        </div>
        ${c.note ? `<div class="cadeau-note">${esc(c.note)}</div>` : ""}
        ${c.ajoutePar !== c.pour && c.pour !== S.moi
          ? `<div class="secret">💡 Idée secrète de ${esc(c.ajoutePar === S.moi ? "toi" : prenom(c.ajoutePar))} — ${esc(prenom(c.pour))} ne la voit pas</div>`
          : ""}
      </div>
      <div class="cadeau-actions">${actions}</div>
    </li>`;
}

/* ───────────── Les vues ───────────── */

const LS_OUVERTS = "noel.ouverts";
S.ouverts = new Set(JSON.parse(localStorage.getItem(LS_OUVERTS) || "[]"));
const sauverOuverts = () => localStorage.setItem(LS_OUVERTS, JSON.stringify([...S.ouverts]));

const VUES = {
  /* Qui es-tu ? */
  qui: {
    haut: () => `<h1>Qui es-tu ? 👋</h1><p class="hint">Touche ton prénom.</p>`,
    corps: () => {
      const m = Object.entries(S.membres).map(([id, x]) => ({ id, ...x })).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
      if (!m.length) return `<p class="vide">Personne n'est encore inscrit. Ajoute ton prénom ci-dessous !</p>`;
      return `<div class="choix-membres">${m
        .map((x) => `<button class="membre" data-action="choisir" data-id="${esc(x.id)}"><span>${esc(x.emoji || "🎁")}</span>${esc(x.nom)}</button>`)
        .join("")}</div>`;
    },
    bas: () => `
      <form class="card" data-form="membre" autocomplete="off">
        <h2>Tu n'es pas dans la liste ?</h2>
        <label>Ton prénom
          <input name="nom" maxlength="30" required placeholder="Ton prénom">
        </label>
        <fieldset class="emojis"><legend>Choisis ton emoji</legend>
          ${EMOJIS.map((e, i) => `<label><input type="radio" name="emoji" value="${e}" ${i === 0 ? "checked" : ""}><span>${e}</span></label>`).join("")}
        </fieldset>
        <button class="btn btn-primaire" type="submit">C'est moi !</button>
      </form>
      <p class="petit"><button class="lien-btn" data-action="familles">Changer de famille</button></p>`,
  },

  /* Accueil : une carte par personne */
  accueil: {
    corps: () => {
      const autres = autresMembres();
      return `
        ${carteMoi()}
        ${autres.length
          ? autres.map(carteAutre).join("")
          : `<p class="vide">Personne d'autre pour l'instant… Envoie le lien et le code à la famille !</p>`}
        <p class="centre actions-bas">
          <button class="btn btn-leger btn-petit" data-action="partager">📤 Partager le lien</button>
          <button class="btn btn-leger btn-petit" data-action="familles">👨‍👩‍👧 ${lireFamilles().length > 1 ? "Changer de famille" : "Autre famille"}</button>
        </p>
        ${barreAchats()}`;
    },
  },

  /* Mes achats */
  achats: {
    haut: () => `${retour}<h1>Mes achats 🛍️</h1>
      <p class="hint">Ta liste de courses : tout ce que tu as coché dans les listes des autres.</p>`,
    corps: () => {
      const l = mesReservations();
      if (!l.length) return `<p class="vide">Tu n'as encore rien coché. Ouvre la liste de quelqu'un et coche ce que tu veux offrir !</p><p class="centre"><a href="#/" class="btn btn-primaire">Voir les listes</a></p>`;
      const parPersonne = {};
      l.forEach((c) => (parPersonne[c.pour] ||= []).push(c));
      const total = l.filter((c) => !c.supprime).length;
      const achetes = l.filter((c) => !c.supprime && c.achete).length;
      return `<p class="progres">${achetes}/${total} acheté${achetes > 1 ? "s" : ""}</p>` + Object.entries(parPersonne)
        .map(([p, cs]) => `<h2>Pour ${esc(avecEmoji(p))}</h2><ul class="cadeaux">${cs
          .map((c) => carteCadeau(c, c.supprime ? actionsRetire(c) : `
            <button class="btn btn-petit ${c.achete ? "btn-vert" : "btn-leger"}" data-action="achete" data-id="${esc(c.id)}">${c.achete ? "✅ Acheté" : "⬜ Pas encore acheté"}</button>
            <button class="btn btn-petit btn-leger" data-action="annuler" data-id="${esc(c.id)}">Retirer</button>`))
          .join("")}</ul>`)
        .join("");
    },
  },
};

function infosIdee(c) {
  const bouts = [];
  bouts.push(...liensHtml(c));
  if (c.note) bouts.push(`<span>${esc(c.note)}</span>`);
  return bouts.length ? `<small>${bouts.join(" · ")}</small>` : "";
}

function carteMoi() {
  const l = maListe();
  const ouvert = S.ouverts.has(S.moi) && l.length > 0;
  return `
    <section class="carte-p carte-moi ${ouvert ? "ouverte" : ""}">
      <div class="tete" ${l.length ? `data-action="basculer" data-id="${esc(S.moi)}"` : ""}>
        <span class="p-emoji">${esc(S.membres[S.moi]?.emoji || "🎁")}</span>
        <div class="p-txt"><b>Ma liste</b><small>${l.length ? pluriel(l.length, "idée", "idées") : "Vide pour l'instant"}</small></div>
        <button class="btn-ajout" data-action="ajouter" data-pour="${esc(S.moi)}">＋ Ajouter</button>
        ${l.length ? `<span class="fleche">▸</span>` : ""}
      </div>
      ${ouvert ? `<div class="corps">
        ${l.map((c) => `
          <div class="idee">
            <div class="t"><span class="titre">${esc(c.titre)}</span>${infosIdee(c)}</div>
            <button class="mini" data-action="modifier" data-id="${esc(c.id)}" aria-label="Modifier">✏️</button>
            <button class="mini" data-action="supprimer" data-id="${esc(c.id)}" aria-label="Supprimer">🗑️</button>
          </div>`).join("")}
        <p class="note-surprise">🤫 Tu ne verras jamais qui t'offre quoi.</p>
      </div>` : ""}
    </section>`;
}

function carteAutre(p) {
  const l = tousCadeaux().filter((c) => c.pour === p.id && !c.supprime);
  const libres = l.filter((c) => !c.reservePar).length;
  const ouvert = S.ouverts.has(p.id);
  return `
    <section class="carte-p ${ouvert ? "ouverte" : ""}">
      <div class="tete" data-action="basculer" data-id="${esc(p.id)}">
        <span class="p-emoji">${esc(p.emoji || "🎁")}</span>
        <div class="p-txt"><b>${esc(p.nom)}</b><small>${l.length
          ? `${pluriel(l.length, "idée", "idées")} · ${libres} libre${libres > 1 ? "s" : ""}`
          : "Pas encore d'idée"}</small></div>
        <span class="fleche">▸</span>
      </div>
      ${ouvert ? `<div class="corps">
        ${l.map(ideeAutre).join("") || `<p class="note-surprise">${esc(p.nom)} n'a encore rien ajouté.</p>`}
        <button class="lien-btn secret-btn" data-action="ajouter" data-pour="${esc(p.id)}">💡 Proposer une idée secrète pour ${esc(p.nom)}</button>
      </div>` : ""}
    </section>`;
}

function ideeAutre(c) {
  const aMoi = c.reservePar === S.moi;
  const prise = c.reservePar && !aMoi;
  const auteur = c.ajoutePar === S.moi && c.ajoutePar !== c.pour;
  const secret = c.ajoutePar !== c.pour
    ? `<span class="secret">💡 idée de ${esc(auteur ? "toi" : prenom(c.ajoutePar))}, ${esc(prenom(c.pour))} ne la voit pas</span>` : "";
  return `
    <div class="idee ${aMoi ? "a-moi" : ""} ${prise ? "prise" : ""}"
      ${prise ? "" : `data-action="cocher" data-id="${esc(c.id)}" role="checkbox" tabindex="0" aria-checked="${aMoi}"`}>
      <span class="case">${aMoi ? "✓" : ""}</span>
      <div class="t"><span class="titre">${esc(c.titre)}</span>${infosIdee(c)}${secret}</div>
      ${aMoi ? `<span class="tag v">Toi</span>` : prise ? `<span class="tag g">${esc(prenom(c.reservePar))}</span>` : ""}
      ${auteur ? `<button class="mini" data-action="modifier" data-id="${esc(c.id)}" aria-label="Modifier">✏️</button>
                  <button class="mini" data-action="supprimer" data-id="${esc(c.id)}" aria-label="Supprimer">🗑️</button>` : ""}
    </div>`;
}

function barreAchats() {
  const l = mesReservations();
  const n = l.filter((c) => !c.supprime).length;
  const alerte = l.some((c) => c.supprime) ? " ⚠️" : "";
  return `<a href="#/achats" class="barre-achats">
    <span>🛍️ Mes achats · ${n ? pluriel(n, "cadeau", "cadeaux") : "aucun pour l'instant"}${alerte}</span><span>→</span></a>`;
}

function actionsRetire(c) {
  return `<div class="statut alerte">⚠️ ${esc(prenom(c.pour))} a retiré ce cadeau de sa liste</div>
    <button class="btn btn-petit btn-leger" data-action="effacer" data-id="${esc(c.id)}">OK, l'enlever</button>`;
}

function ouvrirAjout(pour) {
  const moi = pour === S.moi;
  $dlg.innerHTML = `
    <form data-form="rapide" data-pour="${esc(pour)}" autocomplete="off">
      <h2>${moi ? "Ajouter mes idées 🎁" : `💡 Idée secrète pour ${esc(prenom(pour))}`}</h2>
      ${moi ? "" : `<p class="hint">Les autres la verront et pourront l'offrir, mais pas ${esc(prenom(pour))}.</p>`}
      ${champRapide(moi ? "Ajouter à ma liste" : "Ajouter")}
    </form>`;
  $dlg.showModal();
  $dlg.querySelector("textarea").focus();
}

/* ───────────── Actions (clics) ───────────── */

document.addEventListener("click", async (e) => {
  if (e.target.closest("a")) return; // un lien s'ouvre sans cocher l'idée
  const b = e.target.closest("[data-action]");
  if (!b) return;
  const id = b.dataset.id;
  const c = id ? S.cadeaux[id] : null;
  try {
    switch (b.dataset.action) {
      case "choisir":
        S.moi = id;
        localStorage.setItem(cleMoi(), id);
        location.hash = "#/";
        router();
        break;
      case "changer":
        S.moi = null;
        localStorage.removeItem(cleMoi());
        router();
        break;
      case "familles":
        ouvrirFamilles();
        break;
      case "aller-famille":
        $dlg.close();
        location.hash = "#/";
        ouvrirFamille(b.dataset.f);
        break;
      case "rejoindre":
        if ($dlg.open) $dlg.close();
        history.replaceState(null, "", location.pathname);
        ecranCode();
        break;
      case "fermer":
        $dlg.close();
        break;
      case "ajouter-lien": {
        const liste = b.closest("form").querySelector(".liens-liste");
        if (liste.querySelectorAll("input").length >= MAX_LIENS) return toast(`${MAX_LIENS} liens maximum`);
        liste.insertAdjacentHTML("beforeend", rangLien());
        liste.lastElementChild.querySelector("input").focus();
        break;
      }
      case "retirer-lien":
        b.closest(".rang-lien").remove();
        break;
      case "basculer":
        S.ouverts.has(id) ? S.ouverts.delete(id) : S.ouverts.add(id);
        sauverOuverts();
        rafraichir();
        break;
      case "ajouter":
        ouvrirAjout(b.dataset.pour);
        break;
      case "cocher":
        if (!c) return;
        if (c.reservePar === S.moi) {
          await api.modifierCadeau(S.famille, id, { reservePar: null, achete: null });
          toast("Retiré de tes achats");
        } else {
          const ok = await api.reserver(S.famille, id, S.moi);
          toast(ok ? "Ajouté à tes achats 🛍️" : "Oups, quelqu'un vient de le prendre !");
        }
        break;
      case "reserver": {
        b.disabled = true;
        const ok = await api.reserver(S.famille, id, S.moi);
        toast(ok ? "C'est noté, tu l'offres ! 🎁" : "Oups, quelqu'un vient de le réserver !");
        break;
      }
      case "annuler":
        if (!confirm(`Retirer « ${c?.titre} » de tes achats ?`)) return;
        await api.modifierCadeau(S.famille, id, { reservePar: null, achete: null });
        toast("Retiré de tes achats");
        break;
      case "achete":
        await api.modifierCadeau(S.famille, id, { achete: c?.achete ? null : true });
        break;
      case "modifier":
        ouvrirModification(id);
        break;
      case "supprimer":
        if (!c || !confirm(`Supprimer « ${c.titre} » ?`)) return;
        // Si quelqu'un l'avait réservé, on le prévient au lieu d'effacer d'un coup.
        if (c.reservePar) await api.modifierCadeau(S.famille, id, { supprime: true });
        else await api.supprimerCadeau(S.famille, id);
        toast("Supprimé");
        break;
      case "effacer":
        await api.supprimerCadeau(S.famille, id);
        break;
      case "partager": {
        const url = location.origin + location.pathname;
        const texte = `${S.nomFamille} 🎄 : voici nos listes de Noël (demande-moi le code familial)`;
        if (navigator.share) {
          try { await navigator.share({ title: "Listes de Noël", text: texte, url }); } catch {}
        } else {
          await navigator.clipboard.writeText(url);
          toast("Lien copié ! N'oublie pas de donner le code.");
        }
        break;
      }
    }
  } catch (err) {
    console.error(err);
    b.disabled = false;
    toast("Ça n'a pas marché… vérifie ta connexion.");
  }
});

document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.('[role="checkbox"][data-action]')) {
    e.preventDefault();
    e.target.click();
  }
});

/* ───────────── Formulaires ───────────── */

document.addEventListener("submit", async (e) => {
  const form = e.target.closest("form[data-form]");
  if (!form) return;
  e.preventDefault();
  const type = form.dataset.form;
  try {
    if (type === "code") return validerCode(form);

    if (type === "membre") {
      const nom = form.nom.value.trim().slice(0, 30);
      if (!nom) return;
      const existant = Object.entries(S.membres).find(([, m]) => m.nom.toLowerCase() === nom.toLowerCase());
      let id = existant?.[0];
      if (existant && !confirm(`${nom} existe déjà. C'est bien toi ?`)) return;
      if (!id) id = await api.ajouterMembre(S.famille, { nom, emoji: form.emoji.value || "🎁", cree: Date.now() });
      S.moi = id;
      localStorage.setItem(cleMoi(), id);
      location.hash = "#/";
      router();
      return;
    }

    if (type === "rapide") {
      if (e.submitter?.value === "annuler") return $dlg.close();
      const idees = analyserTexte(form.idees.value);
      if (!idees.length) return form.idees.focus();
      const bouton = form.querySelector("button[type=submit]");
      bouton.disabled = true;
      const maintenant = Date.now();
      await Promise.all(
        idees.map((c, i) => api.ajouterCadeau(S.famille, { ...c, pour: form.dataset.pour, ajoutePar: S.moi, cree: maintenant + i }))
      );
      form.reset();
      bouton.disabled = false;
      if ($dlg.open) $dlg.close();
      if (form.dataset.pour === S.moi || S.membres[form.dataset.pour]) { S.ouverts.add(form.dataset.pour); sauverOuverts(); rafraichir(); }
      toast(idees.length > 1 ? `${idees.length} idées ajoutées ✨` : "Ajouté ✨");
      return;
    }

    if (type === "modif") {
      if (e.submitter?.value === "annuler") return $dlg.close();
      const c = lireCadeau(form);
      if (!c.titre) return;
      await api.modifierCadeau(S.famille, form.dataset.id, c);
      $dlg.close();
      toast("Modifié ✨");
    }
  } catch (err) {
    console.error(err);
    form.querySelectorAll("button").forEach((x) => (x.disabled = false));
    toast("Ça n'a pas marché… vérifie ta connexion.");
  }
});

function ouvrirFamilles() {
  const l = lireFamilles();
  $dlg.innerHTML = `
    <div class="familles">
      <h2>Mes familles 👨‍👩‍👧</h2>
      ${l.map((x) => `
        <button class="famille ${x.f === S.famille && S.charge ? "actuelle" : ""}" data-action="aller-famille" data-f="${esc(x.f)}">
          🎄 <span>${esc(x.nom)}</span>${x.f === S.famille && S.charge ? "<small>ouverte</small>" : ""}
        </button>`).join("")}
      <button class="btn btn-leger" data-action="rejoindre">＋ Rejoindre une autre famille (avec son code)</button>
      <div class="ligne"><button class="btn btn-leger" data-action="fermer">Fermer</button></div>
    </div>`;
  $dlg.showModal();
}

function ouvrirModification(id) {
  const c = S.cadeaux[id];
  if (!c) return;
  $dlg.innerHTML = `
    <form data-form="modif" data-id="${esc(id)}" autocomplete="off">
      <h2>Modifier l'idée</h2>
      ${champsCadeau(c)}
      <div class="ligne">
        <button class="btn btn-leger" value="annuler" formnovalidate>Annuler</button>
        <button class="btn btn-primaire" value="ok">Enregistrer</button>
      </div>
    </form>`;
  $dlg.showModal();
}

demarrer();
