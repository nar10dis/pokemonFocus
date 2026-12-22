"use client"

import { FlaskConical } from "lucide-react"
import { useTestMode } from "@/lib/test-mode"

/** Bandeau rouge sous l'en-tête, sur tous les écrans, tant que le mode test est actif. */
export function TestModeBanner() {
  const testMode = useTestMode()
  if (!testMode) return null
  return (
    <div
      role="status"
      className="txt flex items-center justify-center gap-2 border-t-3 border-[var(--red-dark)] bg-[var(--red)] py-1 font-heading text-sm tracking-widest"
    >
      <FlaskConical className="size-4" /> MODE TEST · données jetables
    </div>
  )
}
