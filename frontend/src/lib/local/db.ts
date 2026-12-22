/**
 * Base locale (IndexedDB via Dexie) : les données du joueur en mode `local`.
 *
 * ⚠️ Règle d'or (docs/local-apk.md, règle 3) : une version publiée n'est JAMAIS
 * modifiée. Pour changer le schéma, on AJOUTE une version :
 *
 *   this.version(2).stores({ ... }).upgrade((tx) => { ... })
 *
 * puis on passe SCHEMA_VERSION à 2. Une sauvegarde automatique est faite avant
 * chaque montée de version (voir `openDb`). On ne supprime jamais une table sans
 * migrer son contenu.
 *
 * Doublons (décision 2026-12-22, docs/local-apk.md) : on stocke des NOMBRES de
 * captures (`captureCount`, `countAfter`), pas de niveau. Le `level` / `levelAfter`
 * de l'API en est déduit (`levelFromCount`), comme le calcule le serveur.
 *
 * Les dates sont stockées en chaînes ISO (`toISOString()`) : même forme que l'API,
 * triables telles quelles, et sérialisables en JSON sans conversion.
 */
import Dexie, { type EntityTable } from "dexie"
import type { AvatarCosmetic, SessionStatus } from "@/lib/api-types"

export const DB_NAME = "pokemonfocus"
/** base du mode test (src/lib/test-mode.ts) : même schéma, données jetables */
export const TEST_DB_NAME = "pokemonfocus-test"
/** version courante du schéma (= dernière `this.version(n)` déclarée) */
export const SCHEMA_VERSION = 1

/** le dresseur local : une seule ligne, id 1 */
export type TrainerRow = {
  id: 1
  username: string
  createdAt: string
  titleNoun: string | null
  titleAdjective: string | null
  favoriteRegion: string | null
  weeklyGoalMinutes: number
  workDays: number[]
  avatarPokemonId: number | null
  avatarColor: string | null
  avatarCosmetics: AvatarCosmetic[]
}

export type ThemeRow = {
  id: number
  name: string
  color: string
  emoji: string
  weeklyGoalMinutes: number | null
  createdAt: string
}

export type SessionRow = {
  id: number
  themeId: number | null
  region: string
  plannedMinutes: number
  status: SessionStatus
  startedAt: string
  pausedAt: string | null
  pausedMs: number
  endedAt: string | null
  streakDays: number | null
}

export type CaptureRow = {
  id: number
  sessionId: number
  pokemonId: number
  isNew: boolean
  /** nombre de captures de ce Pokémon après celle-ci (1 = nouveau) */
  countAfter: number
  capturedAt: string
  dropChance: number | null
  baseDropChance: number | null
}

export type OwnedRow = {
  pokemonId: number
  captureCount: number
  favoriteSlot: number | null
  firstCapturedAt: string
  lastCapturedAt: string
}

export type MetaRow = { key: string; value: unknown }

export class PokemonFocusDb extends Dexie {
  trainer!: EntityTable<TrainerRow, "id">
  themes!: EntityTable<ThemeRow, "id">
  sessions!: EntityTable<SessionRow, "id">
  captures!: EntityTable<CaptureRow, "id">
  owned!: EntityTable<OwnedRow, "pokemonId">
  meta!: EntityTable<MetaRow, "key">

  constructor(name = DB_NAME) {
    super(name)
    // v1 — publiée : ne plus jamais modifier cette ligne
    this.version(1).stores({
      trainer: "id",
      themes: "++id",
      sessions: "++id, status, endedAt",
      captures: "++id, sessionId",
      owned: "pokemonId",
      meta: "key",
    })
  }
}

/** les tables de données du joueur, dans l'ordre des sauvegardes */
export const DATA_TABLES = ["trainer", "themes", "sessions", "captures", "owned"] as const
