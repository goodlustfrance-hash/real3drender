> Suite qualité visuelle et tactile : [rapport du 16 septembre](ATELIER_QUALITE_VISUELLE_2026-09-16.md), [comparaisons locales](http://localhost:3002/revue-livraison/atelier-qualite.html).

> Suite du retour visuel : [intégration et preuves du 15 septembre](ATELIER_VISUEL_2026-09-15.md), [galerie locale](http://localhost:3002/revue-livraison/atelier-visuel.html). Ce document conserve l’état précédent.

# Reprise atelier et cadrage — 15 septembre 2026

**Micro-ticket validé en preview ; conformité exhaustive au cahier : PARTIEL.**

## État retrouvé et préservé

HEAD initial `ccd4535`, branche `fix/integrated-review`. Aucun fichier suivi modifié au départ ; les anciens builds et liens de galerie non suivis ont été conservés. Aucun build actif au début de la reprise. Les previews existants ont été conservés, sauf le seul processus 3002 remplacé après vérification de son PID et de son répertoire. Aucun nouveau projet créé, aucune modification du plan ni des éditions des projets de validation.

Le cahier et la capture IKEA sont conservés dans `docs/references/atelier3d/`. Ils ont été lus et la capture examinée. Le rapport historique `ATELIER-COMPLETE.md` précède leur récupération : son constat de références absentes est obsolète. La passe de 13:11 (`browser/atelier-conformity-proof.json`) avait déjà réussi sur rectangle, L et maison, avec export automatique, Undo/Redo et rechargement exact ; elle n'a pas été rejouée inutilement.

## Correction finale

`e21fc2a` avait déjà ajouté le cadrage sur le polygone réel, en coupe et en intérieur, et la conservation de l'atelier. `1610baa` avait réservé les rangées d'actions. La reprise a constaté à 390 px que leur hauteur débordait encore sur le panneau : la barre de présentation interceptait le clic sur « Fait ».

Le commit `39372b4b2bfe9e4c166810d17ac7b80758dc4c92` corrige uniquement le CSS mobile : hauteur réservée au contenu de scène, hauteur intrinsèque du canvas neutralisée dans le calcul flex, panneau inférieur réductible et défilant. Le cadrage, la géométrie et les données restent inchangés. La scène peut être agrandie avec « Masquer les réglages ».

## Preuves et validation successive

- Preuves acquises avant reprise : 26 tests ciblés réussis dans `atelier-conformity-targeted-tests.log`, dont les contrôles de caméra disponibles séparément dans `atelier-camera-tests.log` ; pas de nouvelle suite globale.
- Défaut mobile reproduit par clic réel, puis correctif essayé dans la page. Ces essais intermédiaires ne valent pas validation du build final.
- Premier build interrompu par signal (code 143), conservé dans `build-atelier-mobile.log`. Relance seule après constat d'arrêt, build optimisé et TypeScript réussis (`build-atelier-mobile-retry.log`, code 0). Aucun build concurrent ni compilation dans un dossier actif.
- Dernière passe sur le vrai build, **sans CSS injecté**, en 1440, 1280 et 390 × 900 : sélection de pièce, travail/intérieur automatiques, masquage/réouverture du panneau, catalogue cuisine, propriétés jusqu'aux derniers champs, « Fait », retour maison. À 390 px, « Fait » et retour maison sont activés par événements tactiles Playwright. Aucun débordement horizontal.
- Export PNG WebGL téléchargé à 1440 px depuis la vue intérieure automatique, sans déplacement manuel de caméra ni retouche. `browser/atelier-resume-house-export.png`.
- Plan et document d'éditions identiques avant/après ; aucune erreur page et aucune tentative de génération payante. `browser/atelier-resume-responsive-proof.json`.
- Les 670 fichiers TS/TSX/CSS source sont identiques entre le worktree, la copie compilée et la copie preview. Diff CSS vérifié. Pas d'ESLint CSS revendiqué.

## Accès actuel

- Preview : http://localhost:3002
- Maison : http://localhost:3002/projets/faab6308-0d16-4856-b487-9abb60e55b58
- Rectangle : http://localhost:3002/projets/25032af7-01ca-43f8-bc3a-3d15493e741b
- L : http://localhost:3002/projets/e1005bc4-72fe-44d1-a446-51a2a1ec660f
- Galerie actualisée : http://localhost:3002/revue-livraison/atelier-reprise.html
- Tunnel depuis le nouvel ordinateur : `ssh -N -L 3002:127.0.0.1:3002 real3d@real3drender.com`.

Répertoire servi `/tmp/real3d-atelier-browser`, build `.next-atelier-mobile-preview`, identifiant `ZVUBnxMBGB09Nnq5mGT7w`. Lanceur `serve-mobile.mjs`, à réutiliser seulement si le port est libre. Les identifiants du compte éphémère restent dans le fichier privé existant, jamais dans la galerie. `atelier-mobile-preview-process.json` identifie le lanceur ; les anciens marqueurs `preview-conformity.json` décrivent une tentative antérieure, pas le serveur actuel.

## Portée et limites

Les parcours rectangle/L, menuiseries, mobilier, GLB personnel, cuisine, matériaux, Undo/Redo et persistance conservent leurs preuves antérieures. Le cadrage de la pièce importée complexe et les commandes responsive disposent des preuves ci-dessus. Les captures montrent des présentations WebGL, pas du photoréalisme.

Cette reprise n'est ni un audit complet du cahier, ni la certification de toutes les formes de pièces ou de toute la maison DWG. Les réserves architecturales existantes restent ouvertes. Le mobile est émulé sur Chromium serveur, sans mesure de performance sur téléphone physique. Aucun appel payant, déploiement, push, modification de production ou intervention sur aidarasa.
