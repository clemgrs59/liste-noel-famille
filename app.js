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

// Empreinte du code personnel (le code lui-même n'est jamais enregistré)
async function empreintePin(f, membre, pin) {
  const data = new TextEncoder().encode(`liste-noel-pin|${f}|${membre}|${pin}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Les premières familles étaient retrouvées grâce à un code familial (empreinte du code = identifiant)
async function empreinteCodeFamille(code) {
  const data = new TextEncoder().encode("liste-noel-famille|" + code.trim().toLowerCase());
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const nouvelIdFamille = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
const pinValide = (p) => /^\d{4}$/.test(p);

/* ───────────── Stockage : Firebase ou démo ───────────── */

async function backendFirebase() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const { initializeApp } = await import(`${base}/firebase-app.js`);
  const fb = await import(`${base}/firebase-database.js`);
  const db = fb.getDatabase(initializeApp(firebaseConfig));
  const r = (p) => fb.ref(db, p);
  return {
    async meta(f) { return (await fb.get(r(`familles/${f}/meta`))).val(); },
    async lireFamille(f) { return (await fb.get(r(`familles/${f}`))).val() || {}; },
    async creer(f, nom) { await fb.set(r(`familles/${f}/meta`), { creeLe: Date.now(), nom }); },
    async nommer(f, nom) { await fb.set(r(`familles/${f}/meta/nom`), nom); },
    async annuaire() { return (await fb.get(r("annuaire"))).val() || {}; },
    async inscrire(f, nom) { await fb.set(r(`annuaire/${f}`), { nom }); },
    async definirPin(f, m, h) { await fb.set(r(`familles/${f}/membres/${m}/pin`), h); },
    abonner(f, cb, err) { return fb.onValue(r(`familles/${f}`), (s) => cb(s.val() || {}), err); },
    async ajouterMembre(f, m, pin) {
      const k = fb.push(r(`familles/${f}/membres`));
      await fb.set(k, { ...m, pin: await empreintePin(f, k.key, pin) });
      return k.key;
    },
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
    async lireFamille(f) { return lire()[f] || {}; },
    async creer(f, nom) { const t = lire(); fam(t, f).meta = nettoyer({ creeLe: Date.now(), nom }); ecrire(t); },
    async nommer(f, nom) { const t = lire(); fam(t, f).meta.nom = nom; ecrire(t); },
    async annuaire() { return JSON.parse(localStorage.getItem(CLE + ".annuaire") || "{}"); },
    async inscrire(f, nom) {
      const a = JSON.parse(localStorage.getItem(CLE + ".annuaire") || "{}");
      a[f] = { nom };
      localStorage.setItem(CLE + ".annuaire", JSON.stringify(a));
    },
    async definirPin(f, m, h) {
      const t = lire(); const x = t[f]?.membres?.[m];
      if (!x || x.pin) throw new Error("PIN déjà défini");
      x.pin = h; ecrire(t);
    },
    abonner(f, cb) {
      const g = () => cb(lire()[f] || {});
      ecouteurs.add(g);
      window.addEventListener("storage", g);
      setTimeout(g, 0);
      return () => { ecouteurs.delete(g); window.removeEventListener("storage", g); };
    },
    async ajouterMembre(f, m, pin) {
      const k = nouvelId();
      const h = await empreintePin(f, k, pin);
      const t = lire(); (fam(t, f).membres ||= {})[k] = { ...m, pin: h }; ecrire(t); return k;
    },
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
  if (location.hash === "#creer") return ecranCreer();
  if (!S.famille) return ecranFamilles();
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
      S.metaNom = data.meta?.nom || null;
      const nom = S.metaNom || TITRE_DEFAUT;
      if (nom !== S.nomFamille) { S.nomFamille = nom; memoriserFamille(f, nom); }
      // Inscrit la famille dans la liste visible sur la première page (une fois par ouverture)
      if (S.metaNom && !S.charge) api.inscrire(f, S.metaNom).catch((e) => console.warn("annuaire", e));
      S.membres = data.membres || {};
      S.cadeaux = data.cadeaux || {};
      const premier = !S.charge;
      S.charge = true;
      const doitChoisir = !S.moi || !S.membres[S.moi]?.pin;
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
  if (location.hash === "#creer") return ecranCreer();
  if (S.famille && S.charge) router();
});

/* ───────────── Navigation ───────────── */

function router() {
  const h = location.hash.slice(1);
  if (!S.moi || !S.membres[S.moi]?.pin) S.vue = "qui";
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
  const moi = S.moi && S.membres[S.moi]?.pin;
  $top.innerHTML = `
    <a href="#/" class="logo">🎄 <span>${esc(S.nomFamille)}</span></a>
    ${moi ? `<button class="moi" data-action="changer" title="Changer de personne">${esc(avecEmoji(S.moi))} <small>changer</small></button>` : ""}
    ${DEMO ? `<div class="demo">Mode démo : les données restent sur cet appareil. Configurez Firebase pour partager (voir README).</div>` : ""}`;
}

const retour = `<a href="#/" class="retour">← Retour</a>`;

/* ───────────── Écrans : choix de la famille, création ───────────── */

function quitterFamille() {
  desabonner?.();
  desabonner = null;
  S.charge = false;
  document.title = `${TITRE_DEFAUT} 🎄`;
  $top.innerHTML = `<span class="logo">🎄 <span>${TITRE_DEFAUT}</span></span>
    ${DEMO ? `<div class="demo">Mode démo : les données restent sur cet appareil.</div>` : ""}`;
}

async function ecranFamilles() {
  quitterFamille();
  $app.innerHTML = `<p class="loading">Chargement… 🎄</p>`;
  let liste = [];
  let erreur = false;
  try {
    liste = Object.entries(await api.annuaire()).map(([f, x]) => ({ f, nom: x?.nom || TITRE_DEFAUT }));
  } catch (e) {
    console.error(e);
    erreur = true;
  }
  // Les familles déjà ouvertes sur cet appareil apparaissent aussi (même sans nom)
  for (const x of lireFamilles()) if (!liste.some((y) => y.f === x.f)) liste.push(x);
  liste.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  $app.innerHTML = `
    <div class="accueil-familles">
      <div class="grand-emoji">🎄</div>
      <h1>Quelle est ta famille ?</h1>
      <p class="hint">Touche le nom de ta famille pour voir ses listes de Noël.</p>
      <div class="familles">
        ${liste.map((x) => `
          <button class="famille ${x.f === S.famille ? "actuelle" : ""}" data-action="aller-famille" data-f="${esc(x.f)}">
            🎁 <span>${esc(x.nom)}</span>${x.f === S.famille ? "<small>la dernière ouverte</small>" : ""}
          </button>`).join("")}
      </div>
      <p class="petit"><button class="lien-btn" data-action="ancien-code">Ta famille n'apparaît pas ? Entre son ancien code familial</button></p>
      ${!liste.length ? `<p class="vide">${erreur ? "Impossible de charger les familles. Vérifie ta connexion Internet puis recharge la page." : "Aucune famille pour l'instant."}</p>` : ""}
    </div>`;
}

function ecranCreer() {
  quitterFamille();
  $app.innerHTML = `
    <div class="card accueil-code">
      <div class="grand-emoji">🎁</div>
      <h1>Créer une famille</h1>
      <p>Donne-lui un nom. Elle apparaîtra sur la première page de l'application.</p>
      <form data-form="creer" autocomplete="off">
        <input name="nom" type="text" maxlength="60" required placeholder="Ex : Liste de Noël Dupont" aria-label="Nom de la famille">
        <button class="btn btn-primaire" type="submit">Créer la famille</button>
        <p class="message" aria-live="polite"></p>
      </form>
    </div>
    <p class="petit"><button class="lien-btn" data-action="familles">← Retour aux familles</button></p>`;
  $app.querySelector("input").focus();
}

/* ───────────── Code personnel (4 chiffres) ───────────── */

function ouvrirPin(id) {
  const m = S.membres[id];
  if (!m) return;
  const nouveau = !m.pin;
  $dlg.innerHTML = `
    <form data-form="pin" data-id="${esc(id)}" data-nouveau="${nouveau ? 1 : 0}" autocomplete="off" class="pin-form">
      <div class="grand-emoji">${esc(m.emoji || "🎁")}</div>
      <h2>${esc(m.nom)}</h2>
      <p class="hint">${nouveau
        ? "Choisis ton <b>code secret à 4 chiffres</b>. Il empêche les autres de se mettre à ta place. Retiens-le bien !"
        : "Entre ton code secret à 4 chiffres."}</p>
      <input name="pin" type="${nouveau ? "text" : "password"}" inputmode="numeric" pattern="[0-9]{4}" maxlength="4"
        autocomplete="off" required class="pin-input" placeholder="• • • •" aria-label="Code à 4 chiffres">
      <p class="message" aria-live="polite"></p>
      <div class="ligne">
        <button class="btn btn-leger" value="annuler" formnovalidate>Annuler</button>
        <button class="btn btn-primaire" value="ok">${nouveau ? "Choisir ce code" : "Valider"}</button>
      </div>
    </form>`;
  $dlg.showModal();
  $dlg.querySelector("input").focus();
}

function devenir(id) {
  S.moi = id;
  localStorage.setItem(cleMoi(), id);
  if ($dlg.open) $dlg.close();
  location.hash = "#/";
  router();
  toast(`Bonjour ${prenom(id)} ! 🎄`);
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
    haut: () => `<h1>Qui es-tu ? 👋</h1>
      <p class="hint">Touche ton prénom, puis entre ton code secret à 4 chiffres.
      ${S.moi && S.membres[S.moi] && !S.membres[S.moi].pin ? "<br><b>Nouveau :</b> chacun a maintenant son code secret. Touche ton prénom pour choisir le tien." : ""}</p>`,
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
        <label>Choisis ton code secret <span class="opt">(4 chiffres, à retenir)</span>
          <input name="pin" type="text" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required class="pin-input" placeholder="• • • •">
        </label>
        <button class="btn btn-primaire" type="submit">C'est moi !</button>
      </form>
      <p class="petit"><button class="lien-btn" data-action="familles">Changer de famille</button></p>`,
  },

  /* Accueil : une carte par personne */
  accueil: {
    haut: () => S.metaNom ? "" : `
      <form class="card nommer" data-form="nommer" autocomplete="off">
        <h2>Donne un nom à cette famille ✏️</h2>
        <p class="hint">Il s'affichera en haut de l'écran et sur la première page, où chacun choisit sa famille.</p>
        <input name="nom" maxlength="60" required placeholder="Ex : Liste de Noël Dupont">
        <button class="btn btn-primaire" type="submit">Enregistrer le nom</button>
      </form>`,
    corps: () => {
      const autres = autresMembres();
      return `
        ${carteMoi()}
        ${autres.length
          ? autres.map(carteAutre).join("")
          : `<p class="vide">Personne d'autre pour l'instant… Envoie le lien à la famille !</p>`}
        <p class="centre actions-bas">
          <button class="btn btn-leger btn-petit" data-action="partager">📤 Partager le lien</button>
          <button class="btn btn-leger btn-petit" data-action="familles">👨‍👩‍👧 Changer de famille</button>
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
        ${lireFamilles().length > 1 ? `<button class="lien-btn secret-btn" data-action="copier-liste">📋 Copier mes idées dans une autre famille</button>` : ""}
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
        ouvrirPin(id);
        break;
      case "changer":
        S.moi = null;
        localStorage.removeItem(cleMoi());
        router();
        break;
      case "familles":
        if ($dlg.open) $dlg.close();
        history.replaceState(null, "", location.pathname);
        ecranFamilles();
        break;
      case "copier-liste": {
        const cibles = lireFamilles().filter((x) => x.f !== S.famille);
        $dlg.innerHTML = `
          <div class="familles">
            <h2>Copier mes idées 📋</h2>
            <p class="hint">Tes ${pluriel(maListe().length, "idée", "idées")} (avec leurs liens et précisions) seront ajoutées à ta liste dans la famille choisie. Les idées déjà présentes ne sont pas recopiées.</p>
            ${cibles.map((x) => `
              <button class="famille" data-action="copier-vers" data-f="${esc(x.f)}">🎁 <span>${esc(x.nom)}</span></button>`).join("")}
            <div class="ligne"><button class="btn btn-leger" data-action="fermer-dlg">Annuler</button></div>
          </div>`;
        $dlg.showModal();
        break;
      }
      case "fermer-dlg":
        $dlg.close();
        break;
      case "copier-vers": {
        const f = b.dataset.f;
        const nomCible = b.querySelector("span")?.textContent || "l'autre famille";
        const moiCible = localStorage.getItem(cleMoi(f));
        const data = await api.lireFamille(f);
        if (!moiCible || !data.membres?.[moiCible]?.pin) {
          $dlg.close();
          toast(`Ouvre d'abord « ${nomCible} » et choisis ton prénom, puis recommence.`);
          return;
        }
        const deja = new Set(
          Object.values(data.cadeaux || {})
            .filter((c) => c.pour === moiCible && !c.supprime)
            .map((c) => c.titre.trim().toLowerCase())
        );
        const aCopier = maListe().filter((c) => !deja.has(c.titre.trim().toLowerCase()));
        b.disabled = true;
        const maintenant = Date.now();
        await Promise.all(aCopier.map((c, i) => api.ajouterCadeau(f, {
          titre: c.titre,
          liens: liensDe(c).length ? liensDe(c) : null,
          note: c.note || null,
          pour: moiCible,
          ajoutePar: moiCible,
          cree: maintenant + i,
        })));
        $dlg.close();
        toast(aCopier.length
          ? `${pluriel(aCopier.length, "idée copiée", "idées copiées")} dans « ${nomCible} » ✨`
          : `Toutes tes idées sont déjà dans « ${nomCible} » 🙂`);
        break;
      }
      case "ancien-code":
        $dlg.innerHTML = `
          <form data-form="ancien-code" autocomplete="off" class="pin-form">
            <h2>Retrouver ma famille 🔎</h2>
            <p class="hint">Entre le code familial utilisé au début. Tu n'en auras besoin qu'une seule fois.</p>
            <input name="code" type="text" autocapitalize="off" spellcheck="false" required placeholder="Code familial" aria-label="Code familial">
            <p class="message" aria-live="polite"></p>
            <div class="ligne">
              <button class="btn btn-leger" value="annuler" formnovalidate>Annuler</button>
              <button class="btn btn-primaire" value="ok">Retrouver</button>
            </div>
          </form>`;
        $dlg.showModal();
        $dlg.querySelector("input").focus();
        break;
      case "aller-famille":
        history.replaceState(null, "", location.pathname);
        memoriserFamille(b.dataset.f, b.querySelector("span")?.textContent);
        ouvrirFamille(b.dataset.f);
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
        const texte = `${S.nomFamille} 🎄 : voici nos listes de Noël !`;
        if (navigator.share) {
          try { await navigator.share({ title: "Listes de Noël", text: texte, url }); } catch {}
        } else {
          await navigator.clipboard.writeText(url);
          toast("Lien copié !");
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
    if (type === "creer") {
      const nom = form.nom.value.trim().slice(0, 60);
      if (!nom) return;
      form.querySelector("button").disabled = true;
      const f = nouvelIdFamille();
      await api.creer(f, nom);
      await api.inscrire(f, nom);
      memoriserFamille(f, nom);
      history.replaceState(null, "", location.pathname);
      ouvrirFamille(f);
      return;
    }

    if (type === "ancien-code") {
      if (e.submitter?.value === "annuler") return $dlg.close();
      const msg = form.querySelector(".message");
      const f = await empreinteCodeFamille(form.code.value);
      const meta = await api.meta(f);
      if (!meta) { msg.textContent = "Aucune famille avec ce code. Vérifie l'orthographe."; return; }
      $dlg.close();
      memoriserFamille(f, meta.nom);
      ouvrirFamille(f);
      return;
    }

    if (type === "nommer") {
      const nom = form.nom.value.trim().slice(0, 60);
      if (!nom) return;
      form.querySelector("button").disabled = true;
      await api.nommer(S.famille, nom);
      await api.inscrire(S.famille, nom).catch((e) => console.warn("annuaire", e));
      S.metaNom = nom;
      S.nomFamille = nom;
      memoriserFamille(S.famille, nom);
      rendre();
      toast("Nom enregistré ✨");
      return;
    }

    if (type === "pin") {
      if (e.submitter?.value === "annuler") return $dlg.close();
      const id = form.dataset.id;
      const pin = form.pin.value.trim();
      const msg = form.querySelector(".message");
      if (!pinValide(pin)) { msg.textContent = "Le code doit faire exactement 4 chiffres."; return; }
      const h = await empreintePin(S.famille, id, pin);
      if (form.dataset.nouveau === "1") {
        try {
          await api.definirPin(S.famille, id, h);
        } catch (err) {
          console.error(err);
          msg.textContent = "Impossible d'enregistrer ce code (quelqu'un l'a peut-être déjà choisi pour ce prénom).";
          return;
        }
        S.membres[id] = { ...S.membres[id], pin: h };
        return devenir(id);
      }
      if (h !== S.membres[id]?.pin) {
        msg.textContent = "Ce n'est pas le bon code. Réessaie !";
        form.pin.value = "";
        form.pin.focus();
        return;
      }
      return devenir(id);
    }

    if (type === "membre") {
      const nom = form.nom.value.trim().slice(0, 30);
      const pin = form.pin.value.trim();
      if (!nom) return;
      if (!pinValide(pin)) return toast("Le code doit faire exactement 4 chiffres.");
      const existant = Object.entries(S.membres).find(([, m]) => m.nom.toLowerCase() === nom.toLowerCase());
      if (existant) {
        toast(`${nom} existe déjà : touche ce prénom dans la liste.`);
        return;
      }
      form.querySelector("button[type=submit]").disabled = true;
      const id = await api.ajouterMembre(S.famille, { nom, emoji: form.emoji.value || "🎁", cree: Date.now() }, pin);
      S.membres[id] ||= { nom, pin: "…" };
      return devenir(id);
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
