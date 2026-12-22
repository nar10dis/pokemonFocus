/**
 * Filet de sécurité d'une future migration de schéma (docs/local-apk.md, règles 3 et 4) :
 * avant qu'une v2 ne transforme la base, `openDb` doit copier les données v1 dans une
 * sauvegarde, et refuser d'ouvrir si cette copie échoue.
 *
 * Il n'existe pas encore de v2 : on simule « l'app de demain » en faisant croire à
 * backup.ts que SCHEMA_VERSION vaut 2, avec une base qui déclare une v2.
 */
import Dexie from "dexie"
import { beforeEach, describe, expect, it, vi } from "vitest"

import fixtureV1 from "./fixtures/backup-v1.json"
import type { BackupFile } from "./backup"
import { freshDbName, memoryBackupStorage } from "./test-helpers"

vi.mock("./db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./db")>()),
  SCHEMA_VERSION: 2,
}))

const V1 = fixtureV1 as unknown as BackupFile
const STORES_V1 = {
  trainer: "id",
  themes: "++id",
  sessions: "++id, status, endedAt",
  captures: "++id, sessionId",
  owned: "pokemonId",
  meta: "key",
}

const { openDb, parseBackup, readAllData } = await import("./backup")
const { PokemonFocusDb } = await import("./db")

/** « l'app de demain » : la v1 inchangée + une v2 qui transforme les données */
class FutureDb extends PokemonFocusDb {
  constructor(name: string) {
    super(name)
    this.version(2)
      .stores({})
      .upgrade((tx) =>
        tx
          .table("trainer")
          .toCollection()
          .modify((t) => {
            t.username = `${t.username}-v2`
          }),
      )
  }
}

async function seedV1(name: string) {
  const raw = new Dexie(name)
  raw.version(1).stores(STORES_V1)
  await raw.open()
  await raw.transaction("rw", raw.tables, async () => {
    await raw.table("trainer").add(V1.data.trainer!)
    await raw.table("themes").bulkAdd(V1.data.themes)
    await raw.table("sessions").bulkAdd(V1.data.sessions)
    await raw.table("captures").bulkAdd(V1.data.captures)
    await raw.table("owned").bulkAdd(V1.data.owned)
  })
  raw.close()
}

describe("migration v1 → v2 (simulée)", () => {
  let name: string
  beforeEach(async () => {
    name = freshDbName()
    await seedV1(name)
  })

  it("sauvegarde les données v1 telles quelles avant de migrer", async () => {
    const files = memoryBackupStorage()
    const db = new FutureDb(name)
    await openDb(db, name)

    const before = files.find((f) => f.fileName.includes("avant-migration-v1-v2"))
    expect(before).toBeDefined()
    const backup = parseBackup(before!.json)
    expect(backup.schemaVersion).toBe(1)
    expect(backup.data).toEqual(V1.data)

    // la migration a bien tourné après la sauvegarde
    expect((await db.trainer.get(1))?.username).toBe(`${V1.data.trainer!.username}-v2`)
    expect((await readAllData(db)).captures).toEqual(V1.data.captures)
    db.close()
  })

  it("si la sauvegarde échoue, la base n'est pas migrée", async () => {
    const files = memoryBackupStorage()
    const { setBackupStorage } = await import("./backup-storage")
    setBackupStorage({
      saveAuto: async () => {
        throw new Error("disque plein")
      },
      listAuto: async () => [],
      readAuto: async () => "",
      exportFile: async () => {},
      pickFile: async () => null,
    })

    await expect(openDb(new FutureDb(name), name)).rejects.toThrow("disque plein")
    expect(files).toEqual([])

    const raw = new Dexie(name)
    await raw.open()
    expect(raw.verno).toBe(1)
    expect(await readAllData(raw)).toEqual(V1.data)
    raw.close()
  })
})
