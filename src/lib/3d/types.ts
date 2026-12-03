import type { Coordinate, Dimensions, FacadeSpan, JoinerySpec, Level, Opening, PlanUnit, Provenance, Room, SiteBoundaryOpening, SiteBoundaryWall, Stair, Wall } from "../../types";

export interface WorldCoordinate { x: number; y: number; z: number; }
export interface SegmentPoint { x: number; y: number; }
export interface WallExtrusionDimensions { length: number; thickness: number; height: number; }
export interface WallGeometryInput extends Pick<Wall, "start" | "end" | "height" | "baseElevationZ" | "thicknessStatus" | "estimatedThickness"> { thickness?: number; }
export interface UnitValue { value: number; unit: PlanUnit; }
export interface WallSegmentGeometry { id: string; sourceWallId: string; start: SegmentPoint; end: SegmentPoint; length: number; }
export interface OpeningGeometry { id: string; type: Opening["type"]; sourceWallId: string; position: SegmentPoint; positionOnWall: number; width: number; height: number; elevationZ: number; }
export interface RejectedOpening { id: string; reason: string; }
export interface SegmentedWallResult { segments: WallSegmentGeometry[]; validOpenings: OpeningGeometry[]; rejectedOpenings: RejectedOpening[]; }
export interface SegmentedPlanResult { walls: Map<string, SegmentedWallResult>; rejectedOpenings: RejectedOpening[]; }
export interface OpeningWallFiller { id: string; kind: "sill" | "lintel"; sourceOpeningId: string; position: SegmentPoint; width: number; height: number; elevationZ: number; }
/** `radius` englobe TOUT ce qui est visible (bâtiment + terrain, piscine, haies…) ;
 *  `buildingRadius` n'englobe que les MURS. Les deux sont nécessaires (correction, étape "FINAL
 *  PRODUCT PASS") : un terrain de 40 m autour d'une maison de 16 m fait tripler `radius`, et une
 *  vue censée cadrer le bâtiment (« Vue salon », façades, vue intérieure) reculait alors jusqu'à
 *  rendre la maison minuscule. `buildingCenter` suit la même logique pour la cible.
 *  `buildingRadius` est facultatif : un cadrage construit avant cette correction n'en a pas, les
 *  presets retombent alors sur `radius` — exactement l'ancien comportement. */
export interface SceneFraming { target: WorldCoordinate; position: WorldCoordinate; radius: number; buildingRadius?: number; buildingCenter?: WorldCoordinate; }
// « boundary » / « boundary-opening » (ticket « MUR DE CLÔTURE + PORTAIL / PORTILLON RÉELS ») : le
// mur de clôture et ses accès sont sélectionnables comme n'importe quel élément de la scène, mais
// ils ne rejoignent JAMAIS les murs du bâtiment — ils vivent dans `ProjectPlan.site`.
// « stair » (ticket « ESCALIERS ARCHITECTURAUX RÉELS ») : un escalier est un OUVRAGE à part —
// il n'est ni un mur, ni un objet extérieur, et il appartient à deux niveaux à la fois (celui d'où
// il part, celui où il arrive). Il est sélectionnable et inspectable, jamais éditable à ce stade :
// sa géométrie vient du dessin, et rien dans l'interface ne doit laisser croire qu'on la corrige.
export type SelectableEntityType = "wall" | "door" | "window" | "opening" | "room" | "furniture" | "roof" | "exterior" | "boundary" | "boundary-opening" | "stair" | "surface";
/** `surface` : terrain, jardin, terrasse, plage, bassin, dalle, plafond, couverture, toit lu sur le plan
 *  (voir scene-surfaces.ts) — `surfaceKind` dit laquelle, pour ouvrir la bonne famille de matériaux. */
export interface SceneSelection { wallFace?: "front" | "back"; entityId: string; entityType: SelectableEntityType; levelId?: string; surfaceKind?: import("./scene-surfaces").SurfaceKind; }
// heightStatus/positionStatus : préparation d'architecture uniquement (étape 11, point 4) — permet
// à une future UI simple ("Hauteur estimée : 2,50 m", corrigible par l'utilisateur) de distinguer
// une valeur réellement lue sur le plan d'une valeur dérivée (preview-default,
// derived-from-level, derived-from-host-wall). Aucune interface n'est construite pour ces champs à
// ce stade ; ils ne font que suivre le même chemin déjà établi pour thicknessStatus/provenance.
export interface ResolvedEntity { roomType?: string; semanticSource?: "user"; architecturalRole?: "unconfirmed" | "wall"; entityId: string; entityType: SelectableEntityType; unit: PlanUnit; name?: string; roof?: RoofDefinition; exterior?: ExteriorObject; /** La surface sélectionnée (terrain, dalle, toit…), quand c'en est une. */ surface?: import("./scene-surfaces").SceneSurfaceRef; levelId?: string; levelName?: string; position?: Coordinate; start?: Coordinate; end?: Coordinate; length?: number; /** Orientation du mur en radians (voir segmentOrientation, geometry.ts) — jamais éditable (la topologie start/end ne l'est pas), affichée en degrés dans l'inspecteur. */ angle?: number; dimensions?: Dimensions; estimatedArea?: number; width?: number; height?: number; heightStatus?: Wall["heightStatus"]; elevationZ?: number; baseElevationZ?: number; thickness?: number; thicknessStatus?: Wall["thicknessStatus"]; hostWallId?: string; positionOnWall?: number; positionStatus?: Opening["positionStatus"]; roomId?: string; depth?: number; assetId?: string; assetName?: string; assetKind?: FurnitureAssetKind; assetFormat?: FurnitureAssetFormat; variantName?: string; availableVariants?: FurnitureAssetVariant[]; modelRef?: string; assetStatus?: "résolu" | "introuvable"; nominalDimensions?: FurnitureNominalDimensions; rotationZ?: number; scale?: FurnitureScale; variant?: string; materialRef?: string; materialId?: string; confidence?: number; provenance?: Provenance; /** Fiche du repérage menuiserie appliquée à cette ouverture, quand elle a pu lui être rapprochée (ticket « MENUISERIES + FAÇADES + COUPES + HSP »). */ joinery?: JoinerySpec; /** Le mur de clôture du plan de masse et, le cas échéant, l'accès sélectionné. */ boundary?: SiteBoundaryWall; boundaryOpening?: SiteBoundaryOpening; /** L'escalier reconstruit depuis le dessin, avec ses cotes et ce qui reste à confirmer. */ stair?: Stair; }
export interface WallView { wall: Wall; openings: Opening[]; }
export interface LevelView { level: Level; walls: WallView[]; rooms: Room[]; furniture: FurniturePlacement[]; /** Travées de façade CONFIRMÉES du niveau : celles qui portent leur fiche, donc leur hauteur. */ facadeSpans: FacadeSpan[]; /** Les escaliers qui PARTENT de ce niveau — un escalier appartient au plancher d'où l'on monte. */ stairs: Stair[]; }
export type LevelVisibility = string | null;
export type SceneNodeKind = "level" | "wall" | "wall-segment" | "wall-sill" | "wall-lintel" | "opening" | "opening-pane" | "room-surface" | "furniture";
export interface SceneNode { id: string; name: string; kind: SceneNodeKind; entityId: string; levelId: string; parentId?: string; }
export interface SceneRegistry { nodes: SceneNode[]; nodesByEntity: Map<string, SceneNode[]>; dependents: Map<string, string[]>; }
export interface NavigationLimits { minDistance: number; maxDistance: number; }
export interface NavigationClamp { camera: WorldCoordinate; target: WorldCoordinate; adjusted: boolean; }
export interface GeometryCache<T> { get(key: string, factory: () => T): T; has(key: string): boolean; size(): number; clear(): void; }
export type FurnitureAssetFormat = "glb" | "gltf";
export type FurnitureAssetKind = "placeholder" | "gltf";
export interface FurnitureNominalDimensions { width: number; depth: number; height: number; }
// `baseColor` (étape "Asset & Material Foundation", Phase 4) : seule propriété visuelle RÉELLE
// d'une variante aujourd'hui — une couleur unie appliquée au placeholder, exactement comme
// MaterialDefinition.baseColor pour la peinture (voir materials.ts, furnitureVariantMaterial).
// `materialRef` reste un lien texte non résolu vers un futur catalogue de tissus/matières
// texturées ("tissu-lin"...) qui n'existe pas encore : il ne pilote aucun rendu tant qu'aucun
// MaterialDefinition correspondant n'est créé. `sku` prépare un futur catalogue vendeur (une
// variante peut avoir sa propre référence, distincte de celle du produit parent).
export interface FurnitureAssetVariant { id: string; name: string; baseColor?: string; materialRef?: string; sku?: string; metadata?: Record<string, string | number | boolean>; }
// brandId/productId/manufacturer/sku (étape "Asset & Material Foundation", Phase 4) préparent
// l'évolution Brand -> Product -> Variant -> 3D Asset décrite dans le rapport d'étape, sans
// construire de marketplace : tous facultatifs, jamais renseignés par le catalogue de démonstration
// (voir furniture-catalog.ts). `thumbnailRef` prépare une vraie miniature produit (voir
// AddFurniturePanel.tsx, AssetThumb) ; comme `modelRef`, elle doit toujours être une référence
// locale (voir isLocalModelRef, réutilisée pour les deux dans describeAssetRefProblem).
interface FurnitureAssetBase { id: string; name: string; modelRef: string; category?: string; thumbnailRef?: string; nominalDimensions?: FurnitureNominalDimensions; /** Comment l'objet se pose : au sol (défaut), contre un mur (miroir, applique, meuble haut) ou au plafond. Un objet mural se pose sur la face finie d'un mur, tourné vers la pièce, à `mountHeight` mètres au-dessus du sol fini (bas de l'objet) — voir furniture-placement.ts. */ mount?: "floor" | "wall" | "ceiling"; mountHeight?: number; variants?: FurnitureAssetVariant[]; brandId?: string; productId?: string; manufacturer?: string; sku?: string; metadata?: Record<string, string | number | boolean>; }
export interface PlaceholderAssetRef extends FurnitureAssetBase { kind: "placeholder"; }
export interface GltfAssetRef extends FurnitureAssetBase { kind: "gltf"; format: FurnitureAssetFormat; }
/** Union discriminée : le renderer est obligé par le type de traiter les deux chemins. */
export type FurnitureAssetRef = PlaceholderAssetRef | GltfAssetRef;
export type FurnitureRenderPlan = { mode: "placeholder"; asset: FurnitureAssetRef; dimensions?: FurnitureNominalDimensions; anchor: boolean } | { mode: "gltf"; asset: GltfAssetRef; url: string; fallbackDimensions?: FurnitureNominalDimensions } | { mode: "missing"; reason: string };
export interface FurnitureScale { x: number; y: number; z: number; }
export interface FurnitureTransform { position: Coordinate; elevationZ: number; rotationZ: number; scale: FurnitureScale; }
export interface FurniturePlacement { roomId?: string; entityId: string; entityType: "furniture"; levelId?: string; assetId: string; transform: FurnitureTransform; variant?: string; materialRef?: string; confidence?: number; provenance?: Provenance; }
export interface FurnitureWorldTransform { position: WorldCoordinate; rotationY: number; scale: WorldCoordinate; }
export interface ResolvedFurnitureAsset { placement: FurniturePlacement; asset: FurnitureAssetRef | null; reason?: string; }

// Catalogue générique (étape "fondation Materials + Asset Catalog") : volontairement distinct de
// FurnitureAssetRef (qui décrit COMMENT rendre un asset — placeholder ou GLTF, format, variantes)
// plutôt que de le remplacer. AssetDefinition décrit une ENTRÉE DE CATALOGUE (catégorie, fabricant,
// référence produit) — le point de vue "je choisis un objet dans une liste", pas "je rends un
// objet dans la scène". manufacturer/sku préparent un futur catalogue vendeur sans coder la
// structure autour d'une marque particulière ; aucune marketplace ni paiement ici.
export type AssetCategory = "Canapés" | "Fauteuils" | "Tables" | "Chaises" | "Lits" | "Rangements" | "Bureaux" | "Luminaires" | "Tapis" | "Plantes" | "Décoration" | "Cuisine" | "Électroménager" | "Salle de bain" | "Extérieur";
// `style` (étape "PASSE CIBLÉE STUDIO 3D", point 8) : recopié de `FurnitureAssetRef.metadata.style`
// quand il est RÉELLEMENT renseigné (les modèles de la collection contemporaine), sinon absent —
// jamais un style deviné pour les autres entrées. C'est ce champ, et lui seul, qui alimente le
// filtre "Contemporain" de la bibliothèque.
// `premium` (étape "CONSOLIDATION PRODUIT", point 19) : appartenance à la collection
// Real3DRender Premium — une SÉLECTION éditoriale réelle (modèles glTF vérifiés, dimensions
// mesurées), jamais un badge marketing appliqué à tout le catalogue. `retired` (point 18) : asset
// daté/médiocre retiré par défaut de la collection active — il reste résolvable pour les projets
// qui l'utilisent déjà, et l'administrateur peut le republier (voir common-catalog-resolve.ts).
export interface AssetDefinition { id: string; name: string; category: AssetCategory; modelRef: string; thumbnailRef?: string; defaultDimensions?: FurnitureNominalDimensions; brandId?: string; productId?: string; manufacturer?: string; sku?: string; style?: string; premium?: boolean; retired?: boolean; }

// Représentation métier d'un matériau, indépendante de Three.js : jamais un Material Three.js
// n'est sérialisé dans SceneEdits ni ProjectPlan — seul ce type, et l'identifiant stable `id`, y
// circulent (voir materials.ts pour la construction, transitoire, d'un Material Three.js à partir
// de cette définition, jamais l'inverse).
// "Extérieur" (étape "PASSE CIBLÉE STUDIO 3D", point 2) : revêtements de SOL extérieur (gazons,
// gravier, dallage, terre…). Catégorie à part entière plutôt que des entrées dispersées dans
// Pierre/Béton — un gazon n'a rien à faire à côté d'un marbre de salle de bain dans un sélecteur,
// et c'est cette catégorie que le panneau Extérieur met en avant par défaut.
// "Premium" ajoutée à l'étape "FINAL PRODUCT PASS" (point 13) : marbres, onyx, terrazzo, zellige et
// bois nobles — les matières que le produit doit savoir montrer, regroupées pour être trouvables.
export type MaterialCategory = "Peinture" | "Bois" | "Pierre" | "Carrelage" | "Premium" | "Béton" | "Métal" | "Tissu" | "Verre" | "Extérieur";
// Jeu de textures PBR d'un matériau (étape "Asset & Material Foundation", Phase 4) : schéma
// préparé pour représenter de vrais matériaux photoréalistes, mais non encore exploité par
// customMaterial() (voir materials.ts) tant qu'aucun fichier de texture réel n'existe dans
// public/assets/textures/ — écrire le chargement (chargeur de texture du moteur 3D, colorSpace
// correct par carte, repeat/wrapping) sans pouvoir le vérifier visuellement serait le genre de
// réglage "au hasard" que cette phase doit éviter. Chaque *Ref doit rester une référence LOCALE
// (même contrainte que FurnitureAssetRef.modelRef, voir isLocalModelRef) : jamais une texture
// téléchargée arbitrairement. `colorMapRef` seul doit être décodé en sRGB au rendu ; les cartes
// normal/roughness/metalness/ao sont des données linéaires, jamais sRGB.
export interface MaterialTextureSet { colorMapRef?: string; normalMapRef?: string; roughnessMapRef?: string; metalnessMapRef?: string; aoMapRef?: string; repeat?: { x: number; y: number }; }
export interface MaterialDefinition { id: string; name: string; category: MaterialCategory; baseColor: string; roughness?: number; metallic?: number; normalStrength?: number; textures?: MaterialTextureSet;
  /** `true` quand la teinte du matériau est LIBREMENT choisie par l'utilisateur (point 14 :
   *  « PEINTURE : toutes couleurs », « ZELLIGE : blanc, sable, vert, bleu, terracotta, autres
   *  teintes »). Une peinture est un aplat, un zellige est une glaçure colorée sur un relief
   *  constant : dans les deux cas la couleur est un vrai paramètre, pas une variante figée. Les
   *  matières dont la couleur EST la matière (marbre, bois, terrazzo) ne le sont pas — les
   *  recolorier produirait un matériau qui n'existe pas. */
  tintable?: boolean;
}

/** Réglages appliqués PAR SURFACE au-dessus d'un matériau du catalogue (point 14). Tous facultatifs :
 *  une surface sans override rend exactement comme avant cette étape. `scale` multiplie la
 *  répétition du catalogue (2 = motif deux fois plus dense), `rotationDegrees` fait pivoter le
 *  motif — utile pour un parquet ou un dallage, sans effet visible sur une peinture unie. */
export interface FurnitureFinish extends SurfaceMaterialOverride { materialId?: string; }
export interface SurfaceMaterialOverride { color?: string; roughness?: number; scale?: number; rotationDegrees?: number; }

// Représentation métier d'une vue caméra (étape "Lighting / Environment / Camera"), indépendante de
// Three.js : `position`/`target` sont de simples WorldCoordinate (mètres), jamais un Vector3 Three.js.
// Les 3 presets prédéfinis (voir camera-catalog.ts) sont résolus depuis le cadrage réel du plan
// (SceneFraming) au moment de l'application — leur `position`/`target` concrets varient donc d'un
// projet à l'autre, contrairement à une vue enregistrée par l'utilisateur (« Enregistrer cette
// vue »), qui capture les coordonnées réelles de la caméra à l'instant de la sauvegarde.
export interface CameraPreset { id: string; name: string; position: WorldCoordinate; target: WorldCoordinate; fov: number; exposure?: number; }

// Ambiance globale de la scène (fond + intensité générale), indépendante de Three.js. Aucun HDRI
// n'est utilisé : `background` reste une couleur unie (voir environment-catalog.ts), faute d'asset
// HDR réel dans public/ — ne jamais simuler un fond panoramique qui n'existe pas.
export type EnvironmentType = "day" | "sunset" | "evening" | "studio" | "night";
export interface EnvironmentPreset { id: string; name: string; type: EnvironmentType; intensity: number; background?: string; }

// Réglage fin de l'éclairage (soleil/ambiante/température de couleur), indépendant de Three.js.
// `temperature` (kelvins approximatifs) ne construit qu'une teinte de lumière au rendu (voir
// materials.ts/Real3DScene.tsx), jamais stockée comme objet Three.js.
export interface LightingPreset { id: string; name: string; sunIntensity?: number; ambientIntensity?: number; temperature?: number; }

// "3" ajoute environmentId/lightingId/cameraViews/activeCameraViewId (voir edit-persistence.ts pour
// la migration "2" -> "3") : mêmes principes que l'ajout précédent, un document "2" n'en a jamais
// entendu parler et se voit attribuer des valeurs vides/nulles au premier rechargement. "4" ajoute
// roomMaterials/furnitureVariants (étape "Asset & Material Foundation", Phase 4 — voir la migration
// "3" -> "4"), même principe.
export type { TourPoint } from "./tour.ts";
import type { TourPoint } from "./tour.ts";

export type SceneEditsVersion = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";
export interface FurnitureTransformOverride { position?: Coordinate; elevationZ?: number; rotationZ?: number; scale?: FurnitureScale; }
export interface OpeningTransformOverride { hostWallId?: string; type?: Opening["type"]; positionOnWall?: number; width?: number; height?: number; elevationZ?: number; }
/** `start`/`end` sont ouverts depuis l'étape "AUTHORING 3D" (déplacer une extrémité, modifier la
 *  longueur) : la topologie d'un mur n'est donc plus immuable. Toute modification passe par
 *  validateWallEdit, qui resoumet le mur candidat à la segmentation réelle — une extrémité déplacée
 *  qui ne laisserait plus la place à une ouverture hébergée est refusée, jamais appliquée en
 *  silence. `connectedWallIds`/`levelId` restent hors contrat. */
export interface WallTransformOverride { baseElevationZ?: number; thickness?: number; height?: number; start?: Coordinate; end?: Coordinate; }

// Toit V1 (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 1) : volontairement paramétrique et
// non un maillage libre — un toit est décrit par sa forme, sa pente et son débord, jamais par une
// géométrie sérialisée. Deux formes réelles seulement : "flat" (dalle horizontale) et "gable"
// (deux pans symétriques autour d'un faîtage). `footprint` est l'emprise réelle calculée depuis les
// murs du niveau au moment de la création (voir roof.ts, roofFootprintFromWalls) : la stocker évite
// qu'un toit change silencieusement de taille quand un mur est édité ensuite, tout en restant
// recalculable à la demande par l'utilisateur ("Ajuster aux murs").
export type RoofKind = "flat" | "gable";
export interface RoofFootprint { minX: number; minY: number; maxX: number; maxY: number; }
export interface RoofDefinition { sections?: RoofDefinition[]; slopePercent?: number; slopeAxis?: "x"|"y"; outline?: Coordinate[]; holes?: Coordinate[][]; userConfirmedAt?: string; kind: RoofKind; levelId: string; footprint: RoofFootprint; baseElevationZ: number; /** Hauteur du faîtage au-dessus de `baseElevationZ` (m). Ignorée par un toit plat. */ ridgeHeight: number; /** Axe du faîtage d'un toit 2 pans : "x" = faîtage parallèle à l'axe X. */ ridgeAxis: "x" | "y"; /** Débord au-delà de l'emprise des murs (m), appliqué sur les 4 côtés. */ overhang: number; /** Épaisseur visuelle de la dalle/des pans (m). */ thickness: number; materialId: string | null; /** Matériau des deux pignons d'un toit 2 pans (celui des façades) ; absent : l'enduit par défaut. */ gableMaterialId?: string | null; gableOverride?: SurfaceMaterialOverride; }

// Objets extérieurs (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 2) : une seule liste plate pour
// toutes les natures d'extérieur plutôt qu'un store par type — un arbre, une piscine et une dalle
// partagent exactement le même cycle de vie (ajouter/déplacer/pivoter/redimensionner/supprimer) et
// n'ont pas besoin de types de persistance distincts. `dimensions.height` porte la PROFONDEUR pour
// une piscine (creusée sous le niveau 0) et la hauteur pour tout le reste — voir exterior-catalog.ts,
// qui définit le gabarit par défaut et les bornes réelles de chaque nature. `assetId` n'est
// renseigné que pour "outdoor-furniture" (référence au catalogue de mobilier réel) ; les autres
// natures sont rendues procéduralement (voir ExteriorMesh), jamais via un GLTF inexistant.
// "hedge"/"rock"/"pot"/"pergola"/"path" ajoutés à l'étape "PASSE CIBLÉE STUDIO 3D" (point 2) :
// mêmes cycle de vie et validation que les natures existantes, dessinés eux aussi procéduralement.
// "palm", "grass-tuft", "flower-bed" et "green-wall" ajoutés à l'étape "FINAL PRODUCT PASS"
// (point 15). "green-wall" est le seul objet extérieur pensé pour être posé CONTRE une façade :
// c'est un panneau végétal ajouté DEVANT le mur, jamais une modification du mur lui-même — le mur
// architectural, ses ouvertures et ses dimensions restent strictement intacts.
export type ExteriorKind = "railing" | "terrace" | "ground" | "pool" | "tree" | "palm" | "shrub" | "plant" | "grass-tuft" | "flower-bed" | "green-wall" | "outdoor-furniture" | "hedge" | "rock" | "pot" | "pergola" | "path" | "surface";
export interface ExteriorDimensions { width: number; depth: number; height: number; }
export interface ExteriorObject { entityId: string; kind: ExteriorKind; name: string; position: Coordinate; elevationZ: number; rotationZ: number; dimensions: ExteriorDimensions; materialId: string | null; assetId?: string; /** Sol dessiné (`surface`) : son contour en MÈTRES, relatif à `position`, avant rotation ; mis à
 *  l'échelle de `dimensions` au rendu, pour que « Taille » agisse aussi sur une forme libre. */ outline?: Array<{ x: number; y: number }>; /** Trous du sol dessiné, dans le même repère que `outline`. */ holes?: Array<Array<{ x: number; y: number }>>; }
/** Un soubassement : la ou les faces habillées, le matériau du catalogue, la hauteur (m) et son réglage. */
export interface WallPlinth { face: "front" | "back" | "both"; materialId: string; height: number; override?: SurfaceMaterialOverride; }
export interface ExteriorTransformOverride { position?: Coordinate; elevationZ?: number; rotationZ?: number; dimensions?: ExteriorDimensions; materialId?: string | null; /** Nouveau contour d'un sol dessiné (sommets modifiés), voir surfaceFromVertices. */ outline?: Array<{ x: number; y: number }>; /** Nouveaux trous (liste complète ; vide : plus de trou). */ holes?: Array<Array<{ x: number; y: number }>>; }
/** Overrides sérialisables appliqués au rendu. `walls` est ouvert depuis l'étape 10, limité à
 *  `baseElevationZ`/`thickness`/`height` (voir validateWallEdit) — jamais `start`/`end`.
 *  `openings` est ouvert depuis l'étape 9, limité aux portes et fenêtres (voir validateOpeningEdit).
 *  `addedFurniture` porte des FurniturePlacement COMPLETS (pas des overrides) : un meuble ajouté
 *  par l'utilisateur n'existe dans aucun ProjectPlan ni aucune prop `furniture` externe — SceneEdits
 *  est sa seule source de vérité. `deletedFurniture` masque au rendu un entityId qu'il vienne du
 *  ProjectPlan/de la prop `furniture` ou de `addedFurniture` : un mécanisme unique pour les deux
 *  origines, plutôt que de retirer un meuble ajouté de `addedFurniture` (annuler une suppression
 *  redonnerait alors exactement le même état, sans cas particulier). `wallMaterials` associe un
 *  entityId de mur à un materialId stable (voir material-catalog.ts) — jamais un Material Three.js.
 *  `environmentId`/`lightingId` référencent chacun un preset stable (voir environment-catalog.ts/
 *  lighting-catalog.ts) ; `null` signifie « ambiance par défaut », c'est-à-dire le rendu actuel
 *  inchangé (aucune régression pour un projet qui n'a jamais choisi d'ambiance). `cameraViews`
 *  contient uniquement les vues enregistrées par l'utilisateur (« Enregistrer cette vue ») — les 3
 *  presets prédéfinis (Vue salon/large/rapprochée) ne sont jamais persistés ici, seul leur id
 *  stable circule via `activeCameraViewId` lorsqu'ils sont sélectionnés (voir camera-catalog.ts).
 *  `roomMaterials` (Phase 4 — Asset & Material Foundation) fait pour le sol d'une pièce exactement
 *  ce que `wallMaterials` fait pour un mur : entityId de pièce -> materialId, même catalogue, jamais
 *  un second système. `furnitureVariants` associe un entityId de meuble à un variantId de l'asset
 *  résolu (voir furniture-catalog.ts) : un override utilisateur, distinct de
 *  `FurniturePlacement.variant` (la variante d'origine, jamais modifiée ici). */
// furnitureAssets (Real3D Studio — Smart Placement + Duplication + Replace) : même mécanique que
// furnitureVariants ci-dessous, mais pour l'identifiant d'asset lui-même ("Remplacer") — un
// entityId qui n'y figure pas garde l'assetId d'origine du placement, jamais une seconde source de
// vérité pour le mobilier ajouté par l'utilisateur (addedFurniture porte déjà son propre assetId).
// `addedWalls`/`deletedWalls`/`addedOpenings`/`deletedOpenings` (étape "AUTHORING 3D") reprennent
// EXACTEMENT la mécanique déjà éprouvée par addedFurniture/deletedFurniture : un mur ajouté n'existe
// dans aucun ProjectPlan (SceneEdits en est la seule source de vérité), et une suppression masque un
// id quelle que soit son origine (plan importé OU ajout utilisateur) plutôt que de retirer l'entrée
// de `addedWalls` — annuler une suppression redonne ainsi le même état, sans cas particulier.
// Supprimer un mur masque aussi implicitement les ouvertures qu'il héberge (voir applyWallEdits) :
// une porte sans mur hôte n'a aucune géométrie possible. `roof` est unique par projet (V1 : un seul
// toit, sur un seul niveau) ; `null` = aucun toit, l'état de tout projet existant.
// `seasonId` (étape "PASSE CIBLÉE STUDIO 3D", point 3) : une SAISON est une couche visuelle
// supplémentaire, jamais un remplacement de `environmentId`/`lightingId` — elle teinte la
// végétation et propose une ambiance par défaut, que l'utilisateur reste libre de changer ensuite.
// `null` = aucune saison choisie, c'est-à-dire exactement le rendu d'avant cette étape.
/** Modification d'un niveau (ticket « NIVEAUX + TOITURE/TERRASSE ») appliquée PAR-DESSUS le
 *  ProjectPlan, jamais dans le plan lui-même : renommer un étage, changer sa hauteur ou son
 *  élévation, le masquer. Le plan issu de l'analyse reste donc la vérité importée, et toute
 *  modification reste annulable, versionnée et réversible comme n'importe quelle autre édition. */
export interface LevelOverride { confirmedAt?: string; name?: string; height?: number; elevationZ?: number; hidden?: boolean; }

/** Un niveau tel qu'il est RÉELLEMENT affiché : le niveau du plan (ou un niveau créé par
 *  l'utilisateur) avec ses overrides déjà appliqués. `origin` distingue les deux pour l'interface —
 *  supprimer un niveau du plan le masque du modèle, supprimer un niveau ajouté le retire vraiment.
 *  `kind` : "roof-terrace" est un niveau de toiture aménageable (objectif 3), pas un étage habité. */
export interface ResolvedLevel extends Level { hidden: boolean; origin: "plan" | "user"; kind: "floor" | "roof-terrace"; }

/** Réglages de la CLÔTURE décidés par l'utilisateur. Ils ne remplacent jamais une mesure du
 *  dossier : `heightM` renseigne une hauteur que le plan ne donne pas, `hidden` la masque. */
export interface BoundaryOverride { heightM?: number; hidden?: boolean }
/** UN OBJET IMPORTÉ DEPUIS L'APPAREIL ET POSÉ DANS CETTE SCÈNE (ticket « IMPORT LOCAL », point 5G).
 *
 *  Il vit dans les éditions du projet, et non dans un catalogue : c'est précisément ce que veut dire
 *  « Utiliser une fois » — l'utilisateur n'a pas eu à créer de fiche produit, mais son meuble doit
 *  quand même être là au rechargement suivant. `modelRef` est l'URL d'API du fichier réellement
 *  stocké côté serveur (voir project-asset-store.ts), jamais un blob: local qui mourrait avec
 *  l'onglet.
 *
 *  Champ FACULTATIF et rétro-compatible, comme `boundary` : un document enregistré avant ce ticket
 *  n'en a pas, et sa scène rend exactement comme avant. */
export interface ImportedSceneAsset {
  /** Identifiant utilisé par les placements. Préfixé pour ne jamais entrer en collision avec un
   *  identifiant de catalogue. */
  id: string;
  name: string;
  category: AssetCategory;
  modelRef: string;
  /** Encombrement RÉEL en mètres : mesuré sur la géométrie, corrigé par l'utilisateur si besoin.
   *  Sans lui, l'objet entrerait dans la scène à une échelle arbitraire. */
  defaultDimensions: FurnitureNominalDimensions;
}

export interface BuildingReviewDecision {
  kind: "opening" | "wall" | "element" | "room";
  action: "confirm" | "ignore";
  fields: string[];
  confirmedAt: string;
  reason?: string;
}
/** La pièce ouverte dans l'atelier, telle qu'elle est ENREGISTRÉE.
 *
 *  Pas seulement son identifiant : `reconstructBuilding` numérote les pièces par leur rang dans le
 *  niveau, un rang qui bouge dès qu'une cloison est confirmée ou une cellule ignorée. `anchor` est
 *  un point intérieur à la pièce, dans les unités du plan — la géométrie, elle, ne se renumérote
 *  pas, et c'est elle qui tranche quand l'identifiant a changé (voir workshop-room.ts). */
export interface WorkshopRoomRef { roomId: string; levelId?: string; anchor: Coordinate; }

export interface SceneEdits {
  cadRoofDimensions?: Record<string, import("./roof-dimensions").CadRoofDimensions>;
  roomDefinitions?: Record<string, import("./room-definitions").RoomDefinition>;
  /** Pièce ouverte dans l'atelier (ticket « ATELIER SUR LES PROJETS EXISTANTS »). Facultatif et
   *  rétro-compatible, même principe que `boundary` : un projet enregistré avant ce ticket n'a pas
   *  ce champ et s'ouvre simplement sur le bâtiment entier, comme avant. */
  workshop?: WorkshopRoomRef | null;
  furnitureGroups?: import("./kitchen-composition").FurnitureGroup[]; furnishingZones?: import("./furnishing-zones").FurnishingZone[]; drawingCalibration?: import("./drawing-calibration").DrawingCalibration; buildingReview?: Record<string, BuildingReviewDecision>; version: SceneEditsVersion;
  /** Objets importés depuis l'appareil (ticket « IMPORT LOCAL ») : facultatif et rétro-compatible,
   *  même principe que `boundary`. */
  importedAssets?: ImportedSceneAsset[];
  /** Clôture (v10) : facultatif et rétro-compatible — un document enregistré avant ce ticket n'a
   *  pas ce champ, la clôture rend alors exactement ce que le dossier dit. */
  boundary?: BoundaryOverride; furniture: Record<string, FurnitureTransformOverride>; walls: Record<string, WallTransformOverride>; openings: Record<string, OpeningTransformOverride>; addedFurniture: FurniturePlacement[]; deletedFurniture: string[]; addedWalls: Wall[]; deletedWalls: string[]; addedOpenings: Opening[]; deletedOpenings: string[]; roof: RoofDefinition | null; /** L'utilisateur a RETIRÉ la toiture. Distinct de `roof: null`, qui signifie seulement « aucune  *  toiture d'édition ». Sans cette distinction, une toiture DOCUMENTÉE par le dossier  *  (sablière et faîtage cotés sur les façades) reviendrait à chaque ouverture du projet,  *  puisque rien ne dirait qu'on n'en veut pas. Absent = jamais refusée. */ roofDismissed?: boolean; exterior: ExteriorObject[]; wallMaterials: Record<string, string>; /** Soubassements de façade : une bande de parement au pied du mur, côté extérieur (voir plan-trace/facade-3d.ts). */ wallPlinths?: Record<string, WallPlinth>; roomMaterials: Record<string, string>;
  /** Réglages fins appliqués PAR SURFACE au-dessus du matériau choisi (point 14 : couleur libre,
   *  rugosité, échelle, rotation du motif). Facultatif et rétro-compatible : un document
   *  SceneEdits enregistré avant cette étape n'a pas ce champ, toutes les surfaces rendent alors
   *  exactement comme avant. La clé est l'identifiant de la surface — mur, pièce ou objet
   *  extérieur — le même que celui utilisé par wallMaterials/roomMaterials. */
  materialOverrides?: Record<string, SurfaceMaterialOverride>;
  /** Finitions du meuble entier, propres à chaque instance. Les matériaux du fichier restent intacts. */
  furnitureFinishes?: Record<string, FurnitureFinish>;
  /** Revêtement choisi PAR SURFACE de la scène — terrain, jardin, terrasse, dalle, toit (voir
   *  scene-surfaces.ts) : la clé est l'identifiant stable du maillage. Facultatif et rétro-compatible. */
  surfaceMaterials?: Record<string, string>; furnitureVariants: Record<string, string>; furnitureAssets: Record<string, string>; environmentId: string | null; lightingId: string | null; seasonId: string | null; cameraViews: CameraPreset[]; activeCameraViewId: string | null;
  /** Niveaux (v8). `levels` porte les modifications des niveaux existants comme des niveaux
   *  ajoutés (même table, la clé est l'identifiant du niveau) ; `addedLevels` les niveaux créés de
   *  toutes pièces ; `deletedLevels` ceux retirés de la scène — un niveau du plan y est simplement
   *  listé, il n'est jamais effacé du ProjectPlan. */
  levels: Record<string, LevelOverride>; addedLevels: Level[]; deletedLevels: string[];
  /** Points de la visite virtuelle 360° (v9, ticket « VISITE VIRTUELLE »). Des POINTS DE VUE, pas
   *  une seconde description du bâtiment : la visite affiche la scène réelle du projet. Vide pour
   *  tout projet antérieur, la visite est alors simplement absente — aucune régression. */
  tour: TourPoint[]; }

/** Saison (étape "PASSE CIBLÉE STUDIO 3D", point 3). Volontairement PAS une simulation : une
 *  palette de végétation + une teinte d'ambiance + une ambiance lumineuse par défaut. `foliage`,
 *  `shrub`, `plant` remplacent les couleurs procédurales de VEGETATION_COLORS quand une saison est
 *  active ; `groundTint` teinte les revêtements extérieurs de type gazon (jamais les matériaux
 *  minéraux, qui ne changent pas avec les saisons). */
export interface SeasonPreset { id: string; name: string; foliage: string; shrub: string; plant: string; trunk: string; groundTint: string | null; defaultEnvironmentId: string; defaultLightingId: string; description: string; }

// DesignVariant (Imagine V1) : proposition d'AMBIANCE pour UNE pièce — jamais l'architecture.
// Sérialisable, indépendante de Three.js et de ProjectPlan : ne référence que des identifiants
// stables déjà validés ailleurs (materialCatalog, assetCatalog + ses variantes, lighting-catalog,
// environment-catalog), jamais une valeur inventée par le fournisseur IA (voir
// src/lib/design/design-variant.ts pour la validation contre le catalogue réel, avant toute
// génération ET avant toute application). `summary` est une extension légère de la structure
// demandée dans l'étape (id/name/roomId/sourcePrompt/wallMaterials/roomMaterial/
// furnitureSuggestions/furnitureVariants/lightingPresetId/environmentId/createdAt) : sans un texte
// honnête à afficher, ImaginePanel.tsx n'aurait que l'id technique à montrer sous chaque
// proposition. `furnitureSuggestions` propose des pièces NOUVELLES (assetId, variante facultative)
// — jamais une position: la position réelle n'est décidée qu'au moment de l'application (voir
// scene-edits.ts, applySceneEditOperation "design-variant-apply"), exactement comme un ajout par
// clic (voir addFurniture dans Real3DScene.tsx). `furnitureVariants` ne concerne que le mobilier
// EXISTANT de la pièce (changer sa couleur/matière, même mécanique que l'override manuel).
export interface DesignFurnitureSuggestion { assetId: string; variantId?: string; }
export interface DesignVariant { id: string; name: string; summary: string; roomId: string; sourcePrompt: string; wallMaterials: Record<string, string>; roomMaterial: string | null; furnitureSuggestions: DesignFurnitureSuggestion[]; furnitureVariants: Record<string, string>; lightingPresetId: string | null; environmentId: string | null; createdAt: string; }

export type SceneEditOperation = { kind: "cad-roof-dimensions"; entityId: string; dimensions: import("./roof-dimensions").CadRoofDimensions | null } | { kind: "furniture-finish"; entityId: string; patch: FurnitureFinish | null } | { kind: "finish-palette"; paletteId: string; levelId: string | null; replace: boolean } | { kind: "room-define"; entityId: string; name: string; roomType: import("./room-definitions").RoomFunction } | { kind: "room-delete"; entityId: string } | { kind: "room-restore"; entityId: string } | { kind: "workshop-room"; room: WorkshopRoomRef | null } | {kind:"furniture-group-set";entityId:string;group:import("./kitchen-composition").FurnitureGroup|null} | {kind:"zone-set";entityId:string;zone:import("./furnishing-zones").FurnishingZone|null} | {kind:"roof-reset";entityId:string} | {kind:"review-batch";entityId:string;operations:SceneEditOperation[]} | {kind:"drawing-calibrate";entityId:string;calibration:import("./drawing-calibration").DrawingCalibration} | { kind: "building-review"; entityId: string; changes: Array<{ id: string; decision: BuildingReviewDecision; createdWalls?: Wall[]; opening?: OpeningTransformOverride; wall?: WallTransformOverride }> } | { kind: "tour-point-add"; point: TourPoint } | { kind: "tour-point-update"; pointId: string; patch: Partial<Omit<TourPoint, "id">> } | { kind: "tour-point-delete"; pointId: string } | { kind: "tour-point-move"; pointId: string; direction: -1 | 1 } | { kind: "furniture-transform"; entityId: string; patch: FurnitureTransformOverride } | { kind: "furniture-reset"; entityId: string } | { kind: "furniture-add"; placement: FurniturePlacement } | { kind: "furniture-delete"; entityId: string } | { kind: "furniture-replace"; entityId: string; assetId: string } | { kind: "opening-transform"; entityId: string; patch: OpeningTransformOverride } | { kind: "opening-reset"; entityId: string } | { kind: "opening-add"; opening: Opening } | { kind: "opening-delete"; entityId: string } | { kind: "wall-transform"; entityId: string; patch: WallTransformOverride } | { kind: "wall-reset"; entityId: string } | { kind: "wall-add"; wall: Wall } | { kind: "wall-delete"; entityId: string } | { kind: "wall-material"; face?: "front" | "back"; entityId: string; materialId: string | null } | { kind: "room-material"; entityId: string; materialId: string | null } | { kind: "surface-material"; entityId: string; materialId: string | null } | { kind: "furniture-variant"; entityId: string; variantId: string | null } | { kind: "ambiance-set"; environmentId: string | null; lightingId: string | null } | { kind: "camera-select"; presetId: string | null } | { kind: "camera-save"; preset: CameraPreset } | { kind: "design-variant-apply"; variant: DesignVariant } | { kind: "roof-set"; roof: RoofDefinition | null } | { kind: "exterior-add"; object: ExteriorObject } | { kind: "exterior-transform"; entityId: string; patch: ExteriorTransformOverride } | { kind: "exterior-delete"; entityId: string } | { kind: "season-set"; seasonId: string | null } | { kind: "material-override"; entityId: string; patch: SurfaceMaterialOverride | null } | { kind: "level-add"; level: Level } | { kind: "level-update"; levelId: string; patch: LevelOverride } | { kind: "level-delete"; levelId: string } | { kind: "level-duplicate"; sourceLevelId: string; level: Level; walls: Wall[]; openings: Opening[] } | { kind: "roof-terrace-create"; level: Level; roof: RoofDefinition } | { kind: "boundary-set"; patch: BoundaryOverride } | { kind: "asset-import"; asset: ImportedSceneAsset; placement?: FurniturePlacement };
export interface SceneEditContext { editableRoofs?: import("../../types").CadRoof[]; finishableRoofs?: Pick<import("../../types").CadRoof, "id" | "levelId" | "kind">[]; reviewIds?: string[]; placements: FurniturePlacement[]; levelIds: string[]; levels?: Level[]; catalog: FurnitureAssetRef[]; walls: Wall[]; openings: Opening[]; rooms: Room[]; unit: PlanUnit; }
export type WallCreationValidation = { ok: true; wall: Wall } | { ok: false; reason: string };
export type OpeningCreationValidation = { ok: true; opening: Opening } | { ok: false; reason: string };
export type ExteriorEditValidation = { ok: true; object: ExteriorObject } | { ok: false; reason: string };
export type SceneEditResult = { ok: true; edits: SceneEdits } | { ok: false; reason: string };
export type FurnitureEditValidation = { ok: true; transform: FurnitureTransform; override: FurnitureTransformOverride } | { ok: false; reason: string };
export type OpeningEditValidation = { ok: true; opening: Opening; override: OpeningTransformOverride } | { ok: false; reason: string };
export type WallEditValidation = { ok: true; wall: Wall; override: WallTransformOverride } | { ok: false; reason: string };
export interface EditHistory { past: SceneEdits[]; present: SceneEdits; future: SceneEdits[]; limit: number; }
export interface EditCommit { history: EditHistory; rejected: string | null }
export interface SceneEditsDocument { format: string; version: number; planSchemaVersion: "1.0"; edits: SceneEdits; savedAt?: string; }
export type SceneEditsLoadResult = { ok: true; document: SceneEditsDocument; migratedFrom: number | null } | { ok: false; reason: string };

// Objet sérialisable préparant un futur ImageRenderProvider (étape "Lighting / Environment /
// Camera", point 8) : décrit l'état VISUEL de la scène par des identifiants stables plutôt que par
// une image sans structure — exactement l'esprit de `wall-12 -> travertine-beige`. Jamais un objet
// Three.js ici ; `environment`/`lighting` sont `null` quand aucune ambiance n'a été choisie (rendu
// par défaut). Construit à la demande (voir render-snapshot.ts), jamais persisté tel quel dans
// SceneEdits : seuls les ids qui le composent (wallMaterials, environmentId...) le sont.
export interface RenderSnapshot { furnitureFinishes?: Record<string, FurnitureFinish>; materialOverrides?: Record<string, SurfaceMaterialOverride>; surfaceMaterials?: Record<string, string>; projectId: string; camera: CameraPreset; environment: EnvironmentPreset | null; lighting: LightingPreset | null; season: SeasonPreset | null; visibleWalls: string[]; materials: Record<string, string>; roomMaterials: Record<string, string>; furnitureAssets: Array<{ entityId: string; assetId: string; variantId?: string }>; roof: RoofDefinition | null; exterior: ExteriorObject[]; /** Niveaux réellement visibles au moment du rendu, du plus bas au plus haut (ticket « NIVEAUX »). Un bâtiment à étages doit être décrit comme tel au fournisseur d'images, sinon il produit systématiquement une maison de plain-pied. */ levels: Array<{ id: string; name: string; elevationZ: number; height: number; kind: "floor" | "roof-terrace" }>; }
