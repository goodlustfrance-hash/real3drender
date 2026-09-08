#!/usr/bin/env bash
#
# BASCULE ATOMIQUE D'UNE RELEASE — appelé par scripts/deploy.sh, isolé pour être testable.
#
#   swap-release.sh <lien .next> <répertoire de release>
#
# Remplacer un RÉPERTOIRE demande deux opérations (`mv` l'ancien, `mv` le nouveau) : entre les deux,
# `.next` n'existe pas, et toute requête servie à cet instant échoue. Remplacer un LIEN est un seul
# `rename(2)` : le noyau garantit qu'à chaque instant `.next` désigne soit l'ancienne release, soit
# la nouvelle. C'est la différence entre « presque instantané » et « atomique ».
#
# Deux détails qui ont l'air cosmétiques et ne le sont pas :
#   - `mv -T` : SANS lui, `mv lien répertoire` déposerait le lien À L'INTÉRIEUR du répertoire cible
#     au lieu de le remplacer — la bascule semblerait réussir et ne servirait rien ;
#   - le refus si `.next` est un vrai répertoire : c'est à la migration, une fois, de le convertir
#     en lien (voir deploy.sh) — jamais à la bascule, qui doit rester une opération unique.
set -Eeuo pipefail

LINK="${1:?usage: swap-release.sh <lien> <release>}"
TARGET="${2:?usage: swap-release.sh <lien> <release>}"

[ -d "$TARGET" ] || { echo "swap-release: $TARGET n'est pas un répertoire de release" >&2; exit 2; }
if [ -e "$LINK" ] && [ ! -L "$LINK" ]; then
  echo "swap-release: $LINK est un répertoire réel, pas un lien — la bascule atomique exige un lien" >&2
  exit 3
fi

TEMPORARY="$LINK.swap.$$"
ln -sfn "$TARGET" "$TEMPORARY"
mv -T "$TEMPORARY" "$LINK"
