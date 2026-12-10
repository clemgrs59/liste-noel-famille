# 🎄 Listes de Noël de la famille

Une petite application web gratuite pour que chacun fasse sa liste de Noël,
consulte celles des autres et réserve des cadeaux **sans que la personne concernée le sache**.

- On y accède avec un simple lien, sans rien installer.
- Un code familial protège l'accès.
- Chacun choisit son prénom : pas de compte ni de mot de passe.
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
> La protection vient du code familial et des règles de l'étape 4.

### Étape 2 : mettre le site en ligne avec GitHub Pages (gratuit)

1. Sur GitHub, dans ce dépôt : **Settings → General → Danger Zone → Change visibility → Public**.
   GitHub Pages n'est gratuit que pour les dépôts publics. Ça ne pose pas de problème :
   le code familial n'est écrit nulle part dans le dépôt.
2. **Settings → Pages** → *Source* : **Deploy from a branch**, branche **`main`**, dossier **`/ (root)`** → **Save**.
3. Après une ou deux minutes, le site est en ligne à l'adresse
   **https://clemgrs59.github.io/liste-noel-famille/**

### Étape 3 : créer l'espace de la famille

Ouvrez **une seule fois** :
**https://clemgrs59.github.io/liste-noel-famille/#creer**

Tapez le code familial, puis cliquez sur « Créer l'espace ».

### Étape 4 : partager 🎁

Envoyez le lien **https://clemgrs59.github.io/liste-noel-famille/** à la famille
(SMS, WhatsApp…), **avec le code**.

Astuce pour les téléphones : dans le navigateur, faites **Partager → « Sur l'écran d'accueil »**
sur iPhone, ou **⋮ → « Ajouter à l'écran d'accueil »** sur Android.
L'application apparaît alors avec sa propre icône 🎄.

---

## Plusieurs familles

La même application peut servir à plusieurs familles, chacune avec **son nom, son code et ses listes**,
complètement séparées. Exemple : « Liste de Noël Moser-Blaimont ».

- **Créer une nouvelle famille** : ouvrez https://clemgrs59.github.io/liste-noel-famille/#creer,
  donnez un nom et choisissez un nouveau code.
- **Partager** : envoyez à cette famille le lien habituel, avec **son** code.
  Elle ne voit que son nom et ses listes.
- **Faire partie de plusieurs familles** : bouton « 👨‍👩‍👧 Changer de famille » en bas de l'accueil.
  L'appareil retient chaque famille rejointe et le prénom choisi dans chacune.

## Comment ça marche

| Partie | Rôle |
|---|---|
| `index.html`, `style.css`, `app.js` | L'application, hébergée gratuitement sur GitHub Pages |
| Firebase Realtime Database | Le carnet partagé où sont enregistrées les listes |
| `database.rules.json` | Les règles de sécurité de la base |

**Le code familial n'est stocké nulle part.** L'application en calcule une « empreinte » (SHA-256),
qui sert d'adresse secrète aux données de la famille dans la base. Sans le bon code,
impossible de trouver les listes. Les majuscules et minuscules du code ne comptent pas.

**Bon à savoir :**
- C'est l'application qui cache les réservations à la personne concernée. C'est parfait pour la famille,
  mais un petit malin qui sait fouiller dans le code d'une page web pourrait les voir.
- Pour changer de code, refaites l'étape 3 avec un nouveau code : un nouvel espace, vide, est créé.
- Pour supprimer une personne ou corriger quelque chose à la main : console Firebase → Realtime Database.
- L'offre gratuite de Firebase (1 Go stocké, 10 Go transférés par mois) dépasse très largement
  les besoins d'une famille.

## Tester sans Firebase

Tant que `config.js` n'est pas rempli, l'application fonctionne en **mode démo** :
n'importe quel code est accepté et les données restent sur l'appareil.
Pour l'essayer en local : `python3 -m http.server`, puis ouvrez http://localhost:8000.
