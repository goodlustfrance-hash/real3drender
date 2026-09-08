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

- Murs source/bruts actuels : 204 (160 RDC + 44 étage), conservés dans `plan.architecturalSources.registered.walls`.
- CanonicalWall : 186 dans `plan.walls`, couvrant les 204 identifiants source ; compteur Studio : 186 via `plan.walls.length` (186 murs consommés par `buildSceneModel`).
- 206 murs : ancien chiffre documentaire, pas le nombre brut actuel ; ne pas rétablir artificiellement ce total.
- Ouvertures : 39 canoniques, 38 non ambiguës, 30 découpables 3D et comptées dans l’UI du plan ; 38 fiches de menuiserie distinctes de ces compteurs.
- B-3 étage sans hauteur : aucune découpe ; FacadeSpan B-3 RDC conservé. B-4 composée de 7 m (3 + 4), mur hôte de 4,20 m : refus 3D maintenu.
- 3 FacadeSpan.
- 1 escalier.
- RDC / étage recalés architecturalement.
- Terrain, piscine, terrasses, clôture et végétation existent.
- Clôture distincte des murs bâtiment.
- Palmiers premium déterministes déjà optimisés.
- Ne jamais déplacer/recréer ces éléments pour faire passer un test.

### Candidat local façades (non appliqué en production)

- `docs/evidence/villa-mimoun-facade-resolution.json` prépare une couche documentaire : composant bas B-4 de 3 m, représentation B-5, escalier extérieur, garde-corps et finitions.
- Cette couche porte le candidat à 31 découpes et deux escaliers ; les 204/186 murs, 39 ouvertures canoniques, l'escalier intérieur et le site source restent inchangés.
- La couche `multiSourceOpeningEvidence` réconcilie maintenant B-4 (3 + 4 m, nomenclature 7 m prioritaire sur façade 7,05 m) et B-5 (largeur 4,10 m, jambages documentaires). Les mesures source restent conservées ; la représentation composée traverse les hôtes RDC/étage sans modifier leurs axes.
- Ces données sont candidates : les vues et sondes de maçonnerie sont contrôlées dans une copie locale isolée. Aucun déploiement ni remplacement du projet de production n'est implicite. La complétude globale du dossier reste distincte de la validation des ouvertures.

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
