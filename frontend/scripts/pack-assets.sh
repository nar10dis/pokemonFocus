#!/bin/sh
# Allège l'export statique pour l'APK (les PNG de public/ ne sont pas touchés) :
# - artworks : seulement les Pokémon du catalogue embarqué (Kanto), en WebP ;
# - sprites overworld : seulement Kanto + ceux du décor (OVERWORLD_DECOR), en WebP sans perte ;
# - outils de dev retirés.
# Le code pointe vers les .webp quand NEXT_PUBLIC_IMAGE_EXT=webp (src/lib/assets.ts).
# Usage : pack-assets.sh <dossier de l'export> (requiert node et cwebp)
set -eu
OUT="${1:-out}"
# sprites overworld utilisés en dehors du Pokédex (écran d'accueil)
OVERWORLD_DECOR="ho-oh lugia"

KEEP=$(node -p "require('./src/lib/game/pokemon.json').map((p) => p.image).join(' ')")
SLUGS=$(node -p "require('./src/lib/game/pokemon.json').map((p) => p.slug).join(' ')")

# artworks : on convertit ceux du catalogue puis on supprime tous les PNG
n=0
for img in $KEEP; do
  src="$OUT/pokemon/$img.png"
  [ -f "$src" ] || { echo "✗ artwork manquant : $src"; exit 1; }
  cwebp -quiet -q 82 -alpha_q 90 -m 6 "$src" -o "$OUT/pokemon/$img.webp"
  n=$((n + 1))
done
find "$OUT/pokemon" -name '*.png' -delete
echo "  artworks : $n en WebP"

# sprites overworld (pixel art) : WebP sans perte, dossiers hors Kanto/décor supprimés
for dir in "$OUT"/sprites/pokemon-overworld/*/; do
  name=$(basename "$dir")
  case " $SLUGS $OVERWORLD_DECOR " in
    *" $name "*)
      for f in "$dir"*.png; do cwebp -quiet -lossless "$f" -o "${f%.png}.webp" && rm "$f"; done ;;
    *) rm -rf "$dir" ;;
  esac
done
echo "  overworld : $(ls "$OUT"/sprites/pokemon-overworld | tr '\n' ' ')"

rm -f "$OUT/pokedex-fr.html"
du -sh "$OUT"
