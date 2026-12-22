"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, History, Upload } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import { PokeButton } from "@/components/poke-button"
import { SimpleSelect } from "@/components/simple-select"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { BackupError, summarizeBackup, type BackupFile } from "@/lib/local/backup"
import {
  exportBackup,
  importBackup,
  listAutoBackups,
  pickBackupFile,
  readAutoBackup,
} from "@/lib/local/backup-service"
import { useTestMode } from "@/lib/test-mode"
import { dateTimeFormat } from "@/lib/time"

const autoBackupsKey = ["auto-backups"] as const

const failure = (err: unknown) =>
  toast.error(err instanceof BackupError ? err.message : "Lecture de la sauvegarde impossible")

/** Mode local : exporter / importer ses données (fichier JSON) et restaurer une sauvegarde auto. */
export function BackupCard() {
  const testMode = useTestMode()
  if (testMode) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Sauvegarde</CardTitle>
          <CardDescription>
            Désactivée en mode test : les données de test ne sont ni exportées ni sauvegardées. Quitte
            le mode test pour exporter tes vraies données.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }
  return <Backup />
}

function Backup() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const autoBackups = useQuery({ queryKey: autoBackupsKey, queryFn: listAutoBackups })
  const [selectedAuto, setSelectedAuto] = useState<string | null>(null)
  /** fichier validé, en attente de confirmation */
  const [pending, setPending] = useState<BackupFile | null>(null)
  const [busy, setBusy] = useState(false)

  async function onExport() {
    try {
      const name = await exportBackup()
      toast.success(`Sauvegarde exportée : ${name}`, { duration: 8000 })
    } catch (err) {
      console.error(err)
      toast.error("Export impossible")
    }
  }

  async function onPickFile() {
    try {
      const file = await pickBackupFile()
      if (file) setPending(file)
    } catch (err) {
      failure(err)
    }
  }

  async function onPickAuto() {
    if (!selectedAuto) return
    try {
      setPending(await readAutoBackup(selectedAuto))
    } catch (err) {
      failure(err)
    }
  }

  async function onConfirm() {
    if (!pending) return
    setBusy(true)
    try {
      await importBackup(pending)
      setPending(null)
      toast.success("Données restaurées")
      // tout le cache décrit les anciennes données : on repart de zéro
      queryClient.clear()
      router.replace(pending.data.trainer ? "/home" : "/")
    } catch (err) {
      console.error(err)
      toast.error("Import impossible : tes données n'ont pas été modifiées")
    } finally {
      setBusy(false)
    }
  }

  const summary = pending && summarizeBackup(pending)
  const autoOptions = (autoBackups.data ?? []).map((b) => ({
    value: b.fileName,
    label: `${dateTimeFormat.format(new Date(b.savedAt))} · ${b.fileName.replace(/^pokemonfocus-[\dT-]+-|\.json$/g, "")}`,
  }))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sauvegarde</CardTitle>
        <CardDescription>
          Tes données vivent sur cet appareil. Exporte-les de temps en temps pour ne rien perdre.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3">
          <PokeButton onClick={onExport}>
            <Download data-icon="inline-start" /> Exporter
          </PokeButton>
          <PokeButton color="blue" onClick={onPickFile}>
            <Upload data-icon="inline-start" /> Importer un fichier
          </PokeButton>
        </div>
        {autoOptions.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="txt flex items-center gap-2 text-sm font-bold">
              <History className="size-4" /> Sauvegardes automatiques ({autoOptions.length})
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <SimpleSelect
                label="Sauvegarde automatique"
                value={selectedAuto ?? ""}
                onChange={setSelectedAuto}
                options={[...(selectedAuto ? [] : [{ value: "", label: "Choisir…" }]), ...autoOptions]}
                className="h-9 min-w-64"
              />
              <PokeButton color="blue" onClick={onPickAuto} disabled={!selectedAuto}>
                Restaurer
              </PokeButton>
            </div>
          </div>
        )}
      </CardContent>

      <Dialog open={pending !== null} onOpenChange={(o) => !o && !busy && setPending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remplacer tes données ?</DialogTitle>
            <DialogDescription>
              Toutes tes données actuelles seront remplacées par celles de cette sauvegarde. Une copie
              de tes données actuelles est gardée dans les sauvegardes automatiques.
            </DialogDescription>
          </DialogHeader>
          {summary && (
            <ul className="tile txt flex flex-col gap-1 rounded-lg p-3 text-sm font-semibold">
              <li>Dresseur : {summary.username ?? "aucun"}</li>
              <li>Sauvegardé le : {dateTimeFormat.format(new Date(summary.exportedAt))}</li>
              <li>
                {summary.sessions} sessions · {summary.captures} captures · {summary.species} espèces
              </li>
              <li className="opacity-80">Version de l&apos;app : {summary.appVersion}</li>
            </ul>
          )}
          <DialogFooter>
            <PokeButton color="blue" onClick={() => setPending(null)} disabled={busy}>
              Annuler
            </PokeButton>
            <PokeButton color="red" onClick={onConfirm} disabled={busy}>
              {busy ? "Restauration…" : "Remplacer mes données"}
            </PokeButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
