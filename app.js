import { firebaseConfig } from "./config.js";

/* ───────────── Réglages ───────────── */

const DEMO = !firebaseConfig?.apiKey || firebaseConfig.apiKey.startsWith("A_REMPLIR");
const FIREBASE_VERSION = "10.14.1";
const LS_FAMILLE = "noel.famille";
const LS_MOI = "noel.moi";
const EMOJIS = ["🎅", "🤶", "🧑‍🎄", "⛄", "🦌", "🎄", "⭐", "🍪", "🧦", "🔔", "🐻", "🐱", "🐶", "🦊", "🐧", "🦄"];

const $top = document.getElementById("top");
const $app = document.getElementById("app");
const $dlg = document.getElementById("dlg");
const $toast = document.getElementById("toast");

const S = { famille: null, moi: null, membres: {}, cadeaux: {}, charge: false, vue: "accueil", personne: null };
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
    async existe(f) { return (await fb.get(r(`familles/${f}/meta`))).exists(); },
    async creer(f) { await fb.set(r(`familles/${f}/meta`), { creeLe: Date.now() }); },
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
    async existe(f) { return !!lire()[f]?.meta; },
    async creer(f) { const t = lire(); fam(t, f).meta = { creeLe: Date.now() }; ecrire(t); },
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
// La liste de quelqu'un d'autre : tout (idées secrètes comprises), sauf les cadeaux retirés
const listeDe = (p) => tousCadeaux().filter((c) => c.pour === p && (!c.supprime || c.reservePar === S.moi));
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
  S.moi = localStorage.getItem(LS_MOI);
  if (S.famille) {
    try {
      if (!(await api.existe(S.famille))) { localStorage.removeItem(LS_FAMILLE); S.famille = null; }
    } catch (e) { console.error(e); }
  }
  if (!S.famille) return ecranCode();
  ouvrirFamille();
}

function ouvrirFamille() {
  desabonner?.();
  S.charge = false;
  desabonner = api.abonner(
    S.famille,
    (data) => {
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

window.addEventListener("hashchange", () => { if (S.famille && S.charge) router(); });

/* ───────────── Navigation ───────────── */

function router() {
  const h = location.hash.slice(1);
  if (!S.moi || !S.membres[S.moi]) S.vue = "qui";
  else if (h === "/ma-liste") S.vue = "maListe";
  else if (h === "/a-offrir") S.vue = "aOffrir";
  else if (h.startsWith("/p/")) {
    S.personne = h.slice(3);
    S.vue = S.personne === S.moi ? "maListe" : S.membres[S.personne] ? "personne" : "accueil";
  } else S.vue = "accueil";
  rendre();
  window.scrollTo(0, 0);
}

function rendre() {
  const v = VUES[S.vue];
  $app.innerHTML = `${v.haut?.() || ""}<div id="dyn">${v.corps()}</div>${v.bas?.() || ""}`;
  rendreBarre();
}

function rafraichir() {
  if (S.vue === "personne" && !S.membres[S.personne]) return router();
  const d = document.getElementById("dyn");
  if (!d) return rendre();
  d.innerHTML = VUES[S.vue].corps();
  rendreBarre();
}

function rendreBarre() {
  const moi = S.moi && S.membres[S.moi];
  $top.innerHTML = `
    <a href="#/" class="logo">🎄 <span>Listes de Noël</span></a>
    ${moi ? `<button class="moi" data-action="changer" title="Changer de personne">${esc(avecEmoji(S.moi))} <small>changer</small></button>` : ""}
    ${DEMO ? `<div class="demo">Mode démo : les données restent sur cet appareil. Configurez Firebase pour partager (voir README).</div>` : ""}`;
}

const retour = `<a href="#/" class="retour">← Retour</a>`;

/* ───────────── Écran : code familial ───────────── */

function ecranCode() {
  const creation = location.hash === "#creer";
  $top.innerHTML = `<span class="logo">🎄 <span>Listes de Noël</span></span>
    ${DEMO ? `<div class="demo">Mode démo : n'importe quel code fonctionne.</div>` : ""}`;
  $app.innerHTML = `
    <div class="card accueil-code">
      <div class="grand-emoji">🎁</div>
      <h1>${creation ? "Créer l'espace de la famille" : "Bienvenue !"}</h1>
      <p>${creation
        ? "Choisis le code familial. Tous ceux qui le connaissent pourront voir et remplir les listes."
        : "Entre le code de la famille pour accéder aux listes de Noël."}</p>
      <form data-form="code" data-creer="${creation ? 1 : 0}" autocomplete="off">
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
  if (!code) return;
  if (creer && code.length < 6) { msg.textContent = "Choisis un code d'au moins 6 caractères."; return; }
  form.querySelector("button").disabled = true;
  msg.textContent = "Vérification…";
  try {
    const f = await empreinte(code);
    let ok = await api.existe(f);
    if (!ok && (creer || DEMO)) { await api.creer(f); ok = true; }
    if (!ok) {
      msg.textContent = "Code incorrect. Vérifie avec la famille 🙂";
      form.querySelector("button").disabled = false;
      return;
    }
    localStorage.setItem(LS_FAMILLE, f);
    S.famille = f;
    if (creer) history.replaceState(null, "", location.pathname);
    $app.innerHTML = `<p class="loading">Chargement… 🎄</p>`;
    ouvrirFamille();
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
    <label>Lien vers le site <span class="opt">(facultatif)</span>
      <input name="lien" type="text" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://…" value="${esc(c.lien)}">
    </label>
    <div class="deux">
      <label>Prix environ <span class="opt">(facultatif)</span>
        <input name="prix" maxlength="30" placeholder="Ex : 30 €" value="${esc(c.prix)}">
      </label>
    </div>
    <label>Précisions <span class="opt">(couleur, taille…)</span>
      <textarea name="note" maxlength="300" rows="2" placeholder="Ex : en bleu ou en vert">${esc(c.note)}</textarea>
    </label>`;
}

function lireCadeau(form) {
  return {
    titre: form.titre.value.trim().slice(0, 120),
    lien: lienSur(form.lien.value) || null,
    prix: form.prix.value.trim().slice(0, 30) || null,
    note: form.note.value.trim().slice(0, 300) || null,
  };
}

// Champ « une idée par ligne »
function champRapide(texteBouton) {
  const exemple = [
    "Un pull bleu, taille M",
    "Un livre de cuisine italienne",
    "Une bougie parfumée 15 €",
    "https://… (un lien marche aussi)",
  ].join("&#10;");
  return `
    <label>Écris tes idées, <u>une par ligne</u> :
      <textarea name="idees" rows="5" enterkeyhint="enter" placeholder="${exemple}"></textarea>
    </label>
    <p class="astuce">💡 Tu peux mettre un lien ou un prix sur la même ligne. Pour ajouter des précisions plus tard, touche ✏️.</p>
    <button class="btn btn-primaire" type="submit">${texteBouton}</button>`;
}

// Transforme une ligne de texte en cadeau : repère le lien et le prix s'il y en a.
function analyserLigne(ligne) {
  let t = ligne.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, "").trim();
  if (!t) return null;
  let lien = null;
  const mLien = t.match(/https?:\/\/\S+|www\.\S+/i);
  if (mLien) { lien = lienSur(mLien[0]) || null; t = t.replace(mLien[0], " "); }
  let prix = null;
  const mPrix = t.match(/(\d+(?:[.,]\d{1,2})?)\s?(?:€|euros?\b|eur\b)/i);
  if (mPrix) { prix = `${mPrix[1]} €`; t = t.replace(mPrix[0], " "); }
  t = t.replace(/\(\s*\)/g, " ").replace(/\s{2,}/g, " ").replace(/^[\s\-–—:,~]+|[\s\-–—:,~(]+$/g, "").trim();
  if (!t && lien) t = "Idée : " + domaine(lien);
  if (!t) return null;
  return { titre: t.slice(0, 120), lien, prix, note: null };
}

function carteCadeau(c, actions) {
  return `
    <li class="cadeau ${c.reservePar && c.pour !== S.moi ? "reserve" : ""} ${c.supprime ? "retire" : ""}">
      <div class="cadeau-infos">
        <div class="cadeau-titre">${esc(c.titre)}</div>
        <div class="cadeau-meta">
          ${c.prix ? `<span class="prix">${esc(c.prix)}</span>` : ""}
          ${c.lien ? `<a href="${esc(c.lien)}" target="_blank" rel="noopener noreferrer">${esc(domaine(c.lien))} ↗</a>` : ""}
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
      <p class="petit"><button class="lien-btn" data-action="quitter">Changer de code familial</button></p>`,
  },

  /* Accueil */
  accueil: {
    corps: () => {
      const mien = maListe().length;
      const resa = mesReservations().filter((c) => !c.supprime);
      const achetes = resa.filter((c) => c.achete).length;
      const autres = autresMembres();
      return `
        <h1>Bonjour ${esc(prenom(S.moi))} ${esc(S.membres[S.moi]?.emoji || "")}</h1>
        <div class="tuiles">
          <a href="#/ma-liste" class="tuile tuile-rouge"><span class="t-emoji">📝</span><b>Ma liste</b><small>${mien ? pluriel(mien, "idée", "idées") : "À remplir !"}</small></a>
          <a href="#/a-offrir" class="tuile tuile-verte"><span class="t-emoji">🛍️</span><b>Ce que j'offre</b><small>${resa.length ? `${achetes}/${resa.length} acheté${achetes > 1 ? "s" : ""}` : "Rien pour l'instant"}</small></a>
        </div>
        <h2>Les listes de la famille</h2>
        ${autres.length
          ? `<div class="personnes">${autres
              .map((p) => {
                const l = listeDe(p.id).filter((c) => !c.supprime);
                const dispo = l.filter((c) => !c.reservePar).length;
                return `<a href="#/p/${esc(p.id)}" class="personne">
                  <span class="p-emoji">${esc(p.emoji || "🎁")}</span>
                  <span class="p-nom">${esc(p.nom)}</span>
                  <small>${l.length ? `${pluriel(l.length, "idée", "idées")} · ${dispo} dispo` : "Liste vide pour l'instant"}</small>
                </a>`;
              })
              .join("")}</div>`
          : `<p class="vide">Personne d'autre pour l'instant… Envoie le lien et le code à la famille !</p>`}
        <p class="centre"><button class="btn btn-leger" data-action="partager">📤 Partager le lien</button></p>`;
    },
  },

  /* Ma liste */
  maListe: {
    haut: () => `${retour}
      <h1>Ma liste 📝</h1>
      <p class="hint">Ajoute tes idées de cadeaux. Tu ne verras jamais qui les réserve : la surprise reste entière 🤫</p>
      <form class="card" data-form="rapide" data-pour="${esc(S.moi)}" autocomplete="off">
        <h2>Ajouter des idées</h2>
        ${champRapide("➕ Ajouter à ma liste")}
      </form>`,
    corps: () => {
      const l = maListe();
      if (!l.length) return `<p class="vide">Ta liste est vide. Ajoute ta première idée ci-dessus ✨</p>`;
      return `<h2>${pluriel(l.length, "idée", "idées")} sur ma liste</h2><ul class="cadeaux">${l
        .map((c) => carteCadeau(c, `
          <button class="btn btn-petit btn-leger" data-action="modifier" data-id="${esc(c.id)}">✏️ Modifier</button>
          <button class="btn btn-petit btn-leger" data-action="supprimer" data-id="${esc(c.id)}">🗑️</button>`))
        .join("")}</ul>`;
    },
  },

  /* Liste de quelqu'un d'autre */
  personne: {
    haut: () => `${retour}
      <h1>Liste de ${esc(avecEmoji(S.personne))}</h1>
      <p class="hint">Touche « Je l'offre » pour réserver un cadeau. ${esc(prenom(S.personne))} ne saura pas qu'il est réservé.</p>`,
    corps: () => {
      const l = listeDe(S.personne);
      if (!l.length) return `<p class="vide">${esc(prenom(S.personne))} n'a encore rien ajouté. Tu peux proposer une idée secrète ci-dessous 💡</p>`;
      return `<ul class="cadeaux">${l.map((c) => carteCadeau(c, actionsPersonne(c))).join("")}</ul>`;
    },
    bas: () => `
      <details class="card secret-form">
        <summary>💡 Proposer une idée secrète pour ${esc(prenom(S.personne))}</summary>
        <p class="hint">Les autres la verront et pourront la réserver, mais pas ${esc(prenom(S.personne))}.</p>
        <form data-form="rapide" data-pour="${esc(S.personne)}" autocomplete="off">
          ${champRapide("Ajouter les idées")}
        </form>
      </details>`,
  },

  /* Ce que j'offre */
  aOffrir: {
    haut: () => `${retour}<h1>Ce que j'offre 🛍️</h1>
      <p class="hint">Ta liste de courses : les cadeaux que tu as réservés.</p>`,
    corps: () => {
      const l = mesReservations();
      if (!l.length) return `<p class="vide">Tu n'as encore rien réservé. Va voir les listes de la famille !</p><p class="centre"><a href="#/" class="btn btn-primaire">Voir les listes</a></p>`;
      const parPersonne = {};
      l.forEach((c) => (parPersonne[c.pour] ||= []).push(c));
      return Object.entries(parPersonne)
        .map(([p, cs]) => `<h2>Pour ${esc(avecEmoji(p))}</h2><ul class="cadeaux">${cs
          .map((c) => carteCadeau(c, c.supprime ? actionsRetire(c) : `
            <button class="btn btn-petit ${c.achete ? "btn-vert" : "btn-leger"}" data-action="achete" data-id="${esc(c.id)}">${c.achete ? "✅ Acheté" : "⬜ Pas encore acheté"}</button>
            <button class="btn btn-petit btn-leger" data-action="annuler" data-id="${esc(c.id)}">Annuler</button>`))
          .join("")}</ul>`)
        .join("");
    },
  },
};

function actionsRetire(c) {
  return `<div class="statut alerte">⚠️ ${esc(prenom(c.pour))} a retiré ce cadeau de sa liste</div>
    <button class="btn btn-petit btn-leger" data-action="effacer" data-id="${esc(c.id)}">OK, l'enlever</button>`;
}

function actionsPersonne(c) {
  if (c.supprime) return actionsRetire(c);
  const auteur = c.ajoutePar === S.moi && c.ajoutePar !== c.pour;
  const gestion = auteur
    ? `<button class="btn btn-petit btn-leger" data-action="modifier" data-id="${esc(c.id)}">✏️</button>
       <button class="btn btn-petit btn-leger" data-action="supprimer" data-id="${esc(c.id)}">🗑️</button>`
    : "";
  if (!c.reservePar) return `<button class="btn btn-primaire btn-petit" data-action="reserver" data-id="${esc(c.id)}">🎁 Je l'offre !</button>${gestion}`;
  if (c.reservePar === S.moi)
    return `<div class="statut moi-statut">✅ Tu l'offres</div>
      <button class="btn btn-petit btn-leger" data-action="annuler" data-id="${esc(c.id)}">Annuler</button>${gestion}`;
  return `<div class="statut">🔒 Réservé par ${esc(prenom(c.reservePar))}</div>${gestion}`;
}

/* ───────────── Actions (clics) ───────────── */

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-action]");
  if (!b) return;
  const id = b.dataset.id;
  const c = id ? S.cadeaux[id] : null;
  try {
    switch (b.dataset.action) {
      case "choisir":
        S.moi = id;
        localStorage.setItem(LS_MOI, id);
        location.hash = "#/";
        router();
        break;
      case "changer":
        S.moi = null;
        localStorage.removeItem(LS_MOI);
        router();
        break;
      case "quitter":
        if (!confirm("Changer de code familial ?")) return;
        localStorage.removeItem(LS_FAMILLE);
        localStorage.removeItem(LS_MOI);
        desabonner?.();
        S.famille = S.moi = null;
        ecranCode();
        break;
      case "reserver": {
        b.disabled = true;
        const ok = await api.reserver(S.famille, id, S.moi);
        toast(ok ? "C'est noté, tu l'offres ! 🎁" : "Oups, quelqu'un vient de le réserver !");
        break;
      }
      case "annuler":
        if (!confirm(`Ne plus offrir « ${c?.titre} » ?`)) return;
        await api.modifierCadeau(S.famille, id, { reservePar: null, achete: null });
        toast("Réservation annulée");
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
        const texte = "Voici nos listes de Noël 🎄 (demande-moi le code familial)";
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
      localStorage.setItem(LS_MOI, id);
      location.hash = "#/";
      router();
      return;
    }

    if (type === "rapide") {
      const idees = form.idees.value
        .split(/\r?\n/)
        .map(analyserLigne)
        .filter(Boolean)
        .slice(0, 50);
      if (!idees.length) return form.idees.focus();
      const bouton = form.querySelector("button[type=submit]");
      bouton.disabled = true;
      const maintenant = Date.now();
      await Promise.all(
        idees.map((c, i) => api.ajouterCadeau(S.famille, { ...c, pour: form.dataset.pour, ajoutePar: S.moi, cree: maintenant + i }))
      );
      form.reset();
      bouton.disabled = false;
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
