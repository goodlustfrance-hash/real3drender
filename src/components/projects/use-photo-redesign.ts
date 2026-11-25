import { DESIGN_WORKFLOWS, newPhotoDesignBrief, isPhotoDesignBrief, type PhotoDesignBrief } from "@/lib/photo-redesign/photo-design-brief";
import type { PhotoProductReference, PhotoGlbReference } from "@/lib/photo-redesign/types";
import { renderProductGlb } from "@/lib/photo-redesign/render-product-glb";
import { newRequestId } from "@/lib/credits/request-id";
import { useCallback, useMemo, useRef, useState } from "react";
import type { PhotoRedesignProposal } from "@/lib/projects/project-types";
import { messageForPhotoRedesignResponse } from "@/lib/photo-redesign/photo-redesign-messages";
import { latestUsablePhotoVersion, photoFramingIssue, activeImageFor, previousVersionId } from "@/lib/photo-redesign/photo-redesign-history";
import { composePhotoPrompt, photoTaskFor, type PhotoEntryPoint } from "@/lib/photo-redesign/photo-redesign-actions";
import type { AiChoiceValue } from "@/components/ai/AiChoice";
import type { AiTaskType } from "@/lib/ai-guard/model-capabilities";
import { DEFAULT_RENDER_PROVIDER } from "@/lib/render/render-key-selection";
import { type PhotoProductSource } from "@/lib/photo-redesign/photo-product-selection";
import { effectiveDraftEdits, serializePhotoEdits, photoEditsTask, type PhotoEditDraft, type PhotoEdit } from "@/lib/photo-redesign/photo-edits";
import { MAX_PHOTO_REFERENCES, type PhotoReferenceOrigin } from "@/lib/photo-redesign/photo-references";
import type { PhotoZone, PhotoZoneAction } from "@/lib/photo-redesign/photo-zone";
import { createInFlightGuard, type InFlightGuard } from "@/components/projects/use-plan-analysis";

// activeImageFor/previousVersionId (logique d'historique de versions, étape "Photo Studio V1"),
// downloadFileNameFor (nom de fichier) et composePhotoPrompt (composition de la demande depuis les
// actions cochées) vivent dans src/lib, PAS ici : ce module-ci importe `@/lib/...` en valeur
// (messageForPhotoRedesignResponse, createInFlightGuard), ce qu'un test Node nu ne peut pas
// résoudre (alias `@/`, propre à Next.js) — contrairement à ces modules-là, qui n'ont que des
// imports relatifs et restent testables directement.

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_PROMPT_LENGTH = 600;

export type PhotoRedesignStatus = "idle" | "generating" | "done" | "failed";

/** Une version produite pendant une comparaison. La durée couvre l'aller-retour navigateur ;
 * le coût mesuré par le fournisseur est conservé dans la proposition quand il est disponible. */
export interface PhotoComparisonEntry { proposalId: string; image: string; provider?: string; model?: string; durationMs: number }
export interface PhotoComparison { a: PhotoComparisonEntry; b: PhotoComparisonEntry }

/** Un produit CHOISI dans le sélecteur catalogue (étape "CONSOLIDATION PRODUIT", point 11). Seuls
 *  `source` et `id` partent au serveur : `name`/`category`/`thumbnail` ne servent qu'à afficher la
 *  sélection — c'est le serveur qui relit l'image réelle du produit (photo-product-resolver.ts). */
export interface PhotoProductChoice { hasModel?: boolean; referenceImages?: number; source: PhotoProductSource; id: string; name: string; category?: string; thumbnail?: string }

export interface UsePhotoRedesignOptions {
  onSavePhoto?: (photo: string) => Promise<string>;
  // Photo/historique déjà sauvegardés pour ce projet (rechargement de /projets/[id]) : seed l'état
  // initial du hook directement, sans appel réseau — même principe que usePlanAnalysis({initialPlan}).
  initialPhoto?: string | null;
  initialProposals?: PhotoRedesignProposal[];
  /** Style pré-sélectionné (étape "CONSOLIDATION PRODUIT", point 35) : une inspiration choisie
   *  depuis /inspirations arrive ici par l'URL — l'utilisateur trouve la case déjà cochée plutôt
   *  que de devoir retrouver le style à la main. Reste entièrement modifiable ensuite. */
  initialInspiration?: string | null;
  /** Produits DÉJÀ sélectionnés à l'ouverture (ticket « PARCOURS VENDEUR ») : un vendeur qui clique
   *  « Mettre en situation » depuis sa fiche produit arrive avec ce produit choisi, plutôt que de
   *  devoir le retrouver dans le sélecteur. Ce sont les mêmes entrées que celles produites par
   *  toggleProduct — jamais un second mécanisme de sélection. */
  initialProducts?: PhotoProductChoice[];
  /** Raccourci d'entrée (point 5 du ticket) : /projets/nouveau?type=photo&action=change ouvre Photo
   *  Studio avec « Changer » déjà choisi et l'action rapide cochée. Tout reste modifiable. */
  initialEntryPoint?: PhotoEntryPoint | null;
}

export interface PhotoRedesignApi {
  designBrief: PhotoDesignBrief | null;
  setDesignBrief: (value: PhotoDesignBrief | null) => void;
  edits: PhotoEditDraft[];
  setEdits: (value: PhotoEditDraft[]) => void;
  photo: string | null;
  savingPhoto: boolean;
  proposals: PhotoRedesignProposal[];
  activeProposalId: string | null;
  // Image actuellement affichée/comparée ET base envoyée à la PROCHAINE génération (voir
  // activeImageFor) — jamais recalculée séparément par le composant d'affichage, pour ne jamais
  // désynchroniser "ce qui est montré" de "ce qui sera transformé".
  activeImage: string | null;
  status: PhotoRedesignStatus;
  lastSaveSucceeded: boolean | null;
  error: string;
  prompt: string;
  setPrompt: (value: string) => void;
  // Actions cochées + style d'inspiration (étape point 9) : ce sont eux, et non le champ libre,
  // qui expriment la demande dans le parcours normal. `composedPrompt` est EXACTEMENT ce qui part
  // au serveur — affiché tel quel dans l'interface, jamais une reconstruction approximative.
  actionIds: string[];
  toggleAction: (id: string) => void;
  inspiration: string | null;
  setInspiration: (value: string | null) => void;
  composedPrompt: string;
  selectFile: (candidate: File | undefined) => void;
  generate: (projectId: string) => Promise<void>;
  cancelGeneration: () => void;
  selectProposal: (id: string | null) => void;
  // "Annuler" au niveau des versions (étape "Photo Studio V1") : déplace le curseur actif vers la
  // version précédente (ou l'originale), sans jamais retirer quoi que ce soit de `proposals` —
  // historique non destructif, voir previousVersionId.
  undo: () => void;
  canUndo: boolean;
  // Sélection de zone (étape "édition ciblée par zone") : `zone` reste `null` tant que l'utilisateur
  // n'a rien tracé — generate() n'inclut alors AUCUNE zone dans la requête (comportement historique
  // "toute l'image", inchangé). `zoneAction` par défaut "change" (Changer), modifiable via la
  // toolbar avant de générer. Effacée automatiquement après une génération réussie : une sélection
  // de zone est une action ponctuelle, jamais persistante d'une génération à l'autre.
  zone: PhotoZone | null;
  zoneAction: PhotoZoneAction;
  /** Source IA / fournisseur / modèle — le même objet que le Render Studio et Décorer. */
  ai: AiChoiceValue;
  setAi: (value: AiChoiceValue) => void;
  /** La tâche déduite de la demande courante : c'est elle qui filtre les modèles proposés. */
  task: AiTaskType;
  resultSource: "personal" | "platform" | null;
  /** Lance DEUX générations réelles sur la même source, avec deux modèles. Le double coût doit être
   *  confirmé par l'utilisateur AVANT l'appel (point 12). */
  generateComparison: (projectId: string, modelB: string) => Promise<void>;
  comparison: PhotoComparison | null;
  glbReferences: Record<string, PhotoGlbReference>;
  glbPlacementPreview: string | null;
  glbCamera: PhotoGlbReference["camera"];
  preparingProducts: boolean;
  previewProducts: (projectId: string) => Promise<void>;
  setGlbCamera: (camera: PhotoGlbReference["camera"]) => void;
  setZone: (zone: PhotoZone | null) => void;
  setZoneAction: (action: PhotoZoneAction) => void;
  // Références (ticket « PHOTO STUDIO MULTI-RÉFÉRENCES ») : UNE seule liste ordonnée pour les
  // photos importées ET les produits des deux bibliothèques, plafonnée à MAX_PHOTO_REFERENCES.
  // Chaque entrée porte sa propre zone, indépendante des autres et de la zone globale.
  // Les références sont conservées d'une génération à l'autre (contrairement à la zone globale) :
  // on compose souvent plusieurs variantes autour de la même sélection.
  references: PhotoReferenceItem[];
  addUploadReference: (candidate: File | undefined) => void;
  /** Ajoute une référence IMPORTÉE DEPUIS L'APPAREIL, déjà validée et stockée côté serveur (voir
   *  project-asset-handler.ts). Elle rejoint la même liste unique que les produits catalogue et les
   *  imports directs : il n'existe toujours qu'un seul mécanisme de référence. */
  addImportedReference: (asset: { assetId: string; url: string; name: string; kind: "image" | "model" }) => Promise<void>;
  removeReference: (key: string) => void;
  setReferenceZone: (key: string, zone: PhotoZone | null) => void;
  clearReferences: () => void;
  /** Vue « produits catalogue » de la liste, pour le sélecteur (cases cochées). Dérivée, jamais un
   *  second état : cocher/décocher passe toujours par la liste unique. */
  selectedProducts: PhotoProductChoice[];
  toggleProduct: (choice: PhotoProductChoice) => void;
  removeProduct: (source: PhotoProductSource, id: string) => void;
}

/** Une référence telle que l'interface la manipule. `image` n'est renseignée que pour un import
 *  (la seule origine dont le contenu voyage dans la requête) ; un produit catalogue n'a qu'une
 *  miniature d'AFFICHAGE et son identifiant — son image réelle est lue côté serveur. */
export async function savePhotoSource(projectId: string, photo: string): Promise<string> {
  const response = await fetch(`/api/projects/${projectId}/photo`, { method: "PUT", signal: AbortSignal.timeout(30_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photo }) });
  const result = await response.json();
  if (!response.ok || !result.saved || !result.photo) throw new Error(result.error || "La photo n'a pas pu être enregistrée. Réessayez l'import.");
  return result.photo;
}

export interface PhotoReferenceItem {
  hasModel?: boolean;
  referenceImages?: number;
  key: string;
  origin: PhotoReferenceOrigin;
  id?: string;
  image?: string;
  thumbnail?: string;
  name: string;
  category?: string;
  zone: PhotoZone | null;
}

// Logique partagée par le parcours de création (NewProjectForm, PHOTO) et le studio d'un projet
// photo déjà sauvegardé (PhotoStudio) : un seul endroit pour la validation client, l'appel à
// /api/projects/[id]/photo-redesign et la traduction des erreurs métier — même principe que
// usePlanAnalysis pour le parcours PLAN. `photo` reste le SEUL point d'entrée de l'image
// originale (fixée par selectFile ou initialPhoto, jamais réassignée ensuite qu'à cette même
// valeur confirmée par le serveur) — mais la base envoyée à CHAQUE génération est `activeImage`
// (étape "Photo Studio V1" : édition progressive/non destructive "Original → Version 1 →
// Version 2...", voir activeImageFor/undo). `photo` reste dans tous les cas la seule référence
// affichée dans le volet "Original" du comparateur.
export function usePhotoRedesign(options: UsePhotoRedesignOptions = {}): PhotoRedesignApi {
  const { onSavePhoto } = options;
  const [savingPhoto, setSavingPhoto] = useState(false);
  const importingPhoto = useRef(false);
  const [photo, setPhoto] = useState<string | null>(options.initialPhoto ?? null);
  const [proposals, setProposals] = useState<PhotoRedesignProposal[]>(options.initialProposals ?? []);
  const [activeProposalId, setActiveProposalId] = useState<string | null>(() => latestUsablePhotoVersion(options.initialProposals ?? []));
  const [lastSaveSucceeded, setLastSaveSucceeded] = useState<boolean | null>(null);
  const [status, setStatus] = useState<PhotoRedesignStatus>("idle");
  const [error, setError] = useState("");
  const [prompt, setPrompt] = useState("");
  const [designBrief, updateDesignBrief] = useState<PhotoDesignBrief | null>(() => options.initialEntryPoint?.designWorkflow
    ? newPhotoDesignBrief(options.initialEntryPoint.designWorkflow) : options.initialProposals?.at(-1)?.designBrief ?? null);
  // Le raccourci d'entrée coche l'action rapide correspondante (point 5) : « Remplacer un meuble »
  // depuis le catalogue arrive avec la case déjà cochée, pas sur un écran vierge.
  const [actionIds, setActionIds] = useState<string[]>(options.initialEntryPoint?.actionId ? [options.initialEntryPoint.actionId] : []);
  const [inspiration, setInspiration] = useState<string | null>(options.initialInspiration ?? null);
  const [zone, setZone] = useState<PhotoZone | null>(null);
  const [zoneAction, setZoneAction] = useState<PhotoZoneAction>(options.initialEntryPoint?.action ?? "change");
  // Choix de l'IA. « Recommandée » en mode Simple = provider par défaut, modèle vide : c'est le
  // serveur qui applique le modèle par défaut du fournisseur, jamais un identifiant deviné ici.
  const [ai, setAi] = useState<AiChoiceValue>({ source: "credits", provider: DEFAULT_RENDER_PROVIDER, model: "" });
  // Origine RÉELLE de la clé utilisée par la dernière génération, telle que rapportée par le serveur.
  const [resultSource, setResultSource] = useState<"personal" | "platform" | null>(null);
  // Résultat d'une comparaison « 2 IA » : les DEUX versions réellement générées, avec ce qui a servi
  // à les produire. Elles restent aussi dans l'historique — une comparaison ne crée pas un second
  // système de versions.
  const [preparingProducts, setPreparingProducts] = useState(false);
  const previewGuard = useRef(false);
  const [glbCamera, updateGlbCamera] = useState({ azimuth: 25, elevation: 12, fov: 40 });
  const [placementPreview, setPlacementPreview] = useState<{ image: string; photo: string; zone: PhotoZone | null; references: PhotoReferenceItem[]; camera: PhotoGlbReference["camera"] } | null>(null);
  const [glbReferences, setGlbReferences] = useState<Record<string, PhotoGlbReference>>({});
  const setGlbCamera = useCallback((camera: PhotoGlbReference["camera"]) => { updateGlbCamera(camera); setGlbReferences({}); setPlacementPreview(null); }, []);
  const [comparison, setComparison] = useState<PhotoComparison | null>(null);
  const [references, setReferences] = useState<PhotoReferenceItem[]>(() =>
    (options.initialProducts ?? []).slice(0, MAX_PHOTO_REFERENCES).map((choice) => ({ key: `${choice.source}:${choice.id}`, origin: choice.source, id: choice.id, name: choice.name, category: choice.category, thumbnail: choice.thumbnail, referenceImages: choice.referenceImages, hasModel: choice.hasModel, zone: null })));
  const [draftEdits, setDraftEdits] = useState<PhotoEditDraft[]>([]);
  const edits = useMemo(() => designBrief ? [] : effectiveDraftEdits(draftEdits, references), [draftEdits, references, designBrief]);
  const setEdits = useCallback((value: PhotoEditDraft[]) => { setDraftEdits(value); setZone(null); setPlacementPreview(null); setReferences(current => current.map(r => ({ ...r, zone: value.find(e => e.referenceKey === r.key)?.zone ?? null }))); }, []);
  const generationController = useRef<AbortController | null>(null);
  const cancelGeneration = useCallback(() => generationController.current?.abort(new DOMException("Génération annulée à votre demande.", "AbortError")), []);
  const guard = useRef<InFlightGuard>(createInFlightGuard());

  const setDesignBrief = useCallback((value: PhotoDesignBrief | null) => {
    updateDesignBrief(value);
    if (value) { setDraftEdits([]); setActionIds([]); setInspiration(null); setZone(null); setReferences([]); setGlbReferences({}); setPlacementPreview(null); }
  }, []);
  const composedPrompt = useMemo(() => designBrief
    ? [DESIGN_WORKFLOWS.find(item => item.id === designBrief.workflow)?.fr, prompt.trim()].filter(Boolean).join(". ")
    : composePhotoPrompt(edits.length ? [] : actionIds, inspiration, prompt), [designBrief, actionIds, inspiration, prompt, edits.length]);

  const toggleAction = useCallback((id: string) => {
    setActionIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }, []);

  const toggleProduct = useCallback((choice: PhotoProductChoice) => {
    setGlbReferences({});
    setReferences((current) => {
      const existing = current.findIndex((item) => item.origin === choice.source && item.id === choice.id);
      if (existing >= 0) return current.filter((_, index) => index !== existing);
      // Plafond appliqué ici ET côté serveur (voir isValidPhotoRedesignInput) : l'interface ne
      // laisse jamais composer une sélection que le serveur refuserait ensuite.
      if (current.length >= MAX_PHOTO_REFERENCES) return current;
      return [...current, { key: `${choice.source}:${choice.id}`, origin: choice.source, id: choice.id, name: choice.name, category: choice.category, thumbnail: choice.thumbnail, referenceImages: choice.referenceImages, hasModel: choice.hasModel, zone: null }];
    });
  }, []);

  const removeProduct = useCallback((source: PhotoProductSource, id: string) => {
    setReferences((current) => current.filter((item) => !(item.origin === source && item.id === id)));
  }, []);

  const removeReference = useCallback((key: string) => { setGlbReferences({}); setReferences((current) => current.filter((item) => item.key !== key)); }, []);
  const setReferenceZone = useCallback((key: string, zone: PhotoZone | null) => {
    setReferences((current) => current.map((item) => (item.key === key ? { ...item, zone } : item)));
  }, []);
  const clearReferences = useCallback(() => setReferences([]), []);

  // Vue dérivée pour le sélecteur de catalogue : jamais un second état à tenir synchronisé.
  const selectedProducts = useMemo<PhotoProductChoice[]>(
    () => references.filter((item) => item.origin !== "upload").map((item) => ({ source: item.origin as PhotoProductSource, id: item.id as string, name: item.name, category: item.category, thumbnail: item.thumbnail, referenceImages: item.referenceImages, hasModel: item.hasModel })),
    [references],
  );

  /** Ajoute une PHOTO DE RÉFÉRENCE importée à la liste. Plusieurs sont possibles (ticket
   *  « PHOTO STUDIO MULTI-RÉFÉRENCES ») — chacune est une entrée distincte, avec son nom de fichier
   *  et sa zone éventuelle. Le contenu de l'image ne vit que dans la requête : il n'est jamais
   *  enregistré dans l'historique (voir photo-redesign-handler.ts). */
  const addUploadReference = useCallback((candidate: File | undefined) => {
    if (!candidate) return;
    if (!ACCEPTED_TYPES.includes(candidate.type) || candidate.size === 0 || candidate.size > MAX_BYTES) {
      setError("Choisissez un JPG, PNG ou WebP de moins de 20 MB pour la référence.");
      setStatus("failed");
      return;
    }
    setError("");
    const reader = new FileReader();
    reader.onload = () => {
      const image = String(reader.result);
      setReferences((current) => {
        if (current.length >= MAX_PHOTO_REFERENCES) {
          setError(`Maximum ${MAX_PHOTO_REFERENCES} références. Retirez-en une avant d'en ajouter une autre.`);
          return current;
        }
        return [...current, { key: `upload:${crypto.randomUUID()}`, origin: "upload", image, name: candidate.name || "Photo de référence", zone: null }];
      });
    };
    reader.readAsDataURL(candidate);
  }, []);

  /** L'import est déjà sur le serveur : on le relit par son URL pour l'envoyer au fournisseur comme
   *  n'importe quelle autre référence. Le fichier, lui, reste côté serveur — le projet ne dépend
   *  donc jamais d'un fichier local du téléphone (point 5G). */
  const addImportedReference = useCallback(async (asset: { assetId: string; url: string; name: string; kind: "image" | "model" }) => {
    if (asset.kind !== "image") return;
    try {
      const response = await fetch(asset.url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error("relecture impossible");
      const blob = await response.blob();
      const image = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("lecture impossible"));
        reader.readAsDataURL(blob);
      });
      setReferences((current) => {
        if (current.length >= MAX_PHOTO_REFERENCES) {
          setError(`Maximum ${MAX_PHOTO_REFERENCES} références. Retirez-en une avant d'en ajouter une autre.`);
          return current;
        }
        if (current.some((item) => item.key === `import:${asset.assetId}`)) return current;
        return [...current, { key: `import:${asset.assetId}`, origin: "upload", id: asset.assetId, image, name: asset.name, zone: null }];
      });
      setError("");
    } catch {
      setError("Le fichier importé n'a pas pu être relu. Réessayez l'import.");
      setStatus("failed");
    }
  }, []);

  const selectFile = useCallback((candidate: File | undefined) => {
    if (!candidate || importingPhoto.current) return;
    if (!ACCEPTED_TYPES.includes(candidate.type) || candidate.size === 0 || candidate.size > MAX_BYTES) {
      setError("Choisissez un JPG, PNG ou WebP de moins de 20 MB."); setStatus("failed"); return;
    }
    importingPhoto.current = true; setSavingPhoto(true); setError("");
    const reader = new FileReader();
    const done = () => { importingPhoto.current = false; setSavingPhoto(false); };
    reader.onerror = () => { setError("Lecture de la photo impossible. Réessayez l'import."); done(); };
    reader.onload = async () => {
      try {
        const image = String(reader.result);
        const saved = onSavePhoto ? await onSavePhoto(image) : image;
        setPhoto(saved); setStatus("idle");
      } catch (error) { setError(error instanceof Error ? error.message : "La photo n'a pas pu être enregistrée."); setStatus("failed"); }
      finally { done(); }
    };
    reader.readAsDataURL(candidate);
  }, [onSavePhoto]);

  const activeImage = activeImageFor(photo, proposals, activeProposalId);
  const glbPlacementPreview = placementPreview?.photo === activeImage && placementPreview?.zone === zone && placementPreview?.references === references && placementPreview?.camera === glbCamera ? placementPreview.image : null;

  // La TÂCHE réelle, déduite de ce que l'utilisateur a demandé. Elle filtre les modèles proposés et
  // part au serveur, qui refuse un modèle incapable plutôt que d'en substituer un autre.
  const task: AiTaskType = edits.length ? photoEditsTask(edits, references.length) : photoTaskFor({ zone: zone !== null || references.some(item => item.zone), zoneAction, hasProduct: references.length > 0 });

  const prepareGlbReferences = useCallback(async (projectId: string, signal: AbortSignal) => {
    const artifacts: Record<string, PhotoGlbReference> = {};
    const selections = references.filter(item => item.origin !== "upload").map(item => ({ source: item.origin, id: item.id }));
    if (selections.length) {
      const preparation = await fetch(`/api/projects/${projectId}/photo-products`, { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ selections }) });
      if (!preparation.ok) throw new Error("Préparation des produits impossible. Aucun appel IA lancé.");
      const prepared = await preparation.json() as { products: PhotoProductReference[] };
      for (const product of prepared.products) if (product.modelUrl) {
        artifacts[`${product.source}:${product.productId}`] = await renderProductGlb(product, signal, glbCamera);
      }
    }
    signal.throwIfAborted();
    setGlbReferences(artifacts);
    return artifacts;
  }, [references, glbCamera]);
  const previewProducts = useCallback(async (projectId: string) => {
    if (previewGuard.current) return;
    previewGuard.current = true; setPreparingProducts(true);
    try {
      setError(""); setPlacementPreview(null);
      const signal = AbortSignal.timeout(30_000);
      const artifacts = await prepareGlbReferences(projectId, signal);
      if (Object.keys(artifacts).length && activeImage) {
        const response = await fetch(`/api/projects/${projectId}/photo-products`, { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preview: true, photo: activeImage, zone, glbReferences: artifacts, selections: references.filter(r => r.origin !== "upload").map(r => ({ source: r.origin, id: r.id })), zones: Object.fromEntries(references.filter(r => r.zone).map(r => [r.key, r.zone])) }) });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Aperçu du placement impossible.");
        setPlacementPreview(body.preview ? { image: body.preview, photo: activeImage, zone, references, camera: glbCamera } : null);
      }
    }
    catch (error) { setError(error instanceof Error && error.name === "TimeoutError" ? "Préparation 3D interrompue après 30 secondes. Aucun appel IA lancé. Réessayez." : error instanceof Error ? error.message : "Préparation 3D impossible."); }
    finally { previewGuard.current = false; setPreparingProducts(false); }
  }, [prepareGlbReferences, activeImage, zone, references, glbCamera]);

  /** Une génération, avec ses paramètres EXPLICITES. `model` et `baseImage` sont passés plutôt que
   *  relus depuis l'état : c'est ce qui permet à « Comparer 2 IA » de lancer deux appels sur
   *  EXACTEMENT la même source avec deux modèles différents — sinon la seconde partirait du résultat
   *  de la première, et la comparaison ne comparerait rien. */
  const runGeneration = useCallback(async (projectId: string, overrides?: { model?: string; baseImage?: string }) => {
    if (photoFramingIssue(proposals, activeProposalId)) { setError("Cette version a été recadrée par l’IA. Sélectionnez Original pour reprendre une retouche précise."); return; }
    if (designBrief && !isPhotoDesignBrief(designBrief)) { setError("Choisissez au moins un élément à transformer."); return; }
    let preparedEdits: PhotoEdit[] | undefined;
    if (edits.length) { try { preparedEdits = serializePhotoEdits(edits, references); } catch (error) { setError(error instanceof Error ? error.message : 'Vérifiez les retouches.'); return; } }
    const trimmedPrompt = composedPrompt.trim();
    // La base envoyée pour CETTE génération est l'image ACTIVE (une version déjà générée si
    // l'utilisateur en a sélectionné une, sinon l'originale) : c'est ce qui rend l'édition
    // progressive possible ("Original → Version 1 → Version 2..."), tout en restant non
    // destructive — `photo` (l'originale) n'est, lui, jamais réassigné qu'avec la valeur que le
    // serveur confirme comme originale (voir plus bas), quelle que soit l'image envoyée ici.
    const baseImage = overrides?.baseImage ?? activeImageFor(photo, proposals, activeProposalId);
    // La demande est obligatoire SAUF si au moins un produit est fourni (étape "Produit → Pièce" :
    // "consigne facultative", le produit + la zone éventuelle suffisent à exprimer l'intention) —
    // même règle que le service côté serveur (voir isValidPhotoRedesignInput).
    const hasProduct = references.length > 0;
    if (!baseImage || (trimmedPrompt.length === 0 && !hasProduct && !preparedEdits) || trimmedPrompt.length > MAX_PROMPT_LENGTH || !guard.current.tryEnter()) return null;
    setStatus("generating");
    setError("");
    const startedAt = Date.now();
    try {
      const controller = new AbortController(); generationController.current = controller;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]);
      const artifacts = await prepareGlbReferences(projectId, signal);
      const response = await fetch(`/api/projects/${projectId}/photo-redesign`, {
        signal,
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // Clé du clic (ticket « CRÉDITS ») : un rejeu technique ne peut pas débiter deux fois.
          requestId: newRequestId(), glbReferences: artifacts, timeoutMs: Math.max(1, 110_000 - (Date.now() - startedAt)),
          photo: baseImage, prompt: trimmedPrompt, basedOnVersionId: activeProposalId,
          ...(designBrief ? { designBrief } : {}),
          ...(preparedEdits ? { edits: preparedEdits } : { ...(zone ? { zone } : {}), ...((zone || references.some(item => item.zone)) ? { zoneAction } : {}) }),
          // CHOIX DE L'IA (points 7 et 11) : ce que l'utilisateur a choisi part tel quel. Le serveur
          // appelle ce fournisseur et ce modèle, ou échoue en le disant — jamais un autre.
          source: ai.source, provider: ai.provider, ...((overrides?.model ?? ai.model) ? { model: overrides?.model ?? ai.model } : {}),
          taskType: preparedEdits ? photoEditsTask(preparedEdits, references.length) : photoTaskFor({ zone: zone !== null || references.some(item => item.zone), zoneAction, hasProduct: references.length > 0 }),
          // UNE liste, dans l'ordre affiché : imports et produits catalogue mêlés, chacun avec sa
          // zone propre s'il en a une. Un import transporte son image ; un produit catalogue n'a
          // qu'un identifiant, son image réelle étant relue côté serveur.
          ...(references.length > 0 ? { references: references.map((item) => item.origin === "upload"
            ? { origin: "upload", image: item.image, name: item.name, ...(item.zone ? { zone: item.zone } : {}) }
            : { origin: item.origin, id: item.id, ...(item.zone ? { zone: item.zone } : {}) }) } : {}),
        }),
      });
      const payload = await response.json().catch(() => ({})) as { proposal?: PhotoRedesignProposal; photo?: string; code?: string; error?: string; saved?: boolean; timings?: Record<string, number>; costUsd?: number; resultSource?: "personal" | "platform" };
      if (!response.ok || !payload.proposal) throw new Error(payload.error || messageForPhotoRedesignResponse(response.status, payload.code));
      const proposal = payload.proposal;
      const displayAt = Date.now();
      const decoded = new Image(); decoded.src = proposal.image;
      await new Promise<void>((resolve, reject) => {
        const abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        decoded.decode().then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
        if (signal.aborted) abort();
      });
      console.info(JSON.stringify({ type: "generation_display", requestId: proposal.requestId, resolution: `${decoded.naturalWidth}x${decoded.naturalHeight}`, referenceImageCount: proposal.referenceImageCount, capability: "photo-redesign", provider: proposal.providerName, model: proposal.model, costUsd: payload.costUsd, timings: { ...payload.timings, display: Date.now() - displayAt, total: Date.now() - startedAt } }));
      setProposals((current) => [...current, proposal]);
      setActiveProposalId(proposal.id);
      if (payload.photo) setPhoto(payload.photo);
      setResultSource(payload.resultSource ?? null);
      setZone(null);
      if (preparedEdits) { setDraftEdits([]); setReferences([]); setGlbReferences({}); setPlacementPreview(null); }
      setLastSaveSucceeded(payload.saved === true);
      if (payload.saved === false) setError("La génération a réussi, mais sa sauvegarde a échoué. Téléchargez cette image avant de quitter la page ; ne relancez pas une génération pour tenter de l’enregistrer.");
      setStatus("done");
      return { proposal, durationMs: Date.now() - startedAt, baseImage };
    } catch (redesignError) {
      setError(generationController.current?.signal.aborted ? "Génération annulée. Vérifiez l’historique avant de relancer si le traitement était déjà terminé." : redesignError instanceof Error && (redesignError.name === "TimeoutError" || redesignError.name === "AbortError") ? "Délai de 120 secondes dépassé. Cette IA a échoué. Réessayez explicitement pour lancer un nouvel appel." : redesignError instanceof Error ? redesignError.message : "Le redesign a échoué.");
      setStatus("failed");
      return null;
    } finally {
      generationController.current = null;
      guard.current.exit();
    }
  }, [photo, proposals, activeProposalId, composedPrompt, designBrief, zone, zoneAction, references, edits, ai, prepareGlbReferences]);

  const generate = useCallback(async (projectId: string) => { setComparison(null); await runGeneration(projectId); }, [runGeneration]);

  /** COMPARER 2 IA (point 12). DEUX appels réels, sur la même source, la même zone, le même produit
   *  et le même prompt — seul le modèle change. Le double coût est annoncé et confirmé AVANT, dans
   *  l'interface (voir PhotoRedesignForm) : ce n'est pas à cette fonction de le redemander, mais
   *  aucun appelant ne doit l'invoquer sans cette confirmation.
   *
   *  Si la première génération échoue, la seconde n'est PAS lancée : comparer un échec à un succès
   *  ne dit rien, et facturerait une génération pour rien. */
  const generateComparison = useCallback(async (projectId: string, modelB: string) => {
    setComparison(null);
    const source = activeImageFor(photo, proposals, activeProposalId);
    if (!source) return;
    const first = await runGeneration(projectId, { baseImage: source, ...(ai.model ? { model: ai.model } : {}) });
    if (!first) return;
    const second = await runGeneration(projectId, { baseImage: source, model: modelB });
    if (!second) return;
    setComparison({
      a: { proposalId: first.proposal.id, image: first.proposal.image, provider: first.proposal.providerName, model: first.proposal.model, durationMs: first.durationMs },
      b: { proposalId: second.proposal.id, image: second.proposal.image, provider: second.proposal.providerName, model: second.proposal.model, durationMs: second.durationMs },
    });
  }, [runGeneration, photo, proposals, activeProposalId, ai.model]);

  const selectProposal = useCallback((id: string | null) => { setActiveProposalId(id); setDraftEdits(current => current.map(e => ({ ...e, zone: null }))); setZone(null); setReferences(current => current.map(reference => ({ ...reference, zone: null }))); setPlacementPreview(null); }, []);

  const undo = useCallback(() => {
    const target = previousVersionId(proposals, activeProposalId);
    if (target === undefined) return;
    selectProposal(target);
  }, [proposals, activeProposalId, selectProposal]);

  return {
    designBrief, setDesignBrief, edits, setEdits,
    photo, savingPhoto, proposals, activeProposalId, activeImage, status, lastSaveSucceeded, error, prompt, setPrompt,
    actionIds, toggleAction, inspiration, setInspiration, composedPrompt,
    selectFile, generate, cancelGeneration, selectProposal, undo, canUndo: activeProposalId !== null,
    zone, zoneAction, setZone: (next) => { setZone(next); setReferences(current => current.length === 1 ? current.map(reference => ({ ...reference, zone: null })) : current); }, setZoneAction,
    ai, setAi, task, resultSource, generateComparison, comparison, glbReferences, glbPlacementPreview, glbCamera, setGlbCamera, previewProducts, preparingProducts,
    references, addUploadReference, addImportedReference, removeReference, setReferenceZone, clearReferences,
    selectedProducts, toggleProduct, removeProduct,
  };
}
