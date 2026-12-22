"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { AuthShell } from "@/components/auth-shell"
import { RegisterForm } from "@/components/register-form"
import { isLocalMode } from "@/lib/data-mode"

export default function RegisterPage() {
  const router = useRouter()
  // mode local : pas d'inscription, le dresseur se crée sur la page d'accueil
  useEffect(() => {
    if (isLocalMode) router.replace("/")
  }, [router])

  if (isLocalMode) return null
  return (
    <AuthShell>
      <RegisterForm />
    </AuthShell>
  )
}
