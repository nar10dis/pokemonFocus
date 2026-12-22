/**
 * Génère `backup-v<SCHEMA_VERSION>.json`, la fixture d'une version de schéma.
 * À lancer UNE fois quand une nouvelle version de schéma est publiée :
 *
 *   docker compose exec -e WRITE_FIXTURE=1 frontend npx vitest run fixtures
 *
 * puis committer le fichier. Ne jamais régénérer une fixture déjà committée :
 * elle représente les données réelles d'un joueur à cette version.
 */
import { existsSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import { createBackup } from "../backup"
import { SCHEMA_VERSION } from "../db"
import { completedSession, MIN, setup } from "../test-helpers"

/** RNG déterministe (mulberry32) : des captures variées mais toujours les mêmes */
function seeded(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe.runIf(process.env.WRITE_FIXTURE)("fixture", () => {
  it(`écrit backup-v${SCHEMA_VERSION}.json`, async () => {
    const path = fileURLToPath(new URL(`./backup-v${SCHEMA_VERSION}.json`, import.meta.url))
    expect(existsSync(path), "fixture déjà présente : ne pas la réécrire").toBe(false)

    const { api, authApi, clock, db } = setup({ random: seeded(2025), start: new Date("2025-11-10T08:00:00Z") })
    await authApi.register("Sacha")
    await api.updateProfile({ titleNoun: "explorateur", titleAdjective: "calme", workDays: [1, 2, 3, 4, 5, 6] })
    const study = await api.createTheme({ name: "Études", color: "#ff0000", emoji: "📚" })
    await api.createTheme({ name: "Sport", color: "#0000ff", emoji: "🏃", weeklyGoalMinutes: 120 })
    // 4 jours d'affilée : série, doublons, sessions avec et sans thème
    for (let day = 0; day < 4; day++) {
      await completedSession({ api, clock }, day % 2 ? 30 : 120, day % 2 ? {} : { themeId: study.id })
      clock.advance(24 * 60 * MIN - (day % 2 ? 30 : 120) * MIN)
    }
    const abandoned = await api.startSession({ region: "Kanto", plannedMinutes: 45 })
    clock.advance(10 * MIN)
    await api.abandonSession(abandoned.id)
    const owned = await api.collection()
    await api.setFavorites(owned.slice(0, 3).map((o) => o.pokemonId))
    await api.updateProfile({ avatarPokemonId: owned[0].pokemonId, avatarColor: "#18d384" })

    const backup = await createBackup(db)
    writeFileSync(path, JSON.stringify({ ...backup, appVersion: "fixture", exportedAt: clock.now().toISOString() }, null, 1) + "\n")
  })
})
