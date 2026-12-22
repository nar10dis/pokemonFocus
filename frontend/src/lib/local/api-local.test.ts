/**
 * api locale (mode `local`) : mêmes règles que les services NestJS, sur IndexedDB.
 * Horloge et RNG injectés : aucun test ne dépend de l'heure réelle ni du hasard.
 */
import { describe, expect, it } from "vitest"

import { ApiError } from "@/lib/api-types"
import { createLocalApi } from "./api-local"
import { HOUR, MIN, completedSession, setup } from "./test-helpers"

/** RNG toujours à 0 : chaque minute capture, et le tirage prend le 1er du pool (Bulbizarre) */
const ALWAYS = () => 0
/** RNG presque 1 : aucune capture « chanceuse », seul le minimum garanti, et le dernier du pool (Mew) */
const NEVER = () => 0.99999

async function expectApiError(promise: Promise<unknown>, status: number) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(ApiError)
  expect((err as ApiError).status).toBe(status)
}

describe("dresseur local", () => {
  it("sans dresseur, les routes répondent 401 (comme sans cookie)", async () => {
    const { api, authApi } = setup()
    await expectApiError(authApi.me(), 401)
    await expectApiError(api.profile(), 401)
    await expectApiError(api.startSession({ region: "Kanto", plannedMinutes: 30 }), 401)
  })

  it("register crée le dresseur unique de l'appareil", async () => {
    const { authApi, api } = setup()
    const user = await authApi.register("  Sacha_42  ")
    expect(user.username).toBe("Sacha_42")
    expect((await authApi.me()).username).toBe("Sacha_42")
    const p = await api.profile()
    expect(p.title).toBe("Dresseur Motivé")
    expect(p.stats).toEqual({ totalMinutes: 0, sessions: 0, captures: 0, species: 0, legendaries: 0, mythicals: 0 })
  })

  it("un seul dresseur par appareil : 409 au deuxième", async () => {
    const { authApi } = setup()
    await authApi.register("Sacha")
    await expectApiError(authApi.register("Ondine"), 409)
    expect((await authApi.me()).username).toBe("Sacha")
  })

  it("pseudo invalide : 400 et rien n'est créé", async () => {
    const { authApi } = setup()
    await expectApiError(authApi.register("ab"), 400)
    await expectApiError(authApi.register("a".repeat(21)), 400)
    await expectApiError(authApi.register("pas d'espace"), 400)
    await expectApiError(authApi.me(), 401)
  })
})

describe("cycle de vie d'une session", () => {
  it("démarre, se met en pause, reprend et se termine sur l'horloge injectée", async () => {
    const { api, authApi, clock } = setup({ random: NEVER })
    await authApi.register("Sacha")

    const started = await api.startSession({ region: "Kanto", plannedMinutes: 30 })
    expect(started.status).toBe("RUNNING")
    expect(started.elapsedMs).toBe(0)
    expect(started.captures).toEqual([])
    expect((await api.activeSession())?.id).toBe(started.id)

    clock.advance(10 * MIN)
    const paused = await api.pauseSession(started.id)
    expect(paused.status).toBe("PAUSED")
    expect(paused.elapsedMs).toBe(10 * MIN)

    // le temps passé en pause ne compte pas
    clock.advance(2 * HOUR)
    expect((await api.session(started.id)).elapsedMs).toBe(10 * MIN)
    await expectApiError(api.completeSession(started.id), 400) // en pause

    const resumed = await api.resumeSession(started.id)
    expect(resumed.status).toBe("RUNNING")
    expect(resumed.pausedMs).toBe(2 * HOUR)
    expect(resumed.elapsedMs).toBe(10 * MIN)

    clock.advance(19 * MIN)
    await expectApiError(api.completeSession(started.id), 400) // 29 min sur 30 : trop tôt

    clock.advance(1 * MIN)
    const done = await api.completeSession(started.id)
    expect(done.status).toBe("COMPLETED")
    expect(done.endedAt).toBe(clock.now().toISOString())
    expect(done.streakDays).toBe(0)
    expect(done.captures).toHaveLength(1) // 30 min sans chance → 1 garantie
    expect(await api.activeSession()).toBeNull()
  })

  it("tolère 5 s d'avance à la fin, pas plus", async () => {
    const { api, authApi, clock } = setup()
    await authApi.register("Sacha")
    const s = await api.startSession({ region: "Kanto", plannedMinutes: 30 })
    clock.advance(30 * MIN - 6_000)
    await expectApiError(api.completeSession(s.id), 400)
    clock.advance(1_000)
    expect((await api.completeSession(s.id)).status).toBe("COMPLETED")
  })

  it("pause et reprise répétées sont idempotentes", async () => {
    const { api, authApi, clock } = setup()
    await authApi.register("Sacha")
    const s = await api.startSession({ region: "Kanto", plannedMinutes: 30 })
    clock.advance(MIN)
    await api.pauseSession(s.id)
    clock.advance(MIN)
    const again = await api.pauseSession(s.id)
    expect(again.pausedAt).toBe(new Date(clock.now().getTime() - MIN).toISOString())
    await api.resumeSession(s.id)
    const twice = await api.resumeSession(s.id)
    expect(twice.pausedMs).toBe(MIN)
  })

  it("une seule session active à la fois : 409", async () => {
    const { api, authApi } = setup()
    await authApi.register("Sacha")
    await api.startSession({ region: "Kanto", plannedMinutes: 30 })
    await expectApiError(api.startSession({ region: "Kanto", plannedMinutes: 30 }), 409)
  })

  it("durée et région validées comme côté serveur", async () => {
    const { api, authApi } = setup()
    await authApi.register("Sacha")
    await expectApiError(api.startSession({ region: "Kanto", plannedMinutes: 29 }), 400)
    await expectApiError(api.startSession({ region: "Kanto", plannedMinutes: 241 }), 400)
    await expectApiError(api.startSession({ region: "Kanto", plannedMinutes: 30.5 }), 400)
    // l'APK ne contient que Kanto
    await expectApiError(api.startSession({ region: "Johto", plannedMinutes: 30 }), 400)
    await expectApiError(api.startSession({ region: "Kanto", plannedMinutes: 30, themeId: 999 }), 404)
    expect(await api.activeSession()).toBeNull()
  })

  it("abandon : ni capture, ni minutes, ni Pokédex", async () => {
    const { api, authApi, clock } = setup()
    await authApi.register("Sacha")
    const s = await api.startSession({ region: "Kanto", plannedMinutes: 30 })
    clock.advance(30 * MIN)
    const abandoned = await api.abandonSession(s.id)
    expect(abandoned.status).toBe("ABANDONED")
    expect(abandoned.captures).toEqual([])
    await expectApiError(api.completeSession(s.id), 404) // plus active
    expect((await api.profile()).stats).toMatchObject({ totalMinutes: 0, sessions: 0, captures: 0 })
    expect(await api.collection()).toEqual([])
  })

  it("une session terminée ne peut plus changer d'état", async () => {
    const { api, authApi, clock } = setup()
    await authApi.register("Sacha")
    const done = await completedSession({ api, clock })
    for (const action of [api.pauseSession, api.resumeSession, api.abandonSession, api.completeSession])
      await expectApiError(action(done.id), 404)
    await expectApiError(api.session(999), 404)
  })

  it("deux « terminer » simultanés (double tap) : une seule série de captures", async () => {
    const { api, authApi, clock } = setup({ random: NEVER })
    await authApi.register("Sacha")
    const s = await api.startSession({ region: "Kanto", plannedMinutes: 60 })
    clock.advance(60 * MIN)
    const results = await Promise.allSettled([api.completeSession(s.id), api.completeSession(s.id)])
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
    expect((await api.session(s.id)).captures).toHaveLength(3)
    expect((await api.profile()).stats.captures).toBe(3)
  })

  it("simulateSession : session d'1 h déjà terminée, avec captures", async () => {
    const { api, authApi } = setup({ random: NEVER })
    await authApi.register("Sacha")
    const s = await api.simulateSession({ region: "Kanto" })
    expect(s.status).toBe("COMPLETED")
    expect(s.plannedMinutes).toBe(60)
    expect(s.captures).toHaveLength(3)
  })
})

describe("captures et Pokédex", () => {
  it("le nombre de captures suit la chance par minute (RNG injecté)", async () => {
    const lucky = setup({ random: ALWAYS })
    await lucky.authApi.register("Sacha")
    expect((await completedSession(lucky, 30)).captures).toHaveLength(30)

    const unlucky = setup({ random: NEVER })
    await unlucky.authApi.register("Sacha")
    expect((await completedSession(unlucky, 60)).captures).toHaveLength(3)
  })

  it("chaque capture porte son Pokémon, sa chance de tirage et l'heure de fin", async () => {
    const { api, authApi, clock } = setup({ random: NEVER })
    await authApi.register("Sacha")
    const done = await completedSession({ api, clock }, 30)
    const [c] = done.captures
    expect(c.pokemonId).toBe(151) // dernier du pool Kanto
    expect(c.pokemon.name).toBe("Mew")
    expect(c.isNew).toBe(true)
    expect(c.capturedAt).toBe(done.endedAt)
    expect(c.dropChance).toBeGreaterThan(0)
    expect(c.dropChance).toBeLessThan(0.01)
    expect(c.baseDropChance).toBeCloseTo(c.dropChance!) // pas de série → pas de bonus
  })

  it("doublons : seule la 1re capture est nouvelle, le niveau et le compteur montent", async () => {
    const { api, authApi, clock, db } = setup({ random: ALWAYS })
    await authApi.register("Sacha")
    const first = await completedSession({ api, clock }, 30)
    expect(first.captures.map((c) => c.pokemonId)).toEqual(Array(30).fill(1))
    expect(first.captures.map((c) => c.isNew)).toEqual([true, ...Array(29).fill(false)])
    expect(first.captures.map((c) => c.levelAfter)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1))

    const second = await completedSession({ api, clock }, 30)
    expect(second.captures[0].isNew).toBe(false)
    expect(second.captures[0].levelAfter).toBe(31)

    const [owned] = await api.collection()
    expect(owned).toMatchObject({ pokemonId: 1, level: 60, captureCount: 60, favoriteSlot: null })
    // en base, on ne stocke que des nombres de captures (décision « ×N »), pas de niveau
    const rows = await db.captures.where("sessionId").equals(second.id).sortBy("id")
    expect(rows.map((c) => c.countAfter)).toEqual(Array.from({ length: 30 }, (_, i) => i + 31))
    expect(await db.owned.get(1)).not.toHaveProperty("level")
    expect(owned.firstCapturedAt).toBe(first.endedAt)
    expect(owned.lastCapturedAt).toBe(second.endedAt)
  })

  it("le niveau plafonne à 100, le compteur continue", async () => {
    const { api, authApi, clock } = setup({ random: ALWAYS })
    await authApi.register("Sacha")
    for (let i = 0; i < 3; i++) await completedSession({ api, clock }, 40) // 120 captures
    const [owned] = await api.collection()
    expect(owned.level).toBe(100)
    expect(owned.captureCount).toBe(120)
  })

  it("statistiques et titres suivent les sessions terminées", async () => {
    const { api, authApi, clock } = setup({ random: NEVER })
    await authApi.register("Sacha")
    await completedSession({ api, clock }, 60)
    const { stats } = await api.profile()
    expect(stats).toEqual({ totalMinutes: 60, sessions: 1, captures: 3, species: 1, legendaries: 0, mythicals: 1 })
    const titles = await api.titles()
    expect(titles.find((t) => t.id === "chercheur")?.unlocked).toBe(true) // ≥ 60 min
    expect(titles.find((t) => t.id === "mystique")?.unlocked).toBe(true) // 1 fabuleux
    expect(titles.find((t) => t.id === "gardien")?.unlocked).toBe(false)
  })

  it("série de jours : le tirage du lendemain la prend en compte", async () => {
    // lundi 10 nov. 2025, jours de travail lun→ven par défaut
    const { api, authApi, clock } = setup({ random: NEVER, start: new Date(2025, 10, 10, 9) })
    await authApi.register("Sacha")
    for (let day = 0; day < 4; day++) {
      clock.set(new Date(2025, 10, 10 + day, 9))
      const s = await completedSession({ api, clock })
      expect(s.streakDays).toBe(day) // la session du jour n'est pas encore comptée
    }
    expect((await api.profile()).streakDays).toBe(4)
    // 3 jours d'affilée → plafond de rareté 88 : Mew (100) sort plus souvent qu'à la base
    const last = (await api.sessions(new Date(2025, 10, 13), new Date(2025, 10, 14)))[0]
    const withStreak = await api.session(last.id)
    expect(withStreak.captures[0].dropChance!).toBeGreaterThan(withStreak.captures[0].baseDropChance!)
  })

  it("historique : sessions terminées de la période, avec le nombre de captures", async () => {
    const { api, authApi, clock } = setup({ random: NEVER, start: new Date(2025, 10, 10, 9) })
    await authApi.register("Sacha")
    await completedSession({ api, clock }, 60)
    const s = await api.startSession({ region: "Kanto", plannedMinutes: 30 })
    await api.abandonSession(s.id)
    const list = await api.sessions(new Date(2025, 10, 10), new Date(2025, 10, 11))
    expect(list).toHaveLength(1)
    expect(list[0]._count.captures).toBe(3)
    expect(await api.sessions(new Date(2025, 10, 11), new Date(2025, 10, 12))).toEqual([])
  })

  it("une session terminée écrit une sauvegarde automatique", async () => {
    const { api, authApi, clock, backups } = setup()
    await authApi.register("Sacha")
    await completedSession({ api, clock })
    expect(backups).toHaveLength(1)
    expect(backups[0].fileName).toMatch(/^pokemonfocus-.*-session\.json$/)
    expect(JSON.parse(backups[0].json).data.sessions).toHaveLength(1)
  })
})

describe("favoris", () => {
  /** dresseur avec Bulbizarre (1) et Mew (151) */
  async function withTwoOwned() {
    const ctx = setup({ random: NEVER })
    await ctx.authApi.register("Sacha")
    await completedSession(ctx) // Mew
    // 2e espèce : une autre api sur la même base, avec un RNG « toujours 0 »
    const other = createLocalApi({ db: ctx.db, now: ctx.clock.now, random: ALWAYS })
    await completedSession({ api: other.api, clock: ctx.clock }) // Bulbizarre
    return ctx
  }

  it("enregistre jusqu'à 6 favoris dans l'ordre, et remplace les anciens", async () => {
    const { api } = await withTwoOwned()
    const favs = await api.setFavorites([151, 1])
    expect(favs.map((f) => [f.pokemon.id, f.favoriteSlot])).toEqual([
      [151, 1],
      [1, 2],
    ])
    const replaced = await api.setFavorites([1])
    expect(replaced.map((f) => f.pokemon.id)).toEqual([1])
    expect((await api.collection()).find((o) => o.pokemonId === 151)?.favoriteSlot).toBeNull()
    expect((await api.profile()).favorites.map((f) => f.pokemon.id)).toEqual([1])
  })

  it("refuse un Pokémon non capturé, un doublon ou plus de 6, sans rien changer", async () => {
    const { api } = await withTwoOwned()
    await api.setFavorites([151])
    await expectApiError(api.setFavorites([1, 25]), 400)
    await expectApiError(api.setFavorites([1, 1]), 400)
    await expectApiError(api.setFavorites([1, 2, 3, 4, 5, 6, 7]), 400)
    expect((await api.profile()).favorites.map((f) => f.pokemon.id)).toEqual([151])
  })

  it("liste vide : plus aucun favori", async () => {
    const { api } = await withTwoOwned()
    await api.setFavorites([151, 1])
    expect(await api.setFavorites([])).toEqual([])
  })
})

describe("thèmes", () => {
  const study = { name: "Études", color: "#ff0000", emoji: "📚" }

  it("crée, liste, modifie et supprime", async () => {
    const { api, authApi, clock } = setup()
    await authApi.register("Sacha")
    const a = await api.createTheme(study)
    clock.advance(MIN)
    const b = await api.createTheme({ name: "Sport", color: "#00f", emoji: "🏃", weeklyGoalMinutes: 120 })
    expect(a).toMatchObject({ ...study, weeklyGoalMinutes: null })
    expect((await api.themes()).map((t) => t.name)).toEqual(["Études", "Sport"])

    const updated = await api.updateTheme(a.id, { name: "Révisions" })
    expect(updated).toMatchObject({ id: a.id, name: "Révisions", color: "#ff0000" })

    await api.deleteTheme(b.id)
    expect((await api.themes()).map((t) => t.id)).toEqual([a.id])
    await expectApiError(api.updateTheme(b.id, { name: "x" }), 404)
    await expectApiError(api.deleteTheme(b.id), 404)
  })

  it("nom unique : 409 à la création et au renommage", async () => {
    const { api, authApi } = setup()
    await authApi.register("Sacha")
    await api.createTheme(study)
    const other = await api.createTheme({ ...study, name: "Sport" })
    await expectApiError(api.createTheme(study), 409)
    await expectApiError(api.updateTheme(other.id, { name: "Études" }), 409)
    // garder son propre nom n'est pas un doublon
    expect((await api.updateTheme(other.id, { name: "Sport" })).name).toBe("Sport")
  })

  it("valide nom, couleur, emoji et objectif", async () => {
    const { api, authApi } = setup()
    await authApi.register("Sacha")
    await expectApiError(api.createTheme({ ...study, name: "" }), 400)
    await expectApiError(api.createTheme({ ...study, name: "x".repeat(31) }), 400)
    await expectApiError(api.createTheme({ ...study, color: "rouge" }), 400)
    await expectApiError(api.createTheme({ ...study, emoji: "" }), 400)
    await expectApiError(api.createTheme({ ...study, weeklyGoalMinutes: 10 }), 400)
    expect(await api.themes()).toEqual([])
  })

  it("supprimer un thème garde l'historique de ses sessions (thème → null)", async () => {
    const { api, authApi, clock } = setup()
    await authApi.register("Sacha")
    const t = await api.createTheme(study)
    const s = await completedSession({ api, clock }, 30, { themeId: t.id })
    expect(s.theme?.id).toBe(t.id)
    await api.deleteTheme(t.id)
    const after = await api.session(s.id)
    expect(after.themeId).toBeNull()
    expect(after.theme).toBeNull()
    expect(after.captures).toHaveLength(s.captures.length)
  })
})

describe("profil", () => {
  it("refuse un titre pas encore débloqué ou inconnu", async () => {
    const { api, authApi } = setup()
    await authApi.register("Sacha")
    await expectApiError(api.updateProfile({ titleNoun: "maitre" }), 400)
    await expectApiError(api.updateProfile({ titleNoun: "motive" }), 400) // adjectif à la place d'un nom
    expect((await api.updateProfile({ titleNoun: "explorateur", titleAdjective: "calme" })).title).toBe(
      "Explorateur Calme",
    )
  })

  it("jours de travail triés, objectif hebdo borné", async () => {
    const { api, authApi } = setup()
    await authApi.register("Sacha")
    expect((await api.updateProfile({ workDays: [5, 1, 3] })).workDays).toEqual([1, 3, 5])
    await expectApiError(api.updateProfile({ workDays: [] }), 400)
    await expectApiError(api.updateProfile({ workDays: [1, 1] }), 400)
    await expectApiError(api.updateProfile({ workDays: [8] }), 400)
    await expectApiError(api.updateProfile({ weeklyGoalMinutes: 29 }), 400)
    expect((await api.updateProfile({ weeklyGoalMinutes: 30 })).weeklyGoalMinutes).toBe(30)
  })

  it("avatar : seulement un Pokémon capturé", async () => {
    const { api, authApi, clock } = setup({ random: NEVER })
    await authApi.register("Sacha")
    await expectApiError(api.updateProfile({ avatarPokemonId: 151 }), 400)
    await completedSession({ api, clock })
    expect((await api.updateProfile({ avatarPokemonId: 151 })).avatarPokemon?.id).toBe(151)
  })
})
