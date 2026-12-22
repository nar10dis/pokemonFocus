#!/bin/sh
# Construit l'APK dans l'image android.Dockerfile. Lancé par `make apk` / `make apk-release`.
#   build-apk.sh debug     → dist-apk/pokemonfocus-<version>-debug.apk
#   build-apk.sh release   → dist-apk/pokemonfocus-<version>.apk (signé, keystore via l'env)
# Version : APP_VERSION si défini (la CI y met le tag sans « v »), sinon package.json.
set -eu
MODE="${1:-debug}"
cd /app

# les fichiers créés ici appartiennent à root : on les rend à l'humain en sortant
cleanup() { chown -R "${HOST_UID:-1000}:${HOST_GID:-1000}" out dist-apk android 2>/dev/null || true; }
trap cleanup EXIT

if [ "$MODE" = release ]; then
  for v in KEYSTORE_FILE KEYSTORE_PASSWORD KEY_ALIAS KEY_PASSWORD; do
    eval "val=\${$v:-}"
    [ -n "$val" ] || { echo "✗ $v manquant (voir make apk-release)"; exit 1; }
  done
  [ -f "$KEYSTORE_FILE" ] || { echo "✗ keystore introuvable : $KEYSTORE_FILE"; exit 1; }
fi

echo "▸ dépendances"
# node_modules est un volume : on ne réinstalle que si package-lock.json a changé
LOCK_SHA=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ "$(cat node_modules/.lock-sha 2>/dev/null)" != "$LOCK_SHA" ]; then
  npm ci --no-audit --no-fund --loglevel=error
  echo "$LOCK_SHA" > node_modules/.lock-sha
fi

APP_VERSION="${APP_VERSION:-$(node -p "require('./package.json').version")}"
echo "$APP_VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || { echo "✗ version invalide : $APP_VERSION (attendu X.Y.Z)"; exit 1; }
export APP_VERSION
echo "  version $APP_VERSION"

echo "▸ export statique (mode local, images WebP)"
NEXT_PUBLIC_DATA_MODE=local NEXT_PUBLIC_IMAGE_EXT=webp npm run build:static
sh scripts/pack-assets.sh out

echo "▸ copie dans le projet Android"
npx cap sync android

VERSION="$APP_VERSION"
mkdir -p dist-apk
cd android
if [ "$MODE" = release ]; then
  ./gradlew --no-daemon -q assembleRelease
  cp app/build/outputs/apk/release/app-release.apk "../dist-apk/pokemonfocus-$VERSION.apk"
else
  ./gradlew --no-daemon -q assembleDebug
  cp app/build/outputs/apk/debug/app-debug.apk "../dist-apk/pokemonfocus-$VERSION-debug.apk"
fi
cd ..
ls -lh dist-apk
