/**
 * Mode test (APK compris) : une base séparée `pokemonfocus-test`, des sessions courtes
 * et la simulation, sans jamais toucher aux vraies données.
 *
 * L'état est gardé dans localStorage, PAS dans la base réelle : activer ou
 * désactiver le mode test n'écrit rien dans `pokemonfocus` (et le schéma v1, figé,
 * ne bouge pas). La bascule recharge l'app, qui rouvre l'autre base.
 */
import { useSyncExternalStore } from "react"

const MODE_KEY = "pokemonfocus:test-mode"
/** l'interrupteur est révélé après 7 touches sur la version (profil) */
const UNLOCK_KEY = "pokemonfocus:test-mode-unlocked"
export const UNLOCK_TAPS = 7

/** durées courtes en plus des durées normales (minutes) */
export const TEST_SESSION_MINUTES = [1, 2, 5] as const

const read = (key: string) => {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(key) === "1"
  } catch {
    return false
  }
}

export const isTestMode = () => read(MODE_KEY)
export const isTestModeUnlocked = () => read(UNLOCK_KEY) || isTestMode()

export function unlockTestMode() {
  localStorage.setItem(UNLOCK_KEY, "1")
  window.dispatchEvent(new Event("pokemonfocus:test-mode"))
}

/** bascule et recharge l'app sur l'autre base (rien n'est gardé en mémoire de l'ancienne) */
export function setTestMode(on: boolean) {
  if (on) localStorage.setItem(MODE_KEY, "1")
  else localStorage.removeItem(MODE_KEY)
  window.location.replace("/home")
}

const subscribe = (onChange: () => void) => {
  window.addEventListener("pokemonfocus:test-mode", onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener("pokemonfocus:test-mode", onChange)
    window.removeEventListener("storage", onChange)
  }
}

/** `false` pendant le prérendu (export statique), la vraie valeur ensuite */
export const useTestMode = () => useSyncExternalStore(subscribe, isTestMode, () => false)
export const useTestModeUnlocked = () => useSyncExternalStore(subscribe, isTestModeUnlocked, () => false)
