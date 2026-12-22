/**
 * URLs des images lourdes. Dans l'APK, l'export ne contient que les Pokémon
 * embarqués, convertis en WebP (scripts/pack-assets.sh) ; en dev, les PNG de
 * public/ servent tels quels. Figé au build par NEXT_PUBLIC_IMAGE_EXT.
 */
const ext = process.env.NEXT_PUBLIC_IMAGE_EXT === "webp" ? "webp" : "png"

/** artwork d'un Pokémon (`Pokemon.image`) */
export const artworkUrl = (image: string) => `/pokemon/${image}.${ext}`

/** frames 0…n-1 d'un sprite overworld de Pokémon */
export const overworldFrames = (name: string, count: number) =>
  Array.from({ length: count }, (_, i) => `/sprites/pokemon-overworld/${name}/${i}.${ext}`)
