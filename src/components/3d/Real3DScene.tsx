"use client";
import { buildRenderInstruction } from "@/lib/render/render-instruction";
import { newRequestId } from "@/lib/credits/request-id";
import { buildArchitecturalCompleteness } from "@/lib/architecture/completeness";
import { countCutOpenings } from "@/lib/3d/opening-cut-count";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import Link from "next/link";
import { Canvas } from "@react-three/fiber";
import { AdaptiveDpr, AdaptiveEvents } from "@react-three/drei";
import { countRender, StudioDiagnosticPanel, StudioProbe, STUDIO_PROBE } from "./StudioProbe";
import { Icon } from "@/components/ui/Icon";
import { BrandTile } from "@/components/ui/Brand";
import { SceneCamera } from "@/components/3d/SceneCamera";
import { SceneControls, type SceneControlsHandle } from "@/components/3d/SceneControls";
import { BuildingReviewPanel } from "./BuildingReviewPanel";
import { calibrateDrawing } from "@/lib/3d/drawing-calibration";
import { effectivePlan } from "@/lib/3d/effective-plan";
import { useRouter } from "next/navigation";
import { PathTracingPanel, type PathResult } from "./PathTracingPanel";
import {abortable} from "@/lib/3d/pathtracing/policy";
import type { PathSettings, PathProgress } from "@/lib/3d/pathtracing/policy";
import { PresentationResult } from "./PresentationResult";
import { KitchenComposer } from "./KitchenComposer";
import { roomCamera } from "@/lib/3d/room-camera";
import { RoomWorkshopPanel } from "./RoomWorkshopPanel";
import { RoomChooser } from "./RoomChooser";
import { WorkshopBar } from "./WorkshopBar";
import { furnishableRooms, furnitureInRoom, resolveWorkshopRoom, roomAnchor, workshopRefFor } from "@/lib/3d/workshop-room";
import { furnitureFootprintPolygon, furnitureMount, mountOnNearestWall, moveWallMounted, resolveFurniturePlacement, snapAgainstWall } from "@/lib/3d/furniture-placement";
import { SceneGrid } from "@/components/3d/SceneGrid";
import { SceneRendererConfig } from "@/components/3d/SceneRendererConfig";
import { SceneCapture, type SceneCaptureHandle } from "@/components/3d/SceneCapture";
import { SceneDropTarget, type SceneDropTargetHandle } from "@/components/3d/SceneDropTarget";
import type { Coordinate, ProjectPlan } from "@/types";
import type { AssetDefinition, CameraPreset, DesignVariant, ExteriorKind, ExteriorTransformOverride, FurnitureAssetRef, FurniturePlacement, FurnitureTransformOverride, ImportedSceneAsset, LevelOverride, LevelVisibility, MaterialDefinition, OpeningTransformOverride, RoofDefinition, RoofKind, SceneEditOperation, SceneEdits, SceneSelection, SurfaceMaterialOverride, WallTransformOverride } from "@/lib/3d/types";
import { ProjectPlanScene } from "@/components/3d/ProjectPlanScene";
import { documentedRoofFor } from "@/lib/3d/roof";
import { ArchitecturalResolutionPanel } from "./ArchitecturalResolutionPanel";
import { AssistedReviewPanel } from "./AssistedReviewPanel";
import { PartitionSuggestionPanel } from "./PartitionSuggestionPanel";
import { OpeningCatalog } from "./OpeningCatalog";
import { RoomObjectList } from "./RoomObjectList";
import { EntityPreview } from "./EntityPreview";
import { furnitureWallDistances } from "@/lib/3d/room-view";
import { EntityPropertiesPanel, type BoundaryEditingApi, type ExteriorEditingApi, type FurnitureEditingApi, type OpeningEditingApi, type RoofEditingApi, type WallEditingApi } from "@/components/3d/EntityPropertiesPanel";
import { StructurePanel } from "@/components/3d/StructurePanel";
import { TourPanel } from "@/components/3d/TourPanel";
import { SourcesPanel } from "@/components/3d/SourcesPanel";
import { ExteriorPanel } from "@/components/3d/ExteriorPanel";
import { WorkflowBar, type WorkflowStepId } from "@/components/3d/WorkflowBar";
import { DecorPanel } from "@/components/3d/DecorPanel";
import { addImportedToLibrary, libraryCategoryFor } from "@/lib/catalog/add-imported-to-library";
import { type DecorIntent, type DecorSection } from "@/lib/workspace/decor-intent";
import { readStudioMode, serverStudioMode, subscribeStudioMode, writeStudioMode, type StudioMode } from "@/lib/workspace/studio-mode";
import type { AiChoiceValue } from "@/components/ai/AiChoice";
import { sortedTourPoints, type TourPoint } from "@/lib/3d/tour";
import { defaultRoofForLevel } from "@/lib/3d/roof";
import { duplicateLevelPayload, nextLevelTemplate, resolveLevels } from "@/lib/3d/levels";
import { convertUnit, toMeters } from "@/lib/3d/coordinates";
import { createExteriorObject } from "@/lib/3d/exterior-catalog";
import { FurnitureGizmo } from "@/components/3d/FurnitureGizmo";
import { ExteriorGizmo } from "@/components/3d/ExteriorGizmo";
import { FurnitureContextToolbar } from "@/components/3d/FurnitureContextToolbar";
import { ReplaceFurniturePanel } from "@/components/3d/ReplaceFurniturePanel";
import type { GizmoMode } from "@/lib/3d/gizmo-config";
import { DUPLICATE_OFFSET } from "@/lib/3d/simple-edit-actions";
import { LevelSwitcher } from "@/components/3d/LevelSwitcher";
import { SceneModeToggle } from "@/components/3d/SceneModeToggle";
import { SceneActionBar } from "@/components/3d/SceneActionBar";
import { DECOR_ALIASES, initialStudioTool, isToolActive, STUDIO_TOOLS, type SceneActionId } from "@/lib/workspace/studio-tools";
import { StudioMobileBar, type MobileMoreItem } from "@/components/3d/StudioMobileBar";
import { AddFurniturePanel } from "@/components/3d/AddFurniturePanel";
import { ASSET_DRAG_FORMAT } from "@/lib/3d/asset-catalog";
import { useDynamicFurnitureCatalog } from "@/components/3d/use-dynamic-furniture-catalog";
import { MaterialPickerPanel } from "@/components/3d/MaterialPickerPanel";
import { preferredMaterialCategory, sceneSurfaces, SURFACE_KIND_LABEL } from "@/lib/3d/scene-surfaces";
import { LightingPanel } from "@/components/3d/LightingPanel";
import { CameraPanel } from "@/components/3d/CameraPanel";
import { ViewControls } from "@/components/3d/ViewControls";
import { RenderPanel, type RenderPanelStatus } from "@/components/3d/RenderPanel";
import { DimensionsOverlay } from "@/components/3d/DimensionsOverlay";
import { VideoCreatePanel } from "@/components/video/VideoCreatePanel";
import { ImaginePanel, type ImaginePanelStatus } from "@/components/3d/ImaginePanel";
import { TYPE_LABEL, type SceneEditMode } from "@/lib/3d/entity-panel-view";
import { planFraming } from "@/lib/3d/geometry";
import { ALL_LEVELS, retainSelection } from "@/lib/3d/level-visibility";
import { resolveSelection, sameSelection } from "@/lib/3d/selection";
import { applyFurnitureEdits, applyOpeningEdits, applySceneEditOperation, applyWallEdits } from "@/lib/3d/scene-edits";
import { findFurnitureAsset, resolveFurnitureAsset } from "@/lib/3d/furniture";
import { planOpenings } from "@/lib/3d/scene-model";
import { normalizeInitialEdits } from "@/lib/3d/edit-persistence";
import { canRedo, canUndo, commitSceneEdit, createEditHistory, redo, undo } from "@/lib/3d/edit-history";
import { buildSceneRegistry, invalidateEntity } from "@/lib/3d/scene-registry";
import { AMBIANCE_PRESETS, findAmbianceChoice, type AmbianceChoice } from "@/lib/3d/ambiance-presets";
import { environmentCatalog, findEnvironmentPreset } from "@/lib/3d/environment-catalog";
import { findLightingPreset, lightingCatalog, temperatureToLightColor } from "@/lib/3d/lighting-catalog";
import { availableCameraTemplates, resolveActiveCameraPreset } from "@/lib/3d/camera-catalog";
import { materialCatalog } from "@/lib/3d/material-catalog";
import { planCertainty } from "@/lib/3d/plan-certainty";
import { buildRenderSnapshot } from "@/lib/3d/render-snapshot";
import { buildImageRenderInput } from "@/lib/render/render-input";
import { DEFAULT_RENDER_PROVIDER, } from "@/lib/render/render-key-selection";
import type { RenderQuality } from "@/lib/render/types";
import { messageForRenderResponse } from "@/lib/render/render-messages";
import type { DesignSuggestionCatalog } from "@/lib/design/types";
import { messageForDesignResponse } from "@/lib/design/design-messages";

// Fond de scène par défaut (étape "REFONTE VISUELLE", point 10 : "fond plus premium"). Le vert
// d'eau très clair d'origine (#e9eee7) faisait basculer tout le Studio dans un registre de
// prototype ; ce gris perle légèrement froid tient de la maquette d'architecture — neutre, il ne
// teinte plus les matériaux et laisse la vignette de cadrage faire son travail. Il ne s'applique
// QU'À DÉFAUT : dès qu'une ambiance est choisie, c'est son propre fond qui prime (activeEnvironment
// ci-dessous), comportement inchangé.
const DEFAULT_BACKGROUND = "#dfe1e4";
const ROOM_WORK_BACKGROUND = "#e8ecf0";
const DEFAULT_AMBIENT_INTENSITY = 1.1;
const DEFAULT_SUN_INTENSITY = 1.5;

const FIELD_OF_VIEW = 45;
const NO_FURNITURE: FurniturePlacement[] = [];
const NO_CATALOG: FurnitureAssetRef[] = [];

const SAVE_STATUS_LABEL: Record<string, string> = { saving: "Enregistrement…", saved: "Enregistré", failed: "Échec de l'enregistrement" };

// L'URL est une source EXTERNE à React : elle se lit avec useSyncExternalStore plutôt qu'avec un
// setState dans un effet, qui déclencherait un second rendu de toute la scène au montage. Elle ne
// change pas sans navigation, d'où un abonnement vide.
const subscribeToUrl = () => () => {};
const readSiteDebug = () => new URLSearchParams(window.location.search).has("site-debug");
const readSiteDebugOnServer = () => false;
const subscribeMobileQuality = (callback: () => void) => {
  const query = window.matchMedia("(max-width: 599px)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
};
const readMobileQuality = () => window.matchMedia("(max-width: 599px)").matches;
/** ÉCRAN ÉTROIT (téléphone) : la scène passe avant les panneaux. Lu au moment du geste, jamais figé. */
const narrowScreen = () => typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches;
const subscribeNarrowScreen = (callback: () => void) => {
  const query = window.matchMedia("(max-width: 760px)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
};

export function Real3DScene({ plan: initialPlan, furniture = NO_FURNITURE, catalog: catalogProp = NO_CATALOG, initialEdits, onEditsChange, projectId, projectName, backHref, saveStatus, onRetrySave, initialAction, initialAssetId }: { plan?: ProjectPlan; furniture?: FurniturePlacement[]; catalog?: FurnitureAssetRef[]; initialEdits?: SceneEdits; onEditsChange?: (edits: SceneEdits) => void; projectId?: string; projectName?: string; backHref?: string; saveStatus?: "idle" | "saving" | "saved" | "failed"; onRetrySave?: () => void; initialAction?: SceneActionId | null; initialAssetId?: string }) {
  const router = useRouter();
  const [resolution,setResolution]=useState<{plan:ProjectPlan;source:ProjectPlan|undefined;projectId:string|undefined}>();
  const setResolvedPlan=useCallback((plan:ProjectPlan)=>setResolution({plan,source:initialPlan,projectId}),[initialPlan,projectId]);
  const sourcePlan=resolution?.source===initialPlan && resolution?.projectId===projectId ? resolution?.plan ?? initialPlan : initialPlan;
  // Fusion (étape "PASSE PRODUCT CREDIBILITY / PRO", point 2) : le catalogue RENDU (celui que
  // consomme réellement furnitureRenderPlan, distinct du panneau de sélection — voir
  // AddFurniturePanel.tsx) fusionne le catalogue fourni par la page appelante (`catalogProp`, voir
  // ProjectStudio.tsx/PlanAnalysisResult.tsx — demoFurnitureCatalog) avec les produits catalogue
  // réellement publiés ET pourvus d'un modèle 3D validé. Dédoublonné par id : `dynamicRefs` inclut
  // déjà demoFurnitureCatalog (voir getDynamicCatalogSnapshot), jamais un placeholder dupliqué.
  const { refs: dynamicRefs, definitions: dynamicDefinitions } = useDynamicFurnitureCatalog();

  const baseCatalog = useMemo(() => {
    const propIds = new Set(catalogProp.map((asset) => asset.id));
    return [...catalogProp, ...dynamicRefs.filter((asset) => !propIds.has(asset.id))];
  }, [catalogProp, dynamicRefs]);
  const viewportRef = useRef<HTMLDivElement>(null);
  // Au téléphone, on arrive sur la SCÈNE : les détails attendent qu'on les demande. Tant que
  // l'utilisateur n'a rien choisi, l'ouverture suit la largeur d'écran (abonnement, donc aucun
  // décalage d'hydratation) ; dès qu'il ouvre ou replie, c'est son choix qui compte.
  const isNarrow = useSyncExternalStore(subscribeNarrowScreen, narrowScreen, readSiteDebugOnServer);
  const [inspectorChoice, setInspectorChoice] = useState<boolean | null>(null);
  const inspectorOpen = inspectorChoice ?? !isNarrow;
  const setInspectorOpen = useCallback((next: boolean | ((current: boolean) => boolean)) => setInspectorChoice((current) => typeof next === "function" ? next(current ?? !narrowScreen()) : next), []);
  const [presentation, setPresentation] = useState(false);
  const [workshopCamera, setWorkshopCamera] = useState<CameraPreset | null>(null);
  // « Intérieur » n'est PAS le mode présentation. Les deux étaient confondus : entrer dans une
  // pièce coupait donc la sélection et les poignées de manipulation, et il devenait impossible
  // d'attraper un meuble une fois à l'intérieur. `presentation` reste réservé à l'export et au
  // rendu ; `roomView` est la vue de TRAVAIL dans la pièce — Dessus, Coupe ou Intérieur, un seul
  // état pour trois boutons qui décrivent le même choix.
  countRender("Real3DScene");
  const [roomView, setRoomView] = useState<"top" | "cut" | "interior">("cut");
  const [roomChooserOpen, setRoomChooserOpen] = useState(false);
  const diagnosticPanel = useRef<HTMLPreElement | null>(null);
  const houseCamera = useRef<CameraPreset | null>(null);
  const [exportResultOpen,setExportResultOpen]=useState(false);
  const [pathOpen,setPathOpen]=useState(false);
  const [fullExport,setFullExport]=useState(false);
  const exportLock=useRef(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [localExport, setLocalExport] = useState<{dataUrl:string;width:number;height:number;metadata?:{mode:string;calculationMs:number}}|null>(null);
  const [exportQuality,setExportQuality]=useState<"studio"|"presentation">("presentation");
  const [exportError, setExportError] = useState<string|null>(null);
  const mobileQuality = useSyncExternalStore(subscribeMobileQuality, readMobileQuality, readSiteDebugOnServer);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewPreview, setReviewPreview] = useState<SceneEditOperation|null>(null);
  const [selection, setSelection] = useState<SceneSelection | null>(null);
  const [activeLevelId, setActiveLevelId] = useState<LevelVisibility>(ALL_LEVELS);
  // Mode Simple par défaut (étape "UX d'édition 3D intuitive") : un particulier ou un vendeur
  // n'a jamais à activer quoi que ce soit pour obtenir le panneau simplifié. Le Mode Pro reste un
  // choix explicite, jamais la valeur de départ.
  const [mode, setMode] = useState<SceneEditMode>("simple");
  // Panneau actif dans la colonne de droite : "add"/"materials" remplacent temporairement
  // EntityPropertiesPanel, jamais simultanément (voir le rendu en bas de ce composant).
  // `initialAction` : panneau demandé par l'URL (/projets/<id>?outil=materials), utilisé par les
  // pages de détail d'outil pour arriver DIRECTEMENT sur le bon panneau plutôt que sur la liste
  // des projets. C'est un état initial, pas un état contrôlé : refermer le panneau doit marcher.
  const [activeAction, setActiveAction] = useState<SceneActionId | null>(() => initialStudioTool(initialAction).action);
  // MODE SIMPLE / PRO (ticket « SIMPLIFIER REAL3DRENDER », points 15-16). Lu APRÈS le montage :
  // localStorage n'existe pas au rendu serveur, et l'initialiser depuis un état initial différent
  // du serveur provoquerait une divergence d'hydratation.
  const studioMode = useSyncExternalStore(subscribeStudioMode, readStudioMode, serverStudioMode);
  const changeStudioMode = useCallback((next: StudioMode) => writeStudioMode(next), []);
  // DÉCORER : l'onglet ouvert, et la demande en langage naturel. Les deux vivent ici parce que
  // l'aiguillage (readDecorIntent) doit pouvoir ouvrir un onglet ET préparer une génération.
  const [decorSection, setDecorSection] = useState<DecorSection>(() => initialStudioTool(initialAction).decorSection);
  const [decorRequest, setDecorRequest] = useState("");
  const [decorIntent, setDecorIntent] = useState<DecorIntent | null>(null);
  // Cadrage TEMPORAIRE utilisé par « Voir dans le Studio » (panneau Visite) : il prime sur la vue
  // enregistrée le temps de vérifier un point, sans jamais devenir la vue active du projet.
  const [tourPreview, setTourPreview] = useState<CameraPreset | null>(null);
  // ProjectPlan + SceneEdits -> scène. Le plan n'est jamais modifié : les overrides
  // rechargés deviennent simplement l'état de départ de l'historique.
  const [history, setHistory] = useState(() => createEditHistory(normalizeInitialEdits(initialEdits)));
  const plan=useMemo(()=>sourcePlan?calibrateDrawing(sourcePlan,history.present.drawingCalibration):undefined,[sourcePlan,history.present.drawingCalibration]);
  const currentEditsRef = useRef(history.present);
  useEffect(() => { currentEditsRef.current = history.present; }, [history.present]);
  // Les objets IMPORTÉS DEPUIS L'APPAREIL rejoignent le catalogue de la scène (ticket « IMPORT
  // LOCAL »). Ils vivent dans les éditions du projet, pas dans une bibliothèque : c'est ce qui
  // permet à « Utiliser une fois » de survivre au rechargement sans avoir imposé une fiche produit.
  // `importedRefs`/`importedDefinitions` sont dérivés — jamais un second état à garder synchronisé.
  const importedAssets = useMemo(() => history.present.importedAssets ?? [], [history.present.importedAssets]);
  const importedRefs = useMemo<FurnitureAssetRef[]>(() => importedAssets.map((asset) => ({
    kind: "gltf", format: asset.modelRef.endsWith(".gltf") ? "gltf" : "glb", id: asset.id, name: asset.name,
    category: asset.category, modelRef: asset.modelRef, nominalDimensions: asset.defaultDimensions,
  })), [importedAssets]);
  const catalog = useMemo(() => {
    const knownIds = new Set(baseCatalog.map((asset) => asset.id));
    return [...baseCatalog, ...importedRefs.filter((asset) => !knownIds.has(asset.id))];
  }, [baseCatalog, importedRefs]);
  const [rejected, setRejected] = useState<string | null>(null);
  const [invalidatedNodes, setInvalidatedNodes] = useState<number | null>(null);

  // Manipulation directe (Direct Manipulation V1) : le gizmo n'est monté que si un pointeur fin
  // (souris/trackpad) est détecté — jamais sur tactile, où les commandes Simple existantes restent
  // plus fiables (voir FurnitureContextToolbar.tsx). Calculé une fois à l'état initial (pas dans un
  // effet) : le type de pointeur ne change pas en cours de session, ce n'est pas un système externe
  // à observer. `typeof window` protège le rendu serveur, où matchMedia n'existe pas.
  const gizmoSupported = true; // TransformControls supports pointer events, including touch.
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>("translate");
  // Mini catalogue de remplacement (voir ReplaceFurniturePanel) : un état séparé de `activeAction`
  // — "Remplacer" n'est pas un outil de la barre principale (SceneActionBar), seulement une action
  // contextuelle au meuble sélectionné (FurnitureContextToolbar), jamais visible en même temps que
  // les autres panneaux (voir le rendu de .studio-inspector plus bas).
  const [replacingFurniture, setReplacingFurniture] = useState(false);

  // Imagine (V1) : prompt/pièce ciblée/résultat de génération, entièrement séparés de `history`
  // — générer ou prévisualiser une DesignVariant ne passe JAMAIS par commit()/SceneEdits tant que
  // l'utilisateur n'a pas cliqué "Appliquer" (voir previewResult/displayEdits ci-dessous). Réinitialisés
  // à la fermeture du panneau (closeImagine) : chaque ouverture repart d'un état propre, comme
  // RenderPanel ne conserve pas non plus un résultat entre deux ouvertures.
  const [imaginePrompt, setImaginePrompt] = useState("");
  const [imagineRoomId, setImagineRoomId] = useState<string | null>(null);
  const [designStatus, setDesignStatus] = useState<ImaginePanelStatus>("idle");
  const [designError, setDesignError] = useState<string | null>(null);
  const [designVariants, setDesignVariants] = useState<DesignVariant[]>([]);
  const [previewVariantId, setPreviewVariantId] = useState<string | null>(null);

  // Notifie l'appelant (persistance, voir use-scene-edits-autosave.ts) uniquement quand
  // history.present change RÉELLEMENT — commit, undo ou redo, jamais un rendu sans effet (voir
  // pushEdits/undo/redo dans edit-history.ts, qui renvoient la même référence si rien n'a changé).
  // Le premier rendu (chargement de initialEdits) est explicitement ignoré : on ne re-sauvegarde
  // jamais ce qui vient d'être chargé.
  const lastNotifiedEdits = useRef(history.present);
  useEffect(() => {
    if (lastNotifiedEdits.current === history.present) return;
    lastNotifiedEdits.current = history.present;
    onEditsChange?.(history.present);
  }, [history.present, onEditsChange]);

  // Une prévisualisation Imagine n'a de sens QUE pendant que son panneau est ouvert : basculer
  // vers un autre outil de la barre (voir onSceneAction, seul point d'entrée qui active un panneau
  // autre que celui déjà ouvert — voir son commentaire) l'abandonne aussitôt, jamais laissée active
  // "en arrière-plan" pendant que l'utilisateur consulte Matériaux/Caméra/Lumière, où elle
  // continuerait à modifier ce qui est affiché sans aucun bouton visible pour l'annuler.
  // `designVariants`/`imaginePrompt` survivent en revanche à ce changement d'onglet : seule
  // closeImagine() (le bouton "Fermer" du panneau) les réinitialise.
  // Les anciens outils de la barre restent des destinations VALIDES (liens profonds
  // /projets/<id>?outil=materials, bandeau de workflow, catalogue d'outils) : ils ouvrent désormais
  // DÉCORER sur le bon onglet, au lieu d'ouvrir un panneau concurrent. Aucun point d'entrée existant
  // n'est perdu, et il n'y a toujours qu'un seul parcours par intention (point 4 du ticket).
  const onSceneAction = useCallback((action: SceneActionId) => {
    setPreviewVariantId(null);
    const section = DECOR_ALIASES[action];
    if (section) {
      setDecorSection(section);
      setActiveAction((current) => (current === "decor" && decorSection === section ? null : "decor"));
      return;
    }
    setActiveAction((current) => action === "select" ? null : current === action ? null : action);
  }, [decorSection]);




  // Résumé affiché par l'inspecteur quand rien n'est sélectionné (workspace plein écran, Phase 3) :
  // exactement les chiffres déjà montrés par PlanAnalysisResult (analysis-summary), jamais un
  // second calcul — juste une lecture directe du même ProjectPlan.
  const reviewedPlan = useMemo(() => plan ? effectivePlan(plan, history.present) : undefined, [plan, history.present]);
  // LA PIÈCE OUVERTE DANS L'ATELIER, relue à chaque rendu contre le plan TEL QU'IL EST.
  //
  // Elle n'est plus un `useState` local : elle vit dans les éditions du projet, donc elle survit au
  // rechargement, et elle est RÉSOLUE plutôt que lue telle quelle. `reconstructBuilding` numérote
  // les pièces par leur rang (`level-0:room-3`), un rang qui bouge dès qu'une cloison est confirmée
  // ou une cellule ignorée : `resolveWorkshopRoom` retrouve la pièce par sa géométrie quand son
  // identifiant a changé, plutôt que de rouvrir le projet hors de toute pièce (voir
  // workshop-room.ts). Un projet enregistré avant ce ticket n'a pas ce champ : il s'ouvre sur le
  // bâtiment entier, exactement comme avant.
  const activeRoom = useMemo(() => resolveWorkshopRoom(reviewedPlan?.rooms ?? [], history.present.workshop), [reviewedPlan, history.present.workshop]);
  const workshopRoomId = activeRoom?.id ?? null;
  const planSummary = useMemo(() => reviewedPlan ? {
    projectId,
    userDesigned: reviewedPlan.provenance?.source === "user" && reviewedPlan.provenance?.provider === "room-dimensions",
    rooms: reviewedPlan.rooms.map((room) => ({ id: room.id, name: room.name, estimatedArea: room.estimatedArea })),
    wallsCount: reviewedPlan.walls.length,
    openingsCount: countCutOpenings(reviewedPlan),
    // La confiance affichée est celle des éléments RÉELLEMENT reconstruits, pas `reviewedPlan.confidence`
    // qui vaut 1 quoi qu'il arrive — voir plan-certainty.ts.
    certainty: planCertainty(reviewedPlan),
    completeness: buildArchitecturalCompleteness(reviewedPlan, reviewedPlan.architecturalCompleteness?.entries ?? [], reviewedPlan.architecturalCompleteness?.coverage ?? []),
    // Les constats de vraisemblance voyagent avec le plan enregistré : le Studio les affiche au-
    // dessus des chiffres plutôt que de laisser croire à une reconstruction fidèle.
    reliability: reviewedPlan.reliability ?? null,
    // Le bâtiment reconstruit : statuts (lu / déduit / à confirmer) et contrôles géométriques.
    building: reviewedPlan.building ?? null,
  } : null, [reviewedPlan, projectId]);

  // Étendue de la toiture et des objets extérieurs (étape "AUTHORING 3D") : ni l'une ni les autres
  // n'existent dans `plan.walls`, le cadrage automatique les ignorerait donc — un arbre ou une
  // piscine posés à côté du bâtiment resteraient hors champ, y compris après « Recentrer ».
  // LA TOITURE COTÉE PAR LE DOSSIER FAIT PARTIE DU PLAN, PAS DES ÉDITIONS (§9). Nighty Nine cote sa
  // sablière et son faîtage sur les façades ; la toiture exacte s'en déduisait déjà, mais restait un
  // MODÈLE à appliquer à la main dans le panneau Structure — la vue livrée était donc une maison
  // sans toit alors que la couverture était documentée. Elle est dérivée des murs du PLAN, jamais
  // des éditions : c'est une donnée lue sur la planche, au même titre qu'un mur.
  const documentedRoof = useMemo(() => {
    // Le niveau qui PORTE la toiture cotée est désigné par la reconstruction (le plus haut niveau
    // habitable) ; à défaut de reconstruction, le premier niveau, comme avant.
    const roofLevelId = plan?.building?.roof.find((entry) => entry.kind === "documented")?.levelId;
    const level = plan?.levels.find((candidate) => candidate.id === roofLevelId) ?? plan?.levels[0];
    if (!plan || !level) return null;
    return documentedRoofFor(
      plan.walls.filter((wall) => !wall.levelId || wall.levelId === level.id),
      level.id, toMeters(level.elevationZ, plan.unit), plan.documentedRoof, history.present,
    );
  }, [plan, history.present]);

  const extraExtent = useMemo(() => {
    if (!plan) return null;
    const xs: number[] = [], zs: number[] = [];
    let top = 0;
    for (const object of history.present.exterior) {
      const x = toMeters(object.position.x, plan.unit), z = toMeters(object.position.y, plan.unit);
      const halfWidth = object.dimensions.width / 2, halfDepth = object.dimensions.depth / 2;
      xs.push(x - halfWidth, x + halfWidth);
      zs.push(z - halfDepth, z + halfDepth);
      // Une piscine est creusée : sa profondeur ne relève jamais la hauteur à cadrer.
      if (object.kind !== "pool") top = Math.max(top, object.elevationZ + object.dimensions.height);
    }
    // L'AMÉNAGEMENT EXTÉRIEUR lu sur le plan de masse s'étend bien au-delà des murs : sans lui dans
    // le cadrage, la piscine et le jardin restaient hors champ, y compris après « Recentrer »
    // (ticket « PLAN DE MASSE / AMÉNAGEMENT », point 11).
    if (plan.site) {
      const points = [
        // La PARCELLE est le plus grand contour du site : sans elle, « Recentrer » coupait le
        // terrain sur lequel tout repose (ticket « TERRAIN / PARCELLE RÉELLE »).
        ...(plan.site.parcel?.polygon ?? []),
        ...plan.site.pools.flatMap((pool) => pool.polygon),
        ...plan.site.surfaces.flatMap((surface) => surface.polygon),
        ...plan.site.landscape.flatMap((zone) => zone.polygon),
      ];
      for (const point of points) {
        xs.push(toMeters(point.x, plan.unit));
        zs.push(toMeters(point.y, plan.unit));
      }
      // Un arbre monte : sa couronne compte dans la hauteur à cadrer, jamais le creux d'un bassin.
      for (const zone of plan.site.landscape) if (zone.kind === "tree") top = Math.max(top, toMeters(zone.spread, plan.unit) * 1.6);
    }
    const roof = history.present.roof ?? documentedRoof;
    if (roof) {
      xs.push(toMeters(roof.footprint.minX, plan.unit) - roof.overhang, toMeters(roof.footprint.maxX, plan.unit) + roof.overhang);
      zs.push(toMeters(roof.footprint.minY, plan.unit) - roof.overhang, toMeters(roof.footprint.maxY, plan.unit) + roof.overhang);
      top = Math.max(top, roof.baseElevationZ + roof.ridgeHeight + roof.thickness);
    }
    if (xs.length === 0) return null;
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), top };
  }, [plan, history.present.exterior, history.present.roof, documentedRoof]);

  const framing = useMemo(() => {
    const model = reviewedPlan ?? plan;
    if (!model) return null;
    const visibleWalls = model.walls.filter(w => activeLevelId === ALL_LEVELS || !w.levelId || w.levelId === activeLevelId);
    const walls = visibleWalls.length ? visibleWalls : model.walls;
    const visibleLevels = model.levels.filter(l => walls.some(w => !w.levelId || w.levelId === l.id));
    return planFraming(walls, visibleLevels, model.unit, FIELD_OF_VIEW, undefined, extraExtent);
  }, [reviewedPlan, plan, activeLevelId, extraExtent]);
  // committedWalls/committedOpenings reflètent UNIQUEMENT l'état RÉELLEMENT commité
  // (history.present, jamais une prévisualisation) : c'est sur cette base, et elle seule, que
  // editContext valide toute édition et que commit() écrit réellement — voir displayEdits
  // ci-dessous pour la version AFFICHÉE (potentiellement enrichie d'une DesignVariant prévisualisée,
  // voir Imagine), volontairement distincte pour qu'une prévisualisation ne puisse jamais
  // influencer ce qu'un commit valide ou écrit.
  const committedWalls = useMemo(() => plan ? applyWallEdits(plan.walls, history.present) : [], [plan, history.present]);
  const committedOpenings = useMemo(() => plan ? applyOpeningEdits(planOpenings(plan), history.present) : [], [plan, history.present]);
  // walls/openings du contexte reflètent l'état déjà édité (et non le plan brut) : valider une
  // édition de mur doit tenir compte des ouvertures déjà déplacées, et réciproquement. `placements`
  // inclut addedFurniture : un meuble ajouté doit être "connu" pour rester déplaçable/supprimable
  // (mais reste la donnée D'ORIGINE, non transformée — merge/override s'appliquent par-dessus,
  // exactement comme pour tout meuble issu de la prop `furniture`).
  // Niveaux RÉSOLUS (ticket « NIVEAUX ») : le plan importé plus les niveaux ajoutés, renommés,
  // déplacés ou supprimés par l'utilisateur. C'est cette liste — jamais plan.levels — qui pilote la
  // scène, le sélecteur de niveaux, les validations et le rendu.
  const levels = useMemo(() => resolveLevels(plan?.levels ?? [], history.present), [plan, history.present]);
  const editContext = useMemo(() => ({ reviewIds: reviewedPlan?.building?.unresolved.map(e => e.id), placements: [...furniture, ...history.present.addedFurniture], levelIds: levels.map((level) => level.id), levels, catalog, walls: committedWalls, openings: committedOpenings, rooms: reviewedPlan?.rooms ?? [], unit: plan?.unit ?? "m" as const }), [furniture, history.present.addedFurniture, levels, plan, reviewedPlan, catalog, committedWalls, committedOpenings]);

  // Prévisualisation Imagine (V1) : `applySceneEditOperation` est la MÊME fonction pure que
  // celle utilisée par un commit réel (voir commit() plus bas), appelée ici SANS jamais passer par
  // commitSceneEdit/setHistory — aucune entrée d'historique n'est créée, `history` reste
  // strictement inchangé (donc aucune pollution undo/redo pendant la preview, voir l'étape).
  // `displayEdits` (la variante prévisualisée fusionnée si `previewResult.ok`, sinon
  // `history.present` tel quel) est ensuite la SEULE source utilisée pour tout ce qui est AFFICHÉ
  // ci-dessous (mobilier, matériaux, ambiance) — jamais pour editContext/commit() ci-dessus, qui
  // restent basés sur `history.present`/committedWalls/committedOpenings : un commit pendant une
  // preview ne peut donc jamais s'appuyer sur un état non validé. "Annuler" côté UI n'est que
  // `setPreviewVariantId(null)` (voir cancelPreviewVariant plus bas) : `displayEdits` retombe alors
  // instantanément sur `history.present`, un retour EXACT à l'original puisqu'aucune écriture n'a
  // jamais eu lieu.
  const previewVariant = useMemo(() => designVariants.find((variant) => variant.id === previewVariantId) ?? null, [designVariants, previewVariantId]);
  const previewResult = useMemo(() => previewVariant ? applySceneEditOperation(history.present, { kind: "design-variant-apply", variant: previewVariant }, editContext) : null, [previewVariant, history.present, editContext]);

  const reviewPreviewResult = useMemo(()=>reviewPreview && reviewOpen && activeAction === null ? applySceneEditOperation(history.present, reviewPreview, editContext) : null, [reviewPreview,reviewOpen,activeAction,history.present,editContext]);
  const baseEdits = reviewPreviewResult?.ok ? reviewPreviewResult.edits : previewResult?.ok ? previewResult.edits : history.present;
  // Une toiture posée par l'utilisateur prime toujours ; une toiture qu'il a retirée ne revient pas
  // (roofDismissed) — les deux cas sont déjà écartés par documentedRoofFor.
  const displayEdits = useMemo(() => (documentedRoof && !baseEdits.roof && !baseEdits.roofDismissed ? { ...baseEdits, roof: documentedRoof } : baseEdits), [baseEdits, documentedRoof]);

  const editedFurniture = useMemo(() => applyFurnitureEdits(furniture, displayEdits), [furniture, displayEdits]);
  const editedWalls = useMemo(() => plan ? applyWallEdits(plan.walls, displayEdits) : [], [plan, displayEdits]);
  const editedOpenings = useMemo(() => plan ? applyOpeningEdits(planOpenings(plan), displayEdits) : [], [plan, displayEdits]);
  // editedFurniture (et non la seule prop furniture) : le compteur "nœuds recalculés" (Mode Pro)
  // et les dépendances d'entité doivent connaître les meubles ajoutés/supprimés par l'utilisateur.
  const registry = useMemo(() => plan ? buildSceneRegistry(plan, editedFurniture, displayEdits) : null, [plan, editedFurniture, displayEdits]);
  const resolved = useMemo(() => plan ? resolveSelection(reviewedPlan ?? plan, selection, { furniture: editedFurniture, catalog, openings: editedOpenings, walls: editedWalls, wallMaterials: displayEdits.wallMaterials, roomMaterials: displayEdits.roomMaterials, surfaceMaterials: displayEdits.surfaceMaterials, surfaces: sceneSurfaces(reviewedPlan ?? plan), furnitureVariants: displayEdits.furnitureVariants, roof: displayEdits.roof, exterior: displayEdits.exterior, boundary: plan?.site?.boundary ?? null }) : null, [plan, reviewedPlan, selection, editedFurniture, catalog, editedOpenings, editedWalls, displayEdits]);
  // Placement COURANT (overrides déjà appliqués) du meuble sélectionné, pour le gizmo : jamais
  // `resolved` (une vue aplatie pour l'affichage/l'édition numérique), on a besoin ici de la
  // structure FurniturePlacement complète que consomme furnitureWorldTransform.
  const selectedFurniturePlacement = useMemo(() => selection?.entityType === "furniture" ? editedFurniture.find((item) => item.entityId === selection.entityId) ?? null : null, [selection, editedFurniture]);
  // Objet extérieur sélectionné (étape "PASSE CIBLÉE STUDIO 3D", point 1) : même rôle exactement que
  // `selectedFurniturePlacement` ci-dessus — c'est lui qui monte le gizmo et la barre contextuelle.
  // Lu dans `displayEdits` (et non `history.present`) pour rester cohérent avec ce qui est AFFICHÉ
  // pendant une prévisualisation Imagine.
  const selectedExteriorObject = useMemo(() => selection?.entityType === "exterior" ? displayEdits.exterior.find((item) => item.entityId === selection.entityId) ?? null : null, [selection, displayEdits]);

  // Ambiance (environnement + lumière) et vue caméra actives : un id inconnu (preset retiré du
  // catalogue, document corrompu) retombe sur `null`/le rendu par défaut, jamais un plantage — même
  // principe de repli sûr que wallMaterials/materialId (voir WallMesh.tsx).
  const activeEnvironment = useMemo(() => displayEdits.environmentId ? findEnvironmentPreset(displayEdits.environmentId) ?? null : null, [displayEdits.environmentId]);
  const activeLighting = useMemo(() => displayEdits.lightingId ? findLightingPreset(displayEdits.lightingId) ?? null : null, [displayEdits.lightingId]);
  const activeAmbianceId = useMemo(() => AMBIANCE_PRESETS.find((choice) => choice.environmentId === displayEdits.environmentId && choice.lightingId === displayEdits.lightingId)?.id ?? null, [displayEdits.environmentId, displayEdits.lightingId]);
  // Les vues "piscine"/"jardin" visent des objets extérieurs dont la position est exprimée dans
  // l'unité du plan : le convertisseur est passé ici, seul endroit qui connaisse cette unité.
  const planUnit = plan?.unit ?? "m";
  const activeCameraPreset = useMemo(() => resolveActiveCameraPreset(displayEdits, framing, FIELD_OF_VIEW, (value) => toMeters(value, planUnit)), [displayEdits, framing, planUnit]);
  // Vues réellement proposables pour CETTE scène (étape "PASSE CIBLÉE STUDIO 3D", point 4) : une
  // "Vue piscine" n'apparaît que si la scène contient réellement un bassin ou une terrasse.
  const cameraTemplates = useMemo(() => availableCameraTemplates(displayEdits.exterior), [displayEdits.exterior]);
  const activeViewName = useMemo(() => activeCameraPreset?.name ?? "Vue par défaut", [activeCameraPreset]);
  // MODE TRAVAIL DANS UNE PIÈCE : un fond de jour clair et neutre. Le fond d'ambiance (pêche, crépuscule…)
  // vu par une fenêtre ou une porte ressemblait à une plaque colorée posée dans la pièce ; il reste
  // celui de la présentation et de l'export.
  const backgroundColor = workshopRoomId && !presentation ? ROOM_WORK_BACKGROUND : activeEnvironment?.background ?? DEFAULT_BACKGROUND;
  // MODE DEBUG du plan de masse (ticket « VRAIE VÉGÉTATION 3D », point 8) : `?site-debug` restitue
  // les repères sphériques aux positions extraites du dossier, pour vérifier qu'aucun arbre n'a
  // bougé. Lu après le montage plutôt qu'au rendu, pour ne pas faire diverger le HTML serveur.
  const siteDebug = useSyncExternalStore(subscribeToUrl, readSiteDebug, readSiteDebugOnServer);
  const ambientIntensity = activeLighting?.ambientIntensity ?? DEFAULT_AMBIENT_INTENSITY;
  const sunIntensity = activeLighting?.sunIntensity ?? DEFAULT_SUN_INTENSITY;
  const sunColor = temperatureToLightColor(activeLighting?.temperature);
  // Exposition par défaut relevée à 1,25 (étape "FINAL PRODUCT PASS") : le tone mapping ACES
  // comprime fortement les tons moyens, ce qui rendait les grandes surfaces à faible albédo — une
  // pelouse, un enrobé, un parement sombre — nettement plus ternes à l'écran que dans la réalité.
  // Une vue caméra qui porte sa propre exposition continue de primer.
  const exposure = activeCameraPreset?.exposure ?? 1.25;
  const controlsRef = useRef<SceneControlsHandle>(null);
  const captureRef = useRef<SceneCaptureHandle>(null);
  const dropTargetRef = useRef<SceneDropTargetHandle>(null);

  // État du rendu photoréaliste (étape "ImageRenderProvider") : entièrement séparé de `history` —
  // un rendu ne passe jamais par commit()/SceneEdits, il ne peut donc structurellement jamais
  // altérer l'architecture, les matériaux, le mobilier ou la caméra du projet (voir le rapport
  // d'étape, point 9). renderInFlight évite une double soumission pendant un appel déjà en cours.
  const [renderQuality, setRenderQuality] = useState<RenderQuality>("preview");
  // Mise en situation et choix « Source IA / Provider / Modèle » (étape "FINITION RENDU + CLÉS API
  // UTILISATEURS", points 2 et 4). Ces réglages pilotent UNE génération : contrairement à la saison
  // ou à l'ambiance, ils ne modifient pas la scène et ne sont donc pas persistés dans SceneEdits.
  // Source IA / fournisseur / modèle en UN seul objet : c'est ce que AiChoice manipule, et c'est
  // exactement ce qui part dans le corps de la requête. Deux représentations différentes du même
  // choix (trois états ici, un objet là-bas) finiraient par diverger.
  const [renderAi, setRenderAi] = useState<AiChoiceValue>({ source: "credits", provider: DEFAULT_RENDER_PROVIDER, model: "" });
  const [renderResultSource, setRenderResultSource] = useState<"personal" | "platform" | null>(null);
  // ANNULATION DU RENDU (ticket « TERMINER LE PARCOURS RENDU », point 1). Même mécanique que Photo
  // Studio : un AbortController que l'utilisateur déclenche, combiné au plafond de 120 s par
  // AbortSignal.any. Les deux causes restent DISTINGUABLES — `abort()` porte une AbortError, le
  // plafond une TimeoutError — parce qu'un abandon volontaire et un fournisseur qui ne répond pas
  // n'appellent pas la même conduite : le premier n'est pas une panne, le second l'est.
  const renderController = useRef<AbortController | null>(null);
  const cancelRender = useCallback(() => renderController.current?.abort(new DOMException("Rendu annulé à votre demande.", "AbortError")), []);
  const [renderArchitectureValidation, setRenderArchitectureValidation] = useState<import("@/lib/render/shadow-validation").ArchitectureValidation | null>(null);
  const [renderEvidenceJobId, setRenderEvidenceJobId] = useState<string | null>(null);
  const [renderComparison, setRenderComparison] = useState<import("@/lib/render/geometry-validation").GeometryComparison | null>(null);
  const [renderStatus, setRenderStatus] = useState<RenderPanelStatus>("idle");
  const [renderImage, setRenderImage] = useState<string | null>(null);
  const [renderId, setRenderId] = useState<string | null>(null);
  /** Versions produites pendant cette session d'édition (points 18 et 19). Le lignage complet vit
   *  côté serveur (RenderMetadata.basedOn) ; cette liste est ce que le panneau affiche pour
   *  comparer et repartir d'une version, sans relire le disque à chaque génération. */
  const [renderVersions, setRenderVersions] = useState<Array<{ id: string; image: string; basedOn: string | null; instruction: string | null; createdAt: string }>>([]);
  const [renderError, setRenderError] = useState<string | null>(null);
  // Rendu source de Video Studio (étape "FINITION DU WORKFLOW CORE", point 2) : soit le rendu qui
  // vient d'être généré (voir "🎬 Créer une vidéo depuis ce rendu"), soit un rendu plus ancien
  // choisi dans l'historique (voir RenderPanel, onUseForVideo) — un seul état, jamais deux chemins
  // séparés pour la même action.
  const [videoSourceRenderId, setVideoSourceRenderId] = useState<string | null>(null);
  const renderInFlight = useRef(false);
  // Décalage cumulatif des objets extérieurs ajoutés à la suite : deux arbres posés d'affilée ne
  // doivent pas se superposer exactement. Un ref (et non un état) — cela ne pilote aucun rendu.
  const exteriorOffset = useRef(0);



  const inspectorRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{inspectorRef.current?.scrollTo({top:0});},[selection?.entityId,activeAction]);
  const gizmoSelectionGuard = useRef(0);
  // Sélectionner depuis « Décorer » GARDE le panneau ouvert : il se recible sur la surface cliquée
  // (ticket « MATÉRIAUX ») — le refermer à chaque clic rendait le parcours desktop incohérent.
  const select = useCallback((next: SceneSelection) => { if (performance.now() < gizmoSelectionGuard.current) return; if (!narrowScreen()) setInspectorOpen(true); setActiveAction((current) => (current === "decor" ? current : null)); setReviewOpen(false); setReplacingFurniture(false); setSelection((current) => sameSelection(current, next) ? current : next); }, [setInspectorOpen]);
  const clear = useCallback(() => { if (performance.now() < gizmoSelectionGuard.current) return; setReplacingFurniture(false); setSelection(null); }, []);

  const commit = useCallback((operation: SceneEditOperation): boolean => {
    setReviewPreview(null);
    const result = commitSceneEdit(history, operation, editContext);
    setRejected(result.rejected);
    if (result.rejected) return false;
    setHistory(result.history);
    // ambiance-set/camera-select/camera-save ne correspondent à aucun SceneNode (ce ne sont pas des
    // murs/meubles/ouvertures) : rien à invalider dans le registre pour ces opérations.
    const entityId = operation.kind === "furniture-add" ? operation.placement.entityId
      : operation.kind === "wall-add" ? operation.wall.id
      : operation.kind === "opening-add" ? operation.opening.id
      : operation.kind === "exterior-add" ? operation.object.entityId
      : operation.kind === "workshop-room" || operation.kind === "ambiance-set" || operation.kind === "camera-select" || operation.kind === "camera-save" || operation.kind === "design-variant-apply" || operation.kind === "roof-set" || operation.kind === "season-set" || operation.kind === "level-add" || operation.kind === "level-update" || operation.kind === "level-delete" || operation.kind === "level-duplicate" || operation.kind === "roof-terrace-create" || operation.kind === "tour-point-add" || operation.kind === "tour-point-update" || operation.kind === "tour-point-delete" || operation.kind === "tour-point-move" || operation.kind === "boundary-set" || operation.kind === "asset-import" ? null
      : operation.entityId;
    setInvalidatedNodes(entityId && registry ? invalidateEntity(registry, entityId).length : null);
    return true;
  }, [history, editContext, registry]);

  const historyControls = {
    onUndo: () => { setReviewPreview(null); setRejected(null); setHistory((current) => undo(current)); },
    onRedo: () => { setReviewPreview(null); setRejected(null); setHistory((current) => redo(current)); },
    canUndo: canUndo(history),
    canRedo: canRedo(history),
    rejected,
    invalidatedNodes,
  };

  // ------------------------------------------------------------------ ATELIER PAR PIÈCE
  // Entrer dans une pièce est une décision ENREGISTRÉE (opération `workshop-room`, annulable comme
  // toute autre) : rouvrir le projet rouvre la pièce qu'on aménageait. Le cadrage, lui, reste local
  // — c'est une caméra, pas une donnée du projet.
  const furnitureAssetIds = history.present.furnitureAssets;
  const frameRoom = useCallback((id: string, interior = true, top = false) => {
    const room = reviewedPlan?.rooms.find(r => r.id === id);
    if (!room || !plan) return;
    if (!houseCamera.current) {
      const current = controlsRef.current?.captureView();
      if (current) houseCamera.current = { id: "house-return", name: "Toute la maison", ...current };
    }
    const unit = plan.unit, level = levels.find(l => l.id === room.levelId);
    const polygon = room.polygon ?? [];
    const base = level ? toMeters(level.elevationZ, level.unit) : 0;
    const height = room.ceilingHeight !== undefined ? toMeters(room.ceilingHeight, unit) : level ? toMeters(level.height, level.unit) : 2.7;
    const outline = polygon.length >= 3 ? polygon : [room.position, {x:room.position.x+(room.dimensions?.width ?? convertUnit(2,"m",unit)),y:room.position.y}, {x:room.position.x+(room.dimensions?.width ?? convertUnit(2,"m",unit)),y:room.position.y+(room.dimensions?.height ?? convertUnit(2,"m",unit))}, {x:room.position.x,y:room.position.y+(room.dimensions?.height ?? convertUnit(2,"m",unit))}];
    if (workshopRoomId !== id) { commit({ kind: "workshop-room", room: workshopRefFor(room) }); setSelection(null); }
    setActiveLevelId(room.levelId ?? ALL_LEVELS);
    setRoomChooserOpen(false); setActiveAction(null); setRoomView(top ? "top" : interior ? "interior" : "cut");
    if (narrowScreen()) setInspectorOpen(false);
    // Mesure après la fermeture du sélecteur, quand React a rendu sa place au canvas.
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const viewport=viewportRef.current?.getBoundingClientRect();
      // Les meubles POSÉS au sol de la pièce : l'œil ne se place jamais dans un canapé.
      const obstacles=editedFurniture.filter(p=>(!p.levelId||!room.levelId||p.levelId===room.levelId)&&furnitureInRoom(p,room,reviewedPlan?.rooms??[])).flatMap(p=>{
        const asset=findFurnitureAsset(catalog,furnitureAssetIds[p.entityId]??p.assetId);
        return asset?.nominalDimensions&&furnitureMount(asset)==="floor"?[furnitureFootprintPolygon(p.transform,asset.nominalDimensions,unit)]:[];
      });
      const camera=roomCamera(outline.map(p=>({x:toMeters(p.x,unit),y:toMeters(p.y,unit)})),base,height,viewport?viewport.width/viewport.height:1,interior,top,obstacles);
      setWorkshopCamera({id:`room-${id}-${interior}-${top}-${Date.now()}`,name:room.name,...camera});
    }));
  }, [reviewedPlan, plan, levels, workshopRoomId, commit, editedFurniture, catalog, furnitureAssetIds, setInspectorOpen]);

  // UN PROJET ROUVERT SUR SA PIÈCE Y ENTRE VRAIMENT : même niveau, même cadrage que si l'on venait de
  // la choisir. Sans cela, la pièce enregistrée s'affichait seule, minuscule au milieu du cadrage de
  // la maison entière, niveaux « Tous ». Une seule fois, au montage ; le cadrage reste local.
  const restoredRoom = useRef<string | null>(workshopRoomId);
  useEffect(() => {
    const id = restoredRoom.current;
    if (!id) return;
    const handle = requestAnimationFrame(() => { restoredRoom.current = null; frameRoom(id, false, false); });
    return () => cancelAnimationFrame(handle);
  }, [frameRoom]);

  const wholeHouse = useCallback(() => {
    if (workshopRoomId) commit({ kind: "workshop-room", room: null });
    setActiveLevelId(ALL_LEVELS); setSelection(null); setRoomChooserOpen(false);
    setWorkshopCamera(houseCamera.current); houseCamera.current=null; setRoomView("cut"); setPresentation(false);
  }, [workshopRoomId, commit]);

  // Changer de niveau QUITTE la pièce ouverte si elle n'est pas sur ce niveau : la garder active
  // isolerait une pièce invisible et laisserait la scène vide. Elle se rouvre par le sélecteur de
  // pièces, jamais devinée.
  const changeLevel = useCallback((next: LevelVisibility) => {
    if (activeRoom && next !== ALL_LEVELS && activeRoom.levelId && activeRoom.levelId !== next) commit({ kind: "workshop-room", room: null });
    setWorkshopCamera(null); setRoomView("cut"); setActiveLevelId(next); setSelection((current) => retainSelection(current, next));
  }, [activeRoom, commit]);

  // Les pièces réellement proposables : celles du niveau affiché, sinon celles de tout le projet
  // quand aucun niveau n'est isolé.
  const chooserLevelId = activeLevelId !== ALL_LEVELS ? activeLevelId : (levels.length === 1 ? levels[0]?.id ?? null : null);
  const chooserRooms = useMemo(() => furnishableRooms(reviewedPlan, chooserLevelId), [reviewedPlan, chooserLevelId]);
  const openRoomChooser = useCallback(() => { setActiveAction(null); setReviewOpen(false); setInspectorOpen(true); setRoomChooserOpen(true); }, [setInspectorOpen]);

  // « Intérieur » / « Coupe ». RÈGLE : ces deux boutons NE BASCULENT JAMAIS silencieusement sur une
  // caméra extérieure. Sans pièce active, ils demandent laquelle aménager — c'est précisément le
  // défaut constaté sur un projet importé : la vue caméra enregistrée du projet (« Axonométrique »
  // sur Villa Mimoun) restait en place et l'utilisateur regardait sa façade en croyant être entré.
  const focusSelectedRoom = useCallback((interior: boolean) => {
    const target = workshopRoomId ?? (selection?.entityType === "room" ? selection.entityId : null);
    if (target && reviewedPlan?.rooms.some(r => r.id === target)) frameRoom(target, interior, false);
    else openRoomChooser();
  }, [workshopRoomId, selection, reviewedPlan, frameRoom, openRoomChooser]);

  // « Ajouter » : le catalogue devient le contenu du panneau, toujours. C'est un aller simple, pas
  // une bascule — depuis l'inspecteur d'une fenêtre, un second clic refermait le catalogue et
  // ramenait sur la fenêtre, exactement la boucle dont l'utilisateur ne sortait plus.
  const openCatalog = useCallback(() => { setPreviewVariantId(null); setReviewOpen(false); setRoomChooserOpen(false); setInspectorOpen(true); setDecorSection("furniture"); setActiveAction("decor"); }, [setInspectorOpen]);

  const furnitureEditing: FurnitureEditingApi | undefined = selection?.entityType === "furniture" ? {
    // Les flèches « Déplacer » suivent l'ÉCRAN : la direction du regard, lue au moment du clic.
    viewForward: () => { const view = controlsRef.current?.captureView(); return view ? { x: view.target.x - view.position.x, y: view.target.z - view.position.z } : null; },
    ...historyControls,
    onTransform: (patch: FurnitureTransformOverride) => {
      // Un objet MURAL déplacé par ses champs reste sur un mur : sa nouvelle position est reposée
      // sur la face la plus proche, tournée vers la pièce. Tout le reste passe tel quel à la
      // validation, qui refuse avec sa raison ce qui entrerait dans un mur ou sortirait du bâtiment.
      const placement = selectedFurniturePlacement;
      const asset = placement ? findFurnitureAsset(catalog, history.present.furnitureAssets[placement.entityId] ?? placement.assetId) : null;
      if (placement && patch.position && furnitureMount(asset) === "wall" && asset?.nominalDimensions) {
        // Il GLISSE sur son mur (moveWallMounted) : une flèche qui pointe à travers la cloison ne le
        // fait plus passer sur la face arrière, où il disparaissait. Rien de valide : il ne bouge pas.
        const room = activeRoom?.polygon && activeRoom.levelId === placement.levelId ? { polygon: activeRoom.polygon } : null;
        const mounted = moveWallMounted({ current: placement.transform.position, requested: patch.position, dimensions: asset.nominalDimensions, scale: patch.scale ?? placement.transform.scale, walls: editContext.walls, openings: editContext.openings, levelId: placement.levelId, unit: plan?.unit ?? "m", room });
        if (!mounted) return false;
        return commit({ kind: "furniture-transform", entityId: selection.entityId, patch: { ...patch, position: mounted.position, rotationZ: mounted.rotationZ } });
      }
      return commit({ kind: "furniture-transform", entityId: selection.entityId, patch });
    },
    onReset: () => commit({ kind: "furniture-reset", entityId: selection.entityId }),
    onDelete: () => commit({ kind: "furniture-delete", entityId: selection.entityId }),
    onVariantChange: (variantId: string | null) => commit({ kind: "furniture-variant", entityId: selection.entityId, variantId }),
  } : undefined;

  const openingEditing: OpeningEditingApi | undefined = selection && (selection.entityType === "door" || selection.entityType === "window") ? {
    ...historyControls,
    onTransform: (patch: OpeningTransformOverride) => commit({ kind: "opening-transform", entityId: selection.entityId, patch }),
    onReset: () => commit({ kind: "opening-reset", entityId: selection.entityId }),
  } : undefined;

  const wallEditing: WallEditingApi | undefined = selection?.entityType === "wall" ? {
    ...historyControls,
    onTransform: (patch: WallTransformOverride) => commit({ kind: "wall-transform", entityId: selection.entityId, patch }),
    onReset: () => commit({ kind: "wall-reset", entityId: selection.entityId }),
  } : undefined;

  // `dropPosition` (catalogue visuel premium — glisser-déposer) : quand fourni, remplace le point de
  // départ par défaut avec le point RÉEL du sol résolu par lancer de rayon sous le curseur (voir
  // SceneDropTarget.tsx, handleAssetDrop ci-dessous) — jamais une position devinée en plus de la
  // position proposée au centre de la vue, dans les unités du plan.


  // TOUTE POSE PASSE PAR LE CONTRAT DE PLACEMENT (furniture-placement.ts) — ajout depuis le
  // catalogue, import, duplication. Un objet mural est posé sur la face du mur le plus proche,
  // tourné vers la pièce, à sa hauteur de catalogue ; tout objet est ramené hors des murs. Ce qui ne
  // tient pas est posé quand même, mais DIT : la raison s'affiche dans l'inspecteur de l'objet.
  const settlePlacement = useCallback((placement: FurniturePlacement, asset: { nominalDimensions?: { width: number; depth: number; height: number }; mount?: "floor" | "wall" | "ceiling"; mountHeight?: number; name: string } | null | undefined): { placement: FurniturePlacement; problem: string | null } => {
    const unit = plan?.unit ?? "m";
    let transform = placement.transform;
    if (furnitureMount(asset) === "wall" && asset?.nominalDimensions) {
      const mountRoom = activeRoom?.polygon && activeRoom.levelId === placement.levelId ? { polygon: activeRoom.polygon } : null;
      const mounted = mountOnNearestWall({ near: transform.position, dimensions: asset.nominalDimensions, scale: transform.scale, walls: editContext.walls, openings: editContext.openings, levelId: placement.levelId, unit, room: mountRoom });
      if (mounted) transform = { ...transform, position: mounted.position, rotationZ: mounted.rotationZ, elevationZ: transform.elevationZ || convertUnit(asset.mountHeight ?? 1.1, "m", unit) };
    }
    const room = activeRoom?.polygon && activeRoom.levelId === placement.levelId ? { name: activeRoom.name, polygon: activeRoom.polygon } : null;
    const placed = resolveFurniturePlacement({ transform, asset, walls: editContext.walls, levelId: placement.levelId, levels: editContext.levels, unit, openings: editContext.openings, correct: true, room });
    if (!placed.ok) return { placement: { ...placement, transform }, problem: `${asset?.name ?? "L'objet"} : ${placed.reason}` };
    // Posé à moins de 25 cm d'un mur, le meuble s'y plaque — sa face, pas son centre.
    const snapped = snapAgainstWall({ transform: placed.transform, asset, walls: editContext.walls, levelId: placement.levelId, levels: editContext.levels, unit, openings: editContext.openings, room });
    return { placement: { ...placement, transform: snapped?.transform ?? placed.transform }, problem: null };
  }, [editContext, plan?.unit, activeRoom]);

  const addFurniture = useCallback((asset: AssetDefinition, dropPosition?: Coordinate) => {
    // Niveau cible : le niveau actuellement filtré, sinon le premier niveau du plan — jamais
    // `levelId` indéfini, qui ferait apparaître le meuble sur TOUS les niveaux à la fois (voir
    // furnitureForLevel dans furniture.ts : un levelId absent correspond à "tout niveau").
    const levelId = (activeLevelId !== ALL_LEVELS ? activeLevelId : levels[0]?.id) ?? undefined;
    // Le bouton Ajouter pose l'objet au centre de la vue actuelle. Le glisser-déposer garde
    // son point de sol précis ; les deux chemins utilisent les mêmes unités et la même édition.
    const viewTarget = controlsRef.current?.captureView()?.target ?? framing?.target;
    const room = reviewedPlan?.rooms.find(r => r.id === workshopRoomId);
    // `room.position` n'est PAS un centre : selon la provenance du plan c'est le centroïde (zones
    // manuelles) ou le coin bas-gauche de l'englobant (plans analysés — les pièces du RDC de Villa
    // Mimoun ont pour `position` un SOMMET de leur polygone). Poser « au centre de la pièce » à
    // partir de là collait l'objet au mur. `roomAnchor` rend un point franchement intérieur.
    const position = dropPosition ?? (room ? roomAnchor(room) : undefined) ?? (viewTarget ? { x: convertUnit(viewTarget.x, "m", plan?.unit ?? "m"), y: convertUnit(viewTarget.z, "m", plan?.unit ?? "m") } : plan?.rooms.find((room) => !room.levelId || room.levelId === levelId)?.position ?? { x: 0, y: 0 });
    const placement: FurniturePlacement = { entityId: `furniture-${crypto.randomUUID()}`, entityType: "furniture", levelId, roomId: room?.id, assetId: asset.id, transform: { position, elevationZ: convertUnit(Number(catalog.find(a=>a.id===asset.id)?.metadata?.defaultElevation??0),"m",plan?.unit??"m"), rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, provenance: { source: "user" } };
    const settled = settlePlacement(placement, catalog.find((entry) => entry.id === asset.id) ?? { name: asset.name, nominalDimensions: (asset as { defaultDimensions?: { width: number; depth: number; height: number } }).defaultDimensions });
    const result = commitSceneEdit(history, { kind: "furniture-add", placement: settled.placement }, editContext);
    setRejected(result.rejected ?? settled.problem);
    if (result.rejected) return;
    setHistory(result.history);
    setActiveAction(null);
    setSelection({ entityId: placement.entityId, entityType: "furniture", levelId: placement.levelId });
    // Au téléphone, l'objet posé se montre : le tiroir du catalogue se replie sur la scène, l'objet
    // sélectionné et ses commandes (Déplacer, Tourner…) sous le pouce.
    if (narrowScreen()) setInspectorOpen(false);
  }, [history, editContext, activeLevelId, levels, plan?.rooms, plan?.unit, framing, reviewedPlan, workshopRoomId, catalog, settlePlacement, setInspectorOpen]);

  // Glisser-déposer catalogue -> scène : réutilise EXACTEMENT addFurniture/furniture-add ci-dessus
  // (même validation, même historique, même autosave) — la seule différence avec un clic "Ajouter"
  // est la position de départ, résolue par SceneDropTarget. Un asset inconnu (dataTransfer altéré,
  // catalogue désynchronisé) est ignoré silencieusement plutôt que d'ajouter un meuble inventé ;
  // `commitSceneEdit`/`resolveFurnitureAsset` referaient de toute façon barrage même si on tentait.
  const handleAssetDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const assetId = event.dataTransfer.getData(ASSET_DRAG_FORMAT);
    if (!assetId) return;
    // dynamicDefinitions inclut déjà le catalogue statique (voir use-dynamic-furniture-catalog.ts) :
    // plus besoin de chercher séparément dans assetCatalog (asset-catalog.ts).
    const asset = dynamicDefinitions.find((item) => item.id === assetId) ?? importedAssets.find(item=>item.id===assetId) ?? null;
    if (!asset) return;
    const point = dropTargetRef.current?.planPointAt(event.clientX, event.clientY) ?? undefined;
    addFurniture(asset, point);
  }, [addFurniture, dynamicDefinitions, importedAssets]);

  const handleDragOverScene = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes(ASSET_DRAG_FORMAT)) event.preventDefault();
  }, []);

  // Dupliquer (Smart Placement + Duplication + Replace) : réutilise EXACTEMENT l'opération
  // furniture-add déjà validée/undoable/autosaved (aucune nouvelle opération SceneEdits) — la copie
  // part de `selectedFurniturePlacement`, qui porte déjà l'assetId et la transformation EFFECTIFS
  // (overrides de position/rotation/échelle et de remplacement d'asset déjà appliqués, voir
  // applyFurnitureEdits) : seule la variante de couleur/matière n'y est jamais fusionnée (elle ne
  // vit que dans furnitureVariants, appliquée uniquement au rendu) et doit donc être relue ici pour
  // que la copie ait exactement le même aspect que l'original au moment de la duplication.
  const duplicateFurniture = useCallback(() => {
    if (!selectedFurniturePlacement) return;
    const effectiveVariant = history.present.furnitureVariants[selectedFurniturePlacement.entityId] ?? selectedFurniturePlacement.variant;
    const placement: FurniturePlacement = {
      ...selectedFurniturePlacement,
      entityId: `furniture-${crypto.randomUUID()}`,
      transform: { ...selectedFurniturePlacement.transform, position: { x: selectedFurniturePlacement.transform.position.x + DUPLICATE_OFFSET, y: selectedFurniturePlacement.transform.position.y + DUPLICATE_OFFSET } },
      variant: effectiveVariant,
      provenance: { source: "user" },
    };
    const settled = settlePlacement(placement, findFurnitureAsset(catalog, history.present.furnitureAssets[selectedFurniturePlacement.entityId] ?? placement.assetId));
    if (commit({ kind: "furniture-add", placement: settled.placement })) { setSelection({ entityId: placement.entityId, entityType: "furniture", levelId: placement.levelId }); if (settled.problem) setRejected(settled.problem); }
  }, [commit, selectedFurniturePlacement, history.present.furnitureVariants, history.present.furnitureAssets, catalog, settlePlacement]);

  /** IMPORT DEPUIS L'APPAREIL → SCÈNE (ticket « IMPORT LOCAL », points 5C/5E/5I).
   *  Deux éditions enchaînées, un seul geste pour l'utilisateur : l'objet est d'abord DÉCLARÉ dans
   *  les éditions du projet (il sera donc encore là au rechargement, sans fiche produit imposée),
   *  puis posé dans la scène comme n'importe quel meuble du catalogue. Les deux passent par le même
   *  moteur d'édition : annulables, sauvegardées, validées. */
  /** « Ajouter à ma bibliothèque » (point 5C) : la fiche est créée en BROUILLON dans le catalogue
   *  personnel, avec le fichier attaché, puis l'objet est posé dans la scène comme un import. Un
   *  échec est DIT — jamais un ajout silencieusement perdu. */
  const [libraryNotice, setLibraryNotice] = useState<string | null>(null);
  const addImportToLibrary = useCallback(async (imported: { assetId: string; url: string; name: string; kind: "image" | "model"; dimensions?: { width: number; depth: number; height: number } }, file: File) => {
    setLibraryNotice(null);
    try {
      const product = await addImportedToLibrary({ name: imported.name, category: libraryCategoryFor("Décoration"), ...(imported.dimensions ? { dimensions: imported.dimensions } : {}) }, file, imported.kind === "model" ? "model" : "thumbnail");
      window.dispatchEvent(new Event("real3d:catalog-updated"));
      setLibraryNotice(`« ${product.name} » a été ajouté à votre bibliothèque. Vous le retrouverez dans « Mes produits ».`);
    } catch (error) {
      setLibraryNotice(error instanceof Error ? error.message : "L'ajout à la bibliothèque a échoué.");
    }
  }, []);

  const importAssetToScene = useCallback((imported: { assetId: string; url: string; name: string; kind: "image" | "model"; dimensions?: { width: number; depth: number; height: number } }) => {
    // Une photo n'est pas un volume : le panneau d'import le dit déjà, et rien ici ne fabrique un
    // faux maillage à partir d'une image (point 5E).
    if (imported.kind !== "model" || !imported.dimensions) return;
    const asset: ImportedSceneAsset = {
      id: `import:${imported.assetId}`, name: imported.name, category: "Décoration",
      modelRef: imported.url, defaultDimensions: imported.dimensions,
    };
    // UNE seule édition : déclarer l'objet ET le poser. Deux commits successifs partiraient tous
    // deux de l'état du rendu courant, et le second effacerait le premier.
    const levelId = (activeLevelId !== ALL_LEVELS ? activeLevelId : levels[0]?.id) ?? undefined;
    const viewTarget = controlsRef.current?.captureView()?.target ?? framing?.target;
    const room = reviewedPlan?.rooms.find(r=>r.id===workshopRoomId);
    // Même point d'entrée que le catalogue : un objet importé se pose DANS la pièce, pas sur le
    // coin de son englobant (voir roomAnchor, workshop-room.ts).
    const position = (room ? roomAnchor(room) : undefined) ?? (viewTarget
      ? { x: convertUnit(viewTarget.x, "m", plan?.unit ?? "m"), y: convertUnit(viewTarget.z, "m", plan?.unit ?? "m") }
      : plan?.rooms.find((room) => !room.levelId || room.levelId === levelId)?.position ?? { x: 0, y: 0 });
    const placement: FurniturePlacement = {
      entityId: `furniture-${crypto.randomUUID()}`, entityType: "furniture", levelId, roomId:room?.id, assetId: asset.id,
      transform: { position, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, provenance: { source: "user" },
    };
    const settled = settlePlacement(placement, { name: asset.name, nominalDimensions: imported.dimensions });
    if(commit({ kind: "asset-import", asset, placement: settled.placement })) {setSelection({entityId:placement.entityId,entityType:"furniture",levelId});setActiveAction(null); if (settled.problem) setRejected(settled.problem); }
  }, [commit, activeLevelId, levels, framing, plan, reviewedPlan, workshopRoomId, settlePlacement]);

  const openReplace = useCallback(() => { setActiveAction(null); setReplacingFurniture(true); }, []);

  const replaceFurniture = useCallback((asset: AssetDefinition) => {
    if (!selection || selection.entityType !== "furniture") return;
    if (commit({ kind: "furniture-replace", entityId: selection.entityId, assetId: asset.id })) setReplacingFurniture(false);
  }, [commit, selection]);

  // pickMaterial (Phase 4 — Asset & Material Foundation) : le même panneau/le même catalogue sert
  // désormais un mur OU le sol d'une pièce sélectionnée, jamais deux systèmes de matériaux
  // distincts — seule l'opération commitée diffère (wall-material / room-material).
  const pickMaterial = useCallback((material: MaterialDefinition) => {
    if (selection?.entityType === "wall") commit({ kind: "wall-material", entityId: selection.entityId, materialId: material.id, face: selection.wallFace });
    else if (selection?.entityType === "room") commit({ kind: "room-material", entityId: selection.entityId, materialId: material.id });
    // Toit et objets extérieurs réutilisent le MÊME catalogue de matériaux que les murs et les sols
    // (voir MaterialPickerPanel) : un seul système de matériaux dans tout le produit, jamais un
    // second catalogue « extérieur » parallèle.
    else if (selection?.entityType === "roof" && displayEdits.roof) commit({ kind: "roof-set", roof: { ...displayEdits.roof, materialId: material.id } });
    else if (selection?.entityType === "exterior") commit({ kind: "exterior-transform", entityId: selection.entityId, patch: { materialId: material.id } });
    // Terrain, jardin, terrasse, dalle, toit : la même commande, à la souris comme au doigt.
    else if (selection?.entityType === "surface") commit({ kind: "surface-material", entityId: selection.entityId, materialId: material.id });
  }, [selection, commit, displayEdits.roof]);
  const materialTarget: "wall" | "room" | "surface" | null = selection?.entityType === "wall" || selection?.entityType === "roof" || selection?.entityType === "exterior" ? "wall" : selection?.entityType === "room" ? "room" : selection?.entityType === "surface" ? "surface" : null;
  const surfaceCatalogue = useMemo(() => (reviewedPlan ?? plan ? sceneSurfaces(reviewedPlan ?? plan!) : []), [reviewedPlan, plan]);
  const selectedSurface = selection?.entityType === "surface" ? surfaceCatalogue.find((surface) => surface.id === selection.entityId) : undefined;
  const materialCategory = selection?.entityType === "surface" ? preferredMaterialCategory(selectedSurface?.kind ?? selection.surfaceKind) : undefined;
  const materialTargetLabel = selection?.entityType === "surface" ? `${selectedSurface?.label ?? SURFACE_KIND_LABEL[selection.surfaceKind ?? "other"]}${selectedSurface?.areaM2 ? ` · ${selectedSurface.areaM2} m²` : ""}${selectedSurface?.levelId ? ` · ${levels.find((level) => level.id === selectedSurface.levelId)?.name ?? ""}` : ""}` : selection?.entityType === "room" ? `Sol · ${(reviewedPlan ?? plan)?.rooms.find((room) => room.id === selection.entityId)?.name ?? "pièce"}${selection.levelId ? ` · ${levels.find((level) => level.id === selection.levelId)?.name ?? ""}` : ""}` : selection?.entityType === "wall" ? `Mur${selection.wallFace ? ` · face ${selection.wallFace === "front" ? "avant" : "arrière"}` : ""}${selection.levelId ? ` · ${levels.find((level) => level.id === selection.levelId)?.name ?? ""}` : ""}` : null;

  // Réglages fins de la surface sélectionnée (étape "FINAL PRODUCT PASS", point 14). Le matériau
  // courant est lu là où il est RÉELLEMENT stocké selon le type de surface — mur, sol, toit ou objet
  // extérieur — pour que le panneau montre toujours la matière effectivement posée.
  const surfaceKey = selection?.entityType === "wall" && selection.wallFace ? `${selection.entityId}:face:${selection.wallFace}` : selection?.entityId;
  const currentSurfaceMaterialId = useMemo(() => {
    if (!selection) return null;
    if (selection.entityType === "wall") return displayEdits.wallMaterials[surfaceKey!] ?? displayEdits.wallMaterials[selection.entityId] ?? null;
    if (selection.entityType === "room") return displayEdits.roomMaterials[selection.entityId] ?? null;
    if (selection.entityType === "roof") return displayEdits.roof?.materialId ?? null;
    if (selection.entityType === "exterior") return displayEdits.exterior.find((object) => object.entityId === selection.entityId)?.materialId ?? null;
    if (selection.entityType === "surface") return displayEdits.surfaceMaterials?.[selection.entityId] ?? null;
    return null;
  }, [selection, displayEdits, surfaceKey]);

  const setMaterialOverride = useCallback((patch: SurfaceMaterialOverride | null) => {
    if (!selection) return;
    commit({ kind: "material-override", entityId: surfaceKey!, patch });
  }, [commit, selection, surfaceKey]);

  // --- Structure (étape "AUTHORING 3D", point 1) ------------------------------------------------
  // Le niveau ciblé par un ajout est le niveau filtré, sinon le premier du plan — jamais `undefined`,
  // qui ferait apparaître le mur sur TOUS les niveaux (même règle que addFurniture).
  const targetLevelId = (activeLevelId !== ALL_LEVELS ? activeLevelId : levels[0]?.id) ?? undefined;
  const levelWalls = useMemo(() => committedWalls.filter((wall) => !wall.levelId || wall.levelId === targetLevelId), [committedWalls, targetLevelId]);

  /** Nouveau mur : dans le PROLONGEMENT du mur sélectionné (on repart de son extrémité, en tournant
   *  d'un quart de tour — le geste naturel pour fermer un contour), sinon posé au bord de l'emprise
   *  existante, sinon à l'origine. Jamais une position aléatoire. */
  const addWall = useCallback(() => {
    const selected = selection?.entityType === "wall" ? committedWalls.find((wall) => wall.id === selection.entityId) : undefined;
    const reference = selected ?? levelWalls[levelWalls.length - 1];
    const height = reference?.height ?? plan?.levels.find((level) => level.id === targetLevelId)?.height ?? 2.5;
    const thickness = reference?.thickness ?? 0.2;
    let start = { x: 0, y: 0 };
    let end = { x: 4, y: 0 };
    if (selected) {
      const dx = selected.end.x - selected.start.x;
      const dy = selected.end.y - selected.start.y;
      const length = Math.hypot(dx, dy) || 4;
      start = { x: selected.end.x, y: selected.end.y };
      end = { x: start.x - dy / length * length, y: start.y + dx / length * length };
    } else if (levelWalls.length > 0) {
      const minX = Math.min(...levelWalls.flatMap((wall) => [wall.start.x, wall.end.x]));
      const maxY = Math.max(...levelWalls.flatMap((wall) => [wall.start.y, wall.end.y]));
      const maxX = Math.max(...levelWalls.flatMap((wall) => [wall.start.x, wall.end.x]));
      start = { x: minX, y: maxY + 1 };
      end = { x: maxX, y: maxY + 1 };
    }
    const wall = { id: `wall-${crypto.randomUUID()}`, start, end, thickness, thicknessStatus: "known" as const, height, heightStatus: "known" as const, baseElevationZ: reference?.baseElevationZ ?? 0, levelId: targetLevelId, confidence: 1, provenance: { source: "user" as const } };
    if (commit({ kind: "wall-add", wall })) setSelection({ entityId: wall.id, entityType: "wall", levelId: targetLevelId });
  }, [selection, committedWalls, levelWalls, plan, targetLevelId, commit]);

  /** Nouvelle ouverture sur le mur sélectionné (sinon le premier mur du niveau). La position de
   *  départ est cherchée parmi quelques emplacements réels du mur : la première qui passe la
   *  validation géométrique est retenue, plutôt qu'une position fixe qui échouerait dès qu'une
   *  ouverture existe déjà au milieu du mur. */
  const addOpening = useCallback((type: "door" | "window") => {
    const room = reviewedPlan?.rooms.find(r => r.id === workshopRoomId);
    const polygon = room?.polygon ?? [];
    const nearRoom = levelWalls.filter(w => polygon.some((p,i) => {
      const q = polygon[(i+1)%polygon.length], dx=q.x-p.x, dy=q.y-p.y;
      const mid={x:(w.start.x+w.end.x)/2,y:(w.start.y+w.end.y)/2};
      const t=Math.max(0,Math.min(1,((mid.x-p.x)*dx+(mid.y-p.y)*dy)/(dx*dx+dy*dy||1)));
      return Math.hypot(mid.x-p.x-t*dx,mid.y-p.y-t*dy) <= (w.thickness??0)/2 + convertUnit(.15,"m",plan?.unit??"m");
    }));
    const host = (selection?.entityType === "wall" ? committedWalls.find((wall) => wall.id === selection.entityId) : undefined) ?? (room ? nearRoom[0] : levelWalls[0]);
    if (!host) { setRejected("Sélectionnez le mur hôte : cette zone ne permet pas d’en déduire un avec certitude."); return; }
    const width = convertUnit(type === "door" ? .9 : 1.2,"m",plan?.unit??"m");
    const height = convertUnit(type === "door" ? 2.1 : 1.2,"m",plan?.unit??"m");
    const elevationZ = convertUnit(type === "door" ? 0 : .9,"m",plan?.unit??"m");
    for (const positionOnWall of [0.5, 0.25, 0.75, 0.12, 0.88, 0.38, 0.62]) {
      const id = `${type}-${crypto.randomUUID()}`;
      const midX = host.start.x + (host.end.x - host.start.x) * positionOnWall;
      const midY = host.start.y + (host.end.y - host.start.y) * positionOnWall;
      const opening = { id, type, hostWallId: host.id, levelId: host.levelId, position: { x: midX, y: midY }, positionOnWall, width, height, elevationZ, ...(type === "window" ? { sillHeight: elevationZ } : {}), confidence: 1, provenance: { source: "user" as const } };
      if (commit({ kind: "opening-add", opening })) { setSelection({ entityId: id, entityType: type, levelId: host.levelId }); setActiveAction(null); return; }
    }
  }, [selection, committedWalls, levelWalls, commit, reviewedPlan, workshopRoomId, plan?.unit]);

  const deleteStructureSelection = useCallback(() => {
    if (!selection) return;
    if (selection.entityType === "wall") { if (commit({ kind: "wall-delete", entityId: selection.entityId })) clear(); return; }
    if (selection.entityType === "door" || selection.entityType === "window") { if (commit({ kind: "opening-delete", entityId: selection.entityId })) clear(); }
  }, [selection, commit, clear]);

  const targetLevel = useMemo(() => levels.find((level) => level.id === targetLevelId) ?? null, [levels, targetLevelId]);
  // Le toit est dessiné en repère MONDE, hors du groupe de niveau : son élévation de base doit donc
  // inclure celle du niveau qu'il couvre, sans quoi le toit d'un étage se poserait au sol.
  const levelElevationMeters = useCallback((level: { elevationZ: number } | null) => level ? toMeters(level.elevationZ, plan?.unit ?? "m") : 0, [plan]);
  // --- Visite virtuelle 360° (ticket « VISITE VIRTUELLE ») ------------------------------------
  //
  // Un point de visite est posé là où l'utilisateur REGARDE : la cible de la caméra du Studio, pas
  // sa position (la caméra orbite au-dessus/à l'extérieur, alors que la cible est le point cadré,
  // typiquement au milieu de la pièce). L'orientation initiale reprend la direction du regard, si
  // bien que la visite démarre exactement sur le cadrage composé dans le Studio.
  const tourPoints = useMemo(() => sortedTourPoints(history.present.tour), [history.present.tour]);

  /** Position/orientation RÉELLES de la caméra, converties en données de point de visite. */
  const tourPlacementFromCamera = useCallback(() => {
    const view = controlsRef.current?.captureView();
    if (!view) return null;
    const dx = view.target.x - view.position.x;
    const dz = view.target.z - view.position.z;
    // yaw 0 = vers -Z, sens horaire vu de dessus (même convention que le lecteur de visite).
    const yaw = Math.atan2(dx, -dz) * (180 / Math.PI);
    return { x: view.target.x, z: view.target.z, yaw };
  }, []);

  const tourLevelId = targetLevelId ?? levels[0]?.id ?? null;

  const addTourPointHere = useCallback((name: string, eyeHeight: number): string | null => {
    if (!tourLevelId) return "Aucun niveau dans la scène : impossible de poser un point.";
    const placement = tourPlacementFromCamera();
    if (!placement) return "La scène n'est pas prête : réessayez dans un instant.";
    const point: TourPoint = { id: `tour-${crypto.randomUUID()}`, name, levelId: tourLevelId, position: { x: placement.x, z: placement.z }, eyeHeight, yaw: placement.yaw, pitch: 0, order: 0 };
    return commit({ kind: "tour-point-add", point }) ? null : "Ce point n'a pas pu être ajouté.";
  }, [commit, tourLevelId, tourPlacementFromCamera]);

  const relocateTourPoint = useCallback((pointId: string) => {
    const placement = tourPlacementFromCamera();
    if (!placement) return;
    commit({ kind: "tour-point-update", pointId, patch: { position: { x: placement.x, z: placement.z }, yaw: placement.yaw, ...(tourLevelId ? { levelId: tourLevelId } : {}) } });
  }, [commit, tourLevelId, tourPlacementFromCamera]);

  /** Amène la caméra du Studio SUR le point, regardant dans sa direction : c'est littéralement ce
   *  que verra le visiteur en arrivant, vérifiable sans quitter le Studio. */
  const previewTourPoint = useCallback((pointId: string) => {
    const point = history.present.tour.find((entry) => entry.id === pointId);
    if (!point) return;
    const level = levels.find((entry) => entry.id === point.levelId) ?? null;
    const y = levelElevationMeters(level) + point.eyeHeight;
    const radians = point.yaw * (Math.PI / 180);
    const target = { x: point.position.x + Math.sin(radians) * 4, y, z: point.position.z - Math.cos(radians) * 4 };
    setTourPreview({ id: `tour-preview-${pointId}`, name: point.name, position: { x: point.position.x, y, z: point.position.z }, target, fov: 70 });
  }, [history.present.tour, levels, levelElevationMeters]);

  const panoramaInFlight = useRef(false);
  const panoramaSourceEdits = useRef(history.present);
  useLayoutEffect(() => { panoramaSourceEdits.current = history.present; }, [history.present]);
  const generateTourPanorama = useCallback(async (pointId: string, signal: AbortSignal): Promise<string | null> => {
    if (panoramaInFlight.current) return "Une capture est déjà en cours.";
    const point = history.present.tour.find(p => p.id === pointId);
    const level = levels.find(l => l.id === point?.levelId);
    if (!projectId || !point || !level || !captureRef.current) return "Enregistrez le projet et choisissez un point valide.";
    if (previewVariant) return "Appliquez ou fermez l’aperçu du style avant de créer la visite.";
    panoramaInFlight.current = true;
    const started = performance.now();
    try {
      setActiveLevelId(ALL_LEVELS); setSelection(null);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      signal.throwIfAborted();
      const image = captureRef.current.capturePanorama({ x: point.position.x, y: toMeters(level.elevationZ, level.unit) + point.eyeHeight, z: point.position.z }, signal);
      const captureMs = performance.now() - started;
      const response = await fetch(`/api/projects/${projectId}/panoramas`, { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }) });
      const body = await response.json();
      if (!response.ok) return body.error ?? "La sauvegarde du panorama a échoué. Réessayez.";
      signal.throwIfAborted();
      if (panoramaSourceEdits.current !== history.present) return "La scène ou le point a changé pendant la capture. Recréez le panorama pour conserver ces modifications.";
      if (!commit({ kind: "tour-point-update", pointId, patch: { panoramaUrl: body.panoramaUrl } })) return "Le point a changé pendant la capture. Réessayez.";
      console.info(JSON.stringify({ type: "panorama_capture", source: "studio-3d", pointId, width: body.width, height: body.height, costUsd: 0, timings: { capture: captureMs, total: performance.now() - started } }));
      return null;
    } catch (error) {
      return signal.aborted ? "Capture annulée ou délai de 120 secondes dépassé. Vous pouvez réessayer." : error instanceof Error ? error.message : "La capture 360 a échoué. Réessayez.";
    } finally { setActiveLevelId(activeLevelId); setSelection(selection); panoramaInFlight.current = false; }
  }, [projectId, history.present, levels, commit, activeLevelId, selection, previewVariant]);

  // La couverture COTÉE par les façades du dossier, quand il en porte une : le toit proposé prend
  // alors sa sablière et son faîtage plutôt qu'un faîtage d'aperçu (voir defaultRoofForLevel).
  const roofTemplate = useCallback((kind: RoofKind) => targetLevelId ? defaultRoofForLevel(levelWalls, targetLevelId, kind, levelElevationMeters(targetLevel), plan?.documentedRoof ?? null) : null, [levelWalls, targetLevelId, targetLevel, levelElevationMeters, plan?.documentedRoof]);
  const setRoof = useCallback((roof: RoofDefinition | null) => { if (commit({ kind: "roof-set", roof }) && roof) setSelection({ entityId: "roof", entityType: "roof", levelId: roof.levelId }); }, [commit]);

  // --- Extérieur (étape "AUTHORING 3D", point 2) ------------------------------------------------
  // Chaque objet est posé au CENTRE de l'emprise existante, décalé au-delà du bâtiment pour ne pas
  // apparaître à l'intérieur des murs — l'utilisateur le repositionne ensuite dans l'inspecteur.
  const addExterior = useCallback((kind: ExteriorKind) => {
    const bounds = levelWalls.length > 0 ? {
      centerX: (Math.min(...levelWalls.flatMap((w) => [w.start.x, w.end.x])) + Math.max(...levelWalls.flatMap((w) => [w.start.x, w.end.x]))) / 2,
      maxY: Math.max(...levelWalls.flatMap((w) => [w.start.y, w.end.y])),
    } : { centerX: 0, maxY: 0 };
    // Le terrain est l'exception : il est CENTRÉ sous le bâtiment, jamais posé à côté de lui.
    const position = kind === "ground" ? { x: bounds.centerX, y: bounds.maxY / 2 } : { x: bounds.centerX + exteriorOffset.current, y: bounds.maxY + 4 };
    exteriorOffset.current += 3;
    const object = createExteriorObject(kind, `exterior-${crypto.randomUUID()}`, position);
    // Un objet posé alors qu'on travaille sur un niveau surélevé (typiquement la terrasse de toit)
    // se place À CETTE HAUTEUR, et non au sol : c'est ce qui rend la terrasse réellement
    // aménageable avec les objets extérieurs existants, sans créer de catalogue parallèle.
    if (object && targetLevel && targetLevel.elevationZ !== 0) object.elevationZ = levelElevationMeters(targetLevel);
    if (object && commit({ kind: "exterior-add", object })) setSelection({ entityId: object.entityId, entityType: "exterior" });
  }, [levelWalls, commit, targetLevel, levelElevationMeters]);
  // --- Niveaux (objectif 1) ---------------------------------------------------------------------
  const addLevel = useCallback((kind: "floor" | "roof-terrace") => {
    const level = nextLevelTemplate(levels, kind, `level-${crypto.randomUUID()}`);
    if (commit({ kind: "level-add", level })) changeLevel(level.id);
  }, [levels, commit, changeLevel]);
  const updateLevel = useCallback((levelId: string, patch: LevelOverride) => { commit({ kind: "level-update", levelId, patch }); }, [commit]);
  // Dupliquer RECOPIE les murs et les ouvertures du niveau, pas seulement sa ligne dans la liste :
  // sans cela, « dupliquer un étage » obligerait à tout redessiner, ce qu'il doit justement éviter.
  const duplicateLevel = useCallback((levelId: string) => {
    const source = levels.find((level) => level.id === levelId);
    if (!source) return;
    const payload = duplicateLevelPayload(source, levels, committedWalls, committedOpenings, (prefix) => `${prefix}-${crypto.randomUUID()}`);
    if (commit({ kind: "level-duplicate", sourceLevelId: levelId, level: payload.level, walls: payload.walls, openings: payload.openings })) changeLevel(payload.level.id);
  }, [levels, committedWalls, committedOpenings, commit, changeLevel]);
  const deleteLevel = useCallback((levelId: string) => { if (commit({ kind: "level-delete", levelId })) changeLevel(ALL_LEVELS); }, [commit, changeLevel]);

  // --- Terrasse sur toit (objectif 3) ------------------------------------------------------------
  // Un seul commit pose la toiture plate ET le niveau qui repose dessus (voir "roof-terrace-create",
  // scene-edits.ts). Le niveau créé n'est pas un système parallèle : c'est un niveau ordinaire, sur
  // lequel les objets du panneau Extérieur (revêtement, garde-corps, pergola, mobilier, plantes,
  // piscine) se posent à la bonne hauteur.
  const roofTerraceBase = useMemo(() => {
    const floors = levels.filter((level) => level.kind === "floor");
    const candidate = floors.length > 0 ? floors[floors.length - 1] : null;
    if (!candidate) return null;
    const walls = committedWalls.filter((wall) => !wall.levelId || wall.levelId === candidate.id);
    return walls.length > 0 ? { level: candidate, walls } : null;
  }, [levels, committedWalls]);
  const createRoofTerrace = useCallback(() => {
    if (!roofTerraceBase || !plan) return;
    const template = defaultRoofForLevel(roofTerraceBase.walls, roofTerraceBase.level.id, "flat", levelElevationMeters(roofTerraceBase.level));
    if (!template) return;
    const current = displayEdits.roof;
    const roof: RoofDefinition = current
      ? { ...current, kind: "flat", ridgeHeight: 0, levelId: roofTerraceBase.level.id, footprint: template.footprint, baseElevationZ: template.baseElevationZ }
      : template;
    // Élévation du niveau terrasse : le dessus de la dalle de toiture. `baseElevationZ`/`thickness`
    // sont en mètres, `Level.elevationZ` dans l'unité du plan — la conversion est explicite.
    const topMeters = roof.baseElevationZ + roof.thickness;
    const level = { ...nextLevelTemplate(levels, "roof-terrace", `level-${crypto.randomUUID()}`), elevationZ: convertUnit(topMeters, "m", plan.unit), index: roofTerraceBase.level.index + 1 };
    if (commit({ kind: "roof-terrace-create", level, roof })) changeLevel(level.id);
  }, [roofTerraceBase, plan, levels, displayEdits.roof, commit, changeLevel, levelElevationMeters]);

  /** Pose un asset RÉEL de la bibliothèque comme objet d'extérieur (ticket « ASSETS IMPORTÉS →
   *  STUDIO ») : même opération, même validation et même persistance qu'un objet procédural — seul
   *  `assetId` change, et c'est lui qui fait rendre le modèle 3D importé plutôt que la primitive
   *  (voir ExteriorMesh). Les dimensions par défaut de la nature servent d'emprise : l'utilisateur
   *  les ajuste ensuite dans l'inspecteur, comme pour tout autre objet.
   *  Le niveau actif surélève l'objet exactement comme un ajout ordinaire (terrasse de toit). */
  const addExteriorAsset = useCallback((assetId: string, kind: ExteriorKind, name: string) => {
    const bounds = levelWalls.length > 0 ? {
      centerX: (Math.min(...levelWalls.flatMap((w) => [w.start.x, w.end.x])) + Math.max(...levelWalls.flatMap((w) => [w.start.x, w.end.x]))) / 2,
      maxY: Math.max(...levelWalls.flatMap((w) => [w.start.y, w.end.y])),
    } : { centerX: 0, maxY: 0 };
    const position = { x: bounds.centerX + exteriorOffset.current, y: bounds.maxY + 4 };
    exteriorOffset.current += 3;
    const object = createExteriorObject(kind, `exterior-${crypto.randomUUID()}`, position);
    if (!object) return;
    object.assetId = assetId;
    object.name = name;
    if (targetLevel && targetLevel.elevationZ !== 0) object.elevationZ = levelElevationMeters(targetLevel);
    if (commit({ kind: "exterior-add", object })) setSelection({ entityId: object.entityId, entityType: "exterior" });
  }, [levelWalls, commit, targetLevel, levelElevationMeters]);
  const deleteExterior = useCallback((entityId: string) => { if (commit({ kind: "exterior-delete", entityId })) clear(); }, [commit, clear]);

  const exteriorEditing: ExteriorEditingApi | undefined = selection?.entityType === "exterior" ? {
    ...historyControls,
    onTransform: (patch: ExteriorTransformOverride) => commit({ kind: "exterior-transform", entityId: selection.entityId, patch }),
    onDelete: () => deleteExterior(selection.entityId),
  } : undefined;

  // Clôture : seule la hauteur manquante et la visibilité sont modifiables. Le tracé et les
  // ouvertures viennent du plan de masse et n'ont pas d'éditeur — ce sont des mesures.
  const boundaryEditing: BoundaryEditingApi | undefined = selection?.entityType === "boundary" && plan?.site?.boundary ? {
    ...historyControls,
    hidden: displayEdits.boundary?.hidden === true,
    onChange: (patch) => commit({ kind: "boundary-set", patch }),
  } : undefined;
  const roofEditing: RoofEditingApi | undefined = selection?.entityType === "roof" && displayEdits.roof ? {
    ...historyControls,
    onChange: (patch: Partial<RoofDefinition>) => commit({ kind: "roof-set", roof: { ...displayEdits.roof, ...patch } as RoofDefinition }),
    onDelete: () => { if (commit({ kind: "roof-set", roof: null })) clear(); },
  } : undefined;

  const pickAmbiance = useCallback((choice: AmbianceChoice) => {
    commit({ kind: "ambiance-set", environmentId: choice.environmentId, lightingId: choice.lightingId });
  }, [commit]);

  // Saison (étape "PASSE CIBLÉE STUDIO 3D", point 3) : UNE SEULE opération, qui applique à la fois
  // la saison et l'ambiance lumineuse qu'elle propose (voir scene-edits.ts, "season-set"). Deux
  // `commit` enchaînés ici partiraient tous deux du même `history` capturé par la closure : le
  // second écraserait le premier et la saison serait perdue — c'est exactement le bug observé en
  // navigateur lors de la vérification de cette étape.
  const pickSeason = useCallback((seasonId: string | null) => { commit({ kind: "season-set", seasonId }); }, [commit]);

  const [recenterToken, setRecenterToken] = useState(0);
  const selectCamera = useCallback((presetId: string | null) => {
    setWorkshopCamera(null);
    setTourPreview(null);
    commit({ kind: "camera-select", presetId });
    if (presetId === null) setRecenterToken(token => token + 1);
  }, [commit]);

  // Recentrage (ViewControls) : incrémenté à chaque clic, jamais réutilisé comme un simple booléen
  // — voir SceneControls.tsx, qui a besoin d'un jeton changeant à CHAQUE clic (même quand la vue
  // active est déjà `null`) pour re-déclencher une animation de retour au cadrage par défaut.
  const recenterCamera = useCallback(() => { setTourPreview(null); setRecenterToken((token) => token + 1); }, []);

  // "Afficher les cotes" (ViewControls) : désactivé par défaut — un calque d'affichage pur, jamais
  // une valeur persistée dans SceneEdits (ce n'est pas une modification du projet).
  const [dimensionsVisible, setDimensionsVisible] = useState(false);

  // Bandeau de workflow (étape "AUTHORING 3D", point 7) : chaque étape ouvre simplement l'outil
  // correspondant — la même action que la barre latérale, jamais un second chemin d'édition.
  // "Mesures" est le seul cas particulier : il n'a pas de panneau, il bascule l'affichage des cotes.
  const WORKFLOW_ACTION: Record<Exclude<WorkflowStepId, "mesures" | "video" | "importer">, SceneActionId> = useMemo(() => ({ structure: "structure", decorer: "decor", rendu: "render", visite: "tour" }), []);
  const onWorkflowStep = useCallback((step: WorkflowStepId) => {
    if (step === "importer") { router.push("/projets/nouveau"); return; }
    if (step === "mesures") { setActiveAction(null); setReviewOpen(true); setDimensionsVisible(true); return; }
    setReviewOpen(false);
    if (step === "video") { if (projectId && renderId) setVideoSourceRenderId(renderId); return; }
    // « AMÉNAGER » OUVRE L'ATELIER. Il ouvrait jusqu'ici DÉCORER sur le bâtiment entier : sur un
    // projet importé, l'utilisateur obtenait un champ de génération IA et une maison vue de
    // l'extérieur, jamais la pièce qu'il voulait meubler. Avec une pièce ouverte, on y retourne ;
    // sans pièce ouverte, on demande laquelle — jamais un panneau qui suppose une pièce absente.
    if (step === "decorer") {
      setRoomChooserOpen(false);
      if (workshopRoomId) { setActiveAction(null); setInspectorOpen(true); }
      else openRoomChooser();
      return;
    }
    onSceneAction(WORKFLOW_ACTION[step]);
  }, [onSceneAction, WORKFLOW_ACTION, projectId, renderId, router, workshopRoomId, openRoomChooser, setInspectorOpen]);

  const saveCurrentView = useCallback(() => {
    const captured = controlsRef.current?.captureView();
    if (!captured) return;
    const preset: CameraPreset = { id: `camera-view-${crypto.randomUUID()}`, name: `Vue personnalisée ${history.present.cameraViews.length + 1}`, ...captured };
    commit({ kind: "camera-save", preset });
  }, [commit, history.present.cameraViews.length]);

  // MISE EN SITUATION choisie pour le prochain rendu. Elle vit ici, à côté de la qualité et de la
  // source, parce qu'elle doit accompagner À LA FOIS le prompt affiché (basePrompt) et l'appel
  // réel : les deux se calculent depuis ce même état, ils ne peuvent donc pas diverger.
  const [stagingId, setStagingId] = useState<string | null>(null);

  const renderDisabledReason = !plan ? "Aucune scène 3D à rendre pour le moment." : !projectId ? "Le rendu réaliste nécessite un projet enregistré." : null;

  // Une reprise conserve son lignage, mais repart toujours de la caméra et du RGB Studio.
  const generateRender = useCallback(async (baseRenderId?: string, instruction?: string, finalPrompt?: string, requestedStagingId?: string) => {
    const effectiveStagingId = requestedStagingId ?? stagingId;
    const renderStartedAt = Date.now();
    if (renderInFlight.current || renderDisabledReason || !plan || !projectId) return;
    const namedGuides: Record<string, keyof typeof import("@/lib/render/geometry-lock").GUIDE_CLASSES> = Object.fromEntries((plan.site?.surfaces ?? []).map(surface => [surface.id, "terrace"]));
    for (const object of history.present.exterior) {
      if (object.kind === "pool") namedGuides[object.entityId] = "pool";
      else if (object.kind === "railing") namedGuides[object.entityId] = "fence";
      else if (object.kind === "terrace" || object.kind === "path") namedGuides[object.entityId] = "terrace";
      else if (["tree", "palm", "shrub", "hedge", "plant"].includes(object.kind)) namedGuides[object.entityId] = "vegetation";
    }
    let frame;
    try {
      setPresentation(true);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      frame = await captureRef.current?.captureFrame(namedGuides, mobileQuality ? 1600 : 2048);
    }
    catch { setRenderStatus("failed"); setRenderError("Impossible de capturer les guides géométriques de cette vue."); return; }
    if (currentEditsRef.current !== history.present) { setRenderStatus("failed"); setRenderError("Le projet a changé pendant la préparation : recapturez la vue actuelle. Aucun appel lancé."); return; }
    if (!frame) { setRenderStatus("failed"); setRenderError("Impossible de capturer la vue actuelle. Réessayez."); return; }
    const snapshot = buildRenderSnapshot({ projectId, plan, edits: history.present, furniture, framing, activeLevelId, defaultFov: FIELD_OF_VIEW });
    const actualCamera = controlsRef.current?.captureView();
    if (!actualCamera) { setRenderStatus("failed"); setRenderError("La caméra actuelle ne peut pas être capturée."); return; }
    snapshot.camera = { ...snapshot.camera, ...actualCamera, name: "Vue actuelle du Studio" };
    const input = buildImageRenderInput({ finalPrompt, geometryGuides: frame.geometryGuides, referenceImage: frame.dataUrl, captureWidth: frame.width, captureHeight: frame.height, snapshot, quality: renderQuality, ...(effectiveStagingId ? { stagingId: effectiveStagingId } : {}), ...(instruction && instruction.trim().length > 0 ? { instruction: instruction.trim() } : {}) });
    const preparationMs = Date.now() - renderStartedAt;
    if (preparationMs >= 120_000) { setRenderStatus("failed"); setRenderError("La préparation a dépassé 120 secondes. Aucun appel IA lancé."); return; }
    renderInFlight.current = true;
    setRenderStatus("loading");
    setRenderError(null);
    setRenderComparison(null);
    setRenderEvidenceJobId(null);
    setRenderArchitectureValidation(null);
    setRenderImage(null);
    setRenderId(null);
    setRenderResultSource(null);
    const controller = new AbortController(); renderController.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120_000 - preparationMs)]);
    try {
      // `source`/`provider`/`model` accompagnent l'entrée de rendu : c'est le serveur qui résout la
      // clé correspondante (voir resolveImageRenderCredentials) — le navigateur ne voit jamais
      // aucune clé API, ni celle de l'utilisateur ni celle de la plateforme.
      const response = await fetch(`/api/projects/${projectId}/renders`, { signal, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, timeoutMs: Math.max(1, 110_000 - preparationMs), requestId: newRequestId(), source: renderAi.source, provider: renderAi.provider, ...(renderAi.model ? { model: renderAi.model } : {}), taskType: effectiveStagingId ? "render-staging" : "render-architecture", ...(baseRenderId ? { baseRenderId } : {}) }) });
      const payload = await response.json().catch(() => ({})) as { timings?: Record<string, number>; costUsd?: number; render?: { model?: string; providerName?: string; id?: string | null; image?: string; source?: "personal" | "platform"; basedOn?: string | null; renderJobId?: string; architectureValidation?: import("@/lib/render/shadow-validation").ArchitectureValidation }; code?: string; renderJobId?: string; comparison?: import("@/lib/render/geometry-validation").GeometryComparison };
      if (!response.ok || !payload.render?.image) { setRenderStatus("failed"); setRenderError(messageForRenderResponse(response.status, payload.code)); setRenderComparison(payload.comparison ?? null); setRenderEvidenceJobId(payload.renderJobId ?? null); return; }
      const displayAt = Date.now();
      const decoded = new Image(); decoded.src = payload.render.image; await decoded.decode();
      console.info(JSON.stringify({ type: "generation_display", capability: "image-render", provider: payload.render.providerName, model: payload.render.model, costUsd: payload.costUsd, timings: { ...payload.timings, capture: preparationMs, display: Date.now() - displayAt, total: Date.now() - renderStartedAt } }));
      setRenderImage(payload.render.image);
      setRenderArchitectureValidation(payload.render.architectureValidation ?? null);
      setRenderEvidenceJobId(payload.render.renderJobId ?? null);
      setRenderComparison(payload.render.architectureValidation?.comparison ?? null);
      // Video Studio (étape "VIDEO STUDIO V1") : un rendu réussi mais dont la PERSISTANCE a
      // échoué (voir render-handler.ts, saved=false) n'a pas d'id réel — la source "Rendu" reste
      // alors indisponible pour Video Studio (jamais un id inventé), même si l'image s'affiche ici.
      setRenderId(payload.render.id ?? null);
      // Historique de versions (point 19) : chaque génération s'ajoute, aucune ne remplace la
      // précédente. L'utilisateur peut donc comparer, rouvrir et repartir de n'importe laquelle.
      if (payload.render.id) {
        setRenderVersions((current) => [...current, { id: payload.render!.id as string, image: payload.render!.image as string, basedOn: payload.render!.basedOn ?? null, instruction: instruction?.trim() || null, createdAt: new Date().toISOString() }]);
      }
      setRenderResultSource(payload.render.source ?? null);
      setRenderStatus("done");
    } catch (error) {
      setRenderStatus("failed");
      setRenderError(
        controller.signal.aborted
          ? "Rendu annulé. Si le fournisseur avait déjà terminé, la version peut apparaître dans l'historique : vérifiez-le avant de relancer."
          : error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
            ? "Délai de 120 secondes dépassé. Cette IA n'a pas répondu. Aucun autre modèle n'a été essayé — relancez explicitement si vous le souhaitez."
            : messageForRenderResponse(0, undefined),
      );
    } finally {
      renderController.current = null;
      renderInFlight.current = false;
    }
  }, [renderDisabledReason, plan, projectId, history.present, furniture, framing, activeLevelId, renderQuality, renderAi, stagingId, mobileQuality]);

  /** Exécute une intention lue dans le champ « Demande » de DÉCORER (decor-intent.ts). Une intention
   *  de SCÈNE conserve la recherche et l'opération demandée. Une ambiance reconnue, annoncée
   *  avant le clic, s'applique immédiatement ; les objets et surfaces restent à sélectionner. Une intention de DÉCOR ou de RENDU
   *  sélectionne la mise en situation reconnue, puis lance la génération : c'est le SEUL cas qui
   *  déclenche un appel payant, et il part de la phrase que l'utilisateur vient d'écrire. */
  const runDecorIntent = useCallback((intent: DecorIntent) => {
    setDecorIntent(intent);
    if (intent.kind === "style") setImaginePrompt(decorRequest);
    if (intent.ambianceId) {
      const choice = findAmbianceChoice(intent.ambianceId);
      if (choice) pickAmbiance(choice);
    }
    if (intent.stagingId) setStagingId(intent.stagingId);
    if (intent.kind !== "staging" && intent.kind !== "render") { setDecorSection(intent.section); return; }
    void generateRender(undefined, decorRequest.trim().length > 0 ? decorRequest.trim() : undefined, undefined, intent.stagingId);
  }, [generateRender, decorRequest, pickAmbiance]);

  // Imagine (V1) : pièce ciblée par défaut = la pièce déjà sélectionnée dans la scène (voir
  // l'étape : "Sélectionner une pièce -> décrire une ambiance"), sinon la première pièce du plan —
  // jamais imposée sans qu'aucune ne soit choisissable.
  const imagineRooms = useMemo(() => plan?.rooms.map((room) => ({ id: room.id, name: room.name })) ?? [], [plan]);
  const effectiveImagineRoomId = imagineRoomId ?? (selection?.entityType === "room" ? selection.entityId : imagineRooms[0]?.id) ?? null;
  const imagineDisabledReason = !plan ? "Aucun plan analysé : Imagine a besoin d'au moins une pièce." : imagineRooms.length === 0 ? "Ce plan ne contient encore aucune pièce détectée." : !projectId ? "Imagine nécessite un projet enregistré." : null;

  // Construit l'entrée transmise au fournisseur Imagine (voir design-suggestion-service.ts) : QUE
  // des identifiants réellement disponibles (materialCatalog/catalog/lighting-catalog/
  // environment-catalog, jamais le ProjectPlan complet, jamais murs/portes/fenêtres/dimensions/
  // caméra — Imagine ne propose jamais l'architecture). `existingFurniture` reste approximatif :
  // FurniturePlacement n'a pas de roomId (aucune association mur/meuble -> pièce n'existe dans le
  // modèle de données actuel, voir le rapport d'étape), on retient donc le mobilier du MÊME NIVEAU
  // que la pièce ciblée, même principe que furnitureForLevel (furniture.ts) — jamais une précision
  // inventée que le modèle ne peut pas garantir.
  const generateDesignVariants = useCallback(async () => {
    if (imagineDisabledReason || !plan || !effectiveImagineRoomId || !projectId) return;
    const room = plan.rooms.find((candidate) => candidate.id === effectiveImagineRoomId);
    const trimmedPrompt = imaginePrompt.trim();
    if (!room || trimmedPrompt.length === 0) return;
    const wallIds = committedWalls.filter((wall) => !wall.levelId || wall.levelId === room.levelId).map((wall) => wall.id);
    const existingFurniture = editedFurniture.filter((item) => !item.levelId || item.levelId === room.levelId).map((item) => {
      const asset = resolveFurnitureAsset(catalog, item).asset;
      return { entityId: item.entityId, assetId: item.assetId, variants: asset?.variants?.map((variant) => ({ id: variant.id, name: variant.name })) ?? [] };
    });
    const catalogInput: DesignSuggestionCatalog = {
      wallMaterials: materialCatalog.map((material) => ({ id: material.id, name: material.name, category: material.category })),
      roomMaterials: materialCatalog.map((material) => ({ id: material.id, name: material.name, category: material.category })),
      furnitureAssets: catalog.map((asset) => ({ id: asset.id, name: asset.name, category: asset.category ?? "", variants: asset.variants?.map((variant) => ({ id: variant.id, name: variant.name })) ?? [] })),
      lightingPresets: lightingCatalog.map((preset) => ({ id: preset.id, name: preset.name })),
      environmentPresets: environmentCatalog.map((preset) => ({ id: preset.id, name: preset.name })),
      existingFurniture,
      wallIds,
    };
    setDesignStatus("loading");
    setDesignError(null);
    setPreviewVariantId(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/design-variants`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ room: { roomId: room.id, roomName: room.name, roomType: room.type, estimatedArea: room.estimatedArea }, catalog: catalogInput, prompt: trimmedPrompt, count: 3 }) });
      const payload = await response.json().catch(() => ({})) as { variants?: DesignVariant[]; code?: string };
      if (!response.ok || !payload.variants) { setDesignStatus("failed"); setDesignError(messageForDesignResponse(response.status, payload.code)); return; }
      setDesignVariants(payload.variants);
      setDesignStatus("done");
    } catch {
      setDesignStatus("failed");
      setDesignError(messageForDesignResponse(0, undefined));
    }
  }, [imagineDisabledReason, plan, effectiveImagineRoomId, projectId, imaginePrompt, committedWalls, editedFurniture, catalog]);

  const previewDesignVariant = useCallback((variantId: string) => setPreviewVariantId(variantId), []);
  const cancelPreviewVariant = useCallback(() => setPreviewVariantId(null), []);
  // Appliquer = UN commit propre (voir commit() plus haut, la même fonction que toute autre
  // édition) vers l'état réel : undoable/redoable/autosauvé exactement comme n'importe quelle autre
  // opération, jamais une seconde persistance de scène.
  const applyDesignVariant = useCallback(() => {
    if (!previewVariant) return;
    if (commit({ kind: "design-variant-apply", variant: previewVariant })) { setPreviewVariantId(null); setDesignVariants([]); setDesignStatus("idle"); setActiveAction(null); }
  }, [commit, previewVariant]);
  const closeImagine = useCallback(() => { setActiveAction(null); setPreviewVariantId(null); setDesignVariants([]); setDesignStatus("idle"); setDesignError(null); }, []);

  const interiorRoom = activeRoom ?? undefined;
  // LES PLANS DE COUPE DE LA VUE DE TRAVAIL SONT UNE VALEUR, PAS UN OBJET NEUF À CHAQUE RENDU.
  // Recréé en ligne dans le JSX, cet objet changeait d'identité à chaque rendu du Studio : l'effet
  // de SceneRendererConfig se rejouait, et quatre Plane THREE étaient alloués et réinstallés sur le
  // renderer — pour des bornes rigoureusement identiques.
  const roomBounds = useMemo(() => {
    // En vue INTÉRIEURE, rien n'est découpé : on voit par les portes ce qui entoure la pièce, et
    // le plafond la ferme. Les plans de découpe restent aux vues Dessus et Coupe.
    if (presentation || roomView === "interior" || !interiorRoom?.polygon?.length) return undefined;
    const xs = interiorRoom.polygon.map(p => toMeters(p.x, planUnit)), zs = interiorRoom.polygon.map(p => toMeters(p.y, planUnit));
    return { minX: Math.min(...xs) - .22, maxX: Math.max(...xs) + .22, minZ: Math.min(...zs) - .22, maxZ: Math.max(...zs) + .22 };
  }, [presentation, roomView, interiorRoom, planUnit]);
  const interiorLevel = levels.find(l=>l.id===interiorRoom?.levelId);
  // La lumière intérieure suit la VUE intérieure, pas seulement la présentation : on travaille aussi
  // dans la pièce, et une pièce de travail plongée dans le noir n'est pas utilisable.
  const interiorAnchor = interiorRoom ? roomAnchor(interiorRoom) : null;
  const interiorLight = interiorRoom && interiorAnchor && (presentation || roomView === "interior") ? {x:toMeters(interiorAnchor.x,planUnit),z:toMeters(interiorAnchor.y,planUnit),y:(interiorLevel?toMeters(interiorLevel.elevationZ,interiorLevel.unit):0)+Math.max(1.8,(interiorRoom.ceilingHeight!==undefined?toMeters(interiorRoom.ceilingHeight,planUnit):interiorLevel?toMeters(interiorLevel.height,interiorLevel.unit):2.7)-.25)} : null;
  const exportLocal = async () => {
    if(exportLock.current) return;
    exportLock.current=true;
    const sourceEdits=currentEditsRef.current;
    setExportBusy(true);setExportError(null);
    setPresentation(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 650));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const frame=await captureRef.current?.captureFrame(undefined,mobileQuality?1200:1600,exportQuality,false);
      if(currentEditsRef.current!==sourceEdits) throw new Error("La scène a changé pendant l’export");
      if(!frame) throw new Error("Capture indisponible");
      setLocalExport(frame);setExportResultOpen(true);
    } catch {setExportError("Export impossible : vérifiez le chargement des matériaux puis réessayez.");}
    finally {setExportBusy(false);exportLock.current=false;}
  };

  const startPath=async(canvas:HTMLCanvasElement,settings:PathSettings,signal:AbortSignal,progress:(p:PathProgress)=>void):Promise<PathResult>=>{
    if(saveStatus === "saving" || saveStatus === "failed")throw new Error("Attendez l’enregistrement du projet ou réessayez sa sauvegarde avant le calcul.");
    if(previewVariant || reviewPreview)throw new Error("Appliquez ou annulez la proposition en cours avant de calculer l’aménagement sauvegardé.");
    if(exportLock.current)throw new Error("Un export est déjà en cours.");
    exportLock.current=true;
    const edits=currentEditsRef.current,wasPresentation=presentation;
    setExportBusy(true);setPresentation(true);setFullExport(true);
    try {
      await abortable(new Promise(resolve=>setTimeout(resolve,650)),signal);
      await abortable(new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))),signal);
      if(signal.aborted)throw new DOMException('Annulé','AbortError');
      const frame=await captureRef.current!.capturePath(canvas,settings,signal,progress,{color:backgroundColor,intensity:ambientIntensity});
      if(currentEditsRef.current!==edits)throw new Error("L’aménagement a changé. Relancez l’export.");
      const hash=async(value:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(v=>v.toString(16).padStart(2,'0')).join('');
      return {...frame,projectId,editHash:await hash(edits),planHash:await hash(plan)};
    } finally {setFullExport(false);setPresentation(wasPresentation);setExportBusy(false);exportLock.current=false;}
  };

  return <div className={`studio${workshopRoomId ? " studio-workshop-active" : ""}`}>
    {pathOpen&&<PathTracingPanel projectId={projectId} onStart={startPath} onInspect={async signal=>{
      if(exportLock.current)throw new Error('Un export est déjà en cours.');
      exportLock.current=true;const before=presentation;setPresentation(true);setFullExport(true);setExportBusy(true);
      try{await abortable(new Promise(resolve=>setTimeout(resolve,650)),signal);if(signal.aborted)throw new DOMException('Annulé','AbortError');return await captureRef.current!.inspectPath(signal);}
      finally{setPresentation(before);setFullExport(false);setExportBusy(false);exportLock.current=false;}
    }} onClose={()=>setPathOpen(false)} onFallback={()=>void exportLocal()}/>}
    {localExport&&<PresentationResult image={localExport} open={exportResultOpen} onClose={()=>{setExportResultOpen(false);setPresentation(false);}}/>}
    <header className="studio-topbar">
      <div className="studio-topbar-left">
        <Link href="/" className="studio-brand" aria-label="Real3DRender"><BrandTile size={34} /></Link>
        {backHref && <Link href={backHref} className="studio-back" aria-label="Retour aux projets">←</Link>}
        {projectName && <span className="studio-project-name">{projectName}</span>}
        {saveStatus && saveStatus !== "idle" && <span className={`studio-save-status status-${saveStatus}`}>{SAVE_STATUS_LABEL[saveStatus]}{saveStatus === "failed" && onRetrySave && <button type="button" onClick={onRetrySave}>Réessayer</button>}</span>}
      </div>
      <div className="studio-topbar-right">
        <div className="studio-history" role="group" aria-label="Historique">
          <button type="button" className="studio-icon-button" onClick={historyControls.onUndo} disabled={!historyControls.canUndo} aria-label="Annuler"><Icon name="undo" size={16} /> Annuler</button>
          <button type="button" className="studio-icon-button" onClick={historyControls.onRedo} disabled={!historyControls.canRedo} aria-label="Refaire"><Icon name="redo" size={16} /> Refaire</button>
        </div>
        <SceneModeToggle mode={mode} onChange={setMode} />
        <button type="button" className="button button-primary studio-render-cta" onClick={() => setActiveAction("render")}><Icon name="render" size={16} /> <span className="studio-render-cta-label">Rendu réaliste</span></button>
      </div>
    </header>
    <div className="studio-body">
      <SceneActionBar activeAction={activeAction} onAction={onSceneAction} mode={studioMode} onModeChange={changeStudioMode} />
      <div className="studio-stage">
        <div className="studio-presentation-actions" role="group" aria-label="Présentation et export local">
          <button className="studio-settings-toggle" aria-expanded={inspectorOpen} onClick={()=>setInspectorOpen(v=>!v)}>{inspectorOpen ? "Masquer les réglages" : "Afficher les réglages"}</button>
          {!inspectorOpen && selection && <button className="studio-done" onClick={clear}>Terminé</button>}
          {workshopRoomId && <button aria-pressed={roomView === "top"} onClick={()=>frameRoom(workshopRoomId,false,true)}>Dessus</button>}
          <button aria-pressed={!!workshopRoomId && roomView === "cut"} onClick={()=>focusSelectedRoom(false)}>Coupe</button>
          <button aria-pressed={!!workshopRoomId && roomView === "interior"} onClick={()=>focusSelectedRoom(true)}>Intérieur</button>
          <button className="studio-dimensions-toggle" aria-pressed={dimensionsVisible} onClick={()=>setDimensionsVisible(v=>!v)}>Cotes</button>
          <button className="studio-add" onClick={openCatalog}>Ajouter</button>
          {/* L'EXPORT EST UN SEUL MENU. Quatre commandes d'export posées en file dans la barre (qualité,
              exporter, image haute qualité, revoir l'image) en faisaient la moitié — et, au téléphone,
              quatre rangées de boutons au-dessus de la scène. */}
          <details className="studio-export-menu">
            <summary>{exportBusy ? "Calcul de l’image…" : "Exporter"}</summary>
            <div className="studio-export-menu-body">
              <label>Qualité <select aria-label="Qualité de l’export" value={exportQuality} disabled={exportBusy} onChange={e=>setExportQuality(e.target.value as "studio"|"presentation")}><option value="studio">Studio</option><option value="presentation">Présentation</option></select></label>
              <button disabled={exportBusy||!plan} onClick={()=>void exportLocal()}>{exportBusy?'Calcul de l’image…':`Exporter la 3D (${mobileQuality?1200:1600} px)`}</button>
              {process.env.NEXT_PUBLIC_PATH_TRACING_PREVIEW === "1" && <button disabled={exportBusy||!plan||!projectId} onClick={()=>setPathOpen(true)}>Calculer l’image haute qualité</button>}
              <button disabled={!localExport} onClick={()=>setExportResultOpen(true)}>Voir l’image exportée</button>
            </div>
          </details>
          {exportError&&<span role="alert">{exportError}</span>}
        </div>
        <div className="studio-room-navigation">
        {/* ATELIER : ce bandeau était un `<details>` replié, coincé entre l'export et les niveaux.
            Sur un projet importé, personne ne l'ouvrait — et sans pièce active, « Intérieur » et
            « Aménager » n'avaient aucune pièce où entrer. Il montre maintenant la pièce en cours,
            ou propose de la choisir. */}
        {activeRoom
          ? <WorkshopBar projectName={projectName} level={levels.find(l => l.id === activeRoom.levelId)} room={activeRoom} saveLabel={saveStatus && saveStatus !== "idle" ? SAVE_STATUS_LABEL[saveStatus] : null} onChangeRoom={openRoomChooser} onWhole={wholeHouse} />
          : reviewedPlan && <button type="button" className="workshop-open" onClick={openRoomChooser}>Choisir la pièce à aménager{chooserRooms.length ? ` (${chooserRooms.length})` : ""}</button>}
        {plan && <LevelSwitcher levels={levels} active={activeLevelId} onChange={changeLevel} />}
        </div>
        <div ref={viewportRef} className="real3d-scene" aria-label="Scène 3D interactive du plan" onDragOver={handleDragOverScene} onDrop={handleAssetDrop}>
          {/* PENDANT QU'ON MANIPULE, ON REND MOINS — et on retrouve la pleine définition dès que le
             geste s'arrête. `performance` fait entrer R3F en régression le temps d'un mouvement de
             caméra ou de gizmo ; AdaptiveDpr baisse alors la définition de rendu (le coût d'une
             image est proportionnel au CARRÉ de ce facteur, c'est ce qui tient une vue intérieure
             fluide sur un GPU intégré), AdaptiveEvents suspend le lancer de rayons de survol qui
             n'a aucun sens au milieu d'un glisser. Aucune donnée, aucun matériau, aucun export
             n'est dégradé : seule la définition de l'image à l'écran, et seulement pendant le
             geste. L'export et le mode Présentation gardent la qualité pleine (`fullExport` rend à
             la demande, hors de ce mécanisme). */}
          <Canvas frameloop={fullExport ? "demand" : "always"} shadows={presentation} dpr={[1, mobileQuality ? 1.25 : 1.5]} performance={fullExport ? undefined : { min: .4, max: 1, debounce: 180 }} onPointerMissed={clear} gl={{ preserveDrawingBuffer: true }}>
            {!fullExport && <><AdaptiveDpr /><AdaptiveEvents /></>}
            <color attach="background" args={[backgroundColor]} />
            <SceneCamera position={framing?.position} fieldOfView={FIELD_OF_VIEW} />
            <ambientLight intensity={ambientIntensity * (interiorLight ? 1.6 : .4)} />

            {/* Lumière du ciel (correction, étape "FINAL PRODUCT PASS") : une lumière ambiante pure
               éclaire toutes les faces de façon identique, ce qui laissait les grandes surfaces
               HORIZONTALES — pelouse, terrasse, dallage — nettement plus sombres que les volumes
               verticaux, alors qu'en extérieur ce sont justement elles qui reçoivent le plus de ciel.
               Une hémisphérique apporte cette lumière descendante : la couleur du ciel vient du fond
               d'ambiance RÉELLEMENT choisi (golden hour, nuit douce…), la couleur du sol reste une
               terre neutre. Une partie de l'ambiante lui est transférée plutôt qu'ajoutée, pour ne
               pas surexposer les scènes intérieures existantes. */}
            <hemisphereLight args={[backgroundColor, "#8d8577", ambientIntensity * (interiorLight ? 1.1 : 2.6)]} />
            <directionalLight userData={{chosenIntensity:sunIntensity}} castShadow={presentation} shadow-mapSize={[mobileQuality ? 1024 : 2048, mobileQuality ? 1024 : 2048]} shadow-camera-left={-40} shadow-camera-right={40} shadow-camera-top={40} shadow-camera-bottom={-40} shadow-camera-near={.5} shadow-camera-far={150} shadow-normalBias={.025} position={[30, 45, 25]} intensity={sunIntensity * (interiorLight ? .65 : 1.6)} color={sunColor} />
            <SceneRendererConfig exposure={exposure} roomBounds={roomBounds} />
            {STUDIO_PROBE && <StudioProbe panel={diagnosticPanel} />}
            <SceneCapture ref={captureRef} />
            <SceneDropTarget ref={dropTargetRef} unit={plan?.unit ?? "m"} />
            {/* La grille est un sol de RÉFÉRENCE pour les plans sans terrain. Dès que le dossier dessine un
                site (piscine, jardins, terrasses), le vrai sol existe : la grille, posée à z = 0, se
                dessinait par-dessus l'eau de la piscine (plus basse) et la quadrillait vue de dessus. */}
            {!presentation && !workshopRoomId && !(plan?.site && (plan.site.pools.length > 0 || plan.site.surfaces.length > 0)) && <SceneGrid />}
            {plan && <ProjectPlanScene fullExport={fullExport} plan={plan} furniture={editedFurniture} catalog={catalog} selection={presentation ? null : selection} activeLevelId={activeLevelId} onSelect={select} edits={displayEdits} showOpeningMarkers={!presentation && !workshopRoomId && (dimensionsVisible || activeAction === "structure" || activeAction === "add")} siteDebug={!presentation && siteDebug} presentation={presentation} workCut={!!workshopRoomId && !presentation} workshopRoomId={workshopRoomId} roomView={roomView} />}
            {!presentation && plan && dimensionsVisible && <DimensionsOverlay plan={interiorRoom ? {...plan,rooms:[interiorRoom]} : plan} walls={editedWalls} openings={editedOpenings} mode={mode} selection={selection} activeLevelId={activeLevelId} />}
            {/* Gizmo/barre contextuelle masqués pendant une prévisualisation Imagine : un meuble
                SUGGÉRÉ (pas encore committé) resterait sinon sélectionnable/déplaçable alors qu'il
                n'existe pas encore réellement dans editContext.placements — tout commit dessus
                serait rejeté ("meuble inconnu"), une confusion évitée en amont plutôt que corrigée
                après coup. */}
            {!presentation && !previewVariant && gizmoSupported && selectedFurniturePlacement && <FurnitureGizmo onInteractionChange={dragging => { gizmoSelectionGuard.current = dragging ? Infinity : performance.now() + 150; }} placement={selectedFurniturePlacement} asset={findFurnitureAsset(catalog, displayEdits.furnitureAssets[selectedFurniturePlacement.entityId] ?? selectedFurniturePlacement.assetId)} openings={editedOpenings} levels={levels} room={activeRoom?.polygon ? { name: activeRoom.name, polygon: activeRoom.polygon } : null} mode={gizmoMode} unit={plan?.unit ?? "m"} walls={editedWalls} onCommit={(patch) => commit({ kind: "furniture-transform", entityId: selectedFurniturePlacement.entityId, patch })} />}
            {/* Même règle que pour le mobilier : aucun gizmo pendant une prévisualisation Imagine,
                et uniquement sur un pointeur fin (le gizmo 3D n'est pas utilisable au doigt). */}
            {!presentation && !previewVariant && gizmoSupported && selectedExteriorObject && <ExteriorGizmo object={selectedExteriorObject} mode={gizmoMode} unit={plan?.unit ?? "m"} onCommit={(patch) => commit({ kind: "exterior-transform", entityId: selectedExteriorObject.entityId, patch })} />}
            <SceneControls ref={controlsRef} framing={framing} interiorNavigation={!!workshopRoomId} activePreset={workshopCamera ?? tourPreview ?? activeCameraPreset} recenterToken={recenterToken} />
          </Canvas>
          {STUDIO_PROBE && <StudioDiagnosticPanel panel={diagnosticPanel} />}
          {plan && !workshopRoomId && <ViewControls activeId={history.present.activeCameraViewId} onPerspective={() => selectCamera(null)} onTop={() => selectCamera("top")} onAxonometric={() => selectCamera("axonometric")} onRecenter={recenterCamera} dimensionsVisible={dimensionsVisible} onToggleDimensions={() => setDimensionsVisible((value) => !value)} />}
        </div>
        {!inspectorOpen && <button type="button" className="inspector-peek" onClick={() => setInspectorOpen(true)}>{selection ? "Réglages" : "Détails"}</button>}
        {!previewVariant && selectedFurniturePlacement && furnitureEditing && <FurnitureContextToolbar mode={gizmoMode} onModeChange={setGizmoMode} gizmoSupported={gizmoSupported} onDuplicate={duplicateFurniture} onReplace={openReplace} onDelete={furnitureEditing.onDelete} />}
        {!previewVariant && selectedExteriorObject && <FurnitureContextToolbar label="Actions sur l'élément extérieur sélectionné" mode={gizmoMode} onModeChange={setGizmoMode} gizmoSupported={gizmoSupported} onDelete={() => deleteExterior(selectedExteriorObject.entityId)} />}
      </div>
      <div ref={inspectorRef} className="studio-inspector" hidden={!inspectorOpen}>
        <button className="inspector-retract" onClick={()=>setInspectorOpen(false)} aria-label="Replier le panneau">Replier</button>
        {/* RETOUR À LA PIÈCE ET AU CATALOGUE. Une fenêtre ou un meuble sélectionné remplaçait tout
            le panneau, sans aucune sortie : l'inspecteur restait « bloqué sur Fenêtre ». Ces deux
            boutons sont la sortie, et ils sont là tant qu'une pièce est ouverte. */}
        {activeRoom &&
          <nav className="workshop-return" aria-label="Revenir à la pièce">
            <button type="button" aria-pressed={!roomChooserOpen && activeAction === null && !reviewOpen && !selection} onClick={() => { setRoomChooserOpen(false); setActiveAction(null); setReviewOpen(false); setReplacingFurniture(false); setSelection(null); }}>← {activeRoom.name}</button>
            <button type="button" aria-pressed={activeAction === "decor" && decorSection === "furniture"} onClick={openCatalog}>Catalogue</button>
          </nav>}
        {roomChooserOpen ? <>
          <RoomChooser rooms={chooserRooms} levels={levels} activeLevelId={chooserLevelId} unit={planUnit} plan={reviewedPlan ?? undefined}
            hint={activeRoom ? undefined : "Chaque pièce s'ouvre dans l'atelier : vue intérieure, catalogue, cotes et enregistrement du projet."}
            onChooseLevel={(levelId) => changeLevel(levelId)} onEnter={(id) => frameRoom(id, true)} onWhole={workshopRoomId ? wholeHouse : undefined}
            onFixBoundary={() => { setRoomChooserOpen(false); selectCamera("top"); setActiveAction("structure"); }} />
          {reviewedPlan && <RoomWorkshopPanel onCommit={commit} plan={reviewedPlan} onZone={zone => commit({kind:"zone-set",entityId:zone.id,zone})} rooms={reviewedPlan.rooms} levels={levels} activeLevelId={activeLevelId} selectedId={selection?.entityType === "room" ? selection.entityId : workshopRoomId ?? undefined} activeId={workshopRoomId} unit={reviewedPlan.unit} onSelect={id => { const room = reviewedPlan.rooms.find(r => r.id === id); if (room) select({ entityId: id, entityType: "room", levelId: room.levelId }); }} onEnter={id => frameRoom(id, true)} onWhole={wholeHouse} />}
        </> : videoSourceRenderId && projectId ? (
          <VideoCreatePanel projectId={projectId} sources={[{ id: "render", label: "Rendu", source: { kind: "render", projectId, renderId: videoSourceRenderId }, mode: "produit", previewUrl: renderImage ?? undefined }]} viewName={activeViewName} onClose={() => setVideoSourceRenderId(null)} />
        ) : replacingFurniture && selectedFurniturePlacement ? <ReplaceFurniturePanel projectId={projectId} onImported={importAssetToScene} onImportedToLibrary={(asset, file) => void addImportToLibrary(asset, file)} libraryNotice={libraryNotice} currentAssetId={selectedFurniturePlacement.assetId} mode={mode} unit={plan?.unit ?? "m"} onPick={replaceFurniture} onClose={() => setReplacingFurniture(false)} /> : <>
          {activeAction === "structure" && <StructurePanel onClose={() => setActiveAction(null)} api={{ onAddWall: addWall, onAddDoor: () => addOpening("door"), onAddWindow: () => addOpening("window"), onDeleteSelection: deleteStructureSelection, onSetRoof: setRoof, roofTemplate, roof: displayEdits.roof, selection, selectionLabel: resolved ? (resolved.name ?? TYPE_LABEL[resolved.entityType]).toLowerCase() : null, hasWalls: levelWalls.length > 0, levels, activeLevelId, onSelectLevel: changeLevel, onAddLevel: addLevel, onUpdateLevel: updateLevel, onDuplicateLevel: duplicateLevel, onDeleteLevel: deleteLevel, onCreateRoofTerrace: roofTerraceBase ? createRoofTerrace : null, unit: plan?.unit ?? "m" }} />}
          {/* DÉCORER (ticket « SIMPLIFIER REAL3DRENDER », points 2-4). Les cinq panneaux que la barre
             principale ouvrait séparément — Mobilier, Matériaux, Extérieur, Lumière, Imagine — sont
             passés ICI tels quels, en sous-sections d'un seul outil. Aucun n'a été réécrit : ce sont
             littéralement les mêmes composants, avec les mêmes callbacks vers le même moteur
             d'édition (SceneEdits), donc toujours annulables et sauvegardés. */}
          {activeAction === "decor" && <DecorPanel
            onCancel={cancelRender}
            section={decorSection}
            onSectionChange={(section) => { setDecorIntent(null); setDecorSection(section); }}
            mode={studioMode}
            onClose={() => setActiveAction(null)}
            request={decorRequest}
            onRequestChange={setDecorRequest}
            onRun={runDecorIntent}
            stagingId={stagingId}
            onStagingChange={setStagingId}
            ai={renderAi}
            onAiChange={setRenderAi}
            status={renderStatus}
            error={renderError}
            image={renderImage}
            disabledReason={renderDisabledReason}
            resultSource={renderResultSource}
            sections={{
              furniture: decorIntent?.furnitureAction === "replace" || decorIntent?.furnitureAction === "delete"
                ? selectedFurniturePlacement
                  ? decorIntent.furnitureAction === "replace"
                    ? <ReplaceFurniturePanel projectId={projectId} onImported={importAssetToScene} onImportedToLibrary={(asset, file) => void addImportToLibrary(asset, file)} libraryNotice={libraryNotice} key={decorIntent.productQuery} initialQuery={decorIntent.productQuery} currentAssetId={selectedFurniturePlacement.assetId} mode={mode} unit={plan?.unit ?? "m"} onPick={(asset) => { replaceFurniture(asset); setDecorIntent(null); setActiveAction(null); }} onClose={() => setDecorIntent(null)} />
                    : <aside className="entity-panel"><p>Supprimer le meuble sélectionné ?</p><button type="button" onClick={() => { if (commit({ kind: "furniture-delete", entityId: selectedFurniturePlacement.entityId })) { clear(); setDecorIntent(null); setActiveAction(null); } }}>Confirmer la suppression</button></aside>
                  : <aside className="entity-panel"><p>Sélectionnez le meuble à {decorIntent.furnitureAction === "replace" ? "remplacer" : "supprimer"} dans la scène.</p><button type="button" onClick={() => setDecorIntent(null)}>Annuler</button></aside>
                : <><OpeningCatalog walls={levelWalls} hostId={selection?.entityType==="wall"?selection.entityId:undefined} onHost={wall=>setSelection({entityId:wall.id,entityType:"wall",levelId:wall.levelId})} onAdd={addOpening}/><KitchenComposer key={workshopRoomId??activeLevelId??"all"} edits={history.present} placements={editedFurniture} catalog={catalog} unit={plan?.unit??"m"} levelId={(activeLevelId!==ALL_LEVELS?activeLevelId:levels[0]?.id)??undefined} roomId={workshopRoomId??undefined} origin={(() => {const r=reviewedPlan?.rooms.find(r=>r.id===workshopRoomId);const p=r?.polygon??[];const margin=convertUnit(.15,"m",plan?.unit??"m");return {x:(p.length?Math.min(...p.map(v=>v.x)):0)+margin,y:(p.length?Math.min(...p.map(v=>v.y)):0)+margin};})()} walls={committedWalls} openings={committedOpenings} onCommit={commit} onSelect={p=>{select({entityId:p.entityId,entityType:"furniture",levelId:p.levelId});setActiveAction(null);}}/><AddFurniturePanel projectAssets={importedAssets} projectId={projectId} onImported={importAssetToScene} onImportedToLibrary={(asset, file) => void addImportToLibrary(asset, file)} libraryNotice={libraryNotice} initialAssetId={decorIntent ? undefined : initialAssetId} key={decorIntent?.productQuery} initialQuery={decorIntent?.productQuery} mode={mode} unit={plan?.unit ?? "m"} onPick={addFurniture} onClose={() => setActiveAction(null)} /></>,
              materials: <MaterialPickerPanel key={decorIntent?.materialId} suggestedMaterialId={decorIntent?.materialId} target={materialTarget} preferredCategory={materialCategory} surfaceLabel={materialTargetLabel} onPick={pickMaterial} onClose={() => setActiveAction(null)} currentMaterialId={currentSurfaceMaterialId} override={surfaceKey ? displayEdits.materialOverrides?.[surfaceKey] : undefined} onOverride={setMaterialOverride} />,
              exterior: <ExteriorPanel onClose={() => setActiveAction(null)} api={{ objects: history.present.exterior, selection, onAdd: addExterior, onAddAsset: addExteriorAsset, onSelect: (entityId) => setSelection({ entityId, entityType: "exterior" }), onDelete: deleteExterior, onPickGround: selectedExteriorObject ? (material) => { commit({ kind: "exterior-transform", entityId: selectedExteriorObject.entityId, patch: { materialId: material.id } }); } : selection?.entityType === "surface" ? (material) => { commit({ kind: "surface-material", entityId: selection.entityId, materialId: material.id }); } : null, selectedMaterialId: selectedExteriorObject?.materialId ?? (selection?.entityType === "surface" ? displayEdits.surfaceMaterials?.[selection.entityId] ?? null : null) }} />,
              light: <LightingPanel activeAmbianceId={activeAmbianceId} onPick={pickAmbiance} activeSeasonId={displayEdits.seasonId} onPickSeason={pickSeason} onClose={() => setActiveAction(null)} />,
              style: <ImaginePanel rooms={imagineRooms} selectedRoomId={effectiveImagineRoomId} onSelectRoom={setImagineRoomId} prompt={imaginePrompt} onPromptChange={setImaginePrompt} status={designStatus} error={designError} disabledReason={imagineDisabledReason} variants={designVariants} previewingVariantId={previewVariantId} onGenerate={generateDesignVariants} onPreview={previewDesignVariant} onApply={applyDesignVariant} onCancelPreview={cancelPreviewVariant} onClose={closeImagine} />,
            }}
          />}
          {activeAction === "camera" && <CameraPanel templates={cameraTemplates} savedViews={history.present.cameraViews} activeId={history.present.activeCameraViewId} onSelectTemplate={selectCamera} onSelectSaved={selectCamera} onDefault={() => selectCamera(null)} onSave={saveCurrentView} onClose={() => setActiveAction(null)} />}
          {activeAction === "render" && process.env.NEXT_PUBLIC_PATH_TRACING_PREVIEW === "1" && <section><h3>Image exacte de cet aménagement</h3><button disabled={exportBusy||!plan||!projectId} onClick={()=>setPathOpen(true)}>Calculer l’image haute qualité</button><p>Calcul local sur votre GPU, sans IA. Retour au même projet éditable après export.</p></section>}
          {activeAction === "render" && <RenderPanel onCancel={cancelRender} basePrompt={plan && projectId ? buildRenderInstruction(buildRenderSnapshot({ projectId, plan, edits: history.present, furniture, framing, activeLevelId, defaultFov: FIELD_OF_VIEW }), undefined, stagingId ?? undefined) : ""} architectureValidation={renderArchitectureValidation} evidenceJobId={renderEvidenceJobId} comparison={renderComparison} projectId={projectId} status={renderStatus} quality={renderQuality} onQualityChange={setRenderQuality} onGenerate={(prompt) => void generateRender(undefined, undefined, prompt)} onEditRender={(baseId, instruction, prompt) => void generateRender(baseId, instruction, prompt)} versions={renderVersions} activeRenderId={renderId} onSelectVersion={(version) => { setRenderImage(version.image); setRenderId(version.id); setRenderComparison(null); setRenderArchitectureValidation(null); setRenderEvidenceJobId(null); }} image={renderImage} error={renderError} disabledReason={renderDisabledReason} views={cameraTemplates} activeViewId={history.present.activeCameraViewId} activeViewName={activeViewName} onSelectView={selectCamera} onRecenter={recenterCamera} onSaveView={saveCurrentView} onClose={() => setActiveAction(null)} onCreateVideo={projectId && renderId ? () => setVideoSourceRenderId(renderId) : undefined} onUseForVideo={projectId ? (id) => setVideoSourceRenderId(id) : undefined} activeSeasonId={displayEdits.seasonId} onPickSeason={pickSeason} activeAmbianceId={activeAmbianceId} onPickAmbiance={pickAmbiance} stagingId={stagingId} onStagingChange={setStagingId} mode={studioMode} ai={renderAi} onAiChange={setRenderAi} resultSource={renderResultSource} />}
          {activeAction === "tour" && <TourPanel onClose={() => { setActiveAction(null); setTourPreview(null); }} api={{
            points: tourPoints, levels, activeLevelId: tourLevelId,
            onAddHere: addTourPointHere,
            onGeneratePanorama: generateTourPanorama,
            onUpdate: (pointId, patch) => { commit({ kind: "tour-point-update", pointId, patch }); },
            onDelete: (pointId) => { commit({ kind: "tour-point-delete", pointId }); },
            onMove: (pointId, direction) => { commit({ kind: "tour-point-move", pointId, direction }); },
            onRelocate: relocateTourPoint,
            onPreview: previewTourPoint,
            // La visite n'a d'URL que si le projet est enregistré : elle lit le projet du serveur.
            tourHref: projectId && saveStatus !== "saving" && saveStatus !== "failed" ? `/projets/${projectId}/visite` : null,
          }} />}
          {activeAction === "sources" && <SourcesPanel projectId={projectId ?? null} onClose={() => setActiveAction(null)} />}
          {/* La résolution d'une ambiguïté demande une SURFACE PORTEUSE et une ALTITUDE : c'est une
             question d'architecte, pas de particulier. Elle reste donc en mode Pro, où le
             vocabulaire du dossier est chez lui. Le mode Simple n'ignore pas l'ambiguïté pour
             autant — il l'annonce en clair et dit où la trancher (voir SimpleCompletenessSummary) :
             c'est la règle du mode Simple, « ni diagnostics ni vocabulaire interne », sans jamais
             cacher qu'il reste quelque chose à décider. */}
          {/* LE PARCOURS ASSISTÉ EST DANS LES DEUX MODES, et c'est voulu : « est-ce un mur ? » est une
             question que tout le monde peut trancher, y compris un professionnel pressé. C'est
             l'AUTRE panneau — surface porteuse, altitude — qui reste réservé au mode Pro. */}
          {/* LES SÉPARATIONS À CONFIRMER VIENNENT EN PREMIER : ce sont des questions auxquelles le
              dossier apporte déjà une réponse probable, donc les moins coûteuses à trancher — et
              chacune peut faire apparaître une pièce entière. */}
          {activeAction === null && !reviewOpen && !workshopRoomId && plan && projectId && <PartitionSuggestionPanel plan={plan} projectId={projectId} onResolved={setResolvedPlan}/>}
          {activeAction === null && !reviewOpen && !workshopRoomId && plan && projectId && <AssistedReviewPanel plan={plan} projectId={projectId} onResolved={setResolvedPlan}/>}
          {activeAction === null && !reviewOpen && studioMode === "pro" && plan && projectId && <ArchitecturalResolutionPanel plan={plan} projectId={projectId} onResolved={setResolvedPlan}/>}
          {activeAction === null && reviewOpen && plan && reviewedPlan && <BuildingReviewPanel projectId={projectId} source={plan} plan={reviewedPlan} edits={history.present} onCommit={commit} onPreview={op=>{ const result=op ? applySceneEditOperation(history.present,op,editContext) : null; setRejected(result && !result.ok ? result.reason : null); if(result && !result.ok)return false; setReviewPreview(op); return true; }} pro={studioMode === "pro"} {...historyControls} error={rejected} onClose={() => {setReviewPreview(null);setReviewOpen(false);}} onStructure={() => { setReviewPreview(null); setReviewOpen(false); setActiveAction("structure"); }} onLocate={entry => {
            if (entry.levelId) setActiveLevelId(entry.levelId);
            if (entry.kind === "level") {setTourPreview(null);setRecenterToken(token=>token+1);}
            const opening = committedOpenings.find(o => o.id === entry.id);
            const wall = committedWalls.find(w => w.id === (opening?.hostWallId ?? entry.id));
            if (wall) setSelection({ entityType: "wall", entityId: wall.id });
            const point = wall ? { x: (wall.start.x + wall.end.x)/2, y: (wall.start.y + wall.end.y)/2 } : entry.position;
            if (point) { const factor = plan.unit === "mm" ? .001 : plan.unit === "cm" ? .01 : 1; const z = (levels.find(l => l.id === entry.levelId)?.elevationZ ?? 0)*factor; setTourPreview({id:"review-location",name:"Point à vérifier",position:{x:point.x*factor+5,y:z+6,z:point.y*factor+5},target:{x:point.x*factor,y:z+1,z:point.y*factor},fov:FIELD_OF_VIEW}); }
          }} />}
          {activeAction === null && !reviewOpen && <EntityPropertiesPanel entity={resolved}
            emptyState={interiorRoom && <RoomObjectList room={interiorRoom} rooms={reviewedPlan?.rooms ?? []} placements={editedFurniture} catalog={catalog} walls={committedWalls} openings={committedOpenings} unit={planUnit} onSelect={select} onAdd={openCatalog} onReview={()=>{setActiveAction(null);setReviewOpen(true);}}/>}
            hostLength={resolved?.hostWallId ? (()=>{const w=committedWalls.find(w=>w.id===resolved.hostWallId);return w?Math.hypot(w.end.x-w.start.x,w.end.y-w.start.y):undefined;})():undefined}
            preview={<EntityPreview placement={selectedFurniturePlacement??undefined} catalog={catalog} opening={committedOpenings.find(o=>o.id===selection?.entityId)} unit={planUnit} openingColor={selection?displayEdits.materialOverrides?.[selection.entityId]?.color:undefined} variant={selection?displayEdits.furnitureVariants[selection.entityId]:undefined}/>}
            distances={resolved?.entityType === "furniture" && <section className="context-distances"><p className="eyebrow">Distances aux murs · faces finies</p><dl>{furnitureWallDistances(resolved,committedWalls).map((item,index)=><div key={item.id}><dt>Mur proche {index+1}</dt><dd>{Math.round(item.distance*100)} cm{item.distance<0?" · chevauchement":""}</dd></div>)}</dl></section>}
            materials={materialTarget ? <MaterialPickerPanel key={surfaceKey} embedded target={materialTarget} preferredCategory={materialCategory} surfaceLabel={materialTargetLabel} onPick={pickMaterial} onClose={clear} currentMaterialId={currentSurfaceMaterialId} override={surfaceKey?displayEdits.materialOverrides?.[surfaceKey]:undefined} onOverride={setMaterialOverride}/> : (selection?.entityType === "door" || selection?.entityType === "window") ? <div className="edit-actions" aria-label="Finition de la menuiserie">{[["#72513a","Bois brun"],["#d8d8cf","Blanc cassé"],["#39434b","Anthracite"]].map(([color,label])=><button key={color} aria-pressed={displayEdits.materialOverrides?.[selection.entityId]?.color===color} onClick={()=>setMaterialOverride({color})}>{label}</button>)}</div> : undefined}
 onClear={clear} furnitureEditing={furnitureEditing} openingEditing={openingEditing} wallEditing={wallEditing} roofEditing={roofEditing} exteriorEditing={exteriorEditing} boundaryEditing={boundaryEditing} mode={mode} planSummary={resolved ? null : planSummary} />}
        </>}
      </div>
      {/* AU TÉLÉPHONE, UNE SEULE BARRE (voir StudioMobileBar) : la pièce, la vue, ajouter, et « Plus »
          pour la coupe, les cotes, l'export, la maison entière et les outils. Masquée sur ordinateur. */}
      <StudioMobileBar
        roomLabel={activeRoom?.name ?? "Pièce"}
        onRoom={openRoomChooser}
        onDone={selection ? clear : undefined}
        view={workshopRoomId && roomView === "interior"
          ? { label: "Dessus", ariaLabel: "Voir la pièce de dessus", icon: "layers", onSelect: () => frameRoom(workshopRoomId, false, true) }
          : { label: "Intérieur", ariaLabel: "Entrer dans la pièce", icon: "camera", onSelect: () => focusSelectedRoom(true) }}
        onAdd={openCatalog}
        notice={exportError}
        more={[
          { id: "cut", label: "Coupe", icon: "structure", pressed: !!workshopRoomId && roomView === "cut", onSelect: () => focusSelectedRoom(false) },
          ...(workshopRoomId ? [{ id: "top", label: "Dessus", icon: "layers", pressed: roomView === "top", onSelect: () => frameRoom(workshopRoomId, false, true) } satisfies MobileMoreItem] : [{ id: "top", label: "Vue de dessus", icon: "layers", onSelect: () => selectCamera("top") } satisfies MobileMoreItem]),
          { id: "dimensions", label: dimensionsVisible ? "Masquer les cotes" : "Cotes", icon: "plan", pressed: dimensionsVisible, onSelect: () => setDimensionsVisible((value) => !value) },
          { id: "export", label: exportBusy ? "Calcul de l’image…" : `Exporter la 3D (${mobileQuality ? 1200 : 1600} px)`, icon: "download", disabled: exportBusy || !plan, onSelect: () => void exportLocal() },
          ...(process.env.NEXT_PUBLIC_PATH_TRACING_PREVIEW === "1" ? [{ id: "hq", label: "Image haute qualité", icon: "render", disabled: exportBusy || !plan || !projectId, onSelect: () => setPathOpen(true) } satisfies MobileMoreItem] : []),
          ...(localExport ? [{ id: "export-view", label: "Voir l’image exportée", icon: "photo", onSelect: () => setExportResultOpen(true) } satisfies MobileMoreItem] : []),
          ...(workshopRoomId ? [{ id: "house", label: "Toute la maison", icon: "structure", onSelect: wholeHouse } satisfies MobileMoreItem] : []),
          { id: "recenter", label: "Recentrer la vue", icon: "camera", onSelect: recenterCamera },
          ...STUDIO_TOOLS.filter((tool) => tool.id !== "select").map((tool) => ({ id: `tool-${tool.id}`, label: tool.label, icon: tool.icon, pressed: isToolActive(tool.id, activeAction), onSelect: () => { setPreviewVariantId(null); setRoomChooserOpen(false); setActiveAction(tool.id); setInspectorOpen(true); } }) satisfies MobileMoreItem),
          { id: "settings", label: "Réglages", icon: "settings", onSelect: () => setInspectorOpen(true) },
        ]}
      />
    </div>
    {/* Le bandeau de workflow a QUITTÉ la scène (étape "REFONTE VISUELLE", point 10 : "aucun
        chevauchement") : il flottait au-dessus du canvas et masquait le bas du modèle — y compris
        dans les captures. Il occupe maintenant sa propre rangée sous le Studio, où il reste la
        seule navigation d'étapes réellement exploitable. */}
    <WorkflowBar
      activeId={reviewOpen && activeAction === null ? "mesures" : activeAction === "structure" ? "structure" : activeAction === "decor" ? "decorer" : activeAction === "render" ? "rendu" : activeAction === "tour" ? "visite" : videoSourceRenderId ? "video" : dimensionsVisible ? "mesures" : null}
      onSelect={onWorkflowStep}
      videoDisabledReason={!projectId ? "Enregistrez d'abord le projet." : !renderId ? "Générez d'abord un rendu : la vidéo part d'une image rendue." : undefined}
    />
  </div>;
}
