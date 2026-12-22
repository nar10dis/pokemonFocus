import { describe, expect, it } from "vitest"

import { oddsLabel, rarityTier } from "@/lib/rarity"

describe("config Vitest", () => {
  it("résout l'alias @/ comme Next", () => {
    expect(rarityTier({ rarity: 90, legendary: false, mythical: false }).stars).toBe(4)
    expect(oddsLabel(0.5)).toBe("1 chance sur 2")
  })

  it("fournit une IndexedDB en mémoire (fake-indexeddb)", async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("smoke", 1)
      req.onupgradeneeded = () => req.result.createObjectStore("kv")
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    expect([...db.objectStoreNames]).toEqual(["kv"])
    db.close()
  })
})
