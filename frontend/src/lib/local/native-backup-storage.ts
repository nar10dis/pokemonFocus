/**
 * Sauvegardes dans l'APK : fichiers JSON dans `Documents/PokemonFocus/` (stockage
 * partagé du téléphone, visible dans l'app Fichiers). Ce dossier survit à une
 * désinstallation de l'app, contrairement à IndexedDB.
 *
 * Android 11+ : l'app ne peut relire que les fichiers qu'ELLE a créés. Après une
 * réinstallation, les anciens fichiers ne sont donc plus listés ici : on les
 * réimporte avec le sélecteur de fichiers (`pickFile`), qui passe par le système.
 */
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem"
import { AUTO_BACKUPS_KEPT, pickTextFile, type BackupStorage, type StoredBackup } from "./backup-storage"

const FOLDER = "PokemonFocus"
const directory = Directory.Documents
const isExport = (name: string) => name.endsWith("-export.json")

export class NativeBackupStorage implements BackupStorage {
  exportLocation = `Documents/${FOLDER}`
  private permissionChecked = false

  /** Android ≤ 10 seulement : demande l'accès au stockage (toujours accordé ensuite) */
  private async ensurePermission() {
    if (this.permissionChecked) return
    const { publicStorage } = await Filesystem.checkPermissions()
    if (publicStorage !== "granted") await Filesystem.requestPermissions()
    this.permissionChecked = true
  }

  private async write(fileName: string, json: string) {
    await this.ensurePermission()
    await Filesystem.writeFile({
      path: `${FOLDER}/${fileName}`,
      data: json,
      directory,
      encoding: Encoding.UTF8,
      recursive: true,
    })
  }

  /** sauvegardes automatiques (pas les exports manuels), la plus récente d'abord */
  private async autoFiles() {
    try {
      const { files } = await Filesystem.readdir({ path: FOLDER, directory })
      return files
        .filter((f) => f.type === "file" && f.name.startsWith("pokemonfocus-") && !isExport(f.name))
        // le nom commence par la date ISO : l'ordre alphabétique est chronologique
        .sort((a, b) => b.name.localeCompare(a.name))
    } catch {
      return [] // dossier pas encore créé
    }
  }

  async saveAuto(fileName: string, json: string) {
    await this.write(fileName, json)
    for (const old of (await this.autoFiles()).slice(AUTO_BACKUPS_KEPT))
      await Filesystem.deleteFile({ path: `${FOLDER}/${old.name}`, directory })
  }

  async listAuto(): Promise<StoredBackup[]> {
    return (await this.autoFiles()).map((f) => ({
      fileName: f.name,
      savedAt: new Date(f.mtime).toISOString(),
    }))
  }

  async readAuto(fileName: string) {
    const { data } = await Filesystem.readFile({ path: `${FOLDER}/${fileName}`, directory, encoding: Encoding.UTF8 })
    return typeof data === "string" ? data : await data.text()
  }

  /** un export manuel est gardé à part : jamais supprimé par la rotation des sauvegardes auto */
  async exportFile(fileName: string, json: string) {
    await this.write(fileName, json)
  }

  pickFile() {
    return pickTextFile()
  }
}
