/**
 * Implémentation locale de `api` / `authApi` (mode `local`) : mêmes fonctions, mêmes
 * formes de réponse que l'API NestJS (README section 6), mais lues/écrites dans
 * IndexedDB. Réécriture des services backend (sessions, profile, stats, themes) sur
 * Dexie ; la logique pure est copiée du backend dans `src/lib/game/`.
 *
 * `createLocalApi({ db, now, random })` permet d'injecter une base, une horloge et
 * un RNG (tests) ; `localApi` / `localAuthApi` utilisent les vrais.
 */
import { ApiError } from "@/lib/api-types"
import type {
  AvatarCosmetic,
  Favorite,
  Friend,
  FriendRequest,
  OwnedPokemon,
  Profile,
  SessionCapture,
  SessionSummary,
  Theme,
  ThemeInput,
  TitleWord,
  User,
  UserStats,
  WorkSession,
} from "@/lib/api-types"
import type { Api, AuthApi } from "@/lib/api"
import { SESSION_MAX_MINUTES, SESSION_MIN_MINUTES } from "@/lib/game/capture.config"
import { rarityCapFor, rollCaptures } from "@/lib/game/capture"
import { CAPTURE_CONFIG } from "@/lib/game/capture.config"
import { byRegion, POKEDEX, pokemonById } from "@/lib/game/catalog"
import { addDays, computeStreak, dayKey, startOfWeek } from "@/lib/game/streak"
import { isUnlocked, TITLE_WORDS, titleLabel } from "@/lib/game/titles"
import { ALL_REGIONS, LOCAL_REGIONS } from "@/lib/regions"
import { TEST_SESSION_MINUTES, isTestMode } from "@/lib/test-mode"
import Dexie from "dexie"
import { openDb, saveAutoBackup } from "./backup"
import { DB_NAME, PokemonFocusDb, TEST_DB_NAME, type SessionRow, type ThemeRow, type TrainerRow } from "./db"

/** même marge que le backend entre la fin prévue et l'appel à `complete` */
const COMPLETE_TOLERANCE_MS = 5_000
const SIMULATED_MINUTES = 60
const MAX_AVATAR_COSMETICS = 10
const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i
const USERNAME = /^[a-zA-Z0-9_-]+$/

const ACTIVE: SessionRow["status"][] = ["RUNNING", "PAUSED"]

/**
 * Niveau exposé par l'API (contrat du serveur) : 1 à la première capture, +1 par
 * doublon, plafonné. On ne stocke que le nombre de captures, le niveau s'en déduit.
 */
export const levelFromCount = (count: number) => Math.min(count, CAPTURE_CONFIG.maxLevel)

const badRequest = (msg: string) => new ApiError(400, [msg])
const notFound = (msg = "Introuvable") => new ApiError(404, [msg])
const conflict = (msg: string) => new ApiError(409, [msg])

export type LocalApiOptions = {
  db?: PokemonFocusDb
  now?: () => Date
  random?: () => number
  /**
   * Mode test : sessions de 1, 2 ou 5 min, simulation autorisée, dresseur « Test »
   * créé tout seul, et AUCUNE sauvegarde automatique (rien dans Documents/PokemonFocus).
   * La base passée doit être celle du mode test (`getLocalApi` s'en charge).
   */
  testMode?: boolean
}

export function createLocalApi({
  db = new PokemonFocusDb(),
  now = () => new Date(),
  random = Math.random,
  testMode = false,
}: LocalApiOptions = {}) {
  let ready: Promise<void> | null = null
  /** ouvre la base une seule fois (avec sauvegarde avant migration), avant toute opération */
  const open = async () => {
    ready ??= openDb(db, db.name, { autoBackup: !testMode }).catch((err) => {
      ready = null
      throw err
    })
    await ready
    return db
  }
  const iso = () => now().toISOString()

  // ---------- dresseur ----------

  async function trainer(): Promise<TrainerRow> {
    const d = await open()
    const t = await d.trainer.get(1)
    if (t) return t
    if (testMode) {
      // mode test : pas d'écran « Nouveau dresseur », un dresseur jetable est créé
      // plusieurs requêtes peuvent arriver en même temps : la seconde trouve le dresseur déjà créé
      await createTrainer("Test").catch(() => {})
      return (await d.trainer.get(1))!
    }
    throw new ApiError(401, ["Aucun dresseur : crée-le d'abord"])
  }

  const toUser = (t: TrainerRow): User => ({
    id: t.id,
    email: "",
    username: t.username,
    createdAt: t.createdAt,
    updatedAt: t.createdAt,
    lastLoginAt: null,
  })

  async function createTrainer(username: string): Promise<User> {
    const name = username.trim()
    if (name.length < 3) throw badRequest("Le pseudo doit faire au moins 3 caractères")
    if (name.length > 20) throw badRequest("Le pseudo doit faire au plus 20 caractères")
    if (!USERNAME.test(name)) throw badRequest("Le pseudo ne peut contenir que lettres, chiffres, _ et -")
    const d = await open()
    if (await d.trainer.get(1)) throw conflict("Un dresseur existe déjà sur cet appareil")
    const row: TrainerRow = {
      id: 1,
      username: name,
      createdAt: iso(),
      titleNoun: null,
      titleAdjective: null,
      favoriteRegion: null,
      weeklyGoalMinutes: 600,
      workDays: [1, 2, 3, 4, 5],
      avatarPokemonId: null,
      avatarColor: null,
      avatarCosmetics: [],
    }
    await d.trainer.add(row)
    return toUser(row)
  }

  // ---------- statistiques (stats.service.ts) ----------

  async function stats(): Promise<UserStats> {
    const d = await open()
    const completed = await d.sessions.where("status").equals("COMPLETED").toArray()
    const completedIds = new Set(completed.map((s) => s.id))
    const captures = await d.captures.filter((c) => completedIds.has(c.sessionId)).count()
    const owned = (await d.owned.toArray()).map((o) => pokemonById(o.pokemonId))
    return {
      totalMinutes: completed.reduce((sum, s) => sum + s.plannedMinutes, 0),
      sessions: completed.length,
      captures,
      species: owned.length,
      legendaries: owned.filter((p) => p.legendary).length,
      mythicals: owned.filter((p) => p.mythical).length,
    }
  }

  async function streak(workDays: number[]): Promise<number> {
    const d = await open()
    const ended = (await d.sessions.where("status").equals("COMPLETED").toArray())
      .map((s) => s.endedAt)
      .filter((e): e is string => e !== null)
      .sort()
      .slice(-400) // comme le backend : largement assez pour une série réaliste
    return computeStreak(new Set(ended.map((e) => dayKey(new Date(e)))), workDays, now())
  }

  async function weeklyMinutes(): Promise<number> {
    const from = startOfWeek(now())
    const list = await completedBetween(from, addDays(from, 7))
    return list.reduce((sum, s) => sum + s.plannedMinutes, 0)
  }

  async function completedBetween(from: Date, to: Date) {
    const d = await open()
    return d.sessions
      .where("endedAt")
      .between(from.toISOString(), to.toISOString(), true, false)
      .filter((s) => s.status === "COMPLETED")
      .sortBy("endedAt")
  }

  // ---------- profil (profile.service.ts) ----------

  async function favorites(): Promise<Favorite[]> {
    const owned = await (await open()).owned.filter((o) => o.favoriteSlot !== null).toArray()
    return owned
      .sort((a, b) => (a.favoriteSlot ?? 0) - (b.favoriteSlot ?? 0))
      .map((o) => ({ favoriteSlot: o.favoriteSlot, level: levelFromCount(o.captureCount), captureCount: o.captureCount, pokemon: pokemonById(o.pokemonId) }))
  }

  async function profile(): Promise<Profile> {
    const t = await trainer()
    const [s, favs, streakDays, weekMinutes] = await Promise.all([
      stats(),
      favorites(),
      streak(t.workDays),
      weeklyMinutes(),
    ])
    return {
      id: t.id,
      username: t.username,
      email: "",
      createdAt: t.createdAt,
      lastLoginAt: null,
      titleNoun: t.titleNoun,
      titleAdjective: t.titleAdjective,
      title: titleLabel(t.titleNoun, t.titleAdjective),
      favoriteRegion: t.favoriteRegion,
      weeklyGoalMinutes: t.weeklyGoalMinutes,
      workDays: [...t.workDays].sort((a, b) => a - b),
      streakDays,
      weeklyGoalMet: weekMinutes >= t.weeklyGoalMinutes,
      avatarPokemon: t.avatarPokemonId === null ? null : pokemonById(t.avatarPokemonId),
      avatarColor: t.avatarColor,
      avatarCosmetics: t.avatarCosmetics,
      stats: s,
      favorites: favs,
    }
  }

  async function titles(): Promise<TitleWord[]> {
    const s = await stats()
    return TITLE_WORDS.map((w) => ({ ...w, unlocked: isUnlocked(w, s) }))
  }

  type ProfileUpdate = Parameters<Api["updateProfile"]>[0]

  async function updateProfile(dto: ProfileUpdate): Promise<Profile> {
    await trainer()
    const d = await open()
    if (dto.titleNoun !== undefined || dto.titleAdjective !== undefined) {
      const s = await stats()
      for (const [id, kind] of [
        [dto.titleNoun, "noun"],
        [dto.titleAdjective, "adjective"],
      ] as const) {
        if (id === undefined || id === null) continue
        const word = TITLE_WORDS.find((w) => w.id === id && w.kind === kind)
        if (!word) throw badRequest("Mot inconnu")
        if (!isUnlocked(word, s)) throw badRequest(`« ${word.label} » n'est pas encore débloqué`)
      }
    }
    if (dto.favoriteRegion != null && !(ALL_REGIONS as readonly string[]).includes(dto.favoriteRegion))
      throw badRequest("Région inconnue")
    if (dto.weeklyGoalMinutes !== undefined) {
      if (!Number.isInteger(dto.weeklyGoalMinutes)) throw badRequest("Objectif invalide")
      if (dto.weeklyGoalMinutes < 30) throw badRequest("Objectif minimum : 30 min par semaine")
      if (dto.weeklyGoalMinutes > 100 * 60) throw badRequest("Objectif maximum : 100 h par semaine")
    }
    if (dto.workDays !== undefined) {
      if (dto.workDays.length < 1) throw badRequest("Choisis au moins un jour de travail")
      if (new Set(dto.workDays).size !== dto.workDays.length || dto.workDays.some((x) => !Number.isInteger(x) || x < 1 || x > 7))
        throw badRequest("Jour invalide")
    }
    if (dto.avatarPokemonId != null && !(await d.owned.get(dto.avatarPokemonId)))
      throw badRequest("Tu ne peux choisir qu'un Pokémon capturé")
    if (dto.avatarColor !== undefined && !HEX_COLOR.test(dto.avatarColor)) throw badRequest("Couleur invalide")
    if (dto.avatarCosmetics !== undefined && dto.avatarCosmetics.length > MAX_AVATAR_COSMETICS)
      throw badRequest(`${MAX_AVATAR_COSMETICS} accessoires maximum`)

    const { workDays, avatarCosmetics, ...rest } = dto
    const changes: Partial<TrainerRow> = {}
    for (const [k, v] of Object.entries(rest)) if (v !== undefined) Object.assign(changes, { [k]: v })
    if (workDays) changes.workDays = [...workDays].sort((a, b) => a - b)
    if (avatarCosmetics)
      changes.avatarCosmetics = avatarCosmetics.map(({ id, x, y, back }): AvatarCosmetic => ({ id, x, y, back }))
    await d.trainer.update(1, changes)
    return profile()
  }

  async function collection(): Promise<OwnedPokemon[]> {
    await trainer()
    const owned = await (await open()).owned.orderBy("pokemonId").toArray()
    return owned.map(({ pokemonId, captureCount, favoriteSlot, firstCapturedAt, lastCapturedAt }) => ({
      pokemonId,
      level: levelFromCount(captureCount),
      captureCount,
      favoriteSlot,
      firstCapturedAt,
      lastCapturedAt,
    }))
  }

  async function setFavorites(pokemonIds: number[]): Promise<Favorite[]> {
    await trainer()
    if (pokemonIds.length > 6) throw badRequest("6 Pokémon favoris maximum")
    if (new Set(pokemonIds).size !== pokemonIds.length) throw badRequest("Favoris en double")
    const d = await open()
    await d.transaction("rw", d.owned, async () => {
      const owned = await d.owned.bulkGet(pokemonIds)
      if (owned.some((o) => !o)) throw badRequest("Tu ne peux mettre en favori que des Pokémon capturés")
      await d.owned.toCollection().modify((o) => {
        const slot = pokemonIds.indexOf(o.pokemonId)
        o.favoriteSlot = slot === -1 ? null : slot + 1
      })
    })
    return favorites()
  }

  // ---------- thèmes (themes.service.ts) ----------

  const toTheme = ({ id, name, color, emoji, weeklyGoalMinutes, createdAt }: ThemeRow): Theme => ({
    id,
    name,
    color,
    emoji,
    weeklyGoalMinutes,
    createdAt,
  })

  function validateTheme(dto: Partial<ThemeInput>, partial: boolean) {
    if (!partial || dto.name !== undefined) {
      if (typeof dto.name !== "string" || dto.name.length < 1) throw badRequest("Le nom est requis")
      if (dto.name.length > 30) throw badRequest("30 caractères maximum")
    }
    if ((!partial || dto.color !== undefined) && !HEX_COLOR.test(dto.color ?? "")) throw badRequest("Couleur invalide")
    if (!partial || dto.emoji !== undefined) {
      if (typeof dto.emoji !== "string" || dto.emoji.length < 1 || dto.emoji.length > 8) throw badRequest("Emoji invalide")
    }
    const goal = dto.weeklyGoalMinutes
    if (goal != null && (!Number.isInteger(goal) || goal < 15 || goal > 100 * 60))
      throw badRequest("Objectif invalide (15 min à 100 h)")
  }

  async function ensureTheme(id: number) {
    const theme = await (await open()).themes.get(id)
    if (!theme) throw notFound("Thème introuvable")
    return theme
  }

  async function ensureUniqueName(name: string, exceptId?: number) {
    const same = await (await open()).themes.filter((t) => t.name === name && t.id !== exceptId).count()
    if (same) throw conflict("Tu as déjà un thème avec ce nom")
  }

  async function themes(): Promise<Theme[]> {
    await trainer()
    const rows = await (await open()).themes.toArray()
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id).map(toTheme)
  }

  async function createTheme(dto: ThemeInput): Promise<Theme> {
    await trainer()
    validateTheme(dto, false)
    await ensureUniqueName(dto.name)
    const row = {
      name: dto.name,
      color: dto.color,
      emoji: dto.emoji,
      weeklyGoalMinutes: dto.weeklyGoalMinutes ?? null,
      createdAt: iso(),
    }
    const id = await (await open()).themes.add(row)
    return toTheme({ ...row, id })
  }

  async function updateTheme(id: number, dto: Partial<ThemeInput>): Promise<Theme> {
    await trainer()
    await ensureTheme(id)
    validateTheme(dto, true)
    if (dto.name !== undefined) await ensureUniqueName(dto.name, id)
    const changes: Partial<ThemeRow> = {}
    for (const [k, v] of Object.entries(dto)) if (v !== undefined) Object.assign(changes, { [k]: v })
    await (await open()).themes.update(id, changes)
    return toTheme(await ensureTheme(id))
  }

  async function deleteTheme(id: number): Promise<void> {
    await trainer()
    await ensureTheme(id)
    const d = await open()
    // comme `onDelete: SetNull` côté Prisma : les sessions gardent leur historique
    await d.transaction("rw", d.themes, d.sessions, async () => {
      await d.sessions.filter((s) => s.themeId === id).modify({ themeId: null })
      await d.themes.delete(id)
    })
  }

  // ---------- sessions (sessions.service.ts) ----------

  /** temps de travail effectif écoulé, pauses exclues */
  const elapsedMs = (s: SessionRow) =>
    new Date(s.pausedAt ?? now()).getTime() - new Date(s.startedAt).getTime() - s.pausedMs

  async function withTheme(s: SessionRow) {
    const theme = s.themeId === null ? undefined : await (await open()).themes.get(s.themeId)
    return theme ? toTheme(theme) : null
  }

  async function serialize(s: SessionRow): Promise<WorkSession> {
    const d = await open()
    const captures = await d.captures.where("sessionId").equals(s.id).sortBy("id")
    return {
      ...s,
      elapsedMs: elapsedMs(s),
      theme: await withTheme(s),
      captures: captures.map(
        (c): SessionCapture => ({
          id: c.id,
          pokemonId: c.pokemonId,
          isNew: c.isNew,
          levelAfter: levelFromCount(c.countAfter),
          countAfter: c.countAfter,
          capturedAt: c.capturedAt,
          dropChance: c.dropChance,
          baseDropChance: c.baseDropChance,
          pokemon: pokemonById(c.pokemonId),
        }),
      ),
    }
  }

  async function findActive() {
    return (await open()).sessions.where("status").anyOf(ACTIVE).first()
  }

  async function getActive(id: number) {
    const s = await (await open()).sessions.get(id)
    if (!s || !ACTIVE.includes(s.status)) throw notFound("Aucune session en cours")
    return s
  }

  async function session(id: number): Promise<WorkSession> {
    await trainer()
    const s = await (await open()).sessions.get(id)
    if (!s) throw notFound("Session introuvable")
    return serialize(s)
  }

  async function activeSession(): Promise<WorkSession | null> {
    await trainer()
    const s = await findActive()
    return s ? serialize(s) : null
  }

  async function sessions(from: Date, to: Date): Promise<SessionSummary[]> {
    await trainer()
    const d = await open()
    const list = await completedBetween(from, to)
    return Promise.all(
      list.map(async (s) => ({
        ...s,
        theme: await withTheme(s),
        _count: { captures: await d.captures.where("sessionId").equals(s.id).count() },
      })),
    )
  }

  async function startSession(dto: { region: string; plannedMinutes: number; themeId?: number }) {
    await trainer()
    if (!(LOCAL_REGIONS as readonly string[]).includes(dto.region)) throw badRequest("Région inconnue")
    if (!Number.isInteger(dto.plannedMinutes)) throw badRequest("Durée invalide")
    const shortTest = testMode && (TEST_SESSION_MINUTES as readonly number[]).includes(dto.plannedMinutes)
    if (!shortTest && dto.plannedMinutes < SESSION_MIN_MINUTES) throw badRequest(`Durée minimum : ${SESSION_MIN_MINUTES} min`)
    if (dto.plannedMinutes > SESSION_MAX_MINUTES) throw badRequest(`Durée maximum : ${SESSION_MAX_MINUTES} min`)
    if (await findActive()) throw conflict("Une session est déjà en cours")
    if (dto.themeId !== undefined) await ensureTheme(dto.themeId)
    const row = {
      themeId: dto.themeId ?? null,
      region: dto.region,
      plannedMinutes: dto.plannedMinutes,
      status: "RUNNING" as const,
      startedAt: iso(),
      pausedAt: null,
      pausedMs: 0,
      endedAt: null,
      streakDays: null,
    }
    const id = await (await open()).sessions.add(row)
    return session(id)
  }

  async function pauseSession(id: number) {
    await trainer()
    const s = await getActive(id)
    if (s.status === "RUNNING") await (await open()).sessions.update(id, { status: "PAUSED", pausedAt: iso() })
    return session(id)
  }

  async function resumeSession(id: number) {
    await trainer()
    const s = await getActive(id)
    if (s.status === "PAUSED" && s.pausedAt) {
      await (await open()).sessions.update(id, {
        status: "RUNNING",
        pausedAt: null,
        pausedMs: s.pausedMs + (now().getTime() - new Date(s.pausedAt).getTime()),
      })
    }
    return session(id)
  }

  /** abandon : rien n'est gardé (ni temps, ni capture) */
  async function abandonSession(id: number) {
    await trainer()
    await getActive(id)
    await (await open()).sessions.update(id, { status: "ABANDONED", endedAt: iso() })
    return session(id)
  }

  async function completeSession(id: number) {
    const t = await trainer()
    const d = await open()
    const s = await getActive(id)
    if (s.status === "PAUSED") throw badRequest("La session est en pause")
    if (elapsedMs(s) < s.plannedMinutes * 60_000 - COMPLETE_TOLERANCE_MS)
      throw badRequest("La session n'est pas encore terminée")

    const streakDays = await streak(t.workDays)
    const picks = rollCaptures(byRegion(s.region), s.plannedMinutes, random, rarityCapFor(streakDays))

    // tout ou rien : statut, captures et Pokédex sont écrits dans la même transaction
    await d.transaction("rw", d.sessions, d.captures, d.owned, async () => {
      const current = await d.sessions.get(id)
      if (current?.status !== "RUNNING") throw conflict("Session déjà terminée")
      const endedAt = iso()
      await d.sessions.update(id, { status: "COMPLETED", endedAt, streakDays })

      const pokemonIds = picks.map((p) => p.id)
      const owned = (await d.owned.bulkGet([...new Set(pokemonIds)])).filter((o) => o !== undefined)
      // nombre de captures de chaque Pokémon après chaque tirage, dans l'ordre
      const counts = new Map(owned.map((o) => [o.pokemonId, o.captureCount]))
      const captures = pokemonIds.map((pokemonId) => {
        const before = counts.get(pokemonId) ?? 0
        counts.set(pokemonId, before + 1)
        return { pokemonId, isNew: before === 0, countAfter: before + 1 }
      })

      const ownedById = new Map(owned.map((o) => [o.pokemonId, o]))
      await d.owned.bulkPut(
        [...new Set(pokemonIds)].map((pokemonId) => {
          const prev = ownedById.get(pokemonId)
          return {
            pokemonId,
            captureCount: counts.get(pokemonId) ?? 1,
            favoriteSlot: prev?.favoriteSlot ?? null,
            firstCapturedAt: prev?.firstCapturedAt ?? endedAt,
            lastCapturedAt: endedAt,
          }
        }),
      )
      await d.captures.bulkAdd(
        captures.map((c, i) => ({
          sessionId: id,
          ...c,
          capturedAt: endedAt,
          dropChance: picks[i].dropChance,
          baseDropChance: picks[i].baseDropChance,
        })),
      )
    })
    if (!testMode) await saveAutoBackup(d, "session")
    return session(id)
  }

  /** test (dev uniquement) : session d'1 h déjà écoulée, terminée avec de vraies captures */
  async function simulateSession(dto: { region: string; themeId?: number }) {
    if (process.env.NODE_ENV === "production" && !testMode) throw notFound()
    const s = await startSession({ ...dto, plannedMinutes: SIMULATED_MINUTES })
    await (await open()).sessions.update(s.id, {
      startedAt: new Date(now().getTime() - SIMULATED_MINUTES * 60_000).toISOString(),
    })
    return completeSession(s.id)
  }

  // ---------- amis : pas en mode local ----------

  const noFriends = (): never => {
    throw notFound("Les amis reviendront avec le serveur")
  }

  const api = {
    pokedex: async () => [...POKEDEX],
    regions: async () => [...LOCAL_REGIONS],

    profile,
    updateProfile,
    titles,
    collection,
    setFavorites,

    themes,
    createTheme,
    updateTheme,
    deleteTheme,

    sessions,
    activeSession,
    session,
    startSession,
    simulateSession,
    pauseSession,
    resumeSession,
    abandonSession,
    completeSession,

    friends: async (): Promise<Friend[]> => [],
    friendRequests: async (): Promise<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }> => ({
      incoming: [],
      outgoing: [],
    }),
    sendFriendRequest: async (): Promise<{ status: "PENDING" | "ACCEPTED"; username: string }> => noFriends(),
    acceptFriendRequest: async (): Promise<void> => noFriends(),
    declineFriendRequest: async (): Promise<void> => noFriends(),
    removeFriend: async (): Promise<void> => noFriends(),
  } satisfies Api

  const authApi = {
    me: async () => toUser(await trainer()),
    /** en local, « s'inscrire » = créer le dresseur de l'appareil (email et mot de passe ignorés) */
    register: (username: string) => createTrainer(username),
    login: async (): Promise<User> => {
      throw badRequest("Pas de connexion en mode local")
    },
    logout: async () => {},
  } satisfies AuthApi

  return { api, authApi, createTrainer, db, open, testMode }
}

export type LocalApi = ReturnType<typeof createLocalApi>

let instance: LocalApi | null = null
/** instance par défaut, créée au premier appel (jamais pendant le build statique) */
export function getLocalApi() {
  if (!instance) {
    // mode test : on ouvre UNIQUEMENT la base de test, la vraie n'est jamais touchée
    const testMode = isTestMode()
    instance = createLocalApi({ db: new PokemonFocusDb(testMode ? TEST_DB_NAME : DB_NAME), testMode })
  }
  return instance
}

/**
 * Efface la base du mode test (et seulement elle : le nom est fixe). Si l'instance
 * courante l'utilise, elle est fermée ; la suivante repartira d'une base vide.
 */
export async function resetTestData() {
  if (instance?.db.name === TEST_DB_NAME) {
    instance.db.close()
    instance = null
  }
  await Dexie.delete(TEST_DB_NAME)
}

/** proxys paresseux : `localApi.profile()` crée l'instance seulement au premier appel */
const lazy = <T extends object>(pick: () => T) =>
  new Proxy({} as T, { get: (_, key) => (pick() as Record<string | symbol, unknown>)[key] })

export const localApi: Api = lazy(() => getLocalApi().api)
export const localAuthApi: AuthApi = lazy(() => getLocalApi().authApi)
