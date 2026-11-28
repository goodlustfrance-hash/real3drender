import type { ArchitecturalSources, CanonicalMapping, OpeningHostBinding, PdfArchitectureEvidence } from "./canonical-architecture.ts";
export type PlanUnit = "m" | "cm" | "mm";
export type CoordinateSpace = "image" | "plan" | "world";
export interface Coordinate { x: number; y: number; space?: CoordinateSpace; }
export type Point = Coordinate;
export interface Dimensions { width: number; height: number; }
export interface ImageToPlanTransform { scaleX: number; scaleY: number; offsetX: number; offsetY: number; rotationDegrees: number; }
export interface CoordinateSystem { unit: PlanUnit; origin: Coordinate; axisX: Coordinate; axisY: Coordinate; positiveX: "right" | "left"; positiveY: "up" | "down"; documentOrientation: "portrait" | "landscape" | "square"; sourceDimensions?: Dimensions; planDimensions?: Dimensions; imageToPlan?: ImageToPlanTransform; planToWorld?: { elevationZ: number; scale: number }; }
/** Provenance BIM conservée telle qu'elle a été LUE dans le fichier d'origine (ticket « IMPORT IFC
 *  BIM RÉEL ») : elle permet de relier n'importe quel objet Real3DRender à son élément IFC —
 *  GlobalId, type, étage, matériau, propriétés. Absente pour tout ce qui ne vient pas d'un BIM. */
export interface BimSource { globalId?: string; ifcType?: string; name?: string; storey?: string; material?: string; properties?: Record<string, string | number>; }
export interface Provenance { source: "ai" | "user" | "computed" | "imported"; provider?: string; analyzedAt?: string; analysisVersion?: string; bim?: BimSource; }
export type EntityProvenance = Provenance;
export interface DetectedElement { id: string; type: DetectedElementType; name: string; position: Coordinate; confidence: number; provenance?: Provenance; metadata?: Record<string, string | number>; }
export type DetectedElementType = "furniture" | "sanitary" | "kitchen" | "outlet" | "light" | "material" | "column" | "other";
/** Épaisseur du plancher AU-DESSUS de ce niveau, quand un document la donne. Sert à l'empilement
 *  et au contrôle « hauteur libre + dalle = altitude du niveau suivant » (ticket « MENUISERIES +
 *  FAÇADES + COUPES + HSP », point 7). */
export interface Level { userConfirmedAt?: string; role?: "floor" | "roof" | "roof_terrace"; id: string; name: string; index: number; elevationZ: number; height: number; heightStatus?: "known" | "preview-default"; slabThickness?: number; commercialName?: string; unit: PlanUnit; provenance?: Provenance; }
export interface Room { semanticSource?: "user"; id: string; name: string; type: string; estimatedArea?: number; position: Coordinate; dimensions?: Dimensions; polygon?: Coordinate[]; levelId?: string; ceilingHeight?: number; confidence: number; provenance?: Provenance; /** Statut de reconstruction (voir lib/building/building-model.ts). */ reconstructionStatus?: import("../lib/building/building-model").ElementStatus; reconstructionNote?: string; }
export interface Wall { /** Full-height gaps proven by a named exterior recess and two interrupted source faces. Ratios on the unchanged source axis. */ sourceVoids?: Array<{ from: number; to: number; page: number; reason: string }>; architecturalRole?: "unconfirmed" | "wall"; userConfirmation?: { fields: string[]; confirmedAt: string; source: "user" }; documentaryFinish?: import("../lib/architecture/documented-presentation").SurfaceFinish; canonical?: CanonicalMapping; id: string; start: Coordinate; end: Coordinate; thickness?: number; estimatedThickness?: number; thicknessStatus: "known" | "unknown"; height: number; heightStatus?: "known" | "derived-from-level" | "preview-default"; baseElevationZ: number; levelId?: string; connectedWallIds?: string[]; confidence: number; provenance?: Provenance; /** Statut de reconstruction (voir lib/building/building-model.ts). */ reconstructionStatus?: import("../lib/building/building-model").ElementStatus; reconstructionNote?: string; }
/** La FICHE MENUISERIE d'une ouverture, quand le repérage du dossier a pu lui être rapproché
 *  (ticket « MENUISERIES + FAÇADES + COUPES + HSP », points 2 et 3). Elle porte ce qu'un plan ne
 *  peut pas dire — nature, hauteur, allège, matériau — et garde d'où elle vient : sans `method` ni
 *  `confidence`, une donnée lue et une donnée rapprochée au jugé seraient indiscernables. */
export interface JoinerySpec { representationEvidence?: import("../lib/architecture/documented-presentation").DocumentaryReference[]; reference: string; kind: "porte" | "fenetre" | "baie"; material?: string; operation?: string; leaves?: number; lintel?: number; method: "reference-mark" | "width-unique" | "documented-bay"; confidence: number; documentId: string; page: number; warnings?: string[]; }
export interface Opening { reconstructionConcerns?: Array<"existence" | "host" | "type" | "dimensions" | "semantic">; userConfirmation?: { fields: string[]; confirmedAt: string; source: "user" }; documentaryOpening?: import("../lib/architecture/opening-reconciliation").OpeningEvidence; suppressJoinery?: boolean; canonical?: CanonicalMapping; hostBindings?: OpeningHostBinding[]; id: string; type: "opening" | "door" | "window"; hostWallId?: string; levelId?: string; position: Coordinate; positionStatus?: "known" | "derived-from-host-wall"; positionOnWall?: number; width?: number; estimatedWidth?: number; height?: number; heightStatus?: "known" | "preview-default"; depth?: number; elevationZ?: number; orientation?: number; roomId?: string; joinery?: JoinerySpec; confidence: number; provenance?: Provenance; /** Statut de reconstruction (voir lib/building/building-model.ts). */ reconstructionStatus?: import("../lib/building/building-model").ElementStatus; reconstructionNote?: string; /** Côté du bâtiment où donne l'ouverture, quand il a été mesuré sur le plan. */ exposure?: "interior" | "exterior"; /** Symbole lu dans le dessin (plan image) : battant, double battant, vitrage, passage nu — ou battant réel au rattachement non prouvé. */ drawnSymbol?: "swing" | "double-swing" | "glazing" | "gap" | "swing-ambiguous"; }
export interface Door extends Opening { type: "door"; swing?: "left" | "right" | "double" | "unknown"; }
export interface Window extends Opening { type: "window"; sillHeight?: number; }
/** UNE MARCHE RÉELLE, telle qu'elle est dessinée (ticket « ESCALIERS ARCHITECTURAUX RÉELS ») : son
 *  contour dans le plan — un rectangle pour une marche droite, un triangle pour une marche balancée
 *  — et l'altitude de sa SURFACE au-dessus du plancher de départ. `printedNumber` est le numéro que
 *  le plan imprime dans la marche, quand il a pu être lu : c'est lui, et non un comptage supposé,
 *  qui donne l'ordre de montée. */
export interface StairStep { riserHeight?: number; index: number; kind: "straight" | "winder"; polygon: Coordinate[]; treadElevationZ: number; printedNumber?: number; }
/** UNE VOLÉE : une suite de marches droites de même sens de montée. `direction` est le vecteur
 *  unitaire de la montée dans le repère du plan, `tread` le giron MESURÉ entre deux nez de marche. */
export interface StairFlight { id: string; steps: number; direction: Coordinate; width: number; tread: number; }
/** UN PALIER : une surface horizontale traversée en cours de montée. Il n'existe que là où le
 *  dessin en montre une — un quart tournant DESSINÉ avec ses marches balancées n'est pas un palier,
 *  et l'inverse non plus. */
export interface StairLanding { id: string; polygon: Coordinate[]; elevationZ: number; }
/** D'où vient une cote d'escalier. `measured` : lue sur le dessin, ou imprimée à côté. `derived` :
 *  calculée à partir d'une autre mesure du dossier (une hauteur de marche se déduit du nombre de
 *  contremarches et de la hauteur d'étage — un plan ne la porte pas). Jamais de valeur par défaut. */
export type StairMeasureStatus = "measured" | "derived";
/** L'ESCALIER, comme ouvrage architectural (ticket « ESCALIERS ARCHITECTURAUX RÉELS — VILLA
 *  MIMOUN »). Les champs historiques (`position`, `dimensions`, `roomId`) restent ceux du modèle
 *  d'origine ; tout le reste décrit un ouvrage RECONSTRUIT depuis le dessin, et chaque cote dit d'où
 *  elle vient. Une propriété absente n'a pas été démontrée : elle n'est jamais remplacée par une
 *  valeur plausible. */
export interface Stair { location?: "interior" | "exterior"; documentarySources?: import("../lib/architecture/documented-presentation").DocumentaryReference[];
  id: string; position: Coordinate; dimensions?: Dimensions; roomId?: string; levelId?: string; connectsToLevelId?: string; confidence: number; provenance?: Provenance;
  /** Nom affiché — « Escalier », tel que le plan le nomme. */
  name?: string;
  /** L'EMPRISE XY réellement occupée, contour rectilinéaire (pas la boîte englobante d'un L). */
  footprint?: Coordinate[];
  /** Emmarchement mesuré entre les deux limons, et la cote imprimée qui le confirme le cas échéant. */
  width?: number; widthStatus?: StairMeasureStatus; printedWidth?: number;
  flights?: StairFlight[]; landings?: StairLanding[]; steps?: StairStep[];
  /** Nombre de marches et de contremarches. Une contremarche de plus que de marches : la dernière
   *  dépose sur le plancher d'arrivée, qui n'est pas une marche. */
  stepCount?: number; riserCount?: number;
  /** Hauteur totale franchie, du plancher de départ au plancher d'arrivée. */
  totalRise?: number; totalRiseStatus?: StairMeasureStatus;
  riserHeight?: number; riserHeightStatus?: StairMeasureStatus;
  /** Giron : profondeur d'une marche droite. */
  tread?: number; treadStatus?: StairMeasureStatus;
  /** Le point de départ et le point d'arrivée de la montée, dans le repère du plan. */
  ascent?: { from: Coordinate; to: Coordinate };
  /** `true` quand une cote nécessaire manque au dossier : l'ouvrage est alors montré pour ce qu'il
   *  est, une reconstruction partielle. `warnings` dit exactement ce qui reste à confirmer. */
  incomplete?: boolean; warnings?: string[];
}
export interface PlanSource { filename: string; mimeType: string; page: number; pdfFirstPageOnly: boolean; }
export interface Revision { revisionId: string; entityId: string; action: "create" | "update" | "delete"; originalValue: unknown; newValue: unknown; source: "ai" | "user" | "computed" | "imported"; timestamp: string; }
/** Constat de VRAISEMBLANCE architecturale sur une géométrie déjà produite (voir
 *  src/lib/projects/plan-plausibility.ts). Le contrat vit ici parce qu'il voyage avec le
 *  ProjectPlan : il est enregistré avec lui et lu par l'interface. */
export type PlausibilityCode = "FABRICATED_GRID" | "NO_PERIMETER_WALL" | "NO_INTERIOR_WALL" | "NO_OPENING" | "LEVEL_SCALE_MISMATCH" | "OPENINGS_CONTRADICT_ELEVATION" | "PAGE_SCALE_UNCONFIRMED";
/** `resolution` : ce que l'utilisateur peut FAIRE de ce constat, quand il peut en faire quelque
 *  chose. Un constat sans résolution reste un constat — c'est le cas de la plupart —, mais une
 *  échelle de planche contredite se tranche, et il faut alors pouvoir la trancher là où elle est
 *  signalée plutôt que de renvoyer l'utilisateur chercher où cliquer. */
export interface FindingResolution { kind: "page-scale"; documentId: string; page: number; statedDenominator: number; minimumDenominator: number; /** Échelle ESTIMÉE (image sans cotes) : la plus grande dimension du bâtiment telle qu'elle sort à cette échelle, en mètres. L'utilisateur en donne la vraie valeur, et l'échelle s'en déduit. */ estimatedExtentM?: number; }
export interface PlausibilityFinding { code: PlausibilityCode; severity: "blocking" | "warning"; message: string; measured: string; levelId?: string; resolution?: FindingResolution; }
/** `trustworthy: false` interdit de présenter la scène comme une reconstruction fidèle du dossier.
 *  `ceiling` est le plafond de confiance imposé par les constats. */
export interface PlanReliability { trustworthy: boolean; ceiling: number; findings: PlausibilityFinding[]; }
/** Une hauteur sous plafond LOCALE, lue sur un plan de faux plafond. Ce n'est JAMAIS la hauteur
 *  structurelle du niveau : la structure va de dalle à dalle, le faux plafond est accroché dessous.
 *  `double-height` désigne une HSP qui dépasse son niveau et court sur celui du dessus — un vide sur
 *  le rez-de-chaussée, pas une erreur de lecture. */
export interface CeilingZone { id: string; levelId: string; position: Coordinate; height: number; kind: "false-ceiling" | "double-height"; provenance?: Provenance; }
/** UNE TRAVÉE DE FAÇADE FERMÉE PAR UNE MENUISERIE (ticket « BAIES DE FAÇADE SANS MUR MAÇONNÉ »).
 *
 *  Sur la Villa Mimoun, deux baies — B-2 (5,53 m) et B-3 (3,08 m) — sont dessinées, cotées et
 *  repérées, mais leur ligne de façade NE PORTE AUCUNE MAÇONNERIE : la baie EST la façade, tendue
 *  entre un poteau et un mur de refend. Les accrocher à un mur supposerait d'en inventer un ; les
 *  ignorer laisserait un pan de salon ouvert sur le vide. Ce sont donc des travées à part entière.
 *
 *  CE QU'ELLES NE SONT PAS : un mur. Elles ne comptent pas dans `walls`, elles ne portent pas de
 *  maçonnerie derrière le vitrage, et leur `thickness` est celle du DORMANT mesuré sur le plan
 *  (9 cm sur le dossier réel), pas celle d'une paroi.
 *
 *  Elles ne sont créées que si toutes les preuves concordent : repère imprimé dans la travée, cote
 *  de largeur imprimée égale à la longueur mesurée, fiche du repérage menuiserie, et position dans
 *  l'emprise des murs du niveau. Il en manque une, la travée n'existe pas. */
export interface FacadeSpan {
  id: string;
  levelId?: string;
  start: Coordinate;
  end: Coordinate;
  /** Épaisseur MESURÉE du dormant, en mètres — jamais une épaisseur de maçonnerie. */
  thickness: number;
  /** Repère imprimé sur le plan (« B-2 ») : c'est lui qui relie la travée à sa fiche. */
  reference: string;
  /** Cote de largeur imprimée à côté de la travée, qui confirme la longueur mesurée. */
  printedWidth?: number;
  /** Hauteur et allège viennent de la FICHE, jamais du plan : un plan est une coupe horizontale. */
  height?: number;
  sillHeight?: number;
  joinery?: JoinerySpec;
  confidence: number;
  provenance?: Provenance;
}
/** AMÉNAGEMENT EXTÉRIEUR LU SUR LE PLAN DE MASSE (ticket « PLAN DE MASSE / AMÉNAGEMENT »).
 *
 *  Le plan de masse est la seule page du dossier qui décrive le TERRAIN : piscine, terrasses,
 *  cheminements, parking, plantations. Il ne crée jamais un mur — il n'en dessine aucun qui ne soit
 *  déjà sur les plans de niveau, et son contour maçonné ne sert qu'à deux choses : mesurer
 *  l'échelle réelle de la page et la recaler sur le bâtiment déjà reconstruit.
 *
 *  Tout ce qui est ici est MESURÉ sur le dessin, à l'échelle retrouvée sur ses cotes imprimées, et
 *  posé dans le repère du plan. Ce qui n'a pas pu être prouvé est dans `refused`, avec sa raison —
 *  jamais supprimé en silence, jamais inventé. */
export type SiteSurfaceKind = "terrace" | "path" | "pool_deck" | "steps" | "parking" | "lawn" | "other";
export interface SiteSurface {
  id: string;
  kind: SiteSurfaceKind;
  /** Contour fermé, en mètres, dans le repère du plan. Ce n'est JAMAIS une suite de murs. */
  polygon: Coordinate[];
  /** Découpes réelles dans la surface — le bassin dans sa plage, par exemple. */
  holes?: Coordinate[][];
  /** Altitude imprimée sur le plan, ramenée au niveau fini du bâtiment (« +0.10m » sur une page
   *  dont le plancher de la villa est coté « +20 cm » vaut donc -0,10 m). */
  elevationZ: number;
  /** Le mot écrit sur le dessin (« Terrasse », « Parking »), jamais un nom inventé. */
  label: string | null;
  confidence: number;
}
export interface SitePool {
  id: string;
  /** Contour du BASSIN (l'eau), pas de la plage qui l'entoure. */
  polygon: Coordinate[];
  length: number;
  width: number;
  /** Profondeur maximale RÉELLEMENT cotée sur le plan (« -160cm »). `null` quand le dessin ne la
   *  donne pas : la 3D utilise alors une profondeur d'affichage, annoncée comme telle. */
  depth: number | null;
  depthStatus: "measured" | "undocumented";
  /** Toutes les cotes de profondeur lues dans le bassin, du moins profond au plus profond. */
  depthMarks: number[];
  /** Altitude du plan d'eau, ramenée au niveau fini du bâtiment. */
  waterElevationZ: number;
  label: string | null;
  confidence: number;
}
export interface SiteLandscapeZone {
  id: string;
  kind: "tree" | "planting";
  polygon: Coordinate[];
  position: Coordinate;
  /** Envergure du symbole dessiné, en mètres. */
  spread: number;
  confidence: number;
}
export interface SitePergola {
  id: string;
  polygon: Coordinate[];
  /** Hauteur seulement si le dossier la donne — sinon `null`, et rien n'est extrudé au hasard. */
  height: number | null;
  label: string | null;
  confidence: number;
}
/** LA PARCELLE (ticket « TERRAIN / PARCELLE RÉELLE POUR LE PLAN DE MASSE »). Le terrain sur lequel
 *  tout le reste repose : il vient de l'enceinte RÉELLEMENT dessinée sur la planche, jamais d'un
 *  rectangle fabriqué autour du bâtiment. Sans enceinte tracée, il n'y a pas de parcelle — et la
 *  raison est écrite dans `refused`. */
export interface SiteParcel {
  /** Limite de propriété, dans le repère du plan reconstruit. */
  polygon: Coordinate[];
  /** Emprises NON remblayées : le bassin est creusé dans le terrain, pas posé dessus. */
  holes: Coordinate[][];
  areaM2: number;
  /** Terrain naturel, rapporté au plancher fini de la villa (donc négatif quand la villa est
   *  surélevée). C'est l'altitude de référence de tout l'aménagement. */
  elevationZ: number;
  /** L'« espace bâti » : la plateforme sur laquelle la villa est posée, quand la page la cote.
   *  `null` si le dossier ne donne aucun décalage — on ne surélève rien au hasard. */
  platform: { polygon: Coordinate[]; elevationZ: number } | null;
  /** Épaisseur du mur de clôture quand il est tracé en double ligne, sinon `null`. */
  boundaryThickness: number | null;
  sourceDocument: string;
  page: number;
  confidence: number;
}
/** UNE OUVERTURE DE CLÔTURE (ticket « MUR DE CLÔTURE + PORTAIL / PORTILLON RÉELS »). C'est une
 *  INTERRUPTION réellement dessinée dans le mur, pas une porte posée dessus : sa largeur est la
 *  distance entre les deux tronçons bâtis. */
export interface SiteBoundaryOpening {
  id: string;
  start: Coordinate;
  end: Coordinate;
  center: Coordinate;
  width: number;
  /** « measured » quand une cote IMPRIMÉE confirme la largeur du vide. */
  widthStatus: "measured" | "drawn";
  /** Portail ? portillon ? Le plan cote l'ouverture mais ne la NOMME pas : tant qu'il ne la nomme
   *  pas, sa nature reste `null` et le Studio le dit. */
  nature: string | null;
  confidence: number;
}
/** LE MUR DE CLÔTURE. Il vit dans le site, jamais dans `ProjectPlan.walls` : ce n'est pas un mur du
 *  bâtiment, il n'a ni niveau, ni ouverture de menuiserie, ni travée de façade. */
export interface SiteBoundaryWall {
  /** Les tronçons RÉELLEMENT bâtis, sur l'axe du mur. Les ouvertures n'en font pas partie. */
  runs: Array<{ start: Coordinate; end: Coordinate }>;
  openings: SiteBoundaryOpening[];
  /** Épaisseur mesurée sur la double ligne du dessin. */
  thickness: number;
  /** Hauteur DOCUMENTÉE dans le dossier, sinon `null`. Aucune valeur n'est inventée ici. */
  height: number | null;
  heightStatus: "documented" | "undocumented";
  heightSource: string | null;
  /** Hauteur d'APERÇU, provisoire : elle sert uniquement à dessiner un volume tant que le dossier
   *  ne donne rien. Elle n'est jamais présentée comme une mesure. */
  previewHeight: number;
  elevationZ: number;
  totalLength: number;
  sourceDocument: string;
  page: number;
  confidence: number;
}
export interface SitePlan {
  /** Existing site carried with the same PDF drawing after a rebuild; not a new scale validation. */
  rebuildRegistration?: { page: number; scale: number; offset: Coordinate; method: 'identical-primary-pdf-traces' };
  documentId: string;
  documentName: string;
  page: number;
  /** Échelle MESURÉE sur les cotes imprimées de la page, et ce que le cartouche annonçait. */
  metresPerPoint: number;
  scaleMatches: number;
  nominalMetresPerPoint: number | null;
  nominalDeviation: number | null;
  /** Preuve du recalage : part du contour maçonné retombant sur un mur du RDC, et avance sur la
   *  meilleure orientation miroir. */
  registration: { offset: Coordinate; matchRatio: number; margin: number; drawn: { width: number; height: number }; built: { width: number; height: number } };
  /** Altitude du plancher fini de la villa au-dessus du 0.00 du plan de masse, lue sur la page. */
  datumOffset: number;
  /** Le terrain. Absent quand la planche ne délimite pas la parcelle. */
  parcel?: SiteParcel;
  /** Le mur de clôture et ses accès. Absent quand aucune enceinte n'est dessinée. */
  boundary?: SiteBoundaryWall;
  pools: SitePool[];
  surfaces: SiteSurface[];
  landscape: SiteLandscapeZone[];
  pergolas: SitePergola[];
  /** Ce qui a été VU mais pas retenu, et pourquoi. */
  refused: Array<{ label: string; reason: string }>;
}
/** TOITURES ET TERRASSES LUES SUR LA PLANCHE CAD (ticket « DERET COMPLET »). Sur un plan d'étage,
 *  l'architecte dessine en trait fin ce qu'il voit AU-DESSUS du niveau inférieur : les toits à pans
 *  (rectangles à arêtiers), les toits plats (« TERRASSE NON ACCESSIBLE »), les terrasses. Ce ne sont
 *  jamais des murs : ce sont des composantes de couverture, posées sur le dessus du niveau couvert.
 *  Coordonnées dans le repère du plan (unité du plan) ; altitudes et épaisseurs en mètres. */
export interface CadRoof {
  id: string;
  kind: "pitched" | "flat" | "terrace";
  /** Le niveau COUVERT : celui dont c'est le toit. Posé à l'assemblage des niveaux. */
  levelId?: string;
  /** Le niveau dont le plan porte le dessin. */
  drawnOnLevelId?: string;
  outline: Coordinate[];
  holes?: Coordinate[][];
  /** Les pans dessinés d'un toit à pans, tels quels : chaque face fermée par les arêtiers. */
  panes?: Coordinate[][];
  /** Absolute heights of each pane vertex, reconciled from the plan trace and elevations. */
  vertexElevations?: number[][];
  /** Vertical closures above the existing walls, in plan XY / absolute Z metres. */
  closures?: Array<Array<Coordinate & { z: number }>>;
  /** Base de la couverture (dessus des murs couverts), mètres. */
  elevationZ: number;
  thickness: number;
  /** Pente : documentée par le dossier, sinon SUPPOSÉE et annoncée comme telle ; nulle à plat. */
  pitchDegrees: number | null;
  pitchStatus: "documented" | "assumed" | "flat";
  /** Le mot écrit dans l'emprise (« TERRASSE NON ACCESSIBLE »), jamais un nom inventé. */
  label: string | null;
  areaM2: number;
  /** `refused` : vu sur le dessin mais pas retenu comme toit, avec la raison — jamais supprimé en silence. */
  status: "kept" | "refused";
  /** La cote de niveau écrite dans l'emprise (« +3.45 Brut »), en mètres au-dessus du ±0,00 : le
   *  DESSUS de la dalle. Absente quand le plan ne cote pas ce toit. */
  levelMark?: number;
  /** Un VIDE écrit sur le plan d'étage (« VIDE SUR PATIO ») : à ciel ouvert sur le niveau couvert.
   *  Toujours `refused` — et aucune couverture, dessinée ou déduite, ne vient le fermer. */
  open?: boolean;
  reason: string;
  confidence: number;
}
/** LA COUVERTURE QUE LE DOSSIER COTE, en altitudes absolues lues sur les façades — jamais
 *  supposée. Absente quand la planche ne cote ni sa sablière ni son faîtage : l'outil propose alors
 *  la couverture d'aperçu, comme avant. */
export interface DocumentedRoof { /** Altitude de naissance des pans (sablière), en mètres. */ eavesZ: number; /** Altitude du faîtage, en mètres. */ ridgeZ: number; /** Explicit traced roofs replace the legacy bounding-box roof. */ traced?: boolean }
/** `sheet` : où ce niveau est dessiné sur la PLANCHE CAD dont il est extrait (mètres, repère de la
 *  planche) — `origin` est le point de la planche devenu l'origine du plan du niveau. Présent
 *  seulement quand la planche n'est ni pivotée ni d'unité supposée (voir multi-level-plan.ts). */
export interface SourceDrawing { levelId: string; paths: Coordinate[][]; labels?: Array<{text:string;position:Coordinate;height:number}>; unitStatus: "declared" | "inferred"; metresPerSourceUnit:number; unitLabel:string; sheet?: { origin: Coordinate; bounds: { minX: number; minY: number; maxX: number; maxY: number } }; }
export interface ProjectPlan { /** Le MOBILIER dessiné sur le plan (tables, chaises, banquettes), mesuré : proposé dans la maquette depuis le catalogue (voir lib/cad/cad-furniture.ts et lib/3d/drawn-furniture.ts). */ drawnFurniture?: import("../lib/cad/cad-furniture").DrawnFurniture[]; sourceCalibration?: import("../lib/3d/drawing-calibration").DrawingCalibration; sourceDrawings?: SourceDrawing[]; /** Le BÂTIMENT reconstruit : murs raccordés, dalles, couvertures, statuts et validation (voir lib/building/reconstruct.ts). */ building?: import("../lib/building/building-model").BuildingReconstruction; /** FIDÉLITÉ AU PLAN IMAGE : la reconstruction reprojetée sur les preuves lues dans l'image source (voir lib/plan-import/source-fidelity.ts). Absente pour une source qui n'est pas une image. */ sourceFidelity?: import("../lib/plan-import/source-fidelity").SourceFidelity; documentedRoof?: DocumentedRoof; architecturalUpgradeReceipts?: string[]; canonicalArchitecture?: import("../lib/architecture/canonical-elements").CanonicalArchitecture; openingRepresentations?: import("../lib/architecture/documented-presentation").OpeningRepresentation[]; facadeElements?: import("../lib/architecture/documented-presentation").FacadeElement[]; surfaceFinishes?: import("../lib/architecture/documented-presentation").SurfaceFinish[]; architecturalCompleteness?: import("../lib/architecture/completeness").ArchitecturalCompleteness; documentedSurfaces?: import("../lib/3d/documented-surfaces").DocumentedSurface[]; pdfEvidence?: PdfArchitectureEvidence; architecturalSources?: ArchitecturalSources; schemaVersion: "1.0"; facadeSpans?: FacadeSpan[]; site?: SitePlan; /** Toitures et terrasses lues sur les plans d'étage d'une planche CAD (voir lib/cad/cad-roofs.ts). */ cadRoofs?: CadRoof[]; ceilingZones?: CeilingZone[]; dimensions?: Dimensions; coordinateSystem: CoordinateSystem; unit: PlanUnit; levels: Level[]; rooms: Room[]; walls: Wall[]; doors: Door[]; windows: Window[]; openings: Opening[]; stairs: Stair[]; detectedElements: DetectedElement[]; revisions?: Revision[]; confidence: number; provenance?: Provenance; source?: PlanSource; reliability?: PlanReliability; /** Décisions du PARCOURS ASSISTÉ (voir lib/architecture/assisted-review.ts) : rangées par signature géométrique et non par identifiant, pour survivre à une reconstruction. */ assistedDecisions?: import("../lib/architecture/assisted-review").StoredAssistedDecision[]; /** Paires d'espaces que le DOSSIER nomme séparément et que la reconstruction laisse dans un  *  même espace ouvert (voir lib/plan-import/partition-recovery.ts). Ce n'est pas un doute :  *  c'est une contradiction mesurée entre ce que la planche écrit et ce qui a été bâti. */ documentedSpaceGaps?: Array<[string, string]>; /** UNE FICHE PAR NOM DE PIÈCE lu sur la planche : l'espace clos qui le contient, et — s'il n'y est  *  pas seul — POURQUOI (voir lib/plan-import/partition-recovery.ts). « Non détecté » n'est pas  *  une raison ; « aucune limite dessinée », « séparation ambiguë », « espace extérieur » en sont. */ documentedSpaces?: import("../lib/plan-import/partition-recovery").DocumentedSpace[]; /** APPAREILS SANITAIRES DESSINÉS sur les planches (cuvettes, vasques, lavabos), relevés une fois :  *  ils nomment « Salle de bain » ou « WC » une pièce que le dossier dessine sans l'écrire  *  (voir lib/plan-import/sanitary-fixtures.ts). Liste vide = planches relues, rien de reconnu. */ sanitaryFixtures?: import("../lib/plan-import/sanitary-fixtures").SanitaryFixture[]; /** SÉPARATIONS PLAUSIBLES À CONFIRMER : des traits RÉELLEMENT dessinés dans le dossier, qui  *  réunissent de vraies preuves sans les réunir toutes. Elles ne sont pas dans la géométrie : ce  *  sont des questions, et elles n'entrent au plan que si l'utilisateur les confirme. */ partitionSuggestions?: import("../lib/plan-import/partition-recovery").PartitionSuggestion[]; /** Réponses déjà données aux suggestions, rangées par SIGNATURE géométrique pour survivre à une  *  reconstruction. Un refus ne se repropose jamais. */ suggestionDecisions?: Array<{ id: string; answer: "yes" | "no" | "unknown"; actor: string; decidedAt: string }>; }
export type PlanAnalysisStatus = "none" | "imported" | "analyzing" | "completed" | "failed";
