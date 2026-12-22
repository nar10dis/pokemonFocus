/**
 * Catalogue embarqué : copie de backend/prisma/data/pokemon.json filtrée sur Kanto
 * (main @ 5f8beb2), garder synchro. Les ids sont ceux du Pokédex national et ne
 * changent jamais : les captures du joueur y font référence. Ouvrir une région =
 * agrandir ce fichier, sans migration des données du joueur.
 */
import type { Pokemon } from "@/lib/api-types"
import data from "./pokemon.json"

export const POKEDEX: readonly Pokemon[] = data as Pokemon[]

const byId = new Map(POKEDEX.map((p) => [p.id, p]))

export function pokemonById(id: number): Pokemon {
  const p = byId.get(id)
  // un id inconnu (catalogue réduit après coup) ne doit pas faire planter l'affichage
  return p ?? { id, slug: "unknown", image: "unknown", name: `#${id}`, types: [], region: "?", legendary: false, mythical: false, rarity: null }
}

export const byRegion = (region: string) => POKEDEX.filter((p) => p.region === region)
