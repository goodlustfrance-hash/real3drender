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


## Lot « catalogue enrichi » — 63 modèles (scripts/polyhaven/fetch-models.mjs)

Même source et même licence (Poly Haven, CC0 1.0). Récupérés en glTF 1K ; textures ramenées à
512 px pour garder le dépôt léger. Chaque modèle est vérifié par le script avant d'entrer au
catalogue : fichiers référencés présents, boîte englobante calculée sur la géométrie (transformations
des nœuds comprises), origine au sol et centrée. Un modèle qui échoue à un contrôle est écarté.

| Dossier | Asset Poly Haven | Catégorie | Dimensions réelles (L × H × P, m) |
|---|---|---|---|
| `ph-greenchair-01/` | [GreenChair_01](https://polyhaven.com/a/GreenChair_01) | assise | 0.67 × 1.06 × 0.66 |
| `ph-chinese-armchair/` | [chinese_armchair](https://polyhaven.com/a/chinese_armchair) | assise | 0.85 × 1.59 × 0.79 |
| `ph-chinese-sofa/` | [chinese_sofa](https://polyhaven.com/a/chinese_sofa) | assise | 2.29 × 0.86 × 0.97 |
| `ph-chinese-stool/` | [chinese_stool](https://polyhaven.com/a/chinese_stool) | assise | 0.6 × 0.63 × 0.51 |
| `ph-gallinera-chair/` | [gallinera_chair](https://polyhaven.com/a/gallinera_chair) | assise | 0.58 × 1.03 × 0.6 |
| `ph-metal-stool-01/` | [metal_stool_01](https://polyhaven.com/a/metal_stool_01) | assise | 0.35 × 0.88 × 0.35 |
| `ph-metal-stool-02/` | [metal_stool_02](https://polyhaven.com/a/metal_stool_02) | assise | 0.45 × 0.46 × 0.47 |
| `ph-painted-wooden-chair-01/` | [painted_wooden_chair_01](https://polyhaven.com/a/painted_wooden_chair_01) | assise | 0.43 × 0.96 × 0.54 |
| `ph-painted-wooden-chair-02/` | [painted_wooden_chair_02](https://polyhaven.com/a/painted_wooden_chair_02) | assise | 0.64 × 1.26 × 0.66 |
| `ph-painted-wooden-sofa/` | [painted_wooden_sofa](https://polyhaven.com/a/painted_wooden_sofa) | assise | 2.45 × 1.28 × 0.79 |
| `ph-painted-wooden-stool/` | [painted_wooden_stool](https://polyhaven.com/a/painted_wooden_stool) | assise | 0.38 × 0.58 × 0.41 |
| `ph-plastic-monobloc-chair-01/` | [plastic_monobloc_chair_01](https://polyhaven.com/a/plastic_monobloc_chair_01) | exterieur | 0.64 × 0.88 × 0.63 |
| `ph-sofa-02/` | [sofa_02](https://polyhaven.com/a/sofa_02) | assise | 1.81 × 0.71 × 0.82 |
| `ph-sofa-03/` | [sofa_03](https://polyhaven.com/a/sofa_03) | assise | 2.73 × 1.12 × 0.93 |
| `ph-wooden-stool-01/` | [wooden_stool_01](https://polyhaven.com/a/wooden_stool_01) | assise | 0.43 × 0.44 × 0.44 |
| `ph-barbershopchair-01/` | [BarberShopChair_01](https://polyhaven.com/a/BarberShopChair_01) | assise | 0.76 × 1.49 × 1.33 |
| `ph-vintage-day-bed/` | [vintage_day_bed](https://polyhaven.com/a/vintage_day_bed) | couchage | 1.97 × 1.13 × 0.85 |
| `ph-gothicbed-01/` | [GothicBed_01](https://polyhaven.com/a/GothicBed_01) | couchage | 1.49 × 1.53 × 2.04 |
| `ph-woodentable-01/` | [WoodenTable_01](https://polyhaven.com/a/WoodenTable_01) | table | 1.8 × 0.55 × 0.66 |
| `ph-woodentable-03/` | [WoodenTable_03](https://polyhaven.com/a/WoodenTable_03) | table | 1.33 × 0.83 × 0.58 |
| `ph-dining-table/` | [dining_table](https://polyhaven.com/a/dining_table) | table | 2.26 × 0.88 × 1.39 |
| `ph-gallinera-table/` | [gallinera_table](https://polyhaven.com/a/gallinera_table) | table | 0.83 × 0.49 × 0.52 |
| `ph-round-wooden-table-01/` | [round_wooden_table_01](https://polyhaven.com/a/round_wooden_table_01) | table | 1.4 × 1.01 × 1.4 |
| `ph-round-wooden-table-02/` | [round_wooden_table_02](https://polyhaven.com/a/round_wooden_table_02) | table | 0.8 × 0.75 × 0.8 |
| `ph-small-wooden-table-01/` | [small_wooden_table_01](https://polyhaven.com/a/small_wooden_table_01) | table | 0.92 × 0.53 × 0.44 |
| `ph-painted-wooden-table/` | [painted_wooden_table](https://polyhaven.com/a/painted_wooden_table) | table | 2.41 × 0.96 × 1.14 |
| `ph-painted-wooden-nightstand/` | [painted_wooden_nightstand](https://polyhaven.com/a/painted_wooden_nightstand) | rangement | 0.5 × 0.62 × 0.51 |
| `ph-classicconsole-01/` | [ClassicConsole_01](https://polyhaven.com/a/ClassicConsole_01) | table | 1.54 × 0.95 × 0.59 |
| `ph-chinese-console-table/` | [chinese_console_table](https://polyhaven.com/a/chinese_console_table) | table | 1.72 × 0.66 × 0.34 |
| `ph-chinese-tea-table/` | [chinese_tea_table](https://polyhaven.com/a/chinese_tea_table) | table | 0.84 × 0.5 × 0.84 |
| `ph-gothic-coffee-table/` | [gothic_coffee_table](https://polyhaven.com/a/gothic_coffee_table) | table | 1.44 × 0.56 × 1.44 |
| `ph-industrial-coffee-table/` | [industrial_coffee_table](https://polyhaven.com/a/industrial_coffee_table) | table | 0.78 × 0.64 × 0.76 |
| `ph-side-table-tall-01/` | [side_table_tall_01](https://polyhaven.com/a/side_table_tall_01) | table | 0.38 × 0.76 × 0.38 |
| `ph-metal-office-desk/` | [metal_office_desk](https://polyhaven.com/a/metal_office_desk) | bureau | 2 × 0.79 × 0.95 |
| `ph-wooden-picnic-table/` | [wooden_picnic_table](https://polyhaven.com/a/wooden_picnic_table) | exterieur | 2.24 × 0.75 × 3.02 |
| `ph-gothiccabinet-01/` | [GothicCabinet_01](https://polyhaven.com/a/GothicCabinet_01) | rangement | 1.72 × 2.36 × 1.13 |
| `ph-gothiccommode-01/` | [GothicCommode_01](https://polyhaven.com/a/GothicCommode_01) | rangement | 1.2 × 1.21 × 0.58 |
| `ph-chinese-cabinet/` | [chinese_cabinet](https://polyhaven.com/a/chinese_cabinet) | rangement | 1.26 × 2.87 × 0.55 |
| `ph-painted-wooden-cabinet/` | [painted_wooden_cabinet](https://polyhaven.com/a/painted_wooden_cabinet) | rangement | 1.19 × 1.18 × 0.62 |
| `ph-painted-wooden-cabinet-02/` | [painted_wooden_cabinet_02](https://polyhaven.com/a/painted_wooden_cabinet_02) | rangement | 1 × 2.57 × 0.73 |
| `ph-steel-frame-shelves-03/` | [steel_frame_shelves_03](https://polyhaven.com/a/steel_frame_shelves_03) | rangement | 2.35 × 2.31 × 0.72 |
| `ph-wooden-bookshelf-worn/` | [wooden_bookshelf_worn](https://polyhaven.com/a/wooden_bookshelf_worn) | rangement | 1.37 × 2.06 × 0.58 |
| `ph-wooden-display-shelves-01/` | [wooden_display_shelves_01](https://polyhaven.com/a/wooden_display_shelves_01) | rangement | 0.37 × 1.56 × 1.08 |
| `ph-vintage-wooden-drawer-01/` | [vintage_wooden_drawer_01](https://polyhaven.com/a/vintage_wooden_drawer_01) | rangement | 1.72 × 1.09 × 1.01 |
| `ph-drawer-cabinet/` | [drawer_cabinet](https://polyhaven.com/a/drawer_cabinet) | rangement | 1.14 × 1.88 × 0.49 |
| `ph-modern-wooden-cabinet/` | [modern_wooden_cabinet](https://polyhaven.com/a/modern_wooden_cabinet) | rangement | 2.44 × 0.68 × 0.52 |
| `ph-chinese-screen-panels/` | [chinese_screen_panels](https://polyhaven.com/a/chinese_screen_panels) | decoration | 1.29 × 1.6 × 0.38 |
| `ph-television-01/` | [Television_01](https://polyhaven.com/a/Television_01) | decoration | 0.6 × 0.46 × 0.47 |
| `ph-television-02/` | [television_02](https://polyhaven.com/a/television_02) | decoration | 0.4 × 0.41 × 0.35 |
| `ph-classic-laptop/` | [classic_laptop](https://polyhaven.com/a/classic_laptop) | bureau | 0.65 × 0.54 × 0.49 |
| `ph-coffeecart-01/` | [CoffeeCart_01](https://polyhaven.com/a/CoffeeCart_01) | cuisine | 2.17 × 1.72 × 1.07 |
| `ph-cashregister-01/` | [CashRegister_01](https://polyhaven.com/a/CashRegister_01) | bureau | 0.6 × 0.62 × 0.62 |
| `ph-vintage-grandfather-clock-01/` | [vintage_grandfather_clock_01](https://polyhaven.com/a/vintage_grandfather_clock_01) | decoration | 0.63 × 2.19 × 0.43 |
| `ph-scandinavian-masonry-heater/` | [scandinavian_masonry_heater](https://polyhaven.com/a/scandinavian_masonry_heater) | decoration | 1.17 × 2.36 × 1.34 |
| `ph-street-lamp-01/` | [street_lamp_01](https://polyhaven.com/a/street_lamp_01) | exterieur | 0.7 × 3.87 × 0.39 |
| `ph-ceramic-vase-02/` | [ceramic_vase_02](https://polyhaven.com/a/ceramic_vase_02) | decoration | 0.22 × 0.31 × 0.22 |
| `ph-ceramic-vase-03/` | [ceramic_vase_03](https://polyhaven.com/a/ceramic_vase_03) | decoration | 0.11 × 0.41 × 0.11 |
| `ph-brass-vase-01/` | [brass_vase_01](https://polyhaven.com/a/brass_vase_01) | decoration | 0.23 × 0.69 × 0.23 |
| `ph-antique-ceramic-vase-01/` | [antique_ceramic_vase_01](https://polyhaven.com/a/antique_ceramic_vase_01) | decoration | 0.26 × 0.44 × 0.26 |
| `ph-planter-box-02/` | [planter_box_02](https://polyhaven.com/a/planter_box_02) | plante | 1.25 × 0.45 × 0.47 |
| `ph-planter-box-03/` | [planter_box_03](https://polyhaven.com/a/planter_box_03) | plante | 0.91 × 0.86 × 0.66 |
| `ph-tea-set-01/` | [tea_set_01](https://polyhaven.com/a/tea_set_01) | decoration | 0.92 × 0.16 × 0.48 |
| `ph-industrial-pipe-lamp/` | [industrial_pipe_lamp](https://polyhaven.com/a/industrial_pipe_lamp) | decoration | 0.18 × 0.36 × 0.26 |

## Lot « cuisine, salle de bain, électroménager » — 55 modèles (scripts/kenney/build-kit.mjs)

Source : « Furniture Kit » créé et distribué par Kenney (www.kenney.nl), miroir
https://opengameart.org/content/furniture-kit. Licence Creative Commons Zero (CC0 1.0) : usage
personnel, éducatif et commercial libre, sans attribution (voir `kenney-kit/LICENSE.txt`).

Le kit est livré en OBJ + MTL, à une échelle de jeu (1 unité = 20 cm) et posé sur un coin. Le script
le convertit en GLB métrique, recentré et posé au sol, avec les couleurs de ses matières, et dessine
la vignette à partir de la géométrie réelle. Les appareils du kit étant volontairement trapus,
cuisine, salle de bain et électroménager sont ramenés à des emprises réelles (lave-linge
60 × 60 × 89 cm, meuble bas 67 × 70 × 86 cm, baignoire 1,84 m). Style : formes simplifiées, couleurs
unies, sans texture.
