#!/bin/sh
# Vérifie, avant `make apk-release`, que la keystore de signature est fournie.
# Les secrets restent dans l'environnement : jamais dans le dépôt ni dans le .env.
missing=0
for v in KEYSTORE_FILE KEYSTORE_PASSWORD KEY_ALIAS KEY_PASSWORD; do
  if [ -z "$(printenv "$v")" ]; then
    echo "✗ variable $v manquante (keystore de signature)"
    missing=1
  fi
done
[ "$missing" = 0 ] || exit 1
[ -f "$KEYSTORE_FILE" ] || { echo "✗ keystore introuvable : $KEYSTORE_FILE"; exit 1; }
