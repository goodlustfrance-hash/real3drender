"use client";
import { NO_GLB_FIDELITY_WARNING } from "@/lib/photo-redesign/product-glb-reference";
import type { PhotoGlbReference } from "@/lib/photo-redesign/types";
import { AiChoice, type AiChoiceValue } from "@/components/ai/AiChoice";
import { photoReferenceImageCount } from "@/lib/photo-redesign/types";
import { AiCompare, AiCompareResult } from "@/components/ai/AiCompare";
import Image from "next/image";
import { DragEvent, PointerEvent, useRef, useState } from "react";
import type { PhotoRedesignProposal } from "@/lib/projects/project-types";
import type { PhotoComparison, PhotoProductChoice, PhotoRedesignStatus } from "@/components/projects/use-photo-redesign";
import { OperationProgress } from "@/components/ui/OperationProgress";
import { PIPELINE_STEPS } from "@/lib/ui/operation-progress";
import { activeImageFor, downloadFileNameFor } from "@/lib/photo-redesign/photo-redesign-history";
import { PHOTO_INSPIRATIONS, PHOTO_STUDIO_ACTIONS } from "@/lib/photo-redesign/photo-redesign-actions";
import { PHOTO_INTENTS, photoIntentDescriptor, photoIntentStep, intentForZoneAction, type PhotoIntent } from "@/lib/photo-redesign/photo-intent";
import type { PhotoZone, PhotoZoneAction } from "@/lib/photo-redesign/photo-zone";
import { describePhotoZonePosition, zoneFromPointerDrag } from "@/lib/photo-redesign/photo-zone";
import type { AiTaskType } from "@/lib/ai-guard/model-capabilities";
import { STUDIO_MODE_HINTS, STUDIO_MODE_LABELS, type StudioMode } from "@/lib/workspace/studio-mode";
import type { ZoneHandle, ZoneTarget } from "@/lib/photo-redesign/photo-zone-edit";
import type { PhotoReferenceItem } from "@/components/projects/use-photo-redesign";
import { MAX_PHOTO_REFERENCES, REFERENCE_ORIGIN_LABELS } from "@/lib/photo-redesign/photo-references";
import { ZONE_HANDLES, ZONE_HANDLE_CURSOR, describeZoneSize, moveZone, resizeZone, scaleZone, zoneHandlePoint, zoneTargetAt } from "@/lib/photo-redesign/photo-zone-edit";
import { CatalogPickerPanel } from "@/components/catalog/CatalogPickerPanel";
import type { ImportedAsset } from "@/components/catalog/ImportFromDevice";

const STATUS_LABEL: Record<PhotoRedesignStatus, string> = { idle: "Générer", generating: "Génération en cours…", done: "Générer une nouvelle version", failed: "Réessayer" };

function formatProposalDate(iso: string): string { return new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }); }

type DragPoint = { x: number; y: number };
type ZoneGesture =
  | { kind: "draw"; start: DragPoint; current: DragPoint }
  | { kind: "move" | ZoneHandle; origin: DragPoint; last: DragPoint };

// Rayon de préhension d'une poignée. Au doigt il faut nettement plus large qu'au curseur : viser
// une poignée de 20 px est impossible en tactile (point 17, "ne simplement pas empiler la version
// desktop"). Les boutons Agrandir/Réduire du bandeau restent le chemin garanti sans drag précis.
const HANDLE_RADIUS_MOUSE = 15;
const HANDLE_RADIUS_TOUCH = 30;

/** Zone rectangulaire sur l'image ACTIVE — tracé ET édition (étape "REFONTE VISUELLE", point 2).
 *  Ce composant est la seule partie qui touche le DOM : il convertit des pixels de pointeur en
 *  fractions puis délègue à des fonctions pures déjà testées (zoneFromPointerDrag pour le tracé ;
 *  moveZone/resizeZone pour l'édition, photo-zone-edit.ts). Déplacer ou redimensionner met donc à
 *  jour la zone RÉELLEMENT envoyée au backend, pas un rectangle décoratif.
 *  Aucune segmentation IA : un simple rectangle, jamais un masque pixel réel (limite documentée).
 *  `disabled` pendant une génération : ni tracé ni édition tant qu'une réponse est en cours. */
function PhotoZoneOverlay({ src, alt, zone, drawing, onZoneDrawn, onZoneChange, disabled }: { src: string; alt: string; zone: PhotoZone | null; drawing: boolean; onZoneDrawn: (zone: PhotoZone | null) => void; onZoneChange: (zone: PhotoZone) => void; disabled: boolean }) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [imageAspect, setImageAspect] = useState<number | undefined>(undefined);
  const [gesture, setGesture] = useState<ZoneGesture | null>(null);
  const [hover, setHover] = useState<ZoneTarget>(null);

  const boundsOf = () => wrapperRef.current?.getBoundingClientRect() ?? null;
  const pointFromEvent = (event: PointerEvent<HTMLDivElement>): DragPoint | null => {
    const rect = boundsOf();
    if (!rect) return null;
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const fractionOf = (point: DragPoint, rect: DOMRect): DragPoint => ({ x: point.x / rect.width, y: point.y / rect.height });

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const rect = boundsOf();
    const point = pointFromEvent(event);
    if (!rect || !point) return;
    const radius = event.pointerType === "mouse" ? HANDLE_RADIUS_MOUSE : HANDLE_RADIUS_TOUCH;
    const target = drawing ? null : zoneTargetAt(zone, fractionOf(point, rect), rect, radius);
    if (!drawing && !target) return;
    // Sans ce preventDefault (et le draggable={false} sur l'image ci-dessous), appuyer puis
    // glisser SUR la photo démarre le glisser-déposer natif de l'image : le navigateur arrête
    // alors d'émettre pointermove/pointerup et la zone n'était jamais tracée. Défaut constaté au
    // navigateur — invisible en lecture de code et en test unitaire, puisque zoneFromPointerDrag
    // n'était tout simplement jamais appelée.
    event.preventDefault();
    wrapperRef.current?.setPointerCapture?.(event.pointerId);
    setGesture(target ? { kind: target, origin: point, last: point } : { kind: "draw", start: point, current: point });
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = boundsOf();
    const point = pointFromEvent(event);
    if (!rect || !point) return;
    if (!gesture) {
      if (!drawing && !disabled) setHover(zoneTargetAt(zone, fractionOf(point, rect), rect, event.pointerType === "mouse" ? HANDLE_RADIUS_MOUSE : HANDLE_RADIUS_TOUCH));
      return;
    }
    if (gesture.kind === "draw") { setGesture({ ...gesture, current: point }); return; }
    if (!zone) return;
    // Le delta est calculé depuis la POSITION PRÉCÉDENTE et appliqué à la zone courante : la zone
    // reste ainsi cohérente même quand une borne l'a arrêtée contre un bord de l'image.
    const deltaX = (point.x - gesture.last.x) / rect.width;
    const deltaY = (point.y - gesture.last.y) / rect.height;
    onZoneChange(gesture.kind === "move" ? moveZone(zone, deltaX, deltaY) : resizeZone(zone, gesture.kind, deltaX, deltaY));
    setGesture({ ...gesture, last: point });
  };

  const handlePointerUp = () => {
    if (gesture?.kind === "draw") {
      const rect = boundsOf();
      if (rect) onZoneDrawn(zoneFromPointerDrag(gesture.start, gesture.current, { width: rect.width, height: rect.height }));
    }
    setGesture(null);
  };

  const liveRect = gesture?.kind === "draw"
    ? { left: Math.min(gesture.start.x, gesture.current.x), top: Math.min(gesture.start.y, gesture.current.y), width: Math.abs(gesture.current.x - gesture.start.x), height: Math.abs(gesture.current.y - gesture.start.y) }
    : null;
  const activeTarget = gesture && gesture.kind !== "draw" ? gesture.kind : hover;
  const cursor = drawing ? "crosshair" : activeTarget === "move" ? "move" : activeTarget ? ZONE_HANDLE_CURSOR[activeTarget] : "default";

  return <div
    ref={wrapperRef}
    className={`photo-zone-wrapper${drawing ? " is-drawing" : ""}${zone && !drawing ? " is-editable" : ""}`}
    style={{ cursor, ...(imageAspect ? { aspectRatio: imageAspect } : {}) }}
    onPointerDown={handlePointerDown}
    onPointerMove={handlePointerMove}
    onPointerUp={handlePointerUp}
    onPointerCancel={handlePointerUp}
    onPointerLeave={() => { setHover(null); handlePointerUp(); }}
  >
    <Image src={src} alt={alt} width={960} height={640} unoptimized draggable={false} onLoad={event => { const image = event.currentTarget; if (image.naturalWidth && image.naturalHeight) setImageAspect(image.naturalWidth / image.naturalHeight); }} />
    {drawing && <div className="photo-zone-hint">Tracez un rectangle sur la zone à modifier</div>}
    {liveRect && <div className="photo-zone-rect" style={{ left: liveRect.left, top: liveRect.top, width: liveRect.width, height: liveRect.height }} />}
    {!liveRect && zone && <div className={`photo-zone-rect${drawing ? "" : " is-editable"}`} style={{ left: `${zone.x * 100}%`, top: `${zone.y * 100}%`, width: `${zone.width * 100}%`, height: `${zone.height * 100}%` }}>
      {!drawing && !disabled && ZONE_HANDLES.map((handle) => {
        const point = zoneHandlePoint(zone, handle);
        return <span
          key={handle}
          className={`photo-zone-handle photo-zone-handle-${handle}${activeTarget === handle ? " is-active" : ""}`}
          data-handle={handle}
          style={{ left: `${((point.x - zone.x) / zone.width) * 100}%`, top: `${((point.y - zone.y) / zone.height) * 100}%` }}
        />;
      })}
    </div>}
  </div>;
}

/** Formulaire de redesign photo — refondu à l'étape "CONSOLIDATION PRODUIT" (points 9-15) autour de
 *  DEUX gestes visuels : choisir ce qu'on veut modifier (grandes actions), et choisir des produits
 *  réels du catalogue (multi-sélection). Le champ libre n'est plus l'interface principale : il
 *  devient une précision facultative, et la demande réellement envoyée (`composedPrompt`) est
 *  affichée telle quelle sous le bouton — jamais une reformulation invisible. Partagé par le
 *  parcours de création (NewProjectForm) et le studio d'un projet photo déjà sauvegardé
 *  (PhotoStudio), entièrement piloté par usePhotoRedesign, jamais un second état. Chaque génération
 *  part de la version ACTIVE : "Annuler" déplace ce curseur sans jamais rien supprimer. */
export function PhotoRedesignForm({ projectId, onImported, onCancelGeneration, savingPhoto = false, preparingProducts = false, onPreviewProducts, glbReferences, glbPlacementPreview, glbCamera, onGlbCameraChange, ai, onAiChange, task, resultSource, mode, onModeChange, onCompare, comparison, photo, proposals, activeProposalId, status, error, prompt, onPromptChange, actionIds, onToggleAction, inspiration, onInspirationChange, composedPrompt, onSelectFile, onGenerate, onSelectProposal, onUndo, canUndo, zone, zoneAction, onZoneChange, onZoneActionChange, references, onAddUploadReference, onRemoveReference, onSetReferenceZone, selectedProducts, onToggleProduct }: {
  photo: string | null;
  proposals: PhotoRedesignProposal[];
  activeProposalId: string | null;
  status: PhotoRedesignStatus;
  error: string;
  prompt: string;
  onPromptChange: (value: string) => void;
  actionIds: string[];
  onToggleAction: (id: string) => void;
  inspiration: string | null;
  onInspirationChange: (value: string | null) => void;
  composedPrompt: string;
  onSelectFile: (file: File | undefined) => void;
  onGenerate: () => void;
  onSelectProposal: (id: string | null) => void;
  onUndo: () => void;
  canUndo: boolean;
  zone: PhotoZone | null;
  zoneAction: PhotoZoneAction;
  onZoneChange: (zone: PhotoZone | null) => void;
  onZoneActionChange: (action: PhotoZoneAction) => void;
  // Références multiples (ticket « PHOTO STUDIO MULTI-RÉFÉRENCES ») : UNE liste ordonnée, imports
  // et produits catalogue mêlés. `zoneTarget` désigne la référence dont on trace la zone — `null`
  // quand c'est la zone globale qui est en cours de tracé.
  onCancelGeneration?: () => void;
  savingPhoto?: boolean;
  preparingProducts?: boolean;
  onPreviewProducts?: () => void;
  glbReferences?: Record<string, PhotoGlbReference>;
  glbPlacementPreview?: string | null;
  glbCamera?: PhotoGlbReference["camera"];
  onGlbCameraChange?: (camera: PhotoGlbReference["camera"]) => void;
  references: PhotoReferenceItem[];
  onAddUploadReference: (file: File | undefined) => void;
  onRemoveReference: (key: string) => void;
  onSetReferenceZone: (key: string, zone: PhotoZone | null) => void;
  /** Vue « produits catalogue » de la liste, pour cocher/décocher dans le sélecteur. */
  selectedProducts: PhotoProductChoice[];
  onToggleProduct: (choice: PhotoProductChoice) => void;
  /** Choix de l'IA — le même objet que partout ailleurs dans le produit. */
  ai: AiChoiceValue;
  onAiChange: (value: AiChoiceValue) => void;
  /** Tâche déduite de la demande courante (zone + action + produit) : elle filtre les modèles. */
  task: AiTaskType;
  resultSource: "personal" | "platform" | null;
  mode: StudioMode;
  onModeChange: (mode: StudioMode) => void;
  /** Lance une comparaison 2 IA. Absent = la comparaison n'est pas proposée sur cet écran. */
  /** Projet courant : un import depuis l'appareil lui est rattaché côté serveur. */
  projectId?: string;
  /** Reçoit un fichier importé, déjà validé et stocké (voir ImportFromDevice). */
  onImported?: (asset: ImportedAsset) => void;
  onCompare?: (modelB: string) => void;
  comparison?: PhotoComparison | null;
}) {
  const [aiUnavailable, setAiUnavailable] = useState<string | null>("Vérification des IA disponibles…");
  const [zoneDrawing, setZoneDrawing] = useState(false);
  // Référence dont on trace/édite la zone. `null` = la zone GLOBALE (comportement historique).
  const [zoneTarget, setZoneTarget] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // SOURCE sur laquelle ouvrir le sélecteur (point 5 : « Mon appareil » est une entrée principale,
  // pas une sous-rubrique). Trois boutons, trois ouvertures directes — le sélecteur garde ses
  // onglets, on ne fait que choisir celui sur lequel il s'ouvre.
  const [pickerTab, setPickerTab] = useState<"common" | "user" | "device">("common");
  // INTENTION COURANTE (point 3). Elle démarre à `null` : le premier écran pose UNE question au lieu
  // d'afficher quatre boutons grisés. Exception : un raccourci d'entrée (`?action=`, voir
  // PHOTO_ENTRY_POINTS) a déjà coché une action rapide en amont — l'utilisateur a donc déjà exprimé
  // son intention ailleurs, et la redemander serait la lui faire dire deux fois.
  const [intent, setIntent] = useState<PhotoIntent | null>(() => {
    if (actionIds.length === 0) return null;
    return actionIds.includes("full-redesign") ? "redecorate" : intentForZoneAction(zoneAction);
  });
  const handleDrop = (event: DragEvent<HTMLLabelElement>) => { event.preventDefault(); onSelectFile(event.dataTransfer.files[0]); };
  const activeProposal = proposals.find((item) => item.id === activeProposalId) ?? null;
  const activeIndex = activeProposal ? proposals.findIndex((item) => item.id === activeProposalId) : -1;
  const activeImage = activeImageFor(photo, proposals, activeProposalId);
  // La demande est obligatoire SAUF si un produit est fourni (voir use-photo-redesign.ts, même
  // règle que le service côté serveur) : cocher une action OU choisir un produit suffit — écrire
  // un prompt n'est jamais nécessaire.
  const hasProduct = references.length > 0;
  const productActionConflict = references.length > 0 && zone && (zoneAction === "remove" || (zoneAction === "material" && references.some(r => r.hasModel)));
  const missingModelZone = references.some(r => r.hasModel && !r.zone && !zone);
  const referenceImageCount = photoReferenceImageCount({ zone: !!zone, zoneAction, references });
  // --- INTENTION : UNE SEULE FONCTION TRADUIT LE CLIC EN RÉGLAGES MOTEUR ------------------------
  //
  // Choisir « Remplacer un objet » doit suffire. C'est ici — et nulle part ailleurs — que cette
  // intention devient ce que le serveur comprend déjà : une action de zone, une action rapide
  // éventuelle, et l'ouverture immédiate du tracé quand une zone est attendue. L'utilisateur ne
  // règle jamais ces trois choses lui-même : il dit ce qu'il veut faire.
  const chooseIntent = (next: PhotoIntent) => {
    const descriptor = photoIntentDescriptor(next);
    setIntent(next);
    if (descriptor.zoneAction) onZoneActionChange(descriptor.zoneAction);
    // Les actions rapides deviennent le RÉSULTAT de l'intention, plus une liste à cocher soi-même :
    // on retire celles posées par l'intention précédente avant d'appliquer la nouvelle, sinon deux
    // consignes contradictoires partiraient ensemble (« supprime un élément » + « redessine tout »).
    const wanted = descriptor.actionId;
    for (const id of actionIds) if (id !== wanted) onToggleAction(id);
    if (wanted && !actionIds.includes(wanted)) onToggleAction(wanted);
    if (!descriptor.needsZone) {
      // « Redécorer toute la pièce » porte sur la pièce ENTIÈRE : garder une zone tracée
      // restreindrait silencieusement la transformation au rectangle, à l'inverse de ce qui est
      // annoncé. On la retire, et on le dit dans le texte de l'étape.
      if (zone) onZoneChange(null);
      setZoneDrawing(false);
    } else if (!zone) {
      // Zone attendue et aucune tracée : le mode tracé s'arme TOUT DE SUITE. C'est ce qui remplace
      // « cliquez sur Sélectionner une zone, puis choisissez une action » par un seul geste.
      setZoneTarget(null);
      setZoneDrawing(true);
    }
  };
  const openPicker = (tab: "common" | "user" | "device") => { setPickerTab(tab); setPickerOpen(true); };
  // L'ÉTAPE COURANTE EST CALCULÉE AILLEURS (photo-intent.ts, fonction pure et testée) : l'écran la
  // lit, il ne la déduit plus lui-même. C'est ce qui garantit qu'un bouton actif correspond toujours
  // à un envoi que le serveur accepte.
  const step = photoIntentStep({ intent, hasZone: Boolean(zone), productCount: references.length, style: inspiration, freeText: prompt });
  const canGenerate = !aiUnavailable && !preparingProducts && !productActionConflict && !missingModelZone && Boolean(activeImage) && step.canGenerate && (composedPrompt.trim().length > 0 || hasProduct) && status !== "generating";
  // POURQUOI « GÉNÉRER » EST GRIS. Deux des six verrous se disaient déjà (conflit produit/action,
  // zone de destination manquante) ; les quatre autres laissaient un bouton gris muet, c'est-à-dire
  // une impasse : rien à l'écran ne dit quoi faire pour en sortir. Chaque verrou porte maintenant sa
  // phrase, et c'est celle du PREMIER qui s'affiche — en donner six à la fois ne renseigne personne.
  const generateBlockedReason = !activeImage ? "Ajoutez d’abord une photo à modifier."
    : aiUnavailable ? aiUnavailable
    : preparingProducts ? "Préparation du modèle 3D en cours : la génération partira dès qu’il est prêt."
    : productActionConflict ? "Retirez les références produit, ou choisissez Changer / Ajouter."
    : missingModelZone ? "Définissez une zone de destination pour chaque produit 3D."
    // La phrase de l'ÉTAPE passe avant l'ancienne phrase fourre-tout : « Entourez l'objet à
    // remplacer » se comprend, « choisissez une action, une modification, un style ou un produit »
    // demande de deviner laquelle des quatre. L'ancienne reste en dernier recours.
    : !step.canGenerate && step.message ? step.message
    : composedPrompt.trim().length === 0 && !hasProduct ? "Choisissez une action sur la zone, une modification, un style ou un produit — ou écrivez votre demande."
    : null;
  const isGenerating = status === "generating";

  if (!photo) {
    return <>
      {error && <p role="alert" className="form-error">{error}</p>}
      {/* Produits déjà choisis avant même la photo (ticket « PARCOURS VENDEUR ») : un vendeur qui
         arrive depuis sa fiche produit doit VOIR que son produit l'a suivi, sinon la sélection est
         invisible et il la refait. Il ne manque plus que la pièce du client. */}
      {/* Style déjà choisi avant la photo (ticket « PARCOURS DESIGNER ») : les pastilles de style
         vivent dans le panneau de pilotage, qui n'apparaît qu'une fois la photo posée — sans cette
         ligne, un designer arrivé depuis une direction artistique ne voyait AUCUNE trace de son
         choix et le refaisait. */}
      {inspiration && <p className="photo-product-note" data-testid="preselected-style">Style choisi : <strong>{inspiration}</strong>. Ajoutez la photo de l&apos;espace pour l&apos;appliquer.</p>}
      {references.length > 0 && <div className="photo-selection" data-testid="preselected-products">
        <p className="photo-block-title">Vos produits ({references.length}/{MAX_PHOTO_REFERENCES})</p>
        {references.some(ref => !ref.hasModel && !glbReferences?.[ref.key]) && <p data-testid="no-3d-warning" style={{ whiteSpace: "pre-line" }}>{NO_GLB_FIDELITY_WARNING}</p>}
        <ul className="photo-selection-list">
          {references.map((reference) => (
            <li key={reference.key} className="photo-selection-item">
              <strong>{reference.name}</strong>
              <small>{REFERENCE_ORIGIN_LABELS[reference.origin]}</small>
            </li>
          ))}
        </ul>
        <p className="photo-product-note">Il ne manque que la photo de la pièce du client.</p>
      </div>}
      <label className="upload-zone photo-upload-zone" htmlFor="photo-file" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
        <div><span className="upload-icon">↑</span><h3>{savingPhoto ? "Enregistrement de votre photo…" : "Déposez votre photo ici"}</h3><p>Glissez-déposez ou cliquez pour parcourir · JPG, PNG ou WebP</p></div>
        <input disabled={savingPhoto} id="photo-file" type="file" accept=".jpg,.jpeg,.png,.webp" hidden onChange={(event) => { onSelectFile(event.target.files?.[0]); event.target.value = ""; }} />
      </label>
    </>;
  }

  // Point 11 : l'écran est recomposé en DEUX colonnes — la scène (photo originale, version active,
  // zone, édition de zone) à gauche, le panneau de pilotage (actions visuelles, catalogue,
  // sélection, style, consigne facultative, génération) à droite. Le champ libre n'est plus
  // qu'un élément parmi d'autres, en bas du panneau. La logique Catalogue → Photo Studio n'est pas
  // reconstruite : seuls le placement et la hiérarchie changent.
  // Les deux colonnes (scène collante + panneau de pilotage) vivent dans leur PROPRE grille, et
  // l'historique en dessous : la scène en `position: sticky` restait sinon épinglée en haut de la
  // fenêtre pendant que l'historique remontait sous elle — les vignettes passaient littéralement
  // derrière la photo (chevauchement visible au défilement).
  return <div className="photo-studio-body photo-studio-split">
    <div className="photo-studio-columns">
    <div className="photo-stage">
    <div className="photo-toolbar">
      <button type="button" className="button button-secondary button-quiet" disabled={!canUndo} onClick={onUndo}>↩ Annuler</button>
      {activeImage && <a className="button button-secondary button-quiet" href={activeImage} download={downloadFileNameFor(activeImage, activeProposal ? `real3drender-version-${activeIndex + 1}` : "real3drender-original")}>⬇ Télécharger</a>}
      {/* Une seule entrée en haut : tracer. Une fois la zone posée, tout se pilote depuis son
         propre bandeau (Agrandir / Réduire / Redessiner / Supprimer), au plus près du rectangle. */}
      <button type="button" className={`button button-secondary button-quiet${zoneDrawing && zoneTarget === null ? " is-active" : ""}`} disabled={isGenerating} onClick={() => { if (zone) onZoneChange(null); setZoneTarget(null); setZoneDrawing((current) => !(current && zoneTarget === null)); }}>▢ {zone ? "Redessiner la zone" : "Sélectionner une zone"}</button>
      <label className="button button-secondary button-quiet photo-product-upload" data-testid="add-reference">↑ Ajouter une photo de référence<input type="file" accept=".jpg,.jpeg,.png,.webp" hidden disabled={isGenerating || references.length >= MAX_PHOTO_REFERENCES} onChange={(event) => { onAddUploadReference(event.target.files?.[0]); event.target.value = ""; }} /></label>
      {/* Mode Simple / Pro (points 15-16), le même réglage que le Studio 3D : il ne retire aucune
         fonction, il ouvre ou ferme le détail du choix de l'IA. */}
      <div className="studio-mode-switch photo-mode-switch" role="group" aria-label="Niveau d'interface">
        {(["simple", "pro"] as StudioMode[]).map((value) => (
          <button key={value} type="button" data-mode={value} className={`studio-mode-choice${mode === value ? " is-active" : ""}`} aria-pressed={mode === value} title={STUDIO_MODE_HINTS[value]} onClick={() => onModeChange(value)}>{STUDIO_MODE_LABELS[value]}</button>
        ))}
      </div>
    </div>

    {zoneDrawing && zoneTarget !== null && <p className="photo-product-note" role="status">Tracez sur la photo la zone de destination de « {references.find((item) => item.key === zoneTarget)?.name} ». Les autres références gardent la leur.</p>}

    <div className="photo-compare">
      <div className="photo-compare-pane">
        <p className="eyebrow">Original</p>
        <Image src={photo} alt="Photo originale de la pièce" width={960} height={640} unoptimized className="photo-compare-image" style={{ aspectRatio: "auto", objectFit: "contain" }} />
      </div>
      <div className="photo-compare-pane">
        <p className="eyebrow">{activeProposal ? `Version ${activeIndex + 1}` : "Version active — photo originale"}</p>
        {activeProposal?.productIntegration?.length ? <p role="status" className="photo-product-note">Intégration à vérifier : contrôlez l’absence de doublon, le placement et le contact au sol.</p> : null}
        {/* LE CADRAGE A CHANGÉ. Un modèle d'image rend dans ses propres formats : quand le sien ne
           correspond pas à celui de la photo, une partie de la pièce a été coupée. On ne peut pas
           la rendre — mais on ne va pas la laisser disparaître en silence. */}
        {activeProposal?.framingChanged ? <p role="status" data-testid="framing-changed" className="edit-rejected">Cadrage modifié par l’IA : votre photo fait {activeProposal.framingChanged.source} px, cette version {activeProposal.framingChanged.result} px. Une partie de la pièce a été recadrée. Comparez avec l’original avant de la retenir.</p> : null}
        {activeImage && <PhotoZoneOverlay src={activeImage} alt={activeProposal ? `Version ${activeIndex + 1} : ${activeProposal.prompt}` : "Photo originale de la pièce"} zone={zoneTarget ? references.find((item) => item.key === zoneTarget)?.zone ?? null : zone} drawing={zoneDrawing} onZoneDrawn={(drawn) => { if (zoneTarget) { if (drawn) onSetReferenceZone(zoneTarget, drawn); setZoneTarget(null); } else onZoneChange(drawn); setZoneDrawing(false); }} onZoneChange={(next) => { if (zoneTarget) onSetReferenceZone(zoneTarget, next); else onZoneChange(next); }} disabled={isGenerating} />}
      </div>
    </div>

    {/* Bandeau d'édition de la zone (point 2). Les trois actions sont écrites en toutes lettres —
       aucune ne dépend d'un drag précis, ce qui les rend utilisables au doigt comme au curseur. */}
    {zone && <div className="photo-zone-toolbar">
      <div className="photo-zone-summary">
        <span className="photo-zone-badge">Zone sélectionnée : {describePhotoZonePosition(zone)}</span>
        <span className="photo-zone-size">{describeZoneSize(zone)}</span>
      </div>
      <div className="photo-zone-edit">
        <span className="photo-zone-edit-hint">{zoneDrawing ? "Tracez la nouvelle zone sur la photo" : "Glissez la zone pour la déplacer, ses poignées pour la redimensionner"}</span>
        <div className="photo-zone-edit-actions">
          <button type="button" className="button button-secondary button-quiet" disabled={isGenerating} onClick={() => onZoneChange(scaleZone(zone, 1.2))} aria-label="Agrandir la zone">＋ Agrandir</button>
          <button type="button" className="button button-secondary button-quiet" disabled={isGenerating} onClick={() => onZoneChange(scaleZone(zone, 0.8))} aria-label="Réduire la zone">－ Réduire</button>
          <button type="button" className={`button button-secondary button-quiet photo-zone-redraw${zoneDrawing ? " is-active" : ""}`} disabled={isGenerating} onClick={() => { onZoneChange(null); setZoneDrawing(true); }}>✎ Redessiner</button>
          <button type="button" className="button button-secondary button-quiet photo-zone-delete" disabled={isGenerating} onClick={() => { onZoneChange(null); setZoneDrawing(false); }}>🗑 Supprimer la zone</button>
        </div>
      </div>
    </div>}
    </div>

    <div className="photo-controls">
      {/* ÉTAPE 1 — L'INTENTION (ticket « LIVRAISON PRODUIT », point 3).
         AVANT : deux listes posaient la même question dans deux vocabulaires — « Action sur la
         zone » (quatre boutons GRISÉS tant qu'aucun rectangle n'était tracé, accompagnés d'une
         phrase disant qu'ils ne servaient à rien) et « Que voulez-vous modifier ? » (neuf phrases à
         cocher). Le premier écran d'un produit de retouche commençait par des commandes mortes.
         MAINTENANT : une question, cinq réponses, aucune désactivée. Choisir suffit — la traduction
         en action de zone, en action rapide et en armement du tracé se fait dans chooseIntent(),
         jamais par l'utilisateur. Les neuf actions rapides ne disparaissent pas : elles descendent
         en mode Pro, où le détail est chez lui (point 29). */}
      <div className="photo-actions-block" data-section="intent">
        <p className="photo-block-title">Que voulez-vous modifier ?</p>
        <div className="photo-action-grid">
          {PHOTO_INTENTS.map((id) => {
            const descriptor = photoIntentDescriptor(id);
            return <button key={id} type="button" data-intent={id} className={`photo-action${intent === id ? " is-active" : ""}`} disabled={isGenerating} onClick={() => chooseIntent(id)}>
              <span className="photo-action-icon" aria-hidden="true">{descriptor.icon}</span>
              <strong>{descriptor.label}</strong>
              <small>{descriptor.hint}</small>
            </button>;
          })}
        </div>
      </div>

      {/* ÉTAPES SUIVANTES (point 30 : « ÉTAPE 1 / ÉTAPE 2 / ÉTAPE 3 quand nécessaire »).
         Un seul bloc, qui ne montre QUE ce que l'intention courante réclame. Le rang et le total
         viennent de photoIntentSteps() — jamais d'un nombre écrit en dur qui se désynchroniserait
         du parcours réel. */}
      {intent && <div className="photo-actions-block" data-section="intent-step">
        {step.index !== null && step.total !== null && step.total > 1
          && <p className="eyebrow" data-field="step-counter">Étape {step.index} sur {step.total}</p>}
        {step.message && <p className="photo-block-title" data-field="step-message">{step.message}</p>}
        {step.id === "ready" && <p className="photo-block-title" data-field="step-ready">Tout est prêt. Lancez la génération.</p>}

        {/* DÉSIGNATION — le mot « masque » n'apparaît nulle part (point 4). On entoure un objet. */}
        {photoIntentDescriptor(intent).needsZone && <button type="button" data-field="draw-zone" className={`button button-secondary button-quiet${zoneDrawing && zoneTarget === null ? " is-active" : ""}`} disabled={isGenerating} onClick={() => { if (zone) onZoneChange(null); setZoneTarget(null); setZoneDrawing(true); }}>
          {zone ? "▢ Entourer autrement" : "▢ Entourer sur la photo"}
        </button>}

        {/* LES TROIS SOURCES, AU MÊME NIVEAU (points 5 et 26). « Mon appareil » n'est pas rangé
           derrière un sous-menu : c'est un bouton comme les deux autres, et il ouvre le sélecteur
           DÉJÀ positionné dessus. Le sélecteur lui-même n'est pas reconstruit — il garde ses
           onglets, son catalogue et son import. */}
        {photoIntentDescriptor(intent).needsProduct && <div className="photo-action-grid" data-section="product-sources">
          <button type="button" data-source="common" className="photo-action" disabled={isGenerating} onClick={() => openPicker("common")}>
            <span className="photo-action-icon" aria-hidden="true">▧</span><strong>Collection Real3DRender</strong><small>Notre catalogue de produits</small>
          </button>
          <button type="button" data-source="user" className="photo-action" disabled={isGenerating} onClick={() => openPicker("user")}>
            <span className="photo-action-icon" aria-hidden="true">☰</span><strong>Mes produits</strong><small>Votre bibliothèque</small>
          </button>
          {projectId && onImported && <button type="button" data-source="device" className="photo-action" disabled={isGenerating} onClick={() => openPicker("device")}>
            <span className="photo-action-icon" aria-hidden="true">↑</span><strong>Mon appareil</strong><small>Photo, appareil photo ou modèle 3D</small>
          </button>}
        </div>}

        {/* STYLE — affiché là où il est demandé, pas dans un bloc lointain. « Redécorer » l'exige,
           « Modifier » l'accepte comme alternative à une phrase écrite. */}
        {(intent === "redecorate" || intent === "modify") && <div className="catalog-filters" data-section="intent-style">
          {PHOTO_INSPIRATIONS.map((label) => <button key={label} type="button" data-style={label} className={`catalog-filter${inspiration === label ? " is-active" : ""}`} disabled={isGenerating} onClick={() => onInspirationChange(inspiration === label ? null : label)}>{label}</button>)}
        </div>}

        {/* L'ARCHITECTURE EST PRÉSERVÉE, ET C'EST DIT (point 7). Ce n'est PAS une case à cocher :
           l'instruction envoyée au fournisseur préserve la géométrie, les ouvertures, la
           perspective et le cadrage de façon INCONDITIONNELLE (voir FIDELITY_PREAMBLE_HEAD,
           photo-redesign-instruction.ts), et aucun chemin ne permet de la désactiver. Afficher une
           case cochée mais sans effet serait un bouton fantôme de plus ; on énonce donc la règle
           réelle, à l'endroit où elle rassure — au moment de redécorer toute la pièce. */}
        {intent === "redecorate" && <p className="edit-hint" data-field="architecture-preserved">Architecture préservée : murs, ouvertures, volumes, plafond et cadrage restent ceux de votre photo. Mobilier, matières, luminaires, plantes et ambiance sont repris.</p>}
      </div>}

      {/* `key={pickerTab}` : cliquer « Mon appareil » alors que le sélecteur est DÉJÀ ouvert sur la
         collection ne faisait rien — `initialTab` n'est lu qu'au montage, et le panneau restait sur
         son onglet. Changer de source le remonte donc sur la bonne, ce qui est exactement ce que
         l'utilisateur demande en cliquant une AUTRE source. Constaté au navigateur. */}
      {pickerOpen && <CatalogPickerPanel key={pickerTab} initialTab={pickerTab} selected={selectedProducts} onToggle={onToggleProduct} onClose={() => setPickerOpen(false)} projectId={projectId} onImported={onImported} />}

      {/* Mes références (ticket « PHOTO STUDIO MULTI-RÉFÉRENCES ») : UNE liste ordonnée, imports et
         produits catalogue mêlés. Chaque ligne montre sa miniature, son nom, son ORIGINE réelle,
         son bouton de retrait et sa propre zone — visible en permanence, pas seulement quand le
         sélecteur est ouvert. */}
      {references.length > 0 && <div className="photo-selection" data-testid="reference-list">
        <p className="photo-block-title">Mes références ({references.length}/{MAX_PHOTO_REFERENCES})</p>
        {references.some(ref => !ref.hasModel && !glbReferences?.[ref.key]) && <p data-testid="no-3d-warning" style={{ whiteSpace: "pre-line" }}>{NO_GLB_FIDELITY_WARNING}</p>}
        {glbCamera && onGlbCameraChange && <details><summary>Perspective du produit 3D</summary>
          <p>Réglez la vue selon la photo cible. Une photo seule ne détermine pas automatiquement la caméra ni l&apos;échelle de la pièce.</p>
          {(["azimuth", "elevation", "fov"] as const).map(key => <label key={key}>{({ azimuth: "Orientation", elevation: "Plongée", fov: "Champ de vision" })[key]} (°)<input type="number" min={key === "fov" ? 10 : key === "elevation" ? -80 : -180} max={key === "fov" ? 100 : key === "elevation" ? 80 : 180} value={glbCamera[key]} onChange={e => onGlbCameraChange({ ...glbCamera, [key]: Number(e.target.value) })} /></label>)}
          {onPreviewProducts && <button type="button" disabled={isGenerating || preparingProducts} onClick={onPreviewProducts}>{preparingProducts ? "Préparation du modèle 3D…" : "Prévisualiser le produit 3D (sans IA)"}</button>}
        </details>}
        {glbPlacementPreview && <figure data-testid="glb-placement-preview"><figcaption>Aperçu du placement — avant retrait de l’ancien objet. Ajustez la zone et la perspective avant de générer.</figcaption><Image unoptimized width={1024} height={1024} src={glbPlacementPreview} alt="Placement du modèle 3D dans la photo avant retouche" style={{ width: "100%", height: "auto" }} /></figure>}
        {Object.entries(glbReferences ?? {}).map(([key, ref]) => <figure key={key} data-testid="glb-reference"><figcaption>Référence 3D et silhouette — {ref.dimensions.width} × {ref.dimensions.depth} × {ref.dimensions.height} m</figcaption><Image unoptimized height={220} src={ref.rgb} alt="Rendu du modèle 3D réel utilisé" width={220} /><Image unoptimized height={220} src={ref.silhouette} alt="Silhouette du modèle 3D réel utilisée" width={220} /></figure>)}
        <div className="photo-selection-list">
          {references.map((reference, index) => (
            <div key={reference.key} className="photo-selection-item" data-reference={reference.key}>
              {reference.thumbnail || reference.image
                ? <Image src={(reference.thumbnail ?? reference.image) as string} alt="" width={56} height={56} unoptimized className="photo-selection-thumb" />
                : <span className="photo-selection-thumb" aria-hidden="true" />}
              <div className="photo-selection-body">
                <strong>{index + 1}. {reference.name}</strong>
                <small>{REFERENCE_ORIGIN_LABELS[reference.origin]}{reference.category ? ` · ${reference.category}` : ""}</small>
                <span className="photo-reference-zone">
                  {reference.zone
                    ? <>Zone : {describePhotoZonePosition(reference.zone)} · {describeZoneSize(reference.zone)}</>
                    : <>{reference.hasModel ? (zone ? "Zone sélectionnée dans la photo" : "Zone à définir pour ce modèle 3D") : "Placement automatique"}</>}
                </span>
                <span className="photo-reference-actions">
                  <button type="button" className="button button-secondary button-quiet" data-action="zone" disabled={isGenerating} onClick={() => { onSetReferenceZone(reference.key, null); setZoneTarget(reference.key); setZoneDrawing(true); }}>
                    {reference.zone ? "Redessiner sa zone" : "Définir sa zone"}
                  </button>
                  {reference.zone && <button type="button" className="button button-secondary button-quiet" data-action="clear-zone" disabled={isGenerating} onClick={() => { onSetReferenceZone(reference.key, null); if (zoneTarget === reference.key) { setZoneTarget(null); setZoneDrawing(false); } }}>Retirer sa zone</button>}
                </span>
              </div>
              <button type="button" className="photo-selection-remove" data-action="remove" aria-label={`Retirer ${reference.name}`} onClick={() => { onRemoveReference(reference.key); if (zoneTarget === reference.key) { setZoneTarget(null); setZoneDrawing(false); } }}>✕</button>
            </div>
          ))}
        </div>
        <p className="page-description photo-note">Les images réelles de ces références sont envoyées au fournisseur : forme, couleur, matière et proportions sont préservées au maximum. Un modèle 3D nécessite une zone de destination ; sa géométrie et ses couleurs sont compositées depuis le rendu réel. Les références photographiques restent interprétées par l’IA.</p>
      </div>}

      {/* RÉGLAGES AVANCÉS — MODE PRO UNIQUEMENT (point 29 : le mode Simple ne montre que ce qui sert
         à l'étape en cours). Rien n'est retiré du produit : le style libre hors intention et les
         neuf actions rapides restent accessibles, mais à l'étage où le détail est chez lui. En mode
         Simple, le style est demandé par l'étape qui en a besoin, et les actions rapides sont le
         RÉSULTAT de l'intention choisie. */}
      {mode === "pro" && <div className="photo-actions-block" data-section="advanced">
        <p className="photo-block-title">Style (facultatif)</p>
        <div className="catalog-filters">
          {PHOTO_INSPIRATIONS.map((label) => <button key={label} type="button" className={`catalog-filter${inspiration === label ? " is-active" : ""}`} onClick={() => onInspirationChange(inspiration === label ? null : label)}>{label}</button>)}
        </div>
        <p className="photo-block-title">Consignes complémentaires</p>
        <div className="photo-action-grid">
          {PHOTO_STUDIO_ACTIONS.map((action) => (
            <button key={action.id} type="button" data-quick-action={action.id} className={`photo-action${actionIds.includes(action.id) ? " is-active" : ""}`} disabled={isGenerating} onClick={() => onToggleAction(action.id)}>
              <span className="photo-action-icon" aria-hidden="true">{action.icon}</span>
              <strong>{action.label}</strong>
              <small>{action.hint}</small>
            </button>
          ))}
        </div>
      </div>}

      <div className="field"><label htmlFor="photo-prompt">Décrivez éventuellement votre demande… (facultatif)</label>
        <textarea id="photo-prompt" rows={2} placeholder={zone ? "ex. parquet chêne clair à lames larges" : "ex. bois naturel, travertin, lumière indirecte"} value={prompt} onChange={(event) => onPromptChange(event.target.value)} />
      </div>

      {error && <p role="alert" className="upload-error">{error}</p>}
      {/* CHOIX DE L'IA (points 7 à 10, 13). Le même composant que le Render Studio et Décorer :
         en mode Simple, une ligne « Recommandée pour cette tâche » ; en mode Pro, le fournisseur,
         le modèle et ses capacités — filtrés sur ce que la tâche courante exige RÉELLEMENT. Photo
         Studio n'offrait jusqu'ici aucun choix : le fournisseur était imposé par la configuration
         plateforme. Le bloc de coût est porté par ce composant, il n'est plus dupliqué ici. */}
      <AiChoice referenceImageCount={referenceImageCount} capability="photo-redesign" task={task} mode={mode} value={ai} onChange={onAiChange} resultSource={resultSource} onAvailabilityChange={setAiUnavailable} />
      {/* COMPARER 2 IA (point 12) : mode Pro uniquement, et jamais sans confirmation explicite du
         double coût — la confirmation vit dans AiCompare, qui ne montre le bouton de lancement
         qu'une fois donnée. */}
      {mode === "pro" && onCompare && <AiCompare referenceImageCount={referenceImageCount} capability="photo-redesign" task={task} provider={ai.provider} modelA={ai.model} disabled={!canGenerate} onRun={onCompare} />}
      {productActionConflict && <p role="status">Retirez les références produit pour supprimer un objet ou modifier une surface, ou choisissez Changer / Ajouter pour intégrer le produit.</p>}
      {missingModelZone && <p role="status">Définissez une zone de destination pour chaque produit 3D avant de générer.</p>}
      <button type="button" className="button button-primary button-lg" disabled={!canGenerate} onClick={onGenerate} title={generateBlockedReason ?? undefined}>{selectedProducts.length > 0 && status === "idle" ? "Générer avec cette sélection" : STATUS_LABEL[status]}</button>
      {/* La raison s'affiche SOUS le bouton, jamais seulement dans un `title` : le verrou qui reste
          le plus souvent (« ni action, ni produit, ni demande ») n'est pas devinable. Les deux
          verrous déjà expliqués ci-dessus ne se répètent pas ici. */}
      {generateBlockedReason && !productActionConflict && !missingModelZone
        && <p className="panel-hint" data-field="generate-blocked-reason">{generateBlockedReason}</p>}
      {/* Le fournisseur d'image ne renvoie AUCUN avancement pendant la génération : on montre donc
         ce qui est vrai — le temps écoulé et les étapes réelles du traitement — jamais un
         pourcentage inventé (ticket « PROGRESSION RÉELLE »). */}
      {isGenerating && onCancelGeneration && <button type="button" className="button button-secondary" onClick={onCancelGeneration}>Annuler la génération</button>}
      {isGenerating && <OperationProgress label="Génération de votre version" steps={PIPELINE_STEPS.photoRedesign} note="Comptez de quelques secondes à deux minutes. Laissez cette page ouverte : la nouvelle version s'affichera ici." compact />}
      {comparison && <AiCompareResult a={comparison.a} b={comparison.b} />}
      {composedPrompt.trim().length > 0 && <p className="photo-composed">Demande envoyée : <em>{composedPrompt}</em></p>}
      <p className="page-description photo-note">Comparez le résultat à la photo originale avant de le retenir. {zone ? "La retouche cible la zone sélectionnée. Pour un produit 3D, son rendu est intégré directement et la photo hors zone est conservée." : "La retouche concerne le mobilier, la décoration, les matériaux et l’ambiance ; la conservation de la pièce doit être vérifiée."}</p>
    </div>
    </div>

    {proposals.length > 0 && <div className="photo-history">
      <p className="eyebrow">Historique des versions</p>
      <div className="photo-history-grid">
        <button type="button" className={`photo-history-item${activeProposalId === null ? " is-active" : ""}`} onClick={() => onSelectProposal(null)}>
          <Image src={photo} alt="Photo originale" width={160} height={120} unoptimized className="photo-history-thumb" />
          <span className="photo-history-prompt">Original</span>
        </button>
        {proposals.map((proposal, index) => <button key={proposal.id} type="button" className={`photo-history-item${proposal.id === activeProposalId ? " is-active" : ""}`} onClick={() => onSelectProposal(proposal.id)}>
          <Image src={proposal.image} alt={proposal.prompt} width={160} height={120} unoptimized className="photo-history-thumb" />
          <span className="photo-history-prompt">Version {index + 1}{proposal.zone ? " (zone)" : ""}{proposal.product ? " (produit importé)" : ""} — {proposal.prompt || "sans consigne"}</span>
          {/* Étape point 15 : ce qui a réellement servi à produire cette version — noms des
             produits catalogue utilisés, jamais reconstitués après coup. */}
          {/* Ce qui a RÉELLEMENT servi à produire cette version : ordre, identité, origine et zone
             de chaque référence — relus des métadonnées persistées, jamais reconstitués après
             coup. Aucune image n'y est stockée (voir photo-redesign-handler.ts). */}
          {proposal.products && proposal.products.length > 0 && <span className="photo-history-products">{proposal.products.map((item, position) => `${position + 1}. ${item.name} (${REFERENCE_ORIGIN_LABELS[item.source]}${item.zone ? ", zone" : ""})`).join(" · ")}</span>}
          <span className="photo-history-products">{proposal.providerName ? `Généré avec ${proposal.providerName} — ${proposal.model ?? "modèle non renseigné"}` : "IA non renseignée pour cette ancienne version"}{proposal.resolution ? ` · ${proposal.resolution}` : ""}{proposal.referenceImageCount !== undefined ? ` · ${proposal.referenceImageCount} références` : ""}{proposal.durationMs !== undefined ? ` · ${(proposal.durationMs / 1000).toFixed(1)} s` : ""}{proposal.costUsd !== undefined ? ` · ${proposal.costUsd.toFixed(4)} USD` : ""}</span>
          {proposal.productIntegration?.length ? <span className="photo-history-products">Géométrie du modèle 3D conservée par intégration de son rendu.</span> : null}
          <span className="photo-history-date">{formatProposalDate(proposal.createdAt)}</span>
        </button>)}
      </div>
    </div>}
  </div>;
}
