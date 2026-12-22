"use client"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useState } from "react"
import { NativeBridge } from "@/components/native-bridge"
import { Toaster } from "@/components/ui/sonner"
import { ApiError } from "@/lib/api"

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            // pas de retry sur les erreurs 4xx (non connecté, introuvable…)
            retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
          },
        },
      }),
  )
  return (
    <QueryClientProvider client={client}>
      <NativeBridge />
      {children}
      <Toaster position="top-center" richColors />
    </QueryClientProvider>
  )
}
