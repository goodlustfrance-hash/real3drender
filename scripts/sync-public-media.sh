#!/usr/bin/env bash
#
# SYNCHRONISATION REPRODUCTIBLE DE public/media — real3drender
#
# POURQUOI CE SCRIPT EXISTE
#
#   public/media (21 Mo, 92 fichiers : vidéos de la home, inspirations, visuels d'outils) est
#   VOLONTAIREMENT ignoré par git (.gitignore:83) : ce sont des binaires volumineux dont la
#   convention du dépôt est de ne pas charger l'historique. Conséquence : tout répertoire NEUF
#   (worktree de revue, copie de build, preview, reconstruction du serveur) sert des pages avec
#   des visuels manquants tant que media/ n'a pas été copié — ce qui se faisait à la main.
#
#   Ce script rend la copie reproductible et vérifiée : il synchronise depuis la SOURCE CANONIQUE
#   (l'installation de production, seule instance complète et servie) vers la cible de votre choix,
#   en comparant les CONTENUS (checksum), puis vérifie le résultat contre le manifeste d'empreintes
#   versionné (docs/public-media-manifest.json, garanti à jour par tests/public-media-manifest.test.ts).
#
# Usage :
#   bash scripts/sync-public-media.sh <répertoire_cible>        # ex: bash scripts/sync-public-media.sh /tmp/mon-worktree
#   SOURCE=/chemin bash scripts/sync-public-media.sh <cible>    # source alternative (tests)
#
# Le déploiement normal n'a PAS besoin de ce script : deploy.sh bascule uniquement le lien .next
# et ne touche jamais à public/ — public/media vit dans le répertoire racine et reste en place
# d'une release à l'autre. Ce script sert aux NOUVEAUX répertoires.

set -Eeuo pipefail

SOURCE="${SOURCE:-/var/www/real3drender/public/media}"
TARGET="${1:?usage: sync-public-media.sh <répertoire_cible> (la cible reçoit <cible>/public/media)}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

[ -d "$SOURCE" ] || { printf '[media] source introuvable : %s\n' "$SOURCE" >&2; exit 1; }

mkdir -p "$TARGET/public"
rsync -a --checksum --delete "$SOURCE/" "$TARGET/public/media/"
printf '[media] synchronisé : %s → %s/public/media\n' "$SOURCE" "$TARGET"

# Vérification immédiate contre le manifeste versionné.
[ -f "$ROOT/docs/public-media-manifest.json" ] || { printf '[media] manifeste absent : docs/public-media-manifest.json\n' >&2; exit 1; }
node "$ROOT/scripts/verify-public-media.mjs" "$TARGET/public/media" "$ROOT/docs/public-media-manifest.json"
