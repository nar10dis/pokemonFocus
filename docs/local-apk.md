# APK Android 100 % local (version B)

Décision (2026-12-22) : **l'app tourne entièrement sur le téléphone**, sans
serveur. Les données vivent dans le téléphone. Le serveur, les comptes et les
amis reviendront plus tard, avec le NAS (plan serveur en pause :
[`android-apk.md`](android-apk.md)).

Contrainte n°1 : **une mise à jour de l'app ne doit jamais effacer les
données** (l'app sert pour de vrai pendant qu'on la développe).

## Principe

```
frontend Next.js ──(output: "export")──► HTML/JS statique ──► Capacitor ──► APK
                                                                          │
   données : IndexedDB (Dexie) dans l'app  +  sauvegarde JSON dans Documents/
                                                                          │
tag git v0.x.y ──► GitHub Actions ──► APK signé ──► GitHub Release ──► Obtainium
```

- **Le frontend ne change presque pas.** Toutes les pages passent déjà par
  `frontend/src/lib/api.ts` (`api.*`, `authApi.*`). On garde **les mêmes
  fonctions, mêmes types**, mais une implémentation locale qui lit/écrit dans
  IndexedDB au lieu de faire des `fetch`. `queries.ts` et les pages ne
  bougent pas (ou très peu).
- **La logique métier est recopiée du backend** : `capture.ts`,
  `capture.config.ts`, `streak.ts`, `titles.ts` sont déjà purs (sans Nest ni
  Prisma), on les copie dans `frontend/src/lib/game/`. Les services
  (`sessions.service.ts`, `profile.service.ts`, `stats.service.ts`,
  `themes.service.ts`) sont réécrits côté front sur Dexie. Le backend est
  **gelé** (on n'y touche plus jusqu'au NAS).
- **Pas de compte** : un seul dresseur local. Premier lancement = écran
  « Nouveau dresseur » (pseudo). La page Amis est masquée.
- **Mode choisi au build** : `NEXT_PUBLIC_DATA_MODE=local` (défaut) ou
  `server` (l'ancien client `fetch`, gardé pour le NAS).

## Ne jamais perdre les données : les 5 règles

Les données d'une app Android survivent à une mise à jour **si et seulement
si** Android la reconnaît comme la même app et que l'app retrouve ses
fichiers. Concrètement :

1. **Même identité d'app.** `appId` définitif (ex. `dev.nardis.pokemonfocus`)
   et **même clé de signature** pour toujours. Une autre clé = Android refuse
   la mise à jour = désinstaller = données perdues. La keystore est
   sauvegardée hors du dépôt (gestionnaire de mots de passe + une copie).
2. **Même origine web.** IndexedDB est rangé par origine
   (`https://localhost` dans Capacitor). Ne **jamais** changer
   `server.androidScheme` / `server.hostname` dans `capacitor.config.ts` :
   l'app repartirait d'une base vide (les anciennes données existent encore
   mais deviennent invisibles).
3. **Migrations versionnées, jamais réécrites.** Comme les migrations Prisma :
   `db.version(1)`, puis `db.version(2).stores(...).upgrade(...)`, etc. On
   n'édite jamais une version déjà publiée, on en ajoute une. On ne supprime
   jamais une table sans migrer son contenu. Les ids du Pokédex (catalogue
   embarqué) ne changent jamais : les captures y font référence.
4. **Sauvegarde automatique hors de l'app.** Après chaque session terminée
   et **avant chaque migration**, export JSON dans
   `Documents/PokemonFocus/` (les 10 derniers fichiers). Ce dossier survit
   même à une désinstallation. Format versionné :
   `{ format: 1, appVersion, exportedAt, data: { trainer, themes, sessions, captures, owned } }`.
   Plus un bouton **Exporter / Importer** sur le profil (import via
   sélecteur de fichier, validé avant d'écraser quoi que ce soit). Ce même
   fichier servira à importer ses données sur le serveur du NAS plus tard.
5. **Build de dev séparé.** Le build `debug` a un `applicationIdSuffix
   ".debug"` (nom « PokémonFocus DEV ») : il s'installe **à côté** de la
   vraie app, avec ses propres données. On ne teste jamais un build de dev
   sur l'install qu'on utilise pour de vrai.

Bonus : `navigator.storage.persist()` au démarrage (demande au système de ne
pas purger le stockage).

## Tâches

### Contenu de l'APK : 1re génération seulement

Décision (2026-12-22) : **l'APK ne contient que Kanto (n° 1 à 151)**. C'est
la seule région dont les raretés ont été rééquilibrées à la main (commit
`8f353ff`, outil `frontend/public/pokedex-fr.html`) ; les autres gardent les
valeurs générées automatiquement.

- Catalogue embarqué (`src/lib/game/pokemon.json`) filtré sur Kanto, artworks
  et sprites overworld limités aux 151 (APK plus léger).
- Choix de région (go-work, profil) : seulement Kanto.
- Prévoir l'ajout d'une région sans perte de données : les ids restent ceux du
  Pokédex national, une nouvelle région = un catalogue plus grand, pas une
  migration des données du joueur.
- Ajouter une génération plus tard = la rééquilibrer d'abord dans l'outil,
  livrer les raretés (`backend`), puis l'ouvrir dans l'APK (`frontend`).

### Doublons : « ×N » au lieu du niveau

Décision (2026-12-22) : **plus de niveau**. Un Pokémon possédé affiche le
nombre de fois où il a été capturé, « ×N » (`captureCount`). La logique
ludique des doublons viendra plus tard (Roadmap, Objectif 2).

- Couche locale : `owned` stocke `captureCount`, **pas de `level`** (évite une
  migration Dexie le jour où on le retire). Les captures de session portent
  `countAfter` (nombre après cette capture) à la place de `levelAfter`.
- Écrans : Pokédex (`pokemon/page.tsx` : badge, tri « Captures », filtre
  minimum), favoris du profil, résultat de session (« Nouveau ! » ou « ×N »).
  Amis : page masquée dans l'APK, rien à faire.
- Serveur (gelé) : rien à changer maintenant. Au retour du NAS : exposer
  `captureCount` dans les favoris et `countAfter` dans les captures, puis
  supprimer `level` par migration.

### `frontend` (l'essentiel du travail)

Dans l'ordre :

- [ ] **L — Couche de données locale.** `dexie` ; `src/lib/local/db.ts`
  (schéma v1 : `trainer`, `themes`, `sessions`, `captures`, `owned`,
  `meta`) ; `src/lib/game/` (logique copiée du backend, avec en tête
  « copié de backend/src/…, garder synchro ») ; `src/lib/local/api-local.ts`
  qui implémente toutes les fonctions de `api` / `authApi` sauf amis, avec
  les **mêmes formes de réponse** que le README section 6 (`elapsedMs`,
  `streakDays`, `dropChance`…). Le tirage prend un RNG injectable (pour les
  tests). Catalogue : `backend/prisma/data/pokemon.json` copié dans
  `src/lib/game/pokemon.json` (le seed du backend fait foi pour le format).
  **Kanto uniquement** (voir « Contenu de l'APK » ci-dessous).
  Bouton « Simuler une session » conservé en dev.
- [ ] **S — Sans compte.** Mode `local` : `/` affiche « Nouveau dresseur »
  si aucun dresseur, sinon redirige vers `/home` ; pas de déconnexion ;
  page Amis et liens vers elle masqués.
- [ ] **M — Sauvegarde / restauration** (règle 4) : export auto + avant
  migration, bouton Exporter / Importer sur le profil, écran de confirmation
  avant import. Écriture via `@capacitor/filesystem` (`Directory.Documents`)
  dans l'APK, téléchargement d'un fichier dans le navigateur. **À livrer
  avant la première utilisation réelle sur le téléphone.**
- [ ] **S — Export statique.** `output: "export"` dans `next.config.ts`
  (lire la doc Next 16 dans `node_modules/next/dist/docs/`) ;
  `result/[id]` devient `result?id=` (une route dynamique ne s'exporte pas
  sans connaître les ids) ; `next/image` en `unoptimized`.
- [ ] **M — Responsive 360 px, encoches, tactile, Wake Lock** : inchangé,
  voir [`android-apk.md`](android-apk.md) › frontend responsive.
- [ ] **M — Capacitor** : `webDir: "out"` (le résultat de l'export, qui
  **contient** les artworks cette fois), `appId` définitif, schéma/hostname
  par défaut figés (règle 2), variante `debug` séparée (règle 5), bouton
  retour Android (`@capacitor/app`), icône maison (pas un asset Nintendo).
  `make apk` (debug) et `make apk-release`. Committer `android/` sans
  `build/`, `.gradle/`, `local.properties`.
- [ ] **S — Artworks en WebP** (script de conversion, noms inchangés à
  l'extension près) : 114 Mo de PNG, c'est le poids de chaque mise à jour
  téléchargée par Obtainium.
- [ ] **S — Notification de fin de session** (`@capacitor/local-notifications`) :
  le minuteur est déjà calculé à partir des horodatages, donc juste ; la
  notif prévient quand l'écran est éteint.
- [ ] **M — Workflow `.github/workflows/android.yml`** : identique à
  [`android-apk.md`](android-apk.md) (tag `v*`, keystore depuis les secrets,
  `versionCode = MAJ*10000 + MIN*100 + PATCH`, APK sur la Release).

### `test`

- [ ] **S — Vitest + `fake-indexeddb` dans `frontend/`.**
- [ ] **S — Logique copiée** : reprendre les specs `capture`, `streak`,
  `titles` du backend sur `src/lib/game/` (même comportement des deux côtés).
- [ ] **M — `api-local`** : cycle de vie d'une session (pause, reprise,
  abandon, complete), captures et niveaux, favoris, thèmes, avec RNG et
  horloge mockés.
- [ ] **M — Données qui survivent** (le filet de la contrainte n°1) : une
  base remplie en v1 → ouverture avec le schéma courant → rien de perdu ;
  export → import → données identiques ; import d'un fichier invalide →
  rien n'est modifié. Garder un fixture par version de schéma publiée.

### `hardening`

- [ ] **S — Relecture APK** : pas de `cleartext`, pas de `allowNavigation`
  (plus aucun serveur), keystore et mots de passe seulement dans les secrets
  GitHub, `.jks` dans `.gitignore`.

### `backend`

Rien : gelé jusqu'au NAS.

### humain

1. **Keystore** (une fois) et les 4 secrets GitHub : voir
   [`android-apk.md`](android-apk.md) › humain, étape 2. **La sauvegarder
   hors du dépôt** : perdue = plus de mise à jour possible.
2. **Visibilité du dépôt / token Obtainium** : idem, étape 3.
3. **Publier** : `git tag v0.1.0 && git push origin v0.1.0`.
4. **Téléphone** : Obtainium → ajouter le dépôt → installer. Plus d'URL de
   serveur à saisir.
5. Avant chaque grosse mise à jour (au début surtout) : vérifier qu'un
   fichier récent est dans `Documents/PokemonFocus/`.

## Ordre conseillé

1. `frontend` couche locale + sans compte + export statique : testable tout
   de suite dans le navigateur (`make up`, le backend n'est plus appelé).
   En parallèle, `test` installe Vitest et couvre la logique.
2. `frontend` sauvegarde / restauration, `test` tests de migration et
   d'export. **Rien sur le téléphone en usage réel avant cette étape.**
3. `frontend` responsive + Capacitor + `make apk` : install debug sur le
   téléphone (câble USB ou fichier).
4. Humain : keystore + secrets ; `frontend` workflow `android.yml` ;
   premier tag `v0.1.0` ; Obtainium.
5. Ensuite, chaque modif : commit → livraison dans `main` → tag → Obtainium
   propose la mise à jour, les données restent.
