/**
 * Où vont les fichiers de sauvegarde. Interface unique, une implémentation par plateforme :
 * - navigateur (ici) : sauvegardes auto dans une base IndexedDB séparée, export par
 *   téléchargement, import par sélecteur de fichier ;
 * - APK (plus tard) : `@capacitor/filesystem`, `Directory.Documents/PokemonFocus/`,
 *   qui survit à une désinstallation. Il suffira d'ajouter l'implémentation et de la
 *   choisir dans `getBackupStorage()`.
 */
import { Capacitor } from "@capacitor/core"
import Dexie, { type EntityTable } from "dexie"
import { NativeBackupStorage } from "./native-backup-storage"

/** nombre de sauvegardes automatiques gardées (les plus anciennes sont supprimées) */
export const AUTO_BACKUPS_KEPT = 10

export type StoredBackup = { fileName: string; savedAt: string }

export interface BackupStorage {
  /** où l'utilisateur retrouve un fichier exporté (affiché après l'export) */
  exportLocation?: string
  /** écrit une sauvegarde automatique et ne garde que les `AUTO_BACKUPS_KEPT` dernières */
  saveAuto(fileName: string, json: string): Promise<void>
  /** sauvegardes automatiques, la plus récente d'abord */
  listAuto(): Promise<StoredBackup[]>
  readAuto(fileName: string): Promise<string>
  /** remet un fichier à l'utilisateur (téléchargement, partage…) */
  exportFile(fileName: string, json: string): Promise<void>
  /** fait choisir un fichier à l'utilisateur ; `null` s'il annule */
  pickFile(): Promise<string | null>
}

type AutoBackupRow = StoredBackup & { json: string }

class BackupDb extends Dexie {
  files!: EntityTable<AutoBackupRow, "fileName">
  constructor() {
    super("pokemonfocus-backups")
    this.version(1).stores({ files: "fileName, savedAt" })
  }
}

export class BrowserBackupStorage implements BackupStorage {
  exportLocation = "Téléchargements"
  private db = new BackupDb()

  async saveAuto(fileName: string, json: string) {
    await this.db.transaction("rw", this.db.files, async () => {
      await this.db.files.put({ fileName, savedAt: new Date().toISOString(), json })
      const old = await this.db.files.orderBy("savedAt").reverse().offset(AUTO_BACKUPS_KEPT).primaryKeys()
      await this.db.files.bulkDelete(old)
    })
  }

  async listAuto() {
    const rows = await this.db.files.orderBy("savedAt").reverse().toArray()
    return rows.map(({ fileName, savedAt }) => ({ fileName, savedAt }))
  }

  async readAuto(fileName: string) {
    const row = await this.db.files.get(fileName)
    if (!row) throw new Error("Sauvegarde introuvable")
    return row.json
  }

  async exportFile(fileName: string, json: string) {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }))
    const a = document.createElement("a")
    a.href = url
    a.download = fileName
    a.click()
    // laisser le temps au navigateur de lancer le téléchargement
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  pickFile() {
    return pickTextFile()
  }
}

/**
 * Sélecteur de fichiers du système (navigateur, et WebView Android : Capacitor le
 * relaie vers le sélecteur natif, qui voit Documents, Téléchargements, Drive…).
 */
export function pickTextFile() {
  return new Promise<string | null>((resolve, reject) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = "application/json,.json"
    input.addEventListener("cancel", () => resolve(null))
    input.addEventListener("change", () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      file.text().then(resolve, reject)
    })
    input.click()
  })
}

let storage: BackupStorage | null = null

export function getBackupStorage(): BackupStorage {
  // dans l'APK : fichiers dans Documents/PokemonFocus/, qui survivent à une désinstallation
  storage ??= Capacitor.isNativePlatform() ? new NativeBackupStorage() : new BrowserBackupStorage()
  return storage
}

/** pour les tests, ou pour brancher l'implémentation Capacitor */
export function setBackupStorage(s: BackupStorage) {
  storage = s
}
