<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->


# Règles permanentes Real3DRender

- Repo production : `/var/www/real3drender`.
- Next.js 16.3.3.
- Production : https://real3drender.com
- PM2 : `real3drender`, port 3001.
- Ne jamais toucher `aidarasa.com`.
- Ne jamais lire, afficher ou modifier les secrets de `.env` sans demande explicite.
- Un seul micro-ticket à la fois.
- Pas d’audit global.
- Pas de refactor hors périmètre.
- Pas de full test suite sauf demande explicite.
- Tests ciblés uniquement.
- Ne jamais annoncer DONE si un critère n’est pas réellement prouvé.
- Si incomplet : annoncer PARTIEL.

## Déploiement

- Ne jamais construire dans le `.next` actif.
- Déploiement uniquement via `npm run deploy`.
- Rollback uniquement via `npm run deploy:rollback`.
- Le système de release atomique existant ne doit pas être réécrit sans bug démontré.

## Villa Mimoun — invariants validés

- 206 murs.
- 38 ouvertures.
- 3 FacadeSpan.
- 1 escalier.
- RDC / étage recalés architecturalement.
- Terrain, piscine, terrasses, clôture et végétation existent.
- Clôture distincte des murs bâtiment.
- Palmiers premium déterministes déjà optimisés.
- Ne jamais déplacer/recréer ces éléments pour faire passer un test.

## Villa Oasis

- Vrai PDF raster : 33 pages.
- Upload >10MB corrigé.
- OCR local `tesseract.js`.
- Classification automatique des pages déjà fonctionnelle.
- Ne pas remplacer l’OCR local par une API payante.

## IA / crédits

- Aucun appel IA silencieux.
- Respecter les confirmations existantes avant tout appel payant.
- Ne jamais exposer les clés API.

## Méthode pour chaque futur ticket

- Lire les consignes existantes et vérifier `git status` avant toute modification.
- Inspecter uniquement les fichiers nécessaires.
- Préserver les invariants existants.
- Mesurer avant/après quand pertinent.
- Rapport final court.
