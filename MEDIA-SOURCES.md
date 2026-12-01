# Sources des médias — public/media/home/

Tous les médias ci-dessous proviennent de Pexels (https://www.pexels.com), sous la
[licence Pexels](https://www.pexels.com/license/) : usage commercial autorisé, aucune
attribution requise, aucune revente non modifiée, aucune implication d'un partenariat
ou d'une marque, licence vérifiée le 2026-08-29 avant tout téléchargement.

Sélection volontairement restreinte à 1 vidéo + 5 images (aucun média superflu),
optimisée pour le web (H.264 faststart pour la vidéo, WebP pour les images).

| Fichier livré | Source Pexels | Auteur | Licence |
|---|---|---|---|
| `hero-interior.mp4` (vidéo, transcodée : muette, 1920×1080, H.264, faststart) | [Modern Luxury Interiors with Spacious Design](https://www.pexels.com/video/modern-luxury-interiors-with-spacious-design-31617692/) | Ethan Raven ([@ravenpiks](https://www.pexels.com/@ravenpiks/)) | Licence Pexels |
| `hero-poster.webp` (image de repli, extraite de la vidéo ci-dessus) | idem | idem | Licence Pexels |
| `showcase-render.webp` (image, extraite de la vidéo ci-dessous) | [Modern House Interior](https://www.pexels.com/video/modern-house-interior-5744424/) | Abdullah \| 4K ([@abdullah-4k-3868354](https://www.pexels.com/@abdullah-4k-3868354/)) | Licence Pexels |
| `showcase-living.webp` | [Living Room with Television](https://www.pexels.com/photo/living-room-with-television-13722886/) | Bilal Mansuri ([@perqued](https://www.pexels.com/@perqued/)) | Licence Pexels |
| `showcase-materials.webp` | [Marble Stone in Close Up](https://www.pexels.com/photo/marble-stone-in-close-up-4709482/) | Karola G ([@karola-g](https://www.pexels.com/@karola-g/)) | Licence Pexels |
| `professional-interior.webp` | [Modern Glass Facade of Urban Architecture at Night](https://www.pexels.com/photo/modern-glass-facade-of-urban-architecture-at-night-30092263/) | Arpan Bhatia ([@arpan-bhatia-3130906](https://www.pexels.com/@arpan-bhatia-3130906/)) | Licence Pexels |
| `seller-interior.webp` | [Stylish Interior Design of Modern Living Room in Furniture Showroom](https://www.pexels.com/photo/stylish-interior-design-of-modern-living-room-in-furniture-showroom-6969830/) | Max Vakhtbovych ([@artbovich](https://www.pexels.com/@artbovich/)) | Licence Pexels |
| `demo-plan-2d.webp` (démonstration "Plan → 3D → Rendu", étape "PASSE FINALE PRODUIT") | [House Floor Plan](https://www.pexels.com/photo/house-floor-plan-271667/) | Pixabay ([@pixabay](https://www.pexels.com/@pixabay/)) | Licence Pexels |
| `demo-scene-3d.webp` (démonstration "Plan → 3D → Rendu") | [A 3D Rendering of a Modern House](https://www.pexels.com/photo/a-3d-rendering-of-a-modern-house-12713156/) | Bilal Mansuri ([@perqued](https://www.pexels.com/@perqued/)) | Licence Pexels |
| `kitchen-interior.mp4` (vidéo, homepage, HD non transcodée — ffmpeg indisponible dans cet environnement) | [Modern Kitchen Interior Design](https://www.pexels.com/video/modern-kitchen-interior-design-15887128/) | Curtis Adams ([@curtis-adams-1694007](https://www.pexels.com/@curtis-adams-1694007/)) | Licence Pexels |

## Non retenus

`modern-luxury-apartment-interior-design-37674127` et
`modern-luxury-apartment-interior-view-37674124` (les deux références Pexels du même
auteur, Sajjad Hossen) sont au format portrait (1080×1920) — écartées, un fond de hero
a besoin d'un format paysage. La source alternative Mixkit n'a pas été utilisée : les
résultats Pexels couvraient déjà largement le besoin (1 vidéo + 5 images), inutile
d'ajouter une seconde source pour une sélection volontairement restreinte.

## Réutilisations (étape "PRIORITÉ ABSOLUE — REFONTE VISUELLE VISIBLE")

Aucun nouveau média n'a été ajouté pour cette passe (une piste Pexels supplémentaire —
"Modern Luxury Home Exterior with Landscape", vidéo 37544730 — a été évaluée puis écartée :
seul un fichier de 34,8 Mo était accessible sans droits d'API, trop lourd pour un fond de
section sans outil de transcodage disponible dans cet environnement). Les 2 vidéos existantes
sont donc réutilisées à un troisième et quatrième emplacement, toujours sous la même licence
Pexels, jamais présentées comme un contenu différent :
- `hero-interior.mp4` : en plus du hero, utilisée comme fond de la carte "Video Studio" (homepage).
- `kitchen-interior.mp4` : en plus de la tuile "Direction cuisine", utilisée pour le projet démo
  "Vendeur de mobilier" (`/demo/vendeur-mobilier`) et pour l'entrée vidéo du portfolio
  ("Présentation vidéo — Démo", poster réutilisant `showcase-materials.webp` — un poster n'est
  qu'une vignette d'aperçu, pas une capture extraite de la vidéo : aucun outil de décodage vidéo
  n'est disponible dans cet environnement pour en extraire une image réelle).

## Aucun média inventé

Aucun projet client, témoignage ou partenariat n'est représenté par ces médias — ce
sont des intérieurs et une façade génériques, utilisés uniquement pour illustrer
l'ambiance visuelle du produit.

# Sources des textures — public/assets/textures/

Toutes les textures ci-dessous proviennent d'[ambientCG](https://ambientcg.com), sous
licence [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (domaine public :
usage commercial autorisé, aucune attribution requise). Résolution 1K-JPG, jeu de cartes
Color/NormalGL/Roughness (+ Metalness pour Metal063, + AmbientOcclusion pour Fabric061,
Grass004, Gravel023 et Ground037), téléchargées le 2026-08-29 — sauf les trois jeux
extérieurs (Grass004, Gravel023, Ground037), téléchargés le 2026-08-30 pour l'étape
"PASSE CIBLÉE STUDIO 3D" et recompressés en JPEG 1024×1024 — et intégrées au catalogue de matériaux
(`src/lib/3d/material-catalog.ts`) — voir `src/components/3d/materials.ts#customMaterial`
pour le chargement réel (colorSpace sRGB pour la couleur, linéaire pour les autres cartes).

| Dossier | Asset ambientCG | Matériau catalogue |
|---|---|---|
| `wood-095/` | [Wood095](https://ambientcg.com/view?id=Wood095) | Chêne naturel (Bois) |
| `marble-012/` | [Marble012](https://ambientcg.com/view?id=Marble012) | Marbre blanc (Pierre) |
| `tiles-141/` | [Tiles141](https://ambientcg.com/view?id=Tiles141) | Carrelage gris (Carrelage) |
| `concrete-034/` | [Concrete034](https://ambientcg.com/view?id=Concrete034) | Béton brut (Béton) |
| `metal-063/` | [Metal063](https://ambientcg.com/view?id=Metal063) | Acier brossé (Métal) |
| `grass-004/` | [Grass004](https://ambientcg.com/view?id=Grass004) | Gazon naturel / dense / sec (Extérieur) |
| `gravel-023/` | [Gravel023](https://ambientcg.com/view?id=Gravel023) | Gravier (Extérieur) |
| `ground-037/` | [Ground037](https://ambientcg.com/view?id=Ground037) | Terre (Extérieur) |
| `fabric-061/` | [Fabric061](https://ambientcg.com/view?id=Fabric061) | Tissu tissé naturel (Tissu) |
| `roof-clay-tiles/` | [RoofingTiles006](https://ambientcg.com/view?id=RoofingTiles006) | Tuiles terre cuite (Pierre) — téléchargé le 2026-12-01, Color/NormalGL/Roughness/AmbientOcclusion |
| `asphalt-025/` | [Asphalt025C](https://ambientcg.com/view?id=Asphalt025C) | Enrobé (route) (Extérieur) — téléchargé le 2026-12-01, Color/NormalGL/Roughness/AmbientOcclusion ; carte de couleur éclaircie (gain en espace linéaire, moyenne sRGB 0,33 — l'enrobé photographié était presque noir), original conservé sous `color-source.jpg` |
| `sand-080/` | [Ground080](https://ambientcg.com/view?id=Ground080) | Sable (Extérieur) — téléchargé le 2026-12-01, Color/NormalGL/Roughness/AmbientOcclusion |
| `wood-siding/` | [WoodSiding009](https://ambientcg.com/view?id=WoodSiding009) | Bardage bois peint clair (Bois), teinté bois naturel pour les façades — téléchargé le 2026-12-01, Color/NormalGL/Roughness/AmbientOcclusion |

Catégorie "Verre" volontairement laissée vide : aucune texture PBR de verre plat
n'apporte de valeur réelle en rendu (un verre convaincant dépend de la
transparence/réfraction, pas d'une carte couleur) — voir material-catalog.ts.


## Revêtements extérieurs réutilisant une texture déjà présente

Les six autres revêtements de sol extérieur (`Pierre naturelle`, `Bois de terrasse`,
`Béton extérieur`, `Dallage`, et les trois gazons) ne téléchargent AUCUNE texture
supplémentaire : ils réutilisent les jeux déjà en place (Marble012, Wood095, Concrete034,
Tiles141, Grass004) avec une teinte de base et une répétition différentes — une lame de
terrasse EST du bois, une dalle EST du carrelage. Aucune texture n'a été dupliquée sur
disque pour l'occasion.

## Sorties RÉELLES du produit (étape « CONSOLIDATION PRODUIT », points 34/38/48)

Deux médias de la page d'accueil ne sont plus des visuels d'illustration mais de vraies sorties de
Real3DRender, capturées au navigateur pendant la vérification de cette étape :

| Fichier | Nature | Origine |
|---|---|---|
| `public/media/home/real-photo-studio-result.webp` | Image **générée par Photo Studio** | Photo de pièce (`showcase-living.webp`, déjà licenciée ci-dessus) + deux produits du catalogue commun (`asset-sofa-leather-02`, `asset-modern-coffee-table-02`, modèles CC0 Poly Haven) + une zone de destination — un appel réel au fournisseur configuré. |
| `public/media/home/real-studio-exterieur.webp` | **Capture d'écran** du Studio | Scène issue d'un plan DXF importé, panneau d'aménagement extérieur ouvert. |

Ces deux médias sont explicitement badgés « Capture réelle » dans la démonstration Plan → Rendu
(`PlanToRenderDemo.tsx`) ; les deux premières étapes de la même séquence restent, elles, des
visuels d'illustration et ne portent pas ce badge. Cinq captures supplémentaires (Photo Studio,
Studio extérieur, bibliothèque de mobilier, Render Studio, scène 3D) ont été publiées au portfolio
via la console d'administration, marquées `isDemo`.

## Étape « FINAL PRODUCT PASS » — médias produits par Real3DRender

Cette passe a remplacé l'essentiel des visuels d'illustration achetés ailleurs par des **sorties
réelles du produit**. Rien de ce qui suit n'est une photo d'architecture externe.

### `public/media/tools/` — 20 visuels d'outils

Captures WebGL du Studio 3D réel, prises sur les deux projets de démonstration
(« Villa Aurore » pour l'extérieur, « Appartement Lumière » pour l'intérieur), via
`pw/capture-studio.mjs`. Traitement : recadrage du bandeau de vues incrusté dans le canvas,
cadrage 16:10, export WebP. Aucune retouche, aucune composition.

Deux exceptions documentées :

| Fichier | Nature réelle |
|---|---|
| `rendu-avant.webp` | La capture WebGL réellement envoyée au moteur de rendu lors du test du point 30 |
| `rendu-apres.webp` | L'image photoréaliste réellement produite par le fournisseur à partir de cette capture |

### `public/media/paysages/` — 13 vignettes de mise en situation

Toutes dérivées de **la même** capture réelle (`paysagisme.webp`), sur laquelle est appliquée
l'atmosphère de chaque preset (ciel, dominante végétale, sol, chaleur, contraste). Le bâtiment est
rigoureusement identique d'une vignette à l'autre : c'est le message même du point 16 — « le paysage
change, le bâtiment ne change pas ». Ce sont des **indicateurs d'ambiance**, pas des exemples de
résultats, et le panneau le dit explicitement à l'utilisateur.

### `public/assets/thumbnails/` — 61 miniatures de bibliothèque

Régénérées intégralement (`pw/make-thumbs.mjs`) : chaque modèle glTF livré est photographié dans le
même studio virtuel — caméra en trois quarts (azimut 35°, élévation 22°), cadrage automatique
d'après la boîte englobante réelle, fond neutre, lumière douce à trois sources, ombre portée légère.
Aucun réglage n'est écrit par modèle : c'est ce qui rend le langage visuel homogène.

### `public/assets/textures/` — textures PBR CC0

18 nouveaux jeux ambientCG (CC0 1.0, domaine public, usage commercial libre, aucune attribution
requise, modification autorisée), inspectés un par un avant d'être nommés : parquets, marbres,
zellige, terrazzo, onyx, travertin, brique, pavés, plusieurs formats de carrelage.

**Correction d'exposition** (`expose-textures.mjs`) : dix cartes de COULEUR de sol ont reçu une
correction de gain et de gamma. Ces textures sont photographiées à l'ombre ; leur albédo mesuré
était jusqu'à deux fois et demie inférieur à l'albédo réel de la matière, ce qui rendait les
jardins vert-noir quel que soit l'éclairage. L'original de chaque fichier corrigé est conservé à
côté sous `color-source.jpg` — la correction reste vérifiable et réversible. Les cartes normal,
roughness et AO portent des données et n'ont pas été touchées.

### `public/models/` — 7 modèles CC0 supplémentaires

Poly Haven (CC0) : canapé 2 places, tabouret de bar, tabouret bois, table de chevet, lustre, miroir
mural, banc de jardin — 9,4 Mo au total. Les arbres Poly Haven (63 Mo à 205 Mo pièce) ont été
**écartés** : le point 27 interdit les GLB de centaines de méga-octets, et la végétation
procédurale du moteur rend le même service pour une fraction du poids.

### Médias externes encore utilisés

Les vidéos et images Pexels listées plus haut restent en place sur la homepage (hero, bandes
d'ambiance, portraits de cas d'usage) : ce sont des ambiances, jamais des projets présentés comme
produits par la plateforme. Le gros plan de marbre (`showcase-materials.webp`) n'illustre plus
aucun projet ni aucun outil.

---

## Passe « PATCH MÉDIAS PREMIUM » — cartes de découverte

Décision assumée de cette passe : **pour une carte MARKETING, une excellente photographie premium
licenciée vaut mieux qu'une capture low-poly réelle du moteur.** Les captures Real3DRender restent
utilisées partout où elles expliquent une fonction technique (structure, cotes, toiture,
aménagement, cadrage caméra, rendus déjà produits) ou servent de preuve (sorties Photo Studio,
rendus IA). Elles ne servent plus de vitrine commerciale quand elles sont visuellement faibles.

Toutes les images ci-dessous viennent de **Pexels**, sous
[licence Pexels](https://www.pexels.com/license/) : usage commercial autorisé, sans attribution
obligatoire, modification autorisée. Elles sont **téléchargées localement** (aucun hotlink),
recadrées sans déformation au format exact de leur carte, et converties en WebP.

### `public/media/tools/` — aperçus d'outils

| Fichier | Outil | Source |
| --- | --- | --- |
| `jardin.webp` | Jardin | pexels.com/photo/11871257 |
| `piscine.webp` | Piscine | pexels.com/photo/1498792 |
| `terrasse.webp` | Terrasse | pexels.com/photo/11888487 |
| `vegetation.webp` | Végétation | pexels.com/photo/29821815 |
| `paysagisme-premium.webp` | Gazon & revêtements | pexels.com/photo/32416206 |
| `saisons.webp` | Saisons | pexels.com/photo/8092383 |
| `rendu-interieur.webp` | Rendu intérieur | pexels.com/photo/38874193 |
| `rendu-exterieur-premium.webp` | Rendu extérieur | pexels.com/photo/17174766 |
| `produit-piece.webp` | Produit → Pièce | pexels.com/photo/7031841 |
| `materiaux-premium.webp` | Matériaux | pexels.com/photo/4249583 |
| `lumiere.webp` | Lumière & ambiance | pexels.com/photo/1381782 |

### `public/media/inspirations/` — directions de style

| Fichier | Style | Source |
| --- | --- | --- |
| `contemporain.webp` | Contemporain | pexels.com/photo/19899070 |
| `japandi.webp` | Japandi | pexels.com/photo/8251251 |
| `minimaliste.webp` | Minimaliste | pexels.com/photo/8580720 |
| `mediterraneen.webp` | Méditerranéen | pexels.com/photo/19075379 |
| `scandinave.webp` | Scandinave | pexels.com/photo/19866404 |
| `luxe.webp` | Luxe | pexels.com/photo/20326400 |

Ce sont des photos d'**inspiration** : elles illustrent le style que l'utilisateur va demander à
Photo Studio, jamais un résultat que la plateforme prétendrait avoir généré.

### `public/media/tools/plan-2d.webp` — ni photo, ni capture

Aucune photographie ne pouvait illustrer honnêtement « Plan 2D », et l'image utilisée jusqu'ici
était une vue 3D **aérienne** — un plan est un dessin orthographique. Ce fichier est donc **produit
par le dépôt lui-même** : `node scripts/render-demo-plan.mjs` trace la villa de démonstration
« Aurore » (16,00 × 10,00 m, le même bâtiment que les étapes Scène 3D / Aménagement / Rendu de la
séquence) avec murs en coupe, portes et leur débattement, fenêtres, noms de pièces, surfaces,
cotations, échelle graphique et flèche du nord. Le texte est composé en Liberation Sans, déjà
présente dans l'arbre de dépendances (`pdfjs-dist`, licence OFL) : la machine de build n'a aucune
police système, et sans enregistrement explicite tout le texte du plan disparaissait
silencieusement du fichier produit.

`plan-masse.webp` (l'ancienne vue aérienne) a été supprimé : il n'est plus référencé nulle part.

## Cartes de démarrage premium (ticket « CARTES DE DÉMARRAGE PREMIUM »)

Les cartes d'entrée de `/projets/nouveau` et de l'espace de travail (`/dashboard`) portaient encore,
pour la plupart, des **captures WebGL basse définition de la scène de démonstration** : un volume
beige et vert sur fond crème, une pièce blanche sommaire, une vue de dessus schématique. Ces
captures sont exactes techniquement mais illisibles comme visuel d'entrée : elles n'expliquent pas
l'action et font paraître le produit amateur. Elles ne sont plus utilisées ici.

### Médias déjà présents, réutilisés (priorité 1)

Aucun fichier nouveau n'a été ajouté pour ces quatre emplacements — le dépôt contenait déjà le
visuel juste :

| Emplacement | Fichier réutilisé | Remplaçait |
| --- | --- | --- |
| Carte « Importer un plan » / « Plan → 3D » | `tools/plan-2d.webp` (plan d'architecte coté, produit par `scripts/render-demo-plan.mjs`) | `tools/plan-vers-3d.webp` (capture low-poly) |
| Carte « Rendu photoréaliste » | `tools/rendu-apres.webp` (rendu photoréaliste réel — la moitié « après » d'un avant/après) | une capture low-poly de la scène de démonstration |
| Carte « Vidéo » | `tools/rendu-exterieur-premium.webp` | `tools/rendu-exterieur.webp` (capture low-poly, malgré son nom) |
| Famille d'outils « Architecture » | `home/professional-interior.webp` | `tools/structure.webp` (capture low-poly) |
| Famille d'outils « Extérieur » | `tools/piscine.webp` | `tools/piscine-terrasse.webp` (capture low-poly) |

**Piège de nommage** : plusieurs fichiers de `tools/` portent un nom de photo mais sont en réalité
des captures de la scène de démonstration — `facade.webp`, `rendu-exterieur.webp`, `materiaux.webp`,
`paysagisme.webp`, `amenagement.webp`, `structure.webp`, `mobilier.webp`, `piscine-terrasse.webp`,
`plan-vers-3d.webp`, `rendu-avant.webp`, `interieur.webp`. Inversement `rendu-apres.webp` est un
vrai rendu photoréaliste. Chaque fichier a donc été OUVERT et regardé avant d'être retenu ; le test
`tests/start-cards-media.test.ts` fige cette liste pour empêcher toute régression.

### Médias ajoutés — Pexels (priorité 3)

Depositphotos étant la source premium souhaitée mais nécessitant un téléchargement depuis le compte
du propriétaire, ces quatre visuels viennent de Pexels ([licence Pexels](https://www.pexels.com/license/) :
usage commercial autorisé, aucune attribution requise) afin que les cartes soient **réellement**
premium en production dès maintenant. Ils sont conçus pour être remplaçables fichier pour fichier
par les références Depositphotos proposées au propriétaire (voir plus bas) : même nom, même cadrage
3:2, aucune modification de code nécessaire.

| Fichier livré | Emplacement | Source Pexels |
| --- | --- | --- |
| `tools/salon-contemporain.webp` | « Transformer une pièce » (`/projets/nouveau`) et « Transformer une photo » (workspace) | [photo 1571460](https://www.pexels.com/photo/gray-fabric-loveseat-near-brown-wooden-table-1571460/) — Viaceslav Kat ([@fotoaibe](https://www.pexels.com/@fotoaibe/)) |
| `tools/produit-piece-premium.webp` | « Produit → Pièce » et « Visualiser mes produits » | [photo 8082242](https://www.pexels.com/photo/interior-design-of-room-8082242/) |
| `tools/interieur-loft.webp` | Famille d'outils « Intérieur » | [photo 1918291](https://www.pexels.com/photo/green-leather-sofa-1918291/) |
| `tools/imagine-styles.webp` | Carte « Imagine » | [photo 28254550](https://www.pexels.com/photo/studio-maarif-50m2-28254550/) |

Chaque image est un master unique en WebP, 1600 × 1067 (recadrage 3:2 centré sur le sujet via
`sharp`, `fit: cover` — jamais d'étirement), 130 à 209 Ko. Les déclinaisons responsive sont produites
à la demande par l'optimiseur de `next/image`, qui sert désormais de l'**AVIF** quand le navigateur
l'annonce et retombe sur WebP sinon (`images.formats` dans `next.config.ts`).

**Nom d'auteur** : seul celui de la photo 1571460 a pu être relevé. Les pages de détail Pexels des
trois autres répondent derrière une protection anti-robot depuis cet environnement ; l'identifiant
et l'URL canonique de chaque photo sont donc documentés à la place. La licence Pexels n'exige
aucune attribution — cette colonne est une traçabilité interne, pas une obligation légale.

### Références Depositphotos proposées (non téléchargées)

Voir `DEPOSITPHOTOS-SELECTION.md`. Aucun identifiant Depositphotos n'a été demandé, stocké ou
utilisé, et aucune connexion au compte n'a été tentée : le propriétaire télécharge lui-même les
fichiers depuis son compte, puis les dépose dans `public/media/tools/` sous les noms ci-dessus.

**Interdit** : aucun fichier Depositphotos (ni Pexels) ne doit être versé dans la bibliothèque
d'assets redistribuables aux utilisateurs (`public/models/`, catalogue commun, produits). Ces
médias sont réservés au marketing : page d'accueil, workspace, inspirations, cartes d'outils,
paysages, démonstrations, posters vidéo, fonds d'ambiance.

## Aperçus vidéo des outils (ticket « VIDÉOS OUTILS + VISUELS PHOTO STUDIO »)

Les quatre outils de la famille Vidéo — Visite intérieure, Orbit extérieur, Travelling,
Image → vidéo — n'avaient aucun aperçu : trois cartes portaient une simple icône caméra, la
quatrième une image fixe. Un mouvement de caméra ne peut pas s'expliquer par une image fixe.

### Vidéos Real3DRender existantes : examinées, écartées

La priorité était d'utiliser une vidéo réellement générée par la plateforme. Une seule existe sur
ce déploiement (`data/videos/bootstrap-user/…`, mode « produit », style « cinématique », 5 s,
1280×720, modèle `bytedance/seedance-1-5-pro`, prompt « Travelling cinématique très lent dans la
scène »). Elle a été **regardée image par image** : elle montre une dalle grise et des tiges
colorées sur un carrelage blanc. Techniquement c'est bien un travelling produit par le moteur, mais
comme vignette d'entrée elle donnerait du produit une image amateur — exactement ce que la règle
« ne jamais utiliser une capture qui paraît amateur comme image marketing » interdit. Elle n'est
donc pas utilisée, et rien ne la remplace en la faisant passer pour autre chose.

### Vidéos livrées

Toutes en MP4 H.264, rendition SD 640×360 publiée par Pexels (aucun transcodage : `ffmpeg` n'est pas
disponible dans cet environnement, et ces renditions sont déjà des fichiers web légers). `moov`
vérifié en tête de fichier sur les quatre — la lecture démarre sans télécharger tout le fichier.

| Fichier | Carte | Mouvement réellement filmé | Poids / durée | Source Pexels |
| --- | --- | --- | --- | --- |
| `videos/visite-interieure.mp4` | Visite intérieure | Avancée continue à travers une cuisine puis un séjour | 0,97 Mo / 15,3 s | [vidéo 15887128](https://www.pexels.com/video/modern-kitchen-interior-design-15887128/) — Curtis Adams |
| `videos/orbit-exterieur.mp4` | Orbit extérieur | La caméra décrit un arc autour d'une villa, l'angle de la façade change continûment | 1,55 Mo / 13,2 s | [vidéo 38675652](https://www.pexels.com/video/modern-luxury-villa-with-spacious-front-yard-38675652/) |
| `videos/travelling.mp4` | Travelling | Mouvement cinématique qui découvre une villa et sa piscine | 1,10 Mo / 9,7 s | [vidéo 39105103](https://www.pexels.com/video/modern-tropical-luxury-home-with-pool-39105103/) |
| `videos/image-vers-video.mp4` | Image → vidéo | Poussée très douce sur un intérieur : une image fixe qui s'anime, exactement le résultat attendu | 0,96 Mo / 14,7 s | [vidéo 15857229](https://www.pexels.com/video/15857229/) |

Chaque `*-poster.webp` est **extrait de sa propre vidéo** (première image, 1280×800) : aucune
bascule visible entre l'affiche et le début de la boucle.

Lecture : `muted loop playsInline`, `preload="none"`, et démarrage par IntersectionObserver quand la
carte approche de l'écran — ouvrir /outils ne télécharge donc aucune vidéo tant qu'on ne descend pas
jusqu'à la famille Vidéo. Jamais de son, jamais de contrôles, et `prefers-reduced-motion` laisse
simplement le poster.

## Visuels Photo Studio — fin de la répétition

Sept outils Photo Studio affichaient **le même visuel** (`home/real-photo-studio-result.webp`, le
salon au canapé sombre). Aucune des sept cartes n'expliquait donc son action.

`real-photo-studio-result.webp` est conservé sur **une seule** carte, « Redesign complet » : c'est
une vraie sortie Photo Studio de la plateforme, elle documente donc exactement cet outil-là.

| Carte | Fichier | Ce que le visuel montre | Source Pexels |
| --- | --- | --- | --- |
| Ajouter du mobilier | `tools/photo-piece-vide.webp` | Une pièce entièrement vide — le point de départ de l'outil | [photo 7031603](https://www.pexels.com/photo/spacious-empty-room-with-white-walls-7031603/) |
| Remplacer un meuble | `tools/photo-meuble-hero.webp` | Un fauteuil isolé, sujet évident de l'échange | [photo 38773097](https://www.pexels.com/photo/elegant-orange-armchair-in-modern-interior-38773097/) |
| Supprimer un objet | `tools/photo-objet-a-retirer.webp` | Des cartons encombrants dans un salon par ailleurs propre | [photo 8962864](https://www.pexels.com/photo/black-backpack-on-yellow-couch-beside-boxes-8962864/) |
| Changer le sol | `tools/photo-sol.webp` | Un parquet point de Hongrie qui remplit le cadre | [photo 36178801](https://www.pexels.com/photo/sunlit-wooden-floor-corner-in-cozy-room-36178801/) |
| Changer les murs | `tools/photo-murs.webp` | Un mur d'accent peint en deux tons, sujet dominant | [photo 35369591](https://www.pexels.com/photo/modern-interior-with-vibrant-yellow-accent-wall-35369591/) |
| Ajouter décoration | `tools/photo-decoration.webp` | Coussins, vase, végétal, cadre : de la décoration ajoutée | [photo 27459757](https://www.pexels.com/photo/a-living-room-with-white-furniture-and-black-accents-27459757/) |

Masters WebP 1280×800 (ratio réel de `.tool-card-media`), recadrage `cover` centré sur le sujet —
jamais d'étirement. `photo-sol.webp` est recadré **par le bas** et non par saillance : l'algorithme
avait choisi une commode, or un outil « changer le sol » dont la vignette montre un meuble
n'explique rien.

### Ce que ces visuels ne sont pas

Le ticket demandait des diptyques avant/après. Ils n'ont **pas** été fabriqués : composer un
« après » à partir d'une autre photo, ou retoucher une image moi-même, reviendrait à présenter un
résultat inventé comme une sortie du produit. Aucun couple avant/après réel n'existe dans les
données (`data/projects/*.json` ne contient aucune source photo ni proposition enregistrée), et
en produire un exigerait des appels IA payants, exclus par ce ticket. Chaque carte montre donc le
**sujet** de son action — pièce vide, meuble isolé, objet encombrant, sol, mur, décoration — ce qui
suffit à comprendre l'outil avant d'en lire le titre, sans rien affirmer de faux. De vrais
avant/après resteront la meilleure option le jour où des sorties Photo Studio réelles seront
disponibles.

Deux dernières captures low-poly ont par ailleurs été retirées du catalogue d'outils : `Toiture` et
`Caméra & cadrage` portaient `tools/facade.webp` (voir le piège de nommage plus haut).

## Homepage premium — visuels d'illustration (20 septembre 2026)

Neuf images WebP (1672 × 941) dans `public/media/home/premium/`, fournies par le propriétaire du
produit dans le paquet `real3drender-home-premium-integration.zip` : `plan-2d`, `scene-3d`,
`render-exterior`, `render-exterior-alt`, `render-interior`, `render-interior-dark`,
`architecture-studio`, `portfolio-mobilier`, `portfolio-rendu`. Le paquet les décrit lui-même comme
des visuels générés, « illustratifs plutôt que garantis comme sortie du produit ».

Ils servent à RACONTER le parcours Plan 2D → Modèle 3D → Aménagement → Rendu photoréaliste sur la
seule page d'accueil (hero `HeroJourney`, section `TransformationStory`, manifeste, couvertures des
cartes Démo, publics, univers visuel, parcours vendeur). Règles tenues dans le code :

- chaque séquence porte la mention visible « Visuels d'illustration » ; la section Projets démo
  précise « Couvertures : visuels d'illustration » ;
- aucun texte alternatif ne dit « produit par Real3DRender » pour ces images (l'ancien `alt` de la
  façade le disait d'une vraie capture : il a été réécrit en changeant d'image) ;
- les pages `/demo/[slug]`, le tableau de bord et le catalogue d'outils gardent leurs médias réels
  (captures du Studio, sorties Photo Studio) : `demo-projects.ts` n'est pas modifié, la homepage
  passe par `HOME_DEMO_COVERS` ;
- la carte Photo Studio garde `real-photo-studio-result.webp`, une vraie sortie du produit.

`public/media` n'est pas versionné : au déploiement, copier `home/premium/` dans
`/var/www/real3drender/public/media/home/premium/` AVANT le build ; `docs/public-media-manifest.json`
(101 fichiers) en porte les empreintes et `scripts/verify-public-media.mjs` les contrôle.

### Série « villa méditerranéenne » — six visuels (20 septembre 2026, soir)

Six PNG (1672 × 941, 2,3 à 3 Mo chacun) fournis par le propriétaire du produit dans
`real3drender-home-6-images.zip`, déposés sous leur NOM D'ORIGINE (accents compris) dans
`public/media/home/premium/` : `plan_de_villa_méditerranéenne_luxueuse.png`,
`villa_moderne_au_coucher_du_soleil_côtier.png`, `loft_studio_baigné_de_lumière_dorée.png`,
`salon_panoramique_face_à_la_mer_au_coucher_du_sole.png`,
`salon_moderne_baigné_de_lumière_naturelle.png`, `villa_méditerranéenne_au_coucher_du_soleil.png`.
Même maison, même lumière : des visuels générés, donc des VISUELS D'ILLUSTRATION, aux mêmes règles
que ci-dessus. Ils ne sont jamais servis en direct : toujours par `next/image` (AVIF ≈ 100 Ko).

- Hero en QUATRE temps : plan → `scene-3d.webp` (aucun des six ne montre une scène 3D) → salon vu
  de haut → villa au crépuscule ; le plan reste 7,5 s et revient en vignette « Plan d'origine ».
- Transformation : plan → `scene-3d.webp` → séjour face à la mer → villa côtière.
- Cartes « … — Démo » du PORTFOLIO, sur la homepage seulement (`HOME_PORTFOLIO_COVERS`, par
  identifiant) : seule la VIGNETTE change. `data/portfolio` n'est pas modifié, et la vue détaillée
  ouvre toujours le média réellement publié — ces réalisations sont décrites comme « produites
  par Real3DRender », un visuel d'illustration ne peut donc pas prendre leur place. Une mention
  sous la galerie le dit. La page `/portfolio` garde les vrais médias.

Le manifeste passe à 107 fichiers.

## Portfolio publié — sélection premium (27 octobre 2026)

À la demande explicite du propriétaire, douze fiches publiées sont renouvelées selon
`docs/evidence/portfolio-premium/replacement-plan.json`. Ce ticket étend au portfolio l’usage
des visuels d’illustration décrits ci-dessus : les légendes sont réécrites et les fiches portent
« Étude d’ambiance ». Elles ne sont plus décrites comme des résultats réels du Studio.
Les quatre autres fiches, leurs médias et les projets clients restent inchangés.

- Réemploi des images locales du propriétaire : villas, jardin, mobilier et atelier ;
  `villa-golden-hour.webp` et `villa-coast.webp` sont les conversions WebP des deux PNG
  méditerranéens référencés dans le manifeste.
- Trois illustrations créées avec l’outil imagegen : `mira-showroom.webp`,
  `villa-autumn.webp`, `pool-blue-hour.webp`. Sources PNG dans
  `output/imagegen/portfolio-premium/`, versions WebP dans `public/media/portfolio-premium/`.
  Mira utilise la photo du canapé fournie comme référence ; la légende indique la mise en scène IA.
- Le film et son poster proviennent du film architectural déjà licencié dans
  `public/media/onyx/LICENSE.md` (David Pickup / Pexels). La légende conserve l’attribution.
- Les dossiers originaux sont sauvegardés avant remplacement dans `backups/portfolio-premium-*`.
  Le script `scripts/refresh-portfolio-premium.ts` utilise le stockage portfolio existant et refuse
  d’écraser une modification administrative plus récente. Il ne modifie aucun projet privé.
