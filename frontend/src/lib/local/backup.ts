/**
 * Sauvegarde / restauration des données du joueur (docs/local-apk.md, règle 4).
 *
 * Format versionné, lisible et stable (il servira aussi à importer ses données sur
 * le serveur du NAS) :
 *   { format: 1, appVersion, schemaVersion, exportedAt, data: { trainer, themes, sessions, captures, owned } }
 *
 * Un import est TOUJOURS validé en entier avant d'écrire quoi que ce soit, et les
 * données actuelles sont sauvegardées automatiquement juste avant d'être remplacées.
 */
import Dexie from "dexie"
import { getBackupStorage } from "./backup-storage"
import {
  DATA_TABLES,
  DB_NAME,
  PokemonFocusDb,
  SCHEMA_VERSION,
  type CaptureRow,
  type OwnedRow,
  type SessionRow,
  type ThemeRow,
  type TrainerRow,
} from "./db"

export const BACKUP_FORMAT = 1
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev"

export type BackupData = {
  trainer: TrainerRow | null
  themes: ThemeRow[]
  sessions: SessionRow[]
  captures: CaptureRow[]
  owned: OwnedRow[]
}

export type BackupFile = {
  format: typeof BACKUP_FORMAT
  appVersion: string
  /** version du schéma Dexie des données (`SCHEMA_VERSION` au moment de l'export) */
  schemaVersion: number
  exportedAt: string
  data: BackupData
}

export type BackupSummary = {
  username: string | null
  exportedAt: string
  appVersion: string
  sessions: number
  captures: number
  species: number
}

export class BackupError extends Error {}

// ---------- lecture / écriture de la base ----------

export async function readAllData(db: Dexie): Promise<BackupData> {
  const [trainer, themes, sessions, captures, owned] = await Promise.all(
    DATA_TABLES.map((t) => db.table(t).toArray()),
  )
  return {
    trainer: (trainer[0] as TrainerRow | undefined) ?? null,
    themes: themes as ThemeRow[],
    sessions: sessions as SessionRow[],
    captures: captures as CaptureRow[],
    owned: owned as OwnedRow[],
  }
}

export function makeBackup(data: BackupData, schemaVersion = SCHEMA_VERSION, now = new Date()): BackupFile {
  return { format: BACKUP_FORMAT, appVersion: APP_VERSION, schemaVersion, exportedAt: now.toISOString(), data }
}

export async function createBackup(db: PokemonFocusDb): Promise<BackupFile> {
  return makeBackup(await readAllData(db))
}

export const serializeBackup = (b: BackupFile) => JSON.stringify(b, null, 1)

/** `pokemonfocus-2026-12-22T18-30-05-session.json` (sans `:`, interdit dans les noms Android/Windows) */
export function backupFileName(reason: string, now = new Date()) {
  return `pokemonfocus-${now.toISOString().slice(0, 19).replace(/:/g, "-")}-${reason}.json`
}

export function summarizeBackup(b: BackupFile): BackupSummary {
  return {
    username: b.data.trainer?.username ?? null,
    exportedAt: b.exportedAt,
    appVersion: b.appVersion,
    sessions: b.data.sessions.filter((s) => s.status === "COMPLETED").length,
    captures: b.data.captures.length,
    species: b.data.owned.length,
  }
}

/** Remplace TOUTES les données par celles du fichier (déjà validé), en une transaction. */
export async function restoreBackup(db: PokemonFocusDb, b: BackupFile) {
  await saveAutoBackup(db, "avant-import")
  const { trainer, themes, sessions, captures, owned } = b.data
  await db.transaction("rw", [db.trainer, db.themes, db.sessions, db.captures, db.owned], async () => {
    await Promise.all([db.trainer, db.themes, db.sessions, db.captures, db.owned].map((t) => t.clear()))
    if (trainer) await db.trainer.add(trainer)
    await db.themes.bulkAdd(themes)
    await db.sessions.bulkAdd(sessions)
    await db.captures.bulkAdd(captures)
    await db.owned.bulkAdd(owned)
  })
}

/** Sauvegarde automatique (après une session, avant un import…). Ne lève jamais d'erreur. */
export async function saveAutoBackup(db: PokemonFocusDb, reason: string) {
  try {
    const backup = await createBackup(db)
    await getBackupStorage().saveAuto(backupFileName(reason), serializeBackup(backup))
  } catch (err) {
    console.error("Sauvegarde automatique impossible", err)
  }
}

// ---------- ouverture de la base, avec sauvegarde avant migration ----------

/**
 * Ouvre la base. Si une ancienne version existe et va être migrée, ses données
 * sont d'abord copiées dans une sauvegarde automatique (avec leur `schemaVersion`
 * d'origine). Si cette sauvegarde échoue, on n'ouvre PAS la base : mieux vaut une
 * app bloquée qu'une migration sans filet.
 * `autoBackup: false` (mode test) : pas de sauvegarde, les données sont jetables.
 */
export async function openDb(db: PokemonFocusDb, name = DB_NAME, { autoBackup = true } = {}) {
  if (autoBackup && (await Dexie.exists(name))) {
    const raw = new Dexie(name)
    await raw.open() // ouverture sans schéma : lit la version existante telle quelle
    try {
      if (raw.verno < SCHEMA_VERSION) {
        const backup = makeBackup(await readAllData(raw), raw.verno)
        await getBackupStorage().saveAuto(
          backupFileName(`avant-migration-v${raw.verno}-v${SCHEMA_VERSION}`),
          serializeBackup(backup),
        )
      }
    } finally {
      raw.close()
    }
  }
  await db.open()
  // demande au système de ne pas purger ce stockage quand l'espace manque
  await navigator.storage?.persist?.().catch(() => false)
}

// ---------- validation d'un fichier importé ----------

type Check = (v: unknown) => boolean
const isInt: Check = (v) => Number.isInteger(v)
const isPosInt: Check = (v) => Number.isInteger(v) && (v as number) > 0
const isStr: Check = (v) => typeof v === "string"
const isBool: Check = (v) => typeof v === "boolean"
const isDate: Check = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v))
const nullable = (c: Check): Check => (v) => v === null || c(v)
const isNum: Check = (v) => typeof v === "number" && Number.isFinite(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const isCosmetic: Check = (v) => isObj(v) && isStr(v.id) && isNum(v.x) && isNum(v.y) && isBool(v.back)

const SCHEMAS: Record<string, Record<string, Check>> = {
  trainer: {
    id: (v) => v === 1,
    username: isStr,
    createdAt: isDate,
    titleNoun: nullable(isStr),
    titleAdjective: nullable(isStr),
    favoriteRegion: nullable(isStr),
    weeklyGoalMinutes: isInt,
    workDays: (v) => Array.isArray(v) && v.every((d) => isInt(d) && d >= 1 && d <= 7),
    avatarPokemonId: nullable(isInt),
    avatarColor: nullable(isStr),
    avatarCosmetics: (v) => Array.isArray(v) && v.every(isCosmetic),
  },
  themes: {
    id: isPosInt,
    name: isStr,
    color: isStr,
    emoji: isStr,
    weeklyGoalMinutes: nullable(isInt),
    createdAt: isDate,
  },
  sessions: {
    id: isPosInt,
    themeId: nullable(isPosInt),
    region: isStr,
    plannedMinutes: isPosInt,
    status: (v) => ["RUNNING", "PAUSED", "COMPLETED", "ABANDONED"].includes(v as string),
    startedAt: isDate,
    pausedAt: nullable(isDate),
    pausedMs: isInt,
    endedAt: nullable(isDate),
    streakDays: nullable(isInt),
  },
  captures: {
    id: isPosInt,
    sessionId: isPosInt,
    pokemonId: isPosInt,
    isNew: isBool,
    countAfter: isPosInt,
    capturedAt: isDate,
    dropChance: nullable(isNum),
    baseDropChance: nullable(isNum),
  },
  owned: {
    pokemonId: isPosInt,
    captureCount: isPosInt,
    favoriteSlot: nullable(isPosInt),
    firstCapturedAt: isDate,
    lastCapturedAt: isDate,
  },
}

/** ne garde que les champs connus (un champ en trop est ignoré, un champ faux refuse le fichier) */
function checkRow(table: string, row: unknown, index: number): Record<string, unknown> {
  const fail = (field?: string) => {
    throw new BackupError(`Fichier invalide : ${table}[${index}]${field ? `.${field}` : ""}`)
  }
  if (!isObj(row)) fail()
  const clean: Record<string, unknown> = {}
  for (const [field, check] of Object.entries(SCHEMAS[table])) {
    const value = (row as Record<string, unknown>)[field]
    if (!check(value)) fail(field)
    clean[field] = value
  }
  return clean
}

function checkUnique(table: string, rows: Record<string, unknown>[], key: string) {
  const seen = new Set<unknown>()
  for (const r of rows) {
    if (seen.has(r[key])) throw new BackupError(`Fichier invalide : ${table} en double (${key} ${r[key]})`)
    seen.add(r[key])
  }
}

/** Lit et valide un fichier de sauvegarde. Lève `BackupError` (message affichable) si invalide. */
export function parseBackup(text: string): BackupFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new BackupError("Ce fichier n'est pas une sauvegarde PokémonFocus (JSON illisible)")
  }
  if (!isObj(raw) || raw.format === undefined || !isObj(raw.data))
    throw new BackupError("Ce fichier n'est pas une sauvegarde PokémonFocus")
  if (raw.format !== BACKUP_FORMAT || !isInt(raw.schemaVersion))
    throw new BackupError(`Format de sauvegarde inconnu (${String(raw.format)})`)
  if ((raw.schemaVersion as number) > SCHEMA_VERSION)
    throw new BackupError("Sauvegarde créée par une version plus récente de l'app : mets l'app à jour d'abord")
  // (le jour où SCHEMA_VERSION passe à 2 : convertir ici les fichiers schemaVersion 1)

  const data = raw.data
  const list = (table: string) => {
    const rows = data[table]
    if (!Array.isArray(rows)) throw new BackupError(`Fichier invalide : ${table} manquant`)
    return rows.map((r, i) => checkRow(table, r, i))
  }
  const trainer = data.trainer === null ? null : checkRow("trainer", data.trainer, 0)
  const themes = list("themes")
  const sessions = list("sessions")
  const captures = list("captures")
  const owned = list("owned")

  checkUnique("themes", themes, "id")
  checkUnique("sessions", sessions, "id")
  checkUnique("captures", captures, "id")
  checkUnique("owned", owned, "pokemonId")
  const themeIds = new Set(themes.map((t) => t.id))
  const sessionIds = new Set(sessions.map((s) => s.id))
  if (sessions.some((s) => s.themeId !== null && !themeIds.has(s.themeId)))
    throw new BackupError("Fichier invalide : session liée à un thème absent")
  if (captures.some((c) => !sessionIds.has(c.sessionId)))
    throw new BackupError("Fichier invalide : capture liée à une session absente")

  return {
    format: BACKUP_FORMAT,
    appVersion: isStr(raw.appVersion) ? (raw.appVersion as string) : "?",
    schemaVersion: raw.schemaVersion as number,
    exportedAt: isDate(raw.exportedAt) ? (raw.exportedAt as string) : new Date(0).toISOString(),
    data: {
      trainer: trainer as TrainerRow | null,
      themes: themes as ThemeRow[],
      sessions: sessions as SessionRow[],
      captures: captures as CaptureRow[],
      owned: owned as OwnedRow[],
    },
  }
}
