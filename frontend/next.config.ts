import { readFileSync } from "node:fs";
import type { NextConfig } from "next";

/** `local` (défaut) : app 100 % statique, données dans l'appareil (docs/local-apk.md) */
const isLocal = process.env.NEXT_PUBLIC_DATA_MODE !== "server";
const version =
  process.env.APP_VERSION ?? (JSON.parse(readFileSync("./package.json", "utf8")) as { version: string }).version;

const nextConfig: NextConfig = {
  // export statique (dossier `out/`), embarqué tel quel dans l'APK : aucun serveur Node
  ...(isLocal && { output: "export" as const }),
  // pas de serveur pour optimiser les images à la volée : on sert les PNG tels quels
  images: { unoptimized: isLocal },
  // inscrit dans chaque fichier de sauvegarde
  env: { NEXT_PUBLIC_APP_VERSION: version },
};

export default nextConfig;
