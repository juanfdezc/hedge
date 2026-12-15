#!/bin/sh
# Cómo arranca la imagen de Hedge (Dockerfile): `web`, `trabajo` o `ingesta` (cada uno, en el puerto PORT), o `base <orden>`.
set -eu
cd /app
case "${1:-web}" in
  web)
    cd apps/web
    exec node_modules/.bin/next start -H 0.0.0.0 -p "${PORT:-8080}"
    ;;
  trabajo)
    # Desplegado, la base es la de la entidad a propósito: por eso --en-esa-base.
    exec node --import tsx scripts/trabajos.ts --en-esa-base
    ;;
  ingesta)
    exec node --import tsx scripts/ingesta.ts
    ;;
  base)
    # pnpm base dentro de la imagen (sembrar, aplicar, estado), como un trabajo de Cloud Run con sus secretos.
    shift
    exec node --import tsx scripts/base.ts "$@"
    ;;
  *)
    echo "Arranques: web, trabajo, ingesta o base (no «$1»)." >&2
    exit 64
    ;;
esac
