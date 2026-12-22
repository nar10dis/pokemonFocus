/**
 * Point d'entrée unique des pages pour les données.
 *
 * `NEXT_PUBLIC_DATA_MODE` est figé au build :
 * - `local` (défaut) : tout vit dans le navigateur / téléphone (IndexedDB), sans serveur ;
 * - `server` : l'API NestJS (gardée pour le NAS).
 * Les deux implémentations ont exactement la même interface et les mêmes réponses.
 */
import { serverApi, serverAuthApi } from "@/lib/api-server"
import { DATA_MODE } from "@/lib/data-mode"
import { localApi, localAuthApi } from "@/lib/local/api-local"

export * from "@/lib/api-types"
export { DATA_MODE, isLocalMode } from "@/lib/data-mode"

export type Api = typeof serverApi
export type AuthApi = typeof serverAuthApi

export const api: Api = DATA_MODE === "local" ? localApi : serverApi
export const authApi: AuthApi = DATA_MODE === "local" ? localAuthApi : serverAuthApi
