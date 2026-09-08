# Sélection Depositphotos proposée — cartes de démarrage

Ce document ne contient que des **propositions**. Conformément à la consigne :

- aucun identifiant Depositphotos n'a été demandé ;
- aucun mot de passe n'est stocké nulle part dans ce dépôt ;
- aucune connexion au compte Depositphotos n'a été tentée ;
- **aucun fichier Depositphotos n'a été téléchargé.**

Seules les pages publiques de recherche ont été consultées, comme n'importe quel visiteur, pour
relever la référence exacte et l'aperçu public de chaque image. Le téléchargement des fichiers
haute définition revient au propriétaire du compte.

## Ce qui est déjà en production

Les cartes sont **déjà premium** aujourd'hui : elles utilisent les médias Real3DRender existants
quand le bon visuel existait déjà, et quatre photos Pexels sinon (voir `MEDIA-SOURCES.md`). Les
références ci-dessous sont donc un **remplacement facultatif**, pas un préalable. Pour l'appliquer,
il suffit de déposer le fichier téléchargé sous le nom indiqué dans `public/media/tools/` :
aucun changement de code n'est nécessaire.

## Comment déposer un fichier

1. Télécharger la taille **XL / originale** depuis le compte Depositphotos.
2. Le placer à la racine du projet, puis exécuter le recadrage/optimisation :
   `node scripts/optimize-card-media.mjs <fichier-téléchargé> <nom-de-destination>`
   (produit un WebP 1600 × 1067, recadrage centré sur le sujet, jamais d'étirement).
3. Le fichier remplace l'ancien dans `public/media/tools/` et la carte le sert immédiatement.

## Références proposées

### 1. « Importer un plan » → remplacerait `tools/plan-2d.webp`

**Recommandation : ne rien remplacer.** `plan-2d.webp` est produit par le dépôt lui-même
(`scripts/render-demo-plan.mjs`) : c'est le plan de la villa de démonstration « Aurore », avec murs
en coupe, portes et débattements, fenêtres, noms de pièces en français, surfaces, cotations, échelle
et flèche du nord — donc cohérent avec ce que le produit sait réellement lire. Aucune photo de stock
ne peut être aussi juste. Si un visuel photographique est malgré tout souhaité :

| Référence | Aperçu public | Usage prévu |
| --- | --- | --- |
| [Closeup of architectural project — 3696181](https://depositphotos.com/photo/closeup-of-architectural-project-3696181.html) | https://static4.depositphotos.com/1003293/369/i/450/depositphotos_3696181-stock-photo-closeup-of-architectural-project.jpg | Carte « Importer un plan » (`/projets/nouveau`) et « Plan → 3D » (workspace). Plan de niveau technique, pièces numérotées et cotes lisibles. |
| [Architecture plans — 2012642](https://depositphotos.com/photo/architecture-plans-2012642.html) | https://static3.depositphotos.com/1005732/201/i/450/depositphotos_2012642-stock-photo-architecture-plans.jpg | Variante : liasse de plans d'architecte en perspective, plus « métier » mais moins lisible en vignette. |

### 2. « Transformer une pièce » → remplacerait `tools/salon-contemporain.webp`

| Référence | Aperçu public | Usage prévu |
| --- | --- | --- |
| [Modern living room with kitchen — 43903739](https://depositphotos.com/photo/modern-living-room-with-kitchen-43903739.html) | https://st.depositphotos.com/1033308/4390/i/450/depositphotos_43903739-stock-photo-modern-living-room-with-kitchen.jpg | Carte « Transformer une pièce » (`/projets/nouveau`) et « Transformer une photo » (workspace). Salon contemporain réellement aménagé, parquet chaud, mur d'accent sombre, coin repas en enfilade. |
| [Modern living room with wood floor — 7450281](https://depositphotos.com/photo/modern-living-room-with-wood-floor-7450281.html) | https://static7.depositphotos.com/1035257/745/i/450/depositphotos_7450281-stock-photo-modern-living-room-with-wood.jpg | Variante plus claire et plus large, meuble TV et grandes baies. |

### 3. « Produit → Pièce » → remplacerait `tools/produit-piece-premium.webp`

| Référence | Aperçu public | Usage prévu |
| --- | --- | --- |
| [Interior modern white living room decor bright yellow sofa — 252376854](https://depositphotos.com/photo/interior-modern-white-living-room-decor-bright-yellow-sofa-252376854.html) | https://st4.depositphotos.com/13193658/25237/i/450/depositphotos_252376854-stock-photo-interior-modern-white-living-room.jpg | Carte « Produit → Pièce » et « Visualiser mes produits ». **La meilleure des trois pour cet usage** : le canapé jaune est un produit isolé, immédiatement identifiable, et pourtant clairement posé dans une pièce — c'est exactement ce que la carte doit expliquer. |
| [Interior modern living room cozy corner couch — 215958082](https://depositphotos.com/photo/interior-modern-living-room-cozy-corner-couch-215958082.html) | https://st4.depositphotos.com/13193658/21595/i/450/depositphotos_215958082-stock-photo-interior-modern-living-room-cozy.jpg | Variante : canapé d'angle gris au premier plan, pièce lisible derrière. |

## Restriction d'usage (rappel)

Ces médias, une fois déposés, sont utilisables **uniquement** pour : page d'accueil, workspace,
inspirations, cartes d'outils, paysages, démonstrations marketing, posters vidéo, fonds d'ambiance.

Ils ne doivent **jamais** être versés dans la bibliothèque d'assets redistribuables aux utilisateurs
(`public/models/`, catalogue commun, produits vendeurs) : la licence Depositphotos couvre un usage
marketing par Real3DRender, pas la redistribution du fichier à des tiers.
