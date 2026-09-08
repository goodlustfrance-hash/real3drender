# Sources des modèles 3D — public/models/

Tous les modèles ci-dessous proviennent de [Poly Haven](https://polyhaven.com), sous
licence [CC0 1.0](https://polyhaven.com/license) (domaine public : usage commercial
autorisé, modification autorisée, aucune attribution requise). Format `.gltf` (JSON) +
`.bin` + textures séparées plutôt qu'un `.glb` packé — Poly Haven ne distribue pas ces
modèles en `.glb` unique, seulement en glTF multi-fichiers ; ce format est aussi bien
supporté nativement par le loader existant (`useGLTF`, `@react-three/drei`), qui résout
les chemins relatifs `buffers[].uri`/`images[].uri` automatiquement — aucun changement
de pipeline nécessaire (voir `src/lib/3d/types.ts`, `FurnitureAssetFormat = "glb" | "gltf"`).

Résolution 1K (textures JPG) pour rester léger — 17 Mo au total pour 12 modèles.

Vérification réelle avant intégration (étape "LAST FUNCTIONAL GAP", point 1), pour
chaque modèle : lecture des accessors `POSITION` (min/max) du `.gltf` pour calculer la
boîte englobante réelle (largeur X, hauteur Y, profondeur Z) — confirme l'échelle
métrique plausible, l'axe Y-up (convention glTF standard, respectée par l'export Blender
de Poly Haven), et une origine proche du sol (`minY ≈ 0`). Tous les fichiers referencés
(`.bin`, textures) ont été vérifiés présents sur disque avant publication.

| Dossier | Asset Poly Haven | Auteur | Catégorie catalogue | Dimensions réelles (L×H×P, m) | Récupéré le |
|---|---|---|---|---|---|
| `sofa-01/` | [Sofa_01](https://polyhaven.com/a/Sofa_01) | Kirill Sannikov | Canapés | 1.57 × 0.80 × 0.66 | 2026-08-29 |
| `armchair-01/` | [ArmChair_01](https://polyhaven.com/a/ArmChair_01) | Kirill Sannikov | Fauteuils | 0.85 × 1.07 × 0.77 | 2026-08-29 |
| `coffee-table-01/` | [CoffeeTable_01](https://polyhaven.com/a/CoffeeTable_01) | Fernando Quinn | Tables | 1.54 × 0.52 × 0.97 | 2026-08-29 |
| `school-chair-01/` | [SchoolChair_01](https://polyhaven.com/a/SchoolChair_01) | Ethan Place | Chaises | 0.57 × 1.01 × 0.68 | 2026-08-29 |
| `bed-frame-01/` | [old_bed_frame](https://polyhaven.com/a/old_bed_frame) | Luca B | Lits | 0.90 × 1.20 × 2.00 | 2026-08-29 |
| `school-desk-01/` | [SchoolDesk_01](https://polyhaven.com/a/SchoolDesk_01) | Ethan Place | Bureaux | 0.71 × 0.88 × 0.55 | 2026-08-29 |
| `shelf-01/` | [Shelf_01](https://polyhaven.com/a/Shelf_01) | Gabriel Radić | Rangements | 1.00 × 2.08 × 0.26 | 2026-08-29 |
| `desk-lamp-01/` | [desk_lamp_arm_01](https://polyhaven.com/a/desk_lamp_arm_01) | Yann Kervran, Kuutti Siitonen | Luminaires | 0.20 × 0.89 × 0.61 | 2026-08-29 |
| `potted-plant-04/` | [potted_plant_04](https://polyhaven.com/a/potted_plant_04) | James Ray Cock | Plantes | 0.17 × 0.27 × 0.18 | 2026-08-29 |
| `ceramic-vase-01/` | [ceramic_vase_01](https://polyhaven.com/a/ceramic_vase_01) | James Ray Cock | Décoration | 0.20 × 0.40 × 0.20 | 2026-08-29 |
| `electric-stove-01/` | [electric_stove](https://polyhaven.com/a/electric_stove) | Kuutti Siitonen | Cuisine | 0.72 × 0.88 × 0.61 | 2026-08-29 |
| `folding-stool-01/` | [folding_wooden_stool](https://polyhaven.com/a/folding_wooden_stool) | Ulan Cabanilla | Extérieur | 0.53 × 0.44 × 0.55 | 2026-08-29 |

La licence CC0 ne requiert aucune attribution ; les auteurs sont listés ici par
transparence (source : métadonnées de l'API Poly Haven).

## Collection Real3DRender Premium (étape « CONSOLIDATION PRODUIT », points 19-21)

27 modèles glTF supplémentaires, tous **Poly Haven, licence CC0 1.0** (usage commercial autorisé,
modification autorisée, aucune attribution requise ; les auteurs sont listés par transparence).
Résolution 1K, format glTF + .bin + textures séparées, exactement comme les modèles précédents.

Chaque modèle a été mesuré avant intégration : boîte englobante calculée sur les accessors
`POSITION` de chaque primitive, **transformés par la matrice monde du nœud qui les référence**
(plusieurs modèles Poly Haven portent une échelle ou une rotation sur le nœud, que la simple
lecture des min/max bruts ignorerait). Les dimensions ci-dessous sont ces mesures réelles
(L × H × P, en mètres), reportées telles quelles dans `furniture-catalog.ts`.

| Dossier | Asset Poly Haven | Auteur(s) | Catégorie catalogue | Dimensions réelles (L×H×P, m) | Récupéré le |
|---|---|---|---|---|---|
| `ottoman-01/` | [Ottoman 01](https://polyhaven.com/a/Ottoman_01) | Caspian Fortune | Fauteuils | 0.88 × 0.62 × 0.62 | 2026-08-30 |
| `side-table-wood-01/` | [Side Table 01](https://polyhaven.com/a/side_table_01) | James Ray Cock | Tables | 0.55 × 0.55 × 0.45 | 2026-08-30 |
| `modern-coffee-table-02/` | [Modern Coffee Table 02](https://polyhaven.com/a/modern_coffee_table_02) | Amin | Tables | 1.20 × 0.37 × 1.20 | 2026-08-30 |
| `dining-chair-leather-01/` | [Dining Chair 02](https://polyhaven.com/a/dining_chair_02) | James Ray Cock | Chaises | 0.43 × 0.97 × 0.58 | 2026-08-30 |
| `ceiling-lamp-modern-01/` | [Modern Ceiling Lamp 01](https://polyhaven.com/a/modern_ceiling_lamp_01) | James Ray Cock | Luminaires | 0.43 × 0.95 × 0.43 | 2026-08-30 |
| `outdoor-bench-modular-01/` | [Modular Street Seating](https://polyhaven.com/a/modular_street_seating) | Stuart Attenborrow | Extérieur | 4.34 × 0.95 × 0.77 | 2026-08-30 |
| `outdoor-fire-pit-01/` | [Stone Fire Pit](https://polyhaven.com/a/stone_fire_pit) | Sebastian Platen | Extérieur | 1.45 × 0.39 × 1.43 | 2026-08-30 |
| `planter-pot-clay-01/` | [Planter Pot Clay](https://polyhaven.com/a/planter_pot_clay) | Amal Kumar | Extérieur | 0.27 × 0.22 × 0.26 | 2026-08-30 |
| `planter-box-01/` | [Planter Box 01](https://polyhaven.com/a/planter_box_01) | James Ray Cock | Extérieur | 0.91 × 0.42 × 0.41 | 2026-08-30 |
| `tree-quiver-01/` | [Quiver Tree 01](https://polyhaven.com/a/quiver_tree_01) | James Ray Cock, Dario Barresi, Rico Cilliers | Plantes | 1.18 × 2.72 × 0.97 | 2026-08-30 |
| `tree-pine-small-01/` | [Pine Sapling Small](https://polyhaven.com/a/pine_sapling_small) | Rob Tuytel, Rico Cilliers | Plantes | 2.64 × 1.30 × 0.77 | 2026-08-30 |
| `shrub-01/` | [Shrub 01](https://polyhaven.com/a/shrub_01) | Rico Cilliers | Plantes | 2.59 × 0.40 × 0.22 | 2026-08-30 |
| `shrub-02/` | [Shrub 02](https://polyhaven.com/a/shrub_02) | Rico Cilliers | Plantes | 6.57 × 2.55 × 2.54 | 2026-08-30 |
| `shrub-03/` | [Shrub 03](https://polyhaven.com/a/shrub_03) | Rico Cilliers | Plantes | 1.37 × 0.40 × 0.15 | 2026-08-30 |
| `shrub-04/` | [Shrub 04](https://polyhaven.com/a/shrub_04) | Rico Cilliers | Plantes | 0.58 × 0.22 × 0.15 | 2026-08-30 |
| `shrub-rooibos-01/` | [Wild Rooibos Bush](https://polyhaven.com/a/wild_rooibos_bush) | James Ray Cock, Jenelle van Heerden | Plantes | 2.28 × 0.54 × 0.84 | 2026-08-30 |
| `grass-tuft-01/` | [Grass Medium 01](https://polyhaven.com/a/grass_medium_01) | Rob Tuytel, Rico Cilliers | Plantes | 5.60 × 0.34 × 0.33 | 2026-08-30 |
| `grass-tuft-02/` | [Grass Medium 02](https://polyhaven.com/a/grass_medium_02) | Rico Cilliers | Plantes | 1.31 × 0.41 × 0.43 | 2026-08-30 |
| `rock-boulder-01/` | [Boulder 01](https://polyhaven.com/a/boulder_01) | Rico Cilliers | Extérieur | 1.27 × 1.00 × 1.83 | 2026-08-30 |
| `rock-07/` | [Rock 07](https://polyhaven.com/a/rock_07) | Jenelle van Heerden | Extérieur | 0.17 × 0.14 × 0.32 | 2026-08-30 |
| `rock-stone-01/` | [Stone 01](https://polyhaven.com/a/stone_01) | Dario Barresi, Rico Cilliers | Extérieur | 0.15 × 0.07 × 0.09 | 2026-08-30 |
| `potted-plant-01/` | [Potted Plant 01](https://polyhaven.com/a/potted_plant_01) | Rico Cilliers | Plantes | 0.59 × 1.35 × 0.63 | 2026-08-30 |
| `potted-plant-02/` | [Potted Plant 02](https://polyhaven.com/a/potted_plant_02) | Rico Cilliers | Plantes | 0.70 × 0.84 × 0.66 | 2026-08-30 |
| `plant-pachira-01/` | [Pachira Aquatica 01](https://polyhaven.com/a/pachira_aquatica_01) | Rob Tuytel, Rico Cilliers | Plantes | 6.87 × 1.90 × 1.00 | 2026-08-30 |
| `plant-anthurium-01/` | [Anthurium Botany 01](https://polyhaven.com/a/anthurium_botany_01) | Rob Tuytel, Rico Cilliers | Plantes | 2.80 × 0.50 × 1.80 | 2026-08-30 |
| `plant-fern-01/` | [Fern 02](https://polyhaven.com/a/fern_02) | Rob Tuytel, Rico Cilliers | Plantes | 1.97 × 0.43 × 1.72 | 2026-08-30 |
| `plant-celandine-01/` | [Celandine 01](https://polyhaven.com/a/celandine_01) | Rob Tuytel, Rico Cilliers | Plantes | 2.24 × 0.19 × 0.31 | 2026-08-30 |

### Ensembles de végétation, nommés comme tels

Poly Haven livre souvent plusieurs variantes d'une même plante **dans un seul fichier**, disposées
côte à côte. Les mesures le montrent sans ambiguïté (`grass-tuft-01` fait 5,60 m de large,
`plant-pachira-01` 6,87 m). Ces entrées sont donc nommées et dimensionnées comme des ENSEMBLES —
« Bordure de graminées », « Massif de pachiras », « Bosquet d'arbustes » — jamais présentées comme
un sujet isolé. C'est un usage légitime en paysagisme, et l'utilisateur voit la dimension réelle
avant de placer l'objet.

### Écarté après vérification : les arbres lourds

`jacaranda_tree`, `island_tree_01`, `island_tree_02`, `tree_small_02`, `fir_tree_01` et
`pine_tree_01` ont été téléchargés puis **supprimés** : ce sont des modèles générés par geometry
nodes dont le seul fichier `.bin` pèse de 39 Mo à 905 Mo (1,9 Go au total). Impossible à charger
dans un navigateur sans dégrader gravement l'expérience, et aucun outil de décimation n'est
disponible ici — plutôt que les publier en promettant une scène fluide, ils ont été retirés.
Restent deux arbres réels et légers : `tree-quiver-01` (8,5 Mo) et `tree-pine-small-01` (22 Mo).

### Limites assumées de la collection Premium

Aucun modèle CC0 exploitable n'existe sur Poly Haven pour la **salle de bain** (meuble vasque,
lavabo, baignoire, douche, WC, robinetterie : la recherche ne renvoie qu'une ventouse et un canard
en plastique) ni pour une **cuisine contemporaine** (îlot, plaque induction, four encastré,
réfrigérateur, évier). Ces familles ne sont donc PAS ajoutées : aucune catégorie vide n'est
affichée par anticipation, et aucun asset n'est inventé pour combler la liste. L'olivier et le
palmier demandés au point 20 sont dans le même cas.

### Assets retirés de la collection active (point 18)

`asset-sofa-01` (canapé victorien), `asset-school-chair-01` et `asset-school-desk-01` (mobilier
scolaire) portent `metadata.retired: true` : leur statut par défaut devient « archivé », ils
disparaissent de la bibliothèque et du catalogue public, mais restent RÉSOLVABLES par le moteur
pour tout projet qui les utilise déjà. `asset-electric-stove-01` (la gazinière) a été archivée par
la même mécanique, depuis la console d'administration.

## Miniatures

Chaque modèle a une vraie miniature dans `public/assets/thumbnails/<slug>.png`,
téléchargée depuis Poly Haven (`cdn.polyhaven.com/asset_img/thumbs/...`, même licence
CC0) — jamais une simple initiale générée pour ces 12 entrées (voir
`AddFurniturePanel.tsx`, qui n'affiche l'initiale qu'en absence de `thumbnailRef`).

## Écarté après vérification

`WoodenChair_01` a été téléchargé puis écarté : sa boîte englobante calculée donnait une
hauteur de 2.27 m pour une chaise, incohérente avec un meuble réel — remplacé par
`SchoolChair_01` (1.01 m, plausible) plutôt que publié tel quel sans explication.
`GothicBed_01` a également été écarté au profit de `old_bed_frame`, plus générique et
dont les dimensions (0.90 × 1.20 × 2.00) sont plus directement lisibles comme un lit
simple standard.

## Limite connue

`desk-lamp-01` et `electric-stove-01` ont un `minY` légèrement négatif (-0.09 m et
-0.02 m respectivement, contre ~0.00 pour les 10 autres) : l'origine du modèle n'est pas
exactement au niveau du sol, un détail de leur base dépasse très légèrement sous
l'origine. Effet visuel négligeable (quelques centimètres) mais non corrigé cette passe.

## Aucun asset inventé

Chaque fichier a été réellement téléchargé, vérifié (buffers/textures présents,
dimensions cohérentes) puis intégré au catalogue (`src/lib/3d/furniture-catalog.ts`).
Aucun modèle n'est référencé sans être physiquement présent dans ce dossier.
