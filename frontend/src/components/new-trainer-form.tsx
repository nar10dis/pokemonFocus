"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { PokeButton } from "@/components/poke-button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ApiError, authApi } from "@/lib/api"
import { getLocalApi } from "@/lib/local/api-local"
import { keys } from "@/lib/queries"

/** Mode local : premier lancement, on crée le dresseur de l'appareil (pas de compte). */
export function NewTrainerForm() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [errors, setErrors] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  const [checking, setChecking] = useState(true)

  // un dresseur existe déjà → direction l'accueil
  useEffect(() => {
    authApi.me().then(
      () => router.replace("/home"),
      () => setChecking(false),
    )
  }, [router])

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setPending(true)
    setErrors([])
    try {
      const user = await getLocalApi().createTrainer(String(data.get("username")))
      queryClient.clear()
      queryClient.setQueryData(keys.me, user)
      router.push("/home")
    } catch (err) {
      setErrors(err instanceof ApiError ? err.messages : ["Erreur inattendue"])
      setPending(false)
    }
  }

  if (checking) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Nouveau dresseur</CardTitle>
        <CardDescription>Choisis ton pseudo pour commencer l&apos;aventure.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="username">Pseudo</FieldLabel>
              <Input
                id="username"
                name="username"
                autoComplete="nickname"
                placeholder="Sacha"
                minLength={3}
                maxLength={20}
                pattern="[a-zA-Z0-9_\-]+"
                required
              />
              <FieldDescription>3 à 20 caractères : lettres, chiffres, _ et -</FieldDescription>
            </Field>
            {errors.length > 0 && <FieldError errors={errors.map((message) => ({ message }))} />}
            <Field>
              <PokeButton type="submit" size="lg" disabled={pending}>
                {pending ? "Création…" : "C'est parti !"}
              </PokeButton>
              <FieldDescription className="text-center">
                Tes données restent sur cet appareil. Pense à les exporter depuis ton profil.
              </FieldDescription>
            </Field>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
