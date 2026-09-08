# Collecte des rendus en shadow mode

La frame RGB vient du canvas Studio et de la caméra active au lancement. Le snapshot
conserve position, cible et FOV ; les guides conservent matrices de projection/world,
near/far et résolution. Profondeur, normales et segmentation sont capturées hors écran
sur la même scène, sans modifier sa géométrie. Les matériaux sont restaurés après capture.

Avant le provider, une archive exclusive par utilisateur/projet/requestId conserve la
source exacte avec SHA-256 vérifié à la relecture. Le provider reçoit une copie de cette
source. Sa sortie brute puis les métriques sont archivées dans le même job. L’historique
conserve renderJobId/sourceHash et le résumé de validation. Le téléchargement des preuves
est authentifié et limité au propriétaire. Leur taille entre dans le stockage du compte.

## Guides réellement transmis

Le provider actuel des derniers rendus Villa Mimoun est OpenRouter,
`google/gemini-3.1-flash-image`. Il reçoit une image RGB et les instructions textuelles
système/utilisateur. Aucun depth, normals ou segmentation ne lui est transmis ; aucun
conditionnement géométrique natif, strength ou denoise n’est utilisé sur ce chemin.
Les dimensions demandées ne garantissent pas celles retournées par ce modèle.

Les adapters génériques utilisent aussi le RGB seul. La branche explicitement sélectionnée
`fal-ai/flux-control-lora-depth/image-to-image` transmet RGB + profondeur avec contrôle natif
(strength 0.2, control_lora_strength 1, guidance_scale 3.5). Elle n’est pas sélectionnée
automatiquement et n’a pas été appelée pendant ce ticket. Contrat fournisseur :
https://fal.ai/models/fal-ai/flux-control-lora-depth/image-to-image/api

Les normales et la profondeur sont archivées et vérifiées en dimensions ; la segmentation
sert à extraire les contours de référence pour la validation après génération.

## Mesure expérimentale, sans blocage

`architectureValidation.mode = "shadow"` accompagne chaque résultat. Le verdict potentiel
ACCEPTED/REJECTED n’est pas une certification : `calibrated = false`. Un défaut de capture,
d’archivage ou de mesure laisse le résultat provider accessible ; les erreurs d’archive
sont signalées par archiveErrors, les mesures absentes par status unavailable/verdict null.
Un requestId déjà archivé reste refusé pour éviter une deuxième dépense du même job.

Les contours de segmentation sont comparés aux gradients de luminance de la sortie :
silhouette bâtiment, RDC, étage, ouvertures, piscine, terrasses et clôture séparément.
Comparaison à 512 pixels maximum, tolérance 2 pixels, divergence potentielle si plus de
20 % des contours manquent dans une classe ayant au moins 12 échantillons. Les classes
sans échantillons ne sont pas mesurables. Le ratio de cadrage est mesuré ; la pose caméra
générée n’est pas vérifiée. Une superposition cyan/rouge expose les correspondances/écarts.
Les textures et ombres peuvent créer de faux contours : ce seuil reste à calibrer.

Aucun résultat provider réussi n’est bloqué, masqué ou remboursé par cette mesure.
Le mécanisme existant de réservation/commit/libération des crédits reste inchangé.
Le panneau affiche uniquement le mode d’observation et permet de consulter les preuves.

## Validation et première paire réelle

Les trois tests ciblés de tests/render-shadow.test.ts couvrent succès pour les deux verdicts,
absence/échec des preuves sans blocage, crédits, intégrité SHA-256, isolation des archives,
restauration après échec GPU simulé et contrat RGB du provider avec réseau simulé.
Ils utilisent des images synthétiques, sans appel IA et sans capture WebGL réelle.

Les deux anciens rendus Villa Mimoun du 8 septembre 2026 ne possèdent pas leur frame source
et ne permettent donc pas une comparaison exacte rétroactive. Aucune paire réelle n’est
encore validée. Le prochain rendu volontaire de l’utilisateur collectera automatiquement
sa paire ; aucune génération payante ni reconstruction n’est lancée par ce ticket.
La fidélité architecturale et le seuil restent PARTIELS en attente de ces preuves.
