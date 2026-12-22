import type { CapacitorConfig } from "@capacitor/cli"

/**
 * ⚠️ Identité de l'app : NE JAMAIS CHANGER ces valeurs (docs/local-apk.md, règles 1 et 2).
 * - `appId` : Android ne met à jour que la « même » app (même id + même clé de signature).
 *   Un autre id = une autre app, installée à côté, avec des données vides.
 * - `server.androidScheme` / `server.hostname` : laissés à leurs valeurs par défaut
 *   (`https` / `localhost`), donc l'origine web est https://localhost. IndexedDB est
 *   rangé PAR ORIGINE : changer l'une de ces deux valeurs = l'app repart d'une base
 *   vide (les anciennes données existent encore mais deviennent invisibles).
 * La variante debug a son propre id (`.debug`, voir android/app/build.gradle) : elle
 * s'installe à côté de la vraie app, avec ses propres données (règle 5).
 */
const config: CapacitorConfig = {
  appId: "dev.nardis.pokemonfocus",
  appName: "PokémonFocus",
  // sortie de `npm run build:static` (+ scripts/pack-assets.sh)
  webDir: "out",
  android: {
    // pas de contenu http en clair : tout est embarqué dans l'APK
    allowMixedContent: false,
  },
}

export default config
