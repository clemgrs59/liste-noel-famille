# 🎄 Listes de Noël de la famille

Une petite application web gratuite pour que chacun fasse sa liste de Noël,
consulte celles des autres et réserve des cadeaux **sans que la personne concernée le sache**.

- On y accède avec un simple lien, sans rien installer.
- La première page affiche les familles : on touche la sienne.
- Chacun choisit son prénom et le protège par un **code secret à 4 chiffres** : personne ne peut se mettre à sa place.
- Sur la page d'accueil, chaque personne a sa **carte**, qu'on ouvre ou ferme d'un geste. Ma carte est en premier, avec un bouton **« ＋ Ajouter »**.
- On ajoute ses idées **une par ligne**, toutes d'un coup. Un lien sur la ligne est reconnu automatiquement.
- Une idée peut avoir **plusieurs liens d'exemples** : on touche ✏️ sur l'idée, puis « ＋ Ajouter un lien » pour chaque site (✕ pour en enlever un).
- On **coche** l'idée de quelqu'un pour dire « je l'achète ». Elle part alors dans **« Mes achats »**, la liste de courses (barre verte en bas), avec une case « acheté ».
- Les idées cochées sont invisibles pour la personne qui reçoit le cadeau. Pour les autres, elles apparaissent barrées, avec le prénom de l'acheteur.
- On peut proposer des **idées secrètes** pour quelqu'un d'autre : elles restent invisibles pour lui.
- Tout se met à jour en direct sur tous les téléphones.

---

## Mise en ligne (une seule fois, ~15 minutes)

### Étape 1 : créer la base de données Firebase (gratuit)

1. Allez sur **https://console.firebase.google.com** et connectez-vous avec un compte Google.
2. Cliquez sur **« Créer un projet »**, nommez-le par exemple `liste-noel`.
   Vous pouvez désactiver Google Analytics, il ne sert pas ici.
3. Dans le menu de gauche : **Créer (Build) → Realtime Database → Créer une base de données**.
   - Emplacement : **Belgique (europe-west1)**
   - Mode : **mode verrouillé** (on met nos règles juste après)
4. Dans l'onglet **Règles** de la base, effacez tout, collez le contenu du fichier
   [`database.rules.json`](database.rules.json) puis cliquez sur **Publier**.
5. Revenez à l'accueil du projet et cliquez sur l'icône **`</>` (Web)** pour ajouter une application web.
   Donnez-lui un nom (`liste-noel`). Ne cochez **pas** « Firebase Hosting ».
6. Firebase affiche un bloc `const firebaseConfig = { ... }`. Copiez ces valeurs dans le fichier
   [`config.js`](config.js) à la place des `"A_REMPLIR"`. Sur GitHub, ouvrez le fichier
   puis cliquez sur le crayon ✏️ pour le modifier.
   Vérifiez que la ligne `databaseURL` est bien présente.

> Ces valeurs ne sont pas secrètes : elles indiquent seulement où se trouve la base.
> La protection vient des règles de l'étape 4 et des codes personnels.

### Étape 2 : mettre le site en ligne avec GitHub Pages (gratuit)

1. Sur GitHub, dans ce dépôt : **Settings → General → Danger Zone → Change visibility → Public**.
   GitHub Pages n'est gratuit que pour les dépôts publics. Ça ne pose pas de problème :
   aucune donnée de la famille n'est écrite dans le dépôt.
2. **Settings → Pages** → *Source* : **Deploy from a branch**, branche **`main`**, dossier **`/ (root)`** → **Save**.
3. Après une ou deux minutes, le site est en ligne à l'adresse
   **https://clemgrs59.github.io/liste-noel-famille/**

### Étape 3 : créer la famille

Ouvrez **une seule fois** :
**https://clemgrs59.github.io/liste-noel-famille/#creer**

Donnez un nom à la famille, puis cliquez sur « Créer la famille ».

### Étape 4 : partager 🎁

Envoyez le lien **https://clemgrs59.github.io/liste-noel-famille/** à la famille
(SMS, WhatsApp…). Chacun touche sa famille, ajoute son prénom et choisit son code secret.

Astuce pour les téléphones : dans le navigateur, faites **Partager → « Sur l'écran d'accueil »**
sur iPhone, ou **⋮ → « Ajouter à l'écran d'accueil »** sur Android.
L'application apparaît alors avec sa propre icône 🎄.

---

## Plusieurs familles

La même application sert à plusieurs familles, chacune avec **son nom et ses listes**,
complètement séparées. Exemple : « Liste de Noël Moser-Blaimont ».

- **Créer une nouvelle famille** : ouvrez https://clemgrs59.github.io/liste-noel-famille/#creer
  et donnez-lui un nom. Elle apparaît aussitôt sur la première page.
- **Partager** : envoyez le lien habituel. Chacun touche sa famille sur la première page.
- **Faire partie de plusieurs familles** : bouton « 👨‍👩‍👧 Changer de famille » en bas de l'accueil.
  L'appareil retient le prénom choisi dans chaque famille.
- Une famille créée sans nom affiche un encadré « Donne un nom à cette famille » : une fois nommée,
  elle apparaît sur la première page.

## Le code secret de chacun

- Chaque prénom est protégé par un code à 4 chiffres, choisi à la création du prénom.
  Il est demandé quand on choisit son prénom (sur un nouveau téléphone, ou après « changer »).
- Les prénoms créés avant l'arrivée des codes choisissent le leur la prochaine fois qu'ils sont touchés :
  **le premier qui touche un prénom sans code choisit ce code**. Prévenez chacun de choisir le sien rapidement.
- Le code n'est jamais enregistré : seule son « empreinte » (SHA-256) l'est, et elle ne peut plus être modifiée
  depuis l'application.
- **Code oublié** : console Firebase → Realtime Database → `familles` → la famille → `membres` → la personne,
  supprimez la ligne `pin`. La personne choisira un nouveau code en touchant son prénom.

## Comment ça marche

| Partie | Rôle |
|---|---|
| `index.html`, `style.css`, `app.js` | L'application, hébergée gratuitement sur GitHub Pages |
| Firebase Realtime Database | Le carnet partagé où sont enregistrées les listes |
| `database.rules.json` | Les règles de sécurité de la base |

**Bon à savoir :**
- Les noms des familles sont visibles par toute personne qui a le lien. Quelqu'un qui a le lien pourrait
  entrer dans une famille en créant un **nouveau** prénom, mais jamais prendre celui de quelqu'un d'autre.
- C'est l'application qui cache les réservations à la personne concernée. C'est parfait pour la famille,
  mais un petit malin qui sait fouiller dans le code d'une page web pourrait les voir.
- Pour supprimer une personne ou corriger quelque chose à la main : console Firebase → Realtime Database.
- L'offre gratuite de Firebase (1 Go stocké, 10 Go transférés par mois) dépasse très largement
  les besoins d'une famille.

## Tester sans Firebase

Tant que `config.js` n'est pas rempli, l'application fonctionne en **mode démo** :
les données restent sur l'appareil.
Pour l'essayer en local : `python3 -m http.server`, puis ouvrez http://localhost:8000.
