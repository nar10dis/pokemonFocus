/**
 * Mode test : base séparée `pokemonfocus-test`. La base réelle `pokemonfocus` ne doit
 * jamais être lue ni écrite, et aucune sauvegarde ne doit partir vers Documents.
 */
import Dexie from "dexie"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/lib/api-types"
import { createLocalApi } from "./api-local"
import { readAllData } from "./backup"
import { DB_NAME, PokemonFocusDb, TEST_DB_NAME } from "./db"
import { MIN, manualClock, memoryBackupStorage } from "./test-helpers"

/** localStorage + window minimaux (environnement Node) */
function stubBrowser() {
  const store = new Map<string, string>()
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  vi.stubGlobal("window", { dispatchEvent: () => true, location: { replace: vi.fn() } })
}

/** remplit la base RÉELLE avec un dresseur et une session terminée ; renvoie son contenu */
async function fillRealDb() {
  const clock = manualClock()
  const db = new PokemonFocusDb(DB_NAME)
  const real = createLocalApi({ db, now: clock.now, random: () => 0 })
  await real.createTrainer("Sacha")
  const s = await real.api.startSession({ region: "Kanto", plannedMinutes: 30 })
  clock.advance(30 * MIN)
  await real.api.completeSession(s.id)
  const snapshot = await readAllData(db)
  const meta = await db.meta.toArray()
  db.close()
  return { snapshot, meta }
}

async function realDbContent() {
  const db = new PokemonFocusDb(DB_NAME)
  await db.open()
  const content = { snapshot: await readAllData(db), meta: await db.meta.toArray() }
  db.close()
  return content
}

beforeEach(async () => {
  // chaque test repart de bases vides (fake-indexeddb est partagée dans le fichier)
  await Dexie.delete(DB_NAME)
  await Dexie.delete(TEST_DB_NAME)
  stubBrowser()
  vi.resetModules() // nouvelle instance de getLocalApi à chaque test
})
afterEach(() => vi.unstubAllGlobals())

describe("mode test", () => {
  it("l'activer n'écrit rien dans la base réelle, et l'app ouvre la base de test", async () => {
    const before = await fillRealDb()
    const backups = memoryBackupStorage()
    const testMode = await import("@/lib/test-mode")
    testMode.unlockTestMode()
    testMode.setTestMode(true)
    expect(testMode.isTestMode()).toBe(true)

    const { getLocalApi } = await import("./api-local")
    const local = getLocalApi()
    expect(local.testMode).toBe(true)
    expect(local.db.name).toBe(TEST_DB_NAME)
    // premier passage : dresseur « Test » créé tout seul dans la base de test
    expect((await local.authApi.me()).username).toBe("Test")
    expect((await local.api.collection()).length).toBe(0)

    expect(await realDbContent()).toEqual(before)
    expect(backups).toEqual([])
    local.db.close()
  })

  it("une session de test (1 min) ne crée ni capture ni sauvegarde côté réel", async () => {
    const before = await fillRealDb()
    const backups = memoryBackupStorage()
    const clock = manualClock()
    const local = createLocalApi({ db: new PokemonFocusDb(TEST_DB_NAME), now: clock.now, random: () => 0, testMode: true })

    const s = await local.api.startSession({ region: "Kanto", plannedMinutes: 1 })
    clock.advance(1 * MIN)
    const done = await local.api.completeSession(s.id)
    expect(done.status).toBe("COMPLETED")
    expect(done.captures.length).toBeGreaterThan(0)
    await local.api.simulateSession({ region: "Kanto" })

    expect(backups).toEqual([]) // aucune sauvegarde auto en mode test
    expect(await realDbContent()).toEqual(before)
    local.db.close()
  })

  it("hors mode test, les durées courtes restent refusées", async () => {
    memoryBackupStorage()
    const local = createLocalApi({ db: new PokemonFocusDb(`hors-test-${Date.now()}`) })
    await local.createTrainer("Sacha")
    const err = await local.api.startSession({ region: "Kanto", plannedMinutes: 5 }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).status).toBe(400)
  })

  it("Réinitialiser n'efface que la base de test", async () => {
    const before = await fillRealDb()
    memoryBackupStorage()
    const testDb = new PokemonFocusDb(TEST_DB_NAME)
    const test = createLocalApi({ db: testDb, testMode: true })
    await test.authApi.me()
    testDb.close()
    expect(await Dexie.exists(TEST_DB_NAME)).toBe(true)

    const { resetTestData } = await import("./api-local")
    await resetTestData()

    expect(await Dexie.exists(TEST_DB_NAME)).toBe(false)
    expect(await Dexie.exists(DB_NAME)).toBe(true)
    expect(await realDbContent()).toEqual(before)
  })
})
