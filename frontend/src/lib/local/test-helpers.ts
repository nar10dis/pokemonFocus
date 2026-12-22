/**
 * Outils communs aux tests de la couche locale : une base neuve par test, une
 * horloge pilotée à la main, un RNG rejouable et un stockage de sauvegardes en
 * mémoire (le vrai écrit dans une autre base IndexedDB).
 */
import { setBackupStorage, type BackupStorage } from "./backup-storage"
import { createLocalApi } from "./api-local"
import { PokemonFocusDb } from "./db"

let dbCounter = 0
/** nom unique : chaque test a sa propre base, sans fuite d'un test à l'autre */
export const freshDbName = () => `test-${++dbCounter}-${Date.now()}`

/** horloge manuelle : `now()` ne bouge que quand on appelle `advance` / `set` */
export function manualClock(start = new Date(2025, 10, 10, 9, 0)) {
  let t = start.getTime()
  return {
    now: () => new Date(t),
    advance: (ms: number) => {
      t += ms
    },
    set: (d: Date) => {
      t = d.getTime()
    },
  }
}

export const MIN = 60_000
export const HOUR = 60 * MIN

/** stockage de sauvegardes en mémoire : on peut relire ce qui a été « écrit » */
export function memoryBackupStorage() {
  const files: { fileName: string; json: string }[] = []
  const storage: BackupStorage = {
    saveAuto: async (fileName, json) => {
      files.push({ fileName, json })
    },
    listAuto: async () => files.map((f) => ({ fileName: f.fileName, savedAt: "" })).reverse(),
    readAuto: async (fileName) => {
      const f = files.find((x) => x.fileName === fileName)
      if (!f) throw new Error("absent")
      return f.json
    },
    exportFile: async () => {},
    pickFile: async () => null,
  }
  setBackupStorage(storage)
  return files
}

/** api locale sur une base neuve, horloge manuelle, RNG fourni (par défaut : tout réussit) */
export function setup({ random = () => 0, start }: { random?: () => number; start?: Date } = {}) {
  const clock = manualClock(start)
  const backups = memoryBackupStorage()
  const db = new PokemonFocusDb(freshDbName())
  const local = createLocalApi({ db, now: clock.now, random })
  return { ...local, clock, backups }
}

/** crée le dresseur puis lance et termine une session de `minutes` */
export async function completedSession(
  { api, clock }: Pick<ReturnType<typeof setup>, "api" | "clock">,
  minutes = 30,
  extra: { themeId?: number } = {},
) {
  const s = await api.startSession({ region: "Kanto", plannedMinutes: minutes, ...extra })
  clock.advance(minutes * MIN)
  return api.completeSession(s.id)
}
