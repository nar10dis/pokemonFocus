"use client"

import { App } from "@capacitor/app"
import { Capacitor } from "@capacitor/core"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useRef } from "react"

/** pages « racines » : le bouton retour y quitte l'app au lieu de revenir en arrière */
const ROOT_PATHS = ["/", "/home"]

/** Comportements propres à l'APK (aucun effet dans le navigateur). */
export function NativeBridge() {
  const router = useRouter()
  const pathname = usePathname()
  const path = useRef(pathname)
  useEffect(() => {
    path.current = pathname
  }, [pathname])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    // bouton retour Android : historique de l'app, puis sortie depuis l'accueil
    const listener = App.addListener("backButton", ({ canGoBack }) => {
      if (ROOT_PATHS.includes(path.current)) App.exitApp()
      else if (canGoBack) router.back()
      else router.replace("/home")
    })
    return () => {
      listener.then((l) => l.remove())
    }
  }, [router])

  return null
}
