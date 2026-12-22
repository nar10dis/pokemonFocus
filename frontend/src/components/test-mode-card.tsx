"use client"

import { FlaskConical, RotateCcw } from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"
import { PokeButton } from "@/components/poke-button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { APP_VERSION } from "@/lib/local/backup"
import { resetTestData } from "@/lib/local/api-local"
import {
  setTestMode,
  UNLOCK_TAPS,
  unlockTestMode,
  useTestMode,
  useTestModeUnlocked,
} from "@/lib/test-mode"

/**
 * Ligne « Version x.y.z » du profil. 7 touches dessus révèlent l'interrupteur du
 * mode test (comme les options développeur d'Android).
 */
export function TestModeCard() {
  const testMode = useTestMode()
  const unlocked = useTestModeUnlocked()
  const taps = useRef(0)
  const [confirmReset, setConfirmReset] = useState(false)
  const [busy, setBusy] = useState(false)

  function onVersionTap() {
    if (unlocked) return
    taps.current += 1
    const left = UNLOCK_TAPS - taps.current
    if (left <= 0) {
      unlockTestMode()
      toast.success("Mode test disponible")
    } else if (left <= 3) {
      toast(`Encore ${left} pour le mode test`, { id: "test-mode-taps" })
    }
  }

  async function onReset() {
    setBusy(true)
    try {
      await resetTestData()
      // recharge : l'app rouvre une base de test vide (nouveau dresseur « Test »)
      window.location.replace("/home")
    } catch (err) {
      console.error(err)
      toast.error("Réinitialisation impossible")
      setBusy(false)
    }
  }

  return (
    <>
      {unlocked && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FlaskConical className="size-5" /> Mode test
            </CardTitle>
            <CardDescription>
              Une base de données à part : sessions de 1, 2 ou 5 min et simulation. Tes vraies
              données ne sont ni lues ni modifiées, et rien n&apos;est sauvegardé.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <label className="txt flex items-center gap-3 font-bold">
              <Switch checked={testMode} onCheckedChange={(on) => setTestMode(on)} />
              {testMode ? "Mode test activé (l'app redémarre en le coupant)" : "Activer le mode test"}
            </label>
            {testMode && (
              <PokeButton color="red" className="self-start" onClick={() => setConfirmReset(true)}>
                <RotateCcw data-icon="inline-start" /> Réinitialiser les données de test
              </PokeButton>
            )}
          </CardContent>
        </Card>
      )}

      {/* volontairement discret : c'est la porte d'entrée cachée du mode test */}
      <button
        type="button"
        onClick={onVersionTap}
        className="txt self-center text-xs font-semibold opacity-80 select-none"
      >
        Version {APP_VERSION}
      </button>

      <Dialog open={confirmReset} onOpenChange={(o) => !o && !busy && setConfirmReset(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Réinitialiser le mode test ?</DialogTitle>
            <DialogDescription>
              Toutes les données de TEST sont effacées. Tes vraies données ne sont pas touchées.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <PokeButton color="blue" onClick={() => setConfirmReset(false)} disabled={busy}>
              Annuler
            </PokeButton>
            <PokeButton color="red" onClick={onReset} disabled={busy}>
              {busy ? "Effacement…" : "Tout effacer"}
            </PokeButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
