# Rendu professionnel V1 — contrôle et preuve locale

## Audit limité au panneau Rendu

Valeurs observées dans la dernière archive réelle (19:17:00 UTC, 08/09/2026).
Les réglages actuellement non soumis d’un navigateur ne sont pas observables côté serveur.

| Option UI | Valeur archivée | Effet réel / correction V1 |
|---|---|---|
| Vue actuelle / vues nommées | axonometric, caméra réelle FOV 38° | Déplace la caméra via les contrôles existants ; RGB et caméra réelle capturés au clic. |
| Recentrer / Mémoriser | action, sans valeur de rendu | Contrôles caméra existants ; pas un paramètre provider. |
| Ancienne ambiance/mise en situation | tropical-palms | Le backend utilisait seulement le nom et une consigne générique, pas l’instruction détaillée. Cartes remplacées par les six presets éditables. |
| Saison | Été | Capture Studio et description de saison du snapshot dans le prompt initial éditable. |
| Ambiance Studio | Coucher de soleil / Chaud, 2800 K | Lumière de la capture et texte snapshot. Le preset précise l’ambiance souhaitée pour la sortie. |
| Source IA | Crédits | Sélection effective des credentials et du mécanisme existant de facturation ; aucun changement crédits. |
| Provider | OpenRouter | Résolution effective du fournisseur, aucune bascule silencieuse ajoutée. |
| Modèle | google/gemini-3-pro-image | Identifiant envoyé au provider. |
| Qualité | high, cible 1536 × 807 | OpenRouter recevait une demande textuelle de dimensions. V1 l’ajoute aussi aux adapters génériques ; fal depth a image_size natif. UI ne promet plus une résolution/rapidité garantie. |
| Générer / Variante | action | Même capture Studio, prompt édité transmis en finalPrompt, verrou système indépendant. |
| Modifier ce rendu | instruction facultative | Ajoute l’instruction au prompt final ; référence toujours Studio, lignage du rendu sélectionné conservé. Ancien exemple « ajouter un palmier » supprimé. |
| Versions / historique / télécharger / supprimer / vidéo | actions | Chemins existants de consultation, fichiers, suppression ou ouverture vidéo ; pas des paramètres photoréalistes. Aucune action exécutée pendant ce ticket. |

Les six presets jour/golden hour/piscine/façade/jardin/nuit contiennent prompt positif,
contraintes négatives, ambiance, matériaux, paysage, sol, façade et fidélité. Champs
modifiables, duplication indépendante, renommage et remise aux valeurs du catalogue.
Les presets sont enregistrés dans localStorage par projet/navigateur ; une erreur de
stockage est signalée. Pas de synchronisation de presets entre appareils annoncée.

Paysage : conforme/méditerranéen/luxuriant/minimal. Sol : gazon/gravier/pierre/scène.
Façade : enduit blanc/pierre claire/béton peint/matériau Studio. Ces valeurs produisent
réellement des phrases distinctes dans le prompt. Elles ne transforment aucune géométrie.
Les vues piscine/façade des presets sont des intentions de finition, pas un déplacement
caméra implicite : seules les commandes Point de vue modifient le cadrage.

Le prompt utilisateur composé est visible et éditable ; une édition manuelle peut
remplacer les instructions proposées. Un changement d’options recalcule le texte.
Le système non éditable est toujours transmis séparément à OpenRouter/Google et
préfixé au prompt pour les adapters sans rôle système natif. Il interdit les changements
architecturaux et les aspects béton brut/désert sauf demande explicite pour ces matériaux.
Ce verrou textuel n’est pas un conditionnement géométrique natif garanti.

## Dernière vraie paire Villa Mimoun

Job 3a1b8e42a3b76fbb2970c068fdcaa9321d9dc0bba6997ddb1d540891b5cb928e.
Source Studio 1467 × 771, capturée le 08/09/2026 à 19:17:00.977 UTC.
Output OpenRouter google/gemini-3-pro-image. SHA-256 source vérifié ; métriques
rejouées localement et identiques à l’archive, sans nouvel appel provider.

| Catégorie | Contours manquants >2 px | Distance moyenne (px à 512 × 269) |
|---|---:|---:|
| Silhouette | 60,1 % | 4,00 |
| RDC | 54,4 % | 3,49 |
| Étage | 28,7 % | 2,06 |
| Ouvertures | 44,4 % | 2,97 |
| Piscine | 32,1 % | 1,82 |
| Terrasses | 70,0 % | 4,53 |
| Clôture | 36,2 % | 2,62 |

Toutes ces catégories dépassent 20 %. Verdict shadow : ARCHITECTURE_DERIVED,
affiché « Architecture dérivée » dans l’historique. Il reste non bloquant.
Ratio : écart absolu 0,009729, sous le seuil 0,01. L’examen des deux images révèle
pourtant un fort zoom/recadrage, avec clôture et végétation coupées en bord d’image.
La pose caméra n’est pas mesurée : le ratio seul est trop permissif. Les scores sont
des correspondances de contours, pas des erreurs d’emprise en mètres ni une preuve
sémantique indépendante. La toiture est non mesurable (zéro échantillon).

L’apparence brute et sableuse existe déjà partiellement dans le RGB de la scène ;
le provider l’a interprétée comme béton et terrain désertique. La consigne de finition
premium et les contrôles explicites répondent à cette ambiguïté sans changer le Studio.

Ne pas ajuster 20 % sur cette seule paire négative : conserver le shadow, compléter
ultérieurement avec des paires fidèles pour évaluer les faux rejets. « Conforme » ne
peut pas être attribué par un simple ACCEPTED expérimental : affichage « À vérifier ».

## Vérification

Cinq tests ciblés : les trois tests shadow existants et deux tests professionnels
(presets/prompt/provider simulé ; rejeu de la vraie paire locale). Aucun appel IA,
aucune modification d’archive, aucune reconstruction, aucun déploiement.
Le test réel est volontairement local et nécessite cette archive ; il n’est pas ajouté
à la suite portable. Les interactions navigateur ont ensuite été vérifiées (voir ci-dessous).


## Validation navigateur avant déploiement — 08/09/2026

Chromium réel, copie isolée de l’application et de Villa Mimoun, compte local de test,
sans clés fournisseur. Trois tests ciblés passent :
1. Six presets, sélection et prompt, édition, duplication indépendante, renommage,
   reset et conservation des presets après rechargement.
2. Les quatre valeurs de chaque contrôle paysage/sol/façade sont retrouvées dans
   les POST réels du navigateur, interceptés avant le backend. Prompt final édité,
   modèle et qualité transmis ; RGB/caméra/guides présents. Le provider réel avec
   transport simulé réinjecte LOCK_SYSTEM même après suppression de ce texte du
   prompt utilisateur. Cinq POST interceptés, zéro appel réseau au fournisseur.
3. Champs et boutons lisibles à 1440, 390 et 320 px, sans débordement horizontal
   du panneau. Captures inspectées ; aucune exception JavaScript navigateur.

Bug UI constaté avant correction : champs/boutons des presets sans styles dédiés,
libellés et contrôles confondus, particulièrement sur mobile. Correction limitée
à la disposition, aux bordures, à l’espacement, au focus et à la taille du texte
sous .professional-render-controls. Aucun changement de fonctionnement du rendu.
TypeScript validé. Script de preuve local : /tmp/r3d-ui-validation/browser-tests.cjs.
Captures : /tmp/r3d-ui-1440-after.png, /tmp/r3d-ui-390-after.png,
/tmp/r3d-ui-320-after.png. L’indicateur d’échec de sauvegarde visible dans le compte
local provient de l’interception volontaire de tous les POST du test.
