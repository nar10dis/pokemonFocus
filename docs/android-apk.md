# APK Android via GitHub Releases + Obtainium

> **En pause (2026-12-22)** : on part sur l'APK 100 % local
> ([`local-apk.md`](local-apk.md)). Ce plan serveur sera repris avec le NAS ;
> les parties « responsive », « workflow `android.yml` » et « humain » restent
> valables et sont référencées depuis `local-apk.md`.

Plan découpé par branche. But : installer et **mettre à jour** l'app sur
Android depuis GitHub, avec [Obtainium](https://github.com/ImranR98/Obtainium),
sans Play Store, et pouvoir faire tourner le serveur n'importe où (PC +
Tailscale aujourd'hui, VPS demain) sans recompiler l'APK.

## Principe

```
tag git v1.2.0 ──► GitHub Actions ──► APK signé (release) ──► GitHub Release
                                                                   │
téléphone : Obtainium surveille les Releases du dépôt ◄────────────┘
            → notifie et installe chaque nouvelle version
```

- L'APK est une **coquille Capacitor** : une WebView qui affiche le site.
  Le site reste l'unique code de l'interface. L'APK ne contient ni sprites ni
  artworks.
- **L'adresse du serveur n'est pas compilée dans l'APK.** Au premier
  lancement, un écran « Serveur » demande l'URL (ex.
  `https://mon-pc.tailnet-xxxx.ts.net`), la mémorise, puis ouvre le site. Le
  même APK publié sur GitHub marche donc avec n'importe quel serveur. C'est
  l'option la plus portable, et elle évite de publier une IP dans un dépôt.
- **Signature stable** : Obtainium (comme Android) refuse une mise à jour
  signée avec une autre clé que la version installée. On signe donc avec une
  clé de release unique, gardée dans les secrets GitHub, jamais avec la clé
  de debug (qui change selon la machine).
- **`versionCode` croissant** : Android refuse d'installer une version dont
  le `versionCode` n'est pas plus grand. La CI le calcule depuis le tag.

## Serveur : HTTPS via `tailscale serve` (recommandé)

Plutôt que du HTTP en clair sur `100.x.y.z:3000` (cf. ancien plan), on lance
la **stack de prod** sur le PC et on l'expose sur le tailnet avec
`tailscale serve`, qui fournit un vrai certificat HTTPS sur
`https://<machine>.<tailnet>.ts.net` :

- le cookie JWT `secure` + `sameSite: 'lax'` marche tel quel (même origine,
  HTTPS) : pas de `cleartext` dans l'APK, pas de cas particulier ;
- c'est exactement la même stack qu'un futur VPS : seul `PUBLIC_URL` change.

```
téléphone ──(tunnel Tailscale, HTTPS)──► tailscale serve :443
                                           └─► Caddy :80  ├─ /      → frontend
                                                          └─ /api/* → backend
```

---

## Tâches

### `backend` — portabilité du serveur

- [ ] **S — Une seule variable `PUBLIC_URL`.** Dans
  `docker-compose.prod.yml`, remplacer `DOMAIN` par `PUBLIC_URL` (URL
  complète, ex. `https://pc.tailnet.ts.net` ou `https://focus.example.com`)
  pour `FRONTEND_URL` (CORS). Pour Caddy, ajouter une variable `SITE_ADDRESS`
  (défaut : l'hôte de `PUBLIC_URL`, ce qui active le HTTPS automatique ;
  `:80` en mode Tailscale, où `tailscale serve` fait le HTTPS). Documenter
  les deux modes dans le README section 5.
- [ ] **S — Front indépendant du domaine.** Construire le frontend de prod
  avec `NEXT_PUBLIC_API_URL=/api` (chemin relatif, même origine via Caddy) au
  lieu de `https://${DOMAIN}/api`. L'image ne dépend alors plus du domaine et
  peut être construite une fois pour toutes. (Le frontend appelle l'API depuis
  le navigateur, donc un chemin relatif suffit : à vérifier avec l'agent
  frontend si un appel se fait côté serveur.)
- [ ] **S — `GET /health`** non authentifiée (`{ ok: true }` + ping de la
  base), branchée en `healthcheck` du backend dans `docker-compose.prod.yml`.
  L'écran « Serveur » de l'APK s'en sert pour valider l'URL saisie.
  Ajouter la route au tableau API.
- [ ] **M — Images publiées sur GHCR.** Workflow
  `.github/workflows/images.yml` : au push d'un tag `v*`, build et push de
  `ghcr.io/<owner>/pokemonfocus-backend` (cibles `prod` et `release`) et
  `-frontend` (cible `prod`). `docker-compose.prod.yml` accepte
  `image: ${IMAGE_PREFIX}…:${TAG:-latest}` avec `build:` en repli. Un serveur
  n'a alors besoin que du compose, du `Caddyfile` et d'un `.env` :
  `docker compose pull && docker compose up -d`.
- [ ] **S — `make prod-tailscale`** : lance la stack de prod avec
  `SITE_ADDRESS=:80` sur un port local, puis affiche la commande
  `tailscale serve --bg <port>` à lancer (elle demande des droits : c'est à
  l'humain de la taper).

### `frontend` — responsive (prioritaire : l'APK, c'est un écran de téléphone)

Cible : 360×800 (petit Android) et jusqu'au desktop, sans scroll horizontal.

- [ ] **M — Audit page par page à 360 px** (home, go-work, working,
  result, pokemon, custom, profile, friends, connexion) : pas de largeur fixe
  qui déborde, grilles en `grid-cols-2`/`3` qui montent avec `sm:`/`md:`,
  textes `font-heading` qui ne cassent pas la mise en page.
- [ ] **S — Viewport et encoches.** Export `viewport` de Next 16 dans le
  layout racine (`viewportFit: "cover"`, `themeColor` = vert `--bg`), et une
  utility `safe-area` dans `globals.css` (padding
  `env(safe-area-inset-*)`). `min-h-dvh` au lieu de `h-screen`/`100vh`
  (sinon la barre d'adresse mobile coupe le bas de l'écran).
- [ ] **S — Tactile.** Cibles ≥ 44 px, rien qui n'existe qu'au survol
  (`hover:` doublé d'un `active:`), glisser-déposer des cosmétiques de
  l'avatar en Pointer Events (souris et doigt).
- [ ] **S — Écran allumé pendant une session** : Wake Lock API sur
  `working/` (relâché à la pause / fin). Le minuteur reste calculé par le
  serveur (tâche `test` ci-dessous).

### `frontend` — APK

- [ ] **M — Projet Capacitor** dans `frontend/` : `@capacitor/core`,
  `@capacitor/android`, `@capacitor/cli` (dev). `webDir: "cap-shell"`, un
  dossier qui ne contient que l'écran « Serveur » (HTML + CSS dans la DA, sans
  Next). **Pas `public/`**, sinon 116 Mo de sprites dans l'APK. Pas de
  `server.url` dans `capacitor.config.ts` : l'écran « Serveur » enregistre
  l'URL (localStorage), teste `GET <url>/api/health`, puis
  `location.replace(url)`. `server.allowNavigation` doit autoriser l'URL
  choisie : vérifier dans la doc Capacitor si un joker est accepté, sinon
  intercepter la navigation dans le `MainActivity`. Committer `android/`
  (sans `build/`, `.gradle/`, `local.properties`), car la CI en a besoin.
- [ ] **S — « Changer de serveur »** sur le profil, affiché seulement dans
  l'APK (`window.Capacitor?.isNativePlatform()`) : efface l'URL et revient à
  l'écran « Serveur ». Bouton retour Android = page précédente
  (`@capacitor/app`).
- [ ] **S — Icône et nom** : icône adaptative (Pokéball pixel art maison,
  pas un asset Nintendo), `appId` définitif (ex. `dev.nardis.pokemonfocus`).
  **L'`appId` ne doit plus jamais changer**, sinon Obtainium y voit une autre
  app.
- [ ] **M — Workflow `.github/workflows/android.yml`** (exception de
  périmètre : ce fichier est hors de `frontend/`, mais seul l'agent frontend
  connaît le build). Au push d'un tag `v*` : JDK 21 + Node 24,
  `npm ci`, `npx cap sync android`, décodage de la keystore depuis
  `ANDROID_KEYSTORE_BASE64`, `./gradlew assembleRelease` avec
  `versionName` = tag et `versionCode` = `MAJ*10000 + MIN*100 + PATCH`,
  APK nommé `pokemonfocus-<version>.apk`, publié sur la GitHub Release du tag
  (`softprops/action-gh-release`). Signature lue dans les secrets
  `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
- [ ] **S — `make apk`** (build local, même commande que la CI) pour tester
  sans publier.

### `test`

- [ ] **S — Minuteur calculé côté serveur** (déjà en roadmap, devient
  bloquant) : Android met en pause le JavaScript d'une app en arrière-plan,
  donc la durée et les captures doivent dépendre des horodatages serveur.
- [ ] **S — Lint du workflow** : la CI (tâche « CI GitHub Actions » de la
  roadmap) lance aussi `npx cap sync android && ./gradlew assembleDebug` sur
  les PR qui touchent `frontend/android/`, pour casser tôt.

### `hardening`

- [ ] **S — Relecture APK** : pas de `cleartext` activé, `allowNavigation`
  le plus étroit possible, keystore et mots de passe uniquement dans les
  secrets GitHub, rien de sensible dans les logs de la CI.

### humain (droits / comptes : non délégable)

1. **Tailscale** sur le PC et le téléphone (cf. README, Objectif 1 bis), puis
   dans la console Tailscale : activer **MagicDNS** et **HTTPS
   Certificates**. Ensuite `sudo tailscale serve --bg <port>` (après la
   tâche `make prod-tailscale`).
2. **Clé de signature**, une seule fois :
   ```sh
   keytool -genkeypair -v -keystore pokemonfocus.jks -alias pokemonfocus \
     -keyalg RSA -keysize 4096 -validity 10000
   base64 -w0 pokemonfocus.jks   # → secret ANDROID_KEYSTORE_BASE64
   ```
   Ajouter les 4 secrets dans GitHub › Settings › Secrets › Actions.
   **Sauvegarder le `.jks` et ses mots de passe hors du dépôt**
   (gestionnaire de mots de passe) : si la clé est perdue, il n'y a plus de
   mise à jour possible, il faut désinstaller et réinstaller l'app.
3. **Visibilité du dépôt** : Obtainium lit les Releases d'un dépôt **public**
   sans configuration. Si le dépôt reste privé, créer un token GitHub
   *fine-grained* en lecture seule (Contents) et le renseigner dans
   Obtainium. Attention : rendre le dépôt public publie aussi les ~116 Mo
   d'artworks Pokémon (cf. Objectif 2 › Droits Pokémon).
4. **Publier une version** : `git tag v0.1.0 && git push origin v0.1.0`
   (depuis `main`), puis attendre la fin de la CI.
5. **Téléphone** : installer Obtainium (depuis ses Releases GitHub ou
   F-Droid), « Ajouter une app » avec l'URL du dépôt
   `https://github.com/nar10dis/pokemonFocus`, installer, autoriser
   « sources inconnues » pour Obtainium. Au premier lancement, saisir l'URL
   `https://<machine>.<tailnet>.ts.net`.

## Ordre conseillé

1. `frontend` responsive (utile tout de suite, même dans Chrome mobile).
2. `backend` `PUBLIC_URL` + `/health` + `NEXT_PUBLIC_API_URL=/api`, puis
   l'humain fait l'étape 1 et teste le site dans Chrome sur le téléphone en 4G.
3. `frontend` Capacitor + écran « Serveur » + `make apk`, testé en local.
4. Humain : étapes 2 et 3, puis `frontend` workflow `android.yml`, et premier
   tag.
5. `backend` images GHCR (utile le jour où le serveur quitte le PC).
