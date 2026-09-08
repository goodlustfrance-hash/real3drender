#!/usr/bin/env bash
# Finalisation "sauvegarde/restore du store actuel" — sauvegarde brute du dossier data/ (projets,
# rendus, photos, vidéos), qui contient toutes les données réellement persistées de l'application
# (aucune base de données externe à ce stade, voir CLAUDE.md "Architecture"). Ne touche à aucun
# fichier applicatif : lit uniquement data/, écrit uniquement dans backups/.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -d data ]; then
  echo "Aucun dossier data/ à sauvegarder." >&2
  exit 1
fi

mkdir -p backups
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
archive="backups/data-${timestamp}.tar.gz"

tar -czf "${archive}.tmp" data
mv "${archive}.tmp" "${archive}"

echo "Sauvegarde créée : ${archive} ($(du -h "${archive}" | cut -f1))"
