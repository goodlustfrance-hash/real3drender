#!/usr/bin/env bash
#
# DÉPLOIEMENT ATOMIQUE VERROUILLÉ — real3drender
#
# L'INCIDENT QUI A MOTIVÉ CE SCRIPT
#
#   Un déploiement a activé un build AVANT la fin de son écriture : `prerender-manifest.json`
#   n'existait pas encore, le serveur démarrait quand même, et real3drender.com a répondu 502
#   pendant environ deux minutes. Deux causes, toutes deux supprimées ici :
#     1. le code de sortie du build n'était pas attendu ;
#     2. rien ne vérifiait ce qui avait RÉELLEMENT été écrit sur le disque.
#
# CE QUE CE SCRIPT REND IMPOSSIBLE
#
#   - écrire dans le `.next` servi : le build va dans `releases/<horodatage>`, et le script REFUSE
#     de démarrer si le répertoire de build désigne la release active ;
#   - basculer sur un build incomplet : la bascule n'a lieu que si le build est sorti en 0 ET si la
#     garde (scripts/verify-release.ts) confirme que TOUS les fichiers déclarés par Next existent,
#     sont non vides et lisibles ;
#   - laisser une version cassée en ligne : après redémarrage, les deux domaines doivent répondre
#     200, sinon retour arrière automatique sur la release précédente.
#
# POURQUOI `.next` DEVIENT UN LIEN SYMBOLIQUE
#
#   Remplacer un répertoire, c'est deux opérations (`mv` puis `mv`) et donc un instant sans `.next`.
#   Remplacer un LIEN, c'est un seul `rename(2)` — atomique au sens du noyau : à tout instant,
#   `.next` désigne soit l'ancienne release, soit la nouvelle, jamais rien d'autre. Vérifié :
#   Next.js 16.3.3 sert normalement avec un `.next` symbolique.
#
# Usage :  bash scripts/deploy.sh            (build + bascule + vérification)
#          bash scripts/deploy.sh --rollback (retour immédiat sur la release précédente)
#
# aidarasa.com n'est JAMAIS touché : il est seulement interrogé, pour prouver qu'il reste en ligne.

set -Eeuo pipefail

ROOT="${ROOT:-/var/www/real3drender}"
APP="${APP:-real3drender}"
# Les releases vivent À LA RACINE du projet, et c'est une contrainte, pas un goût : `tsconfig.json`
# déclare `.next/types/**/*.ts`, et les chemins que Next écrit dans ces fichiers sont RELATIFS à la
# profondeur du répertoire de build. Une release rangée dans `releases/<id>` est un cran plus bas que
# `.next` : lue à travers le lien, elle remonte un niveau de trop et le build suivant échoue sur
# « Cannot find module ../../../src/app/... ». À profondeur égale, les deux chemins coïncident.
RELEASE_PREFIX="$ROOT/.release-"
BUILD_DIR="$ROOT/.next-build"
LINK="$ROOT/.next"
KEEP="${KEEP:-3}"
HEALTH=("https://real3drender.com/" "https://aidarasa.com/")
LOCK="$ROOT/.deploy.lock"

log()  { printf '\033[1m[deploy]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[deploy] ÉCHEC\033[0m %s\n' "$*" >&2; exit 1; }

# --- verrou : deux déploiements simultanés se marcheraient dessus -----------------------------
exec 9>"$LOCK"
flock -n 9 || fail "un déploiement est déjà en cours ($LOCK)"

# --- où pointe la version actuellement servie -------------------------------------------------
current_release() { [ -L "$LINK" ] && readlink -f "$LINK" || true; }

# BASCULE ATOMIQUE : création d'un lien temporaire, puis rename(2) par-dessus l'ancien.
# `mv -T` est indispensable — sans lui, mv déposerait le lien À L'INTÉRIEUR du répertoire cible.
point_to() { bash "$ROOT/scripts/swap-release.sh" "$LINK" "$1"; }

healthy() {
  local url code
  for url in "${HEALTH[@]}"; do
    code=""
    for _ in $(seq 1 30); do
      code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$url" || true)
      [ "$code" = "200" ] && break
      sleep 1
    done
    [ "$code" = "200" ] || { log "  $url → $code"; return 1; }
    log "  $url → 200"
  done
  return 0
}

rollback_to() {
  local previous="$1"
  [ -n "$previous" ] && [ -d "$previous" ] || fail "aucune release précédente : retour arrière impossible, $LINK laissé en l'état"
  log "RETOUR ARRIÈRE vers $(basename "$previous")"
  point_to "$previous"
  pm2 restart "$APP" --update-env >/dev/null
  healthy && log "retour arrière réussi — la version précédente est en ligne" \
          || fail "la version précédente ne répond pas non plus : intervention manuelle requise"
}

PREVIOUS="$(current_release)"

if [ "${1:-}" = "--rollback" ]; then
  # La release précédente est la plus récente qui n'est pas celle servie.
  target="$(find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name '.release-*' -not -path "$PREVIOUS" -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -1 | cut -d' ' -f2-)"
  rollback_to "$target"
  exit 0
fi

ID="$(date -u +%Y%m%dT%H%M%SZ)"
NEW="$RELEASE_PREFIX$ID"

# GARDE-FOU N°1 : on ne construit JAMAIS dans la release servie.
[ -e "$NEW" ] && fail "$NEW existe déjà"
[ "$BUILD_DIR" = "$PREVIOUS" ] && fail "le répertoire de build désigne la release servie"
[ "$(readlink -f "$BUILD_DIR" 2>/dev/null)" = "$(readlink -f "$LINK" 2>/dev/null)" ] && fail "le répertoire de build désigne la release servie"
rm -rf "$BUILD_DIR"

# LES DÉPENDANCES SUIVENT LE CODE. Un commit qui ajoute un paquet (package-lock.json) échouait au
# build — « Module not found » — tant que personne n'avait pensé à l'installer à la main sur le
# serveur. L'installation n'a lieu que si le verrou a changé depuis la dernière ; `npm install`
# AJOUTE ce qui manque sans vider node_modules, que la version servie continue d'utiliser.
LOCK_STAMP="$ROOT/node_modules/.deployed-lock.sha256"
lock_hash="$(sha256sum "$ROOT/package-lock.json" | cut -d' ' -f1)"
if [ "$(cat "$LOCK_STAMP" 2>/dev/null || true)" != "$lock_hash" ]; then
  log "package-lock.json a changé → installation des dépendances"
  ( cd "$ROOT" && npm install --no-audit --no-fund ) || fail "l'installation des dépendances a échoué — rien n'a été basculé"
  # `npm install` peut réécrire le verrou (métadonnées) : c'est celui du dépôt qui fait foi.
  ( cd "$ROOT" && git checkout -- package-lock.json 2>/dev/null ) || true
  printf '%s\n' "$lock_hash" > "$LOCK_STAMP"
fi

# Le nom du répertoire de BUILD est fixe (`.next-build`) et non horodaté : Next ajoute une entrée
# `<distDir>/types/**/*.ts` à tsconfig.json À CHAQUE build. Avec un nom horodaté, ce fichier
# grossirait d'une paire d'entrées par déploiement, dont la plupart pointeraient vers des releases
# supprimées. Le renommage qui suit est instantané — même système de fichiers, même profondeur.
log "build isolé → .next-build (la version servie n'est pas touchée)"
build_code=0
( cd "$ROOT" && NEXT_DIST_DIR=".next-build" npm run build ) || build_code=$?

# GARDE-FOU N°2 : code de sortie du build.
if [ "$build_code" -ne 0 ]; then
  rm -rf "$BUILD_DIR"
  fail "le build s'est terminé en $build_code — rien n'a été basculé"
fi

mv "$BUILD_DIR" "$NEW"

# GARDE-FOU N°3 : ce qui a réellement été écrit. C'est CE contrôle qui manquait le jour de l'incident.
log "vérification des artefacts de $(basename "$NEW")"
if ! ( cd "$ROOT" && node --experimental-strip-types scripts/verify-release.ts "$NEW" ); then
  rm -rf "$NEW"
  fail "release incomplète — rien n'a été basculé, la version en ligne est inchangée"
fi

# --- bascule ------------------------------------------------------------------------------------
if [ -L "$LINK" ]; then
  log "bascule atomique vers $(basename "$NEW")"
  point_to "$NEW"
elif [ -d "$LINK" ]; then
  # Première exécution : le `.next` historique est un vrai répertoire. Il devient une release à
  # part entière (donc disponible pour un retour arrière), et `.next` devient un lien — après quoi
  # toutes les bascules suivantes sont un simple rename.
  PREVIOUS="$RELEASE_PREFIX""legacy-$ID"
  log "migration : le .next historique devient $(basename "$PREVIOUS"), puis .next devient un lien"
  mv "$LINK" "$PREVIOUS"
  ln -s "$NEW" "$LINK"
else
  log "aucun .next : création du lien vers $(basename "$NEW")"
  ln -s "$NEW" "$LINK"
fi

log "redémarrage PM2 ($APP)"
pm2 restart "$APP" --update-env >/dev/null

log "vérification HTTP"
if ! healthy; then
  log "la nouvelle version ne répond pas"
  rollback_to "$PREVIOUS"
  exit 1
fi

log "en ligne : BUILD_ID $(cat "$NEW/BUILD_ID")"

# --- ménage : on conserve les $KEEP plus récentes, dont la servie et la précédente ---------------
mapfile -t old < <(find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name '.release-*' -printf '%T@ %p\n' | sort -rn | tail -n +$((KEEP + 1)) | cut -d' ' -f2-)
for directory in "${old[@]:-}"; do
  [ -n "$directory" ] && [ "$directory" != "$PREVIOUS" ] && [ "$directory" != "$NEW" ] || continue
  log "suppression de l'ancienne release $(basename "$directory")"
  rm -rf "$directory"
done

log "terminé."
