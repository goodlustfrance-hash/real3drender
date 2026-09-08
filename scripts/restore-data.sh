#!/usr/bin/env bash
# Contrepartie de backup-data.sh — restaure data/ depuis une archive produite par ce script.
# Usage : scripts/restore-data.sh backups/data-20260829T120000Z.tar.gz
# Sécurité : refuse d'écraser silencieusement un data/ existant sans confirmation explicite.
set -euo pipefail
cd "$(dirname "$0")/.."

archive="${1:-}"
if [ -z "${archive}" ] || [ ! -f "${archive}" ]; then
  echo "Usage: $0 <archive.tar.gz>" >&2
  echo "Archives disponibles :" >&2
  ls -1 backups/*.tar.gz 2>/dev/null >&2 || echo "  (aucune dans backups/)" >&2
  exit 1
fi

if [ -d data ]; then
  echo "ATTENTION : data/ existe déjà. Il sera déplacé vers data.before-restore.$(date -u +%Y%m%dT%H%M%SZ) (jamais supprimé)." >&2
  read -r -p "Continuer ? [o/N] " confirm
  if [ "${confirm}" != "o" ] && [ "${confirm}" != "O" ]; then
    echo "Annulé." >&2
    exit 1
  fi
  mv data "data.before-restore.$(date -u +%Y%m%dT%H%M%SZ)"
fi

tar -xzf "${archive}"
echo "data/ restauré depuis ${archive}."
