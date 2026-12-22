/**
 * Actions de sauvegarde pour l'interface (profil), branchées sur la base par défaut.
 * La logique (format, validation, restauration) est dans `backup.ts`, le stockage
 * des fichiers dans `backup-storage.ts`.
 */
import { getLocalApi } from "./api-local"
import {
  BackupError,
  backupFileName,
  createBackup,
  parseBackup,
  restoreBackup,
  serializeBackup,
  type BackupFile,
} from "./backup"
import { getBackupStorage } from "./backup-storage"

/** en mode test, la sauvegarde est coupée : un import écraserait la base de test, un export polluerait Documents */
async function localDb() {
  const local = getLocalApi()
  if (local.testMode) throw new BackupError("Sauvegarde désactivée en mode test")
  return local.open()
}

/** Remet un fichier de sauvegarde à l'utilisateur ; renvoie où le trouver (« Documents/PokemonFocus/… »). */
export async function exportBackup(): Promise<string> {
  const fileName = backupFileName("export")
  const storage = getBackupStorage()
  await storage.exportFile(fileName, serializeBackup(await createBackup(await localDb())))
  return storage.exportLocation ? `${storage.exportLocation}/${fileName}` : fileName
}

/** Fait choisir un fichier et le valide (lève `BackupError`) ; `null` si annulé. Rien n'est écrit. */
export async function pickBackupFile(): Promise<BackupFile | null> {
  if (getLocalApi().testMode) throw new BackupError("Sauvegarde désactivée en mode test")
  const text = await getBackupStorage().pickFile()
  return text === null ? null : parseBackup(text)
}

export const listAutoBackups = () => getBackupStorage().listAuto()

export async function readAutoBackup(fileName: string): Promise<BackupFile> {
  return parseBackup(await getBackupStorage().readAuto(fileName))
}

/** Remplace toutes les données (une sauvegarde « avant-import » est faite juste avant). */
export async function importBackup(file: BackupFile) {
  await restoreBackup(await localDb(), file)
}
