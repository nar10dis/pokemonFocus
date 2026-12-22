import { isLocalMode } from "@/lib/data-mode"

/** Toutes les régions du jeu, y compris celles qu'on n'affiche pas encore. */
export const ALL_REGIONS = [
  "Kanto",
  "Johto",
  "Hoenn",
  "Sinnoh",
  "Unys",
  "Kalos",
  "Alola",
  "Galar",
] as const

/**
 * Régions embarquées dans l'app locale (APK) : seulement celles dont les raretés ont
 * été rééquilibrées à la main (docs/local-apk.md › Contenu de l'APK). Doit
 * correspondre au catalogue `src/lib/game/pokemon.json`.
 */
export const LOCAL_REGIONS: readonly string[] = ["Kanto"]

/** Mode serveur : les deux dernières générations sont prêtes mais masquées pour l'instant. */
const SERVER_HIDDEN_REGIONS: readonly string[] = ["Alola", "Galar"]

/** Régions proposées dans l'interface. */
export const REGIONS: readonly string[] = isLocalMode
  ? LOCAL_REGIONS
  : ALL_REGIONS.filter((r) => !SERVER_HIDDEN_REGIONS.includes(r))

export const isVisibleRegion = (region: string) => REGIONS.includes(region)
