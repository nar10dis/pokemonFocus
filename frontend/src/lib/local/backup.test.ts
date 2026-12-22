/**
 * « Les données qui survivent » (docs/local-apk.md, contrainte n°1) : une mise à
 * jour de l'app ou un import ne doit jamais perdre ni abîmer les données du joueur.
 *
 * Fixtures : `fixtures/backup-v<N>.json` = une vraie sauvegarde produite par l'app
 * au schéma N. On en garde une par version de schéma publiée et on ne les modifie
 * JAMAIS : le jour où le schéma passe en v2, on ajoute `backup-v2.json` et un test
 * « v1 → v2 », et les tests v1 doivent continuer de passer.
 */
import Dexie from "dexie"
import { describe, expect, it } from "vitest"

import fixtureV1 from "./fixtures/backup-v1.json"
import {
  BACKUP_FORMAT,
  BackupError,
  createBackup,
  makeBackup,
  openDb,
  parseBackup,
  readAllData,
  restoreBackup,
  serializeBackup,
  summarizeBackup,
  type BackupData,
  type BackupFile,
} from "./backup"
import { PokemonFocusDb, SCHEMA_VERSION } from "./db"
import { completedSession, freshDbName, memoryBackupStorage, MIN, setup } from "./test-helpers"

/**
 * Schéma v1 tel que publié, recopié ici exprès : si quelqu'un modifie la v1 dans
 * db.ts au lieu d'ajouter une v2, les tests de migration le détectent.
 */
const STORES_V1 = {
  trainer: "id",
  themes: "++id",
  sessions: "++id, status, endedAt",
  captures: "++id, sessionId",
  owned: "pokemonId",
  meta: "key",
}

const V1 = fixtureV1 as unknown as BackupFile

/** crée une base telle qu'une ancienne version de l'app l'aurait laissée */
async function seedRawDb(name: string, version: number, stores: Record<string, string>, data: BackupData) {
  const raw = new Dexie(name)
  raw.version(version).stores(stores)
  await raw.open()
  await raw.transaction("rw", raw.tables, async () => {
    if (data.trainer) await raw.table("trainer").add(data.trainer)
    await raw.table("themes").bulkAdd(data.themes)
    await raw.table("sessions").bulkAdd(data.sessions)
    await raw.table("captures").bulkAdd(data.captures)
    await raw.table("owned").bulkAdd(data.owned)
  })
  raw.close()
}

/** une base remplie par l'api : 2 thèmes, 3 sessions (dont 1 abandonnée), favoris */
async function filledApi() {
  const ctx = setup({ random: () => 0.5 })
  const { api, authApi, clock } = ctx
  await authApi.register("Sacha")
  await api.updateProfile({ titleAdjective: "calme", workDays: [1, 2, 3, 4, 5, 6] })
  const study = await api.createTheme({ name: "Études", color: "#ff0000", emoji: "📚" })
  await api.createTheme({ name: "Sport", color: "#0000ff", emoji: "🏃", weeklyGoalMinutes: 120 })
  await completedSession({ api, clock }, 60, { themeId: study.id })
  clock.advance(24 * 60 * MIN)
  await completedSession({ api, clock }, 30)
  const s = await api.startSession({ region: "Kanto", plannedMinutes: 30 })
  await api.abandonSession(s.id)
  const owned = await api.collection()
  await api.setFavorites(owned.slice(0, 2).map((o) => o.pokemonId))
  return ctx
}

describe("fixture v1", () => {
  it("est une sauvegarde valide du format et du schéma v1", () => {
    expect(V1.format).toBe(BACKUP_FORMAT)
    expect(V1.schemaVersion).toBe(1)
    expect(parseBackup(JSON.stringify(V1))).toEqual(V1)
  })

  it("le schéma v1 de db.ts n'a pas été réécrit", async () => {
    const db = new PokemonFocusDb(freshDbName())
    await db.open()
    // Dexie garde l'historique des versions déclarées : la v1 doit rester identique
    const v1 = (db as unknown as { _versions: { _cfg: { version: number; storesSource: Record<string, string> } }[] })
      ._versions.find((v) => v._cfg.version === 1)
    expect(v1?._cfg.storesSource).toEqual(STORES_V1)
    db.close()
  })
})

describe("mise à jour de l'app : une base v1 rouverte avec le schéma courant", () => {
  it("garde toutes les données", async () => {
    memoryBackupStorage()
    const name = freshDbName()
    await seedRawDb(name, 1, STORES_V1, V1.data)

    const db = new PokemonFocusDb(name)
    await openDb(db, name)
    // v1 → v1 : identique. Le jour d'une v2, comparer au résultat attendu de la migration.
    expect(await readAllData(db)).toEqual(V1.data)
    db.close()
  })

  it("l'app fonctionne sur les données reprises", async () => {
    memoryBackupStorage()
    const name = freshDbName()
    await seedRawDb(name, 1, STORES_V1, V1.data)
    const { createLocalApi } = await import("./api-local")
    const { api, authApi } = createLocalApi({ db: new PokemonFocusDb(name) })

    expect((await authApi.me()).username).toBe(V1.data.trainer!.username)
    const p = await api.profile()
    expect(p.stats.species).toBe(V1.data.owned.length)
    expect(p.stats.captures).toBe(V1.data.captures.length)
    expect(await api.collection()).toHaveLength(V1.data.owned.length)
    expect((await api.themes()).map((t) => t.id)).toEqual(V1.data.themes.map((t) => t.id))
    // les nouveaux ids continuent après les anciens (pas d'écrasement)
    const t = await api.createTheme({ name: "Nouveau", color: "#00ff00", emoji: "✨" })
    expect(t.id).toBeGreaterThan(Math.max(...V1.data.themes.map((x) => x.id)))
  })

  it("pas de sauvegarde « avant migration » quand le schéma n'a pas changé", async () => {
    const files = memoryBackupStorage()
    const name = freshDbName()
    await seedRawDb(name, SCHEMA_VERSION, STORES_V1, V1.data)
    const db = new PokemonFocusDb(name)
    await openDb(db, name)
    expect(files.filter((f) => f.fileName.includes("avant-migration"))).toEqual([])
    db.close()
  })

  it("une base plus récente que l'app (retour à une vieille version) : rien n'est perdu", async () => {
    // Dexie 4 ouvre une base de version supérieure sans la toucher : l'ancienne app
    // tourne, et la base garde sa version et ses données pour la prochaine mise à jour
    memoryBackupStorage()
    const name = freshDbName()
    await seedRawDb(name, SCHEMA_VERSION + 1, STORES_V1, V1.data)

    const db = new PokemonFocusDb(name)
    await openDb(db, name)
    expect(await readAllData(db)).toEqual(V1.data)
    db.close()

    const raw = new Dexie(name)
    await raw.open()
    expect(raw.verno).toBe(SCHEMA_VERSION + 1)
    expect(await readAllData(raw)).toEqual(V1.data)
    raw.close()
  })
})

describe("export → import", () => {
  it("restaure des données identiques dans une base vide", async () => {
    const { db } = await filledApi()
    const original = await readAllData(db)
    const file = serializeBackup(await createBackup(db))

    const target = new PokemonFocusDb(freshDbName())
    await target.open()
    await restoreBackup(target, parseBackup(file))
    expect(await readAllData(target)).toEqual(original)
  })

  it("remplace entièrement les données existantes, après une sauvegarde de secours", async () => {
    const source = await filledApi()
    const file = serializeBackup(await createBackup(source.db))

    const other = setup({ random: () => 0 })
    await other.authApi.register("Ondine")
    await completedSession(other)
    const before = await readAllData(other.db)
    other.backups.length = 0

    await restoreBackup(other.db, parseBackup(file))
    expect(await readAllData(other.db)).toEqual(await readAllData(source.db))
    // filet : les données remplacées sont sauvegardées juste avant
    const safety = other.backups.find((f) => f.fileName.includes("avant-import"))
    expect(safety).toBeDefined()
    expect(parseBackup(safety!.json).data).toEqual(before)
  })

  it("l'export est stable : exporter, importer puis réexporter donne le même contenu", async () => {
    const { db } = await filledApi()
    const first = await createBackup(db)
    const target = new PokemonFocusDb(freshDbName())
    await target.open()
    await restoreBackup(target, parseBackup(serializeBackup(first)))
    const second = await createBackup(target)
    expect({ ...second, exportedAt: first.exportedAt }).toEqual(first)
  })

  it("la fixture v1 s'importe dans l'app courante", async () => {
    memoryBackupStorage()
    const db = new PokemonFocusDb(freshDbName())
    await db.open()
    await restoreBackup(db, parseBackup(JSON.stringify(V1)))
    expect(await readAllData(db)).toEqual(V1.data)
  })

  it("résumé affiché avant import", () => {
    const summary = summarizeBackup(V1)
    expect(summary.username).toBe(V1.data.trainer!.username)
    expect(summary.sessions).toBe(V1.data.sessions.filter((s) => s.status === "COMPLETED").length)
    expect(summary.captures).toBe(V1.data.captures.length)
    expect(summary.species).toBe(V1.data.owned.length)
  })
})

describe("import invalide : rien n'est modifié", () => {
  const clone = (): BackupFile => structuredClone(V1)
  const text = (b: unknown) => JSON.stringify(b)

  const invalid: [string, () => string][] = [
    ["JSON illisible", () => "{ pas du json"],
    ["pas une sauvegarde", () => text({ hello: "world" })],
    ["tableau au lieu d'objet", () => text([V1])],
    ["format inconnu", () => text({ ...clone(), format: 99 })],
    ["schéma plus récent que l'app", () => text({ ...clone(), schemaVersion: SCHEMA_VERSION + 1 })],
    ["schemaVersion absent", () => text({ ...clone(), schemaVersion: undefined })],
    [
      "table manquante",
      () => {
        const b = clone() as unknown as { data: Record<string, unknown> }
        delete b.data.captures
        return text(b)
      },
    ],
    [
      "champ du mauvais type",
      () => {
        const b = clone()
        ;(b.data.sessions[0] as unknown as Record<string, unknown>).plannedMinutes = "60"
        return text(b)
      },
    ],
    [
      "date invalide",
      () => {
        const b = clone()
        b.data.captures[0].capturedAt = "hier"
        return text(b)
      },
    ],
    [
      "statut de session inconnu",
      () => {
        const b = clone()
        ;(b.data.sessions[0] as unknown as Record<string, unknown>).status = "DONE"
        return text(b)
      },
    ],
    [
      "id en double",
      () => {
        const b = clone()
        b.data.captures.push({ ...b.data.captures[0] })
        return text(b)
      },
    ],
    [
      "capture liée à une session absente",
      () => {
        const b = clone()
        b.data.captures[0].sessionId = 9999
        return text(b)
      },
    ],
    [
      "session liée à un thème absent",
      () => {
        const b = clone()
        b.data.sessions[0].themeId = 9999
        return text(b)
      },
    ],
    [
      "dresseur avec un mauvais id",
      () => {
        const b = clone()
        ;(b.data.trainer as unknown as Record<string, unknown>).id = 2
        return text(b)
      },
    ],
  ]

  it.each(invalid)("%s : parseBackup refuse avec un message affichable", (_, make) => {
    expect(() => parseBackup(make())).toThrow(BackupError)
  })

  it("après un refus, la base est inchangée", async () => {
    const { db } = await filledApi()
    const before = await readAllData(db)
    for (const [, make] of invalid) {
      try {
        await restoreBackup(db, parseBackup(make()))
      } catch (err) {
        expect(err).toBeInstanceOf(BackupError)
      }
    }
    expect(await readAllData(db)).toEqual(before)
  })

  it("si l'écriture échoue en cours de route, tout est annulé (transaction)", async () => {
    const { db } = await filledApi()
    const before = await readAllData(db)
    // contourne parseBackup : deux thèmes au même id font échouer bulkAdd au milieu
    const broken = makeBackup({ ...before, themes: [before.themes[0], before.themes[0]] })
    await expect(restoreBackup(db, broken)).rejects.toThrow()
    expect(await readAllData(db)).toEqual(before)
  })

  it("un champ inconnu est ignoré, pas importé", () => {
    const b = clone()
    ;(b.data.owned[0] as unknown as Record<string, unknown>).hack = "<script>"
    const parsed = parseBackup(text(b))
    expect(parsed.data.owned[0]).not.toHaveProperty("hack")
    expect(parsed.data).toEqual(V1.data)
  })
})
