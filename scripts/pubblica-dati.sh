#!/usr/bin/env bash
# Copia data/dati.json nel repository pubblico ($PUBBLICO), da cui l'app lo scarica all'apertura.
set -euo pipefail
export GH_TOKEN="$PUBBLICA_TOKEN"
SHA=$(gh api "repos/$PUBBLICO/contents/dati.json" --jq .sha 2>/dev/null || true)
if [ -n "$SHA" ] && [ "$(gh api "repos/$PUBBLICO/contents/dati.json" --jq .content | tr -d '\n' | base64 -d | sha256sum)" = "$(sha256sum < data/dati.json)" ]; then
  echo "dati.json già aggiornato"; exit 0
fi
ARGS=(-X PUT "repos/$PUBBLICO/contents/dati.json" -f message="Dati aggiornati $(date -u +%F)" -f content="$(base64 -w0 data/dati.json)")
[ -n "$SHA" ] && ARGS+=(-f sha="$SHA")
gh api "${ARGS[@]}" --jq .commit.sha
