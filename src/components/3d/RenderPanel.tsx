"use client";
import { RenderGenerationConfirm } from "./RenderGenerationConfirm";
import { RenderingModeSelector, type RenderingMode } from "./RenderingModeSelector";
import { useTranslations } from "@/components/i18n/LanguageProvider";

/* eslint-disable @next/next/no-img-element -- Authenticated comparison images and in-memory Studio captures must use their exact bytes. */
import { Icon } from "@/components/ui/Icon";
import { ProjectIdeas } from "@/components/projects/ProjectIdeas";
import styles from "./RenderWorkspace.module.css";
import { RenderReviewCard, RenderComparison } from "./RenderReviewCard";
import { RenderDelivery } from "./RenderImageViewer";
import { renderReviewStatus, usableFaithfulRender } from "@/lib/render/render-review";
import { ProfessionalRenderControls } from "./ProfessionalRenderControls";
import { useCallback, useEffect, useState } from "react";
import type { RenderQuality } from "@/lib/render/types";
import type { RenderMetadata } from "@/lib/render/render-store";
import type { CameraPresetTemplate } from "@/lib/3d/camera-catalog";
import { SEASON_PRESETS } from "@/lib/3d/season-catalog";
import { AMBIANCE_PRESETS, type AmbianceChoice } from "@/lib/3d/ambiance-presets";
import { StagingPicker } from "./StagingPicker";
import { AiChoice, type AiChoiceValue } from "@/components/ai/AiChoice";
import type { StudioMode } from "@/lib/workspace/studio-mode";
import { OperationProgress } from "@/components/ui/OperationProgress";
import { PIPELINE_STEPS } from "@/lib/ui/operation-progress";
import { ServerRenderCard } from "./ServerRenderCard";
import { FaithfulRenderCard } from "./FaithfulRenderCard";
import { TourVideoCard, type TourVideoControl } from "./TourVideoCard";
import type { ComponentProps } from "react";

export type RenderPanelStatus = "idle" | "loading" | "done" | "review" | "failed";

const VIEW_GROUPS: Array<CameraPresetTemplate["group"]> = ["Vues générales", "Façades", "Intérieur", "Extérieur"];
const AMBIANCE_GROUPS: Array<AmbianceChoice["group"]> = ["Intérieur", "Extérieur"];

// UX du bouton "Rendu réaliste" (étape "ImageRenderProvider", point 8 ; historique ajouté étape
// "FINITION DU WORKFLOW CORE", point 2) : deux choix visuels (Aperçu/Haute qualité), un seul bouton
// d'action, aucun champ technique. Le résultat s'affiche directement dans ce même panneau — jamais
// une seconde page ni un rechargement. L'historique réutilise le RenderStore existant (GET
// .../renders, GET .../renders/[renderId] pour les miniatures/le téléchargement) — jamais un second
// système de stockage.
//
// Étape "PASSE CIBLÉE STUDIO 3D" (points 4 et 6) : le panneau porte désormais le CHOIX DE LA VUE.
// Le point de vue fixe l’orientation ; SceneCapture applique ensuite le choix de cadrage
// (vue actuelle ou projet entier avec marge) au RGB, aux guides et au masque ensemble.
// Étape "FINITION RENDU + CLÉS API UTILISATEURS" (points 2 et 4) : le panneau porte désormais la
// chaîne COMPLÈTE demandée — Vue → Paysage → Saison → Ambiance → Source IA → Provider → Modèle →
// Qualité → Générer. Saison et Ambiance ne sont pas dupliquées ici : ce sont les MÊMES réglages que
// le panneau Lumière (mêmes catalogues, mêmes callbacks remontant au même SceneEdits) — les
// afficher aussi dans le Render Studio évite d'avoir à quitter l'écran de rendu pour les changer,
// mais il n'existe toujours qu'un seul état.
export function RenderPanel({ serverRender, framingControl, mockup, selectionRetouch, localRender, tourVideo, onCancel, basePrompt, architectureValidation, evidenceJobId, comparison, projectId, status, quality, onQualityChange, onGenerate, onEditRender, versions, activeRenderId, onSelectVersion, image, error, disabledReason, views, activeViewId, activeViewName, onSelectView, onRecenter, onSaveView, onClose, onCreateVideo, onUseForVideo, activeSeasonId, onPickSeason, activeAmbianceId, onPickAmbiance, stagingId, onStagingChange, mode, ai, onAiChange, resultSource }: {
  framingControl?: { whole: boolean; available: boolean; onChange: (value: boolean) => void; onPreview: () => void; preview: string | null; busy: boolean; error: string | null };
  mockup?: {enabled:boolean;onExport:()=>void};
  selectionRetouch?: { label: string | null; enabled: boolean; onChange: (enabled: boolean) => void };
  localRender?: ComponentProps<typeof FaithfulRenderCard>;
  /** La vidéo de visite filmée depuis la maquette, sans fournisseur IA. */
  tourVideo?: TourVideoControl;
  serverRender?: ComponentProps<typeof ServerRenderCard>;
  basePrompt: string;
  architectureValidation?: import("@/lib/render/shadow-validation").ArchitectureValidation | null;
  evidenceJobId?: string | null;
  comparison?: import("@/lib/render/geometry-validation").GeometryComparison | null;
  projectId?: string;
  status: RenderPanelStatus;
  quality: RenderQuality;
  onQualityChange: (quality: RenderQuality) => void;
  onGenerate: (prompt: string) => void;
  /** Interrompt la génération en cours. Absent = l'écran n'en propose pas l'annulation. */
  onCancel?: () => void;
  /** « Modifier ce rendu » (points 18 à 20) : relance une génération EN PARTANT du rendu choisi,
   *  avec l'instruction saisie. L'architecture reste verrouillée par le snapshot de la scène. */
  onEditRender: (baseRenderId: string, instruction: string, prompt: string) => void;
  versions: Array<{ id: string; image: string; basedOn: string | null; instruction: string | null; createdAt: string }>;
  activeRenderId: string | null;
  onSelectVersion: (version: { id: string; image: string }) => void;
  image: string | null;
  error: string | null;
  disabledReason: string | null;
  views: CameraPresetTemplate[];
  activeViewId: string | null;
  activeViewName: string;
  onSelectView: (id: string | null) => void;
  onRecenter: () => void;
  onSaveView: () => void;
  onClose: () => void;
  onCreateVideo?: () => void;
  onUseForVideo?: (renderId: string) => void;
  activeSeasonId: string | null;
  onPickSeason: (seasonId: string | null) => void;
  activeAmbianceId: string | null;
  onPickAmbiance: (choice: AmbianceChoice) => void;
  /** Mise en situation choisie (staging-catalog.ts), ou `null` pour « Conforme au projet ». C'est
   *  le SEUL réglage du panneau qui autorise le moteur à composer un décor : sans lui, le rendu
   *  reste une amélioration photographique de ce qui est déjà dans la scène (voir lockSystemFor). */
  stagingId: string | null;
  onStagingChange: (stagingId: string | null) => void;
  /** Mode Simple / Pro (ticket « SIMPLIFIER REAL3DRENDER », points 15-16) : il ne retire aucun
   *  outil, il décide seulement du niveau de détail affiché — fournisseur, modèle, capacités. */
  mode: StudioMode;
  /** Source IA / fournisseur / modèle, en UN seul objet — le même que Photo Studio et Décorer
   *  passent à AiChoice. Trois blocs séparés finissaient par diverger (point 4). */
  ai: AiChoiceValue;
  onAiChange: (value: AiChoiceValue) => void;
  resultSource: "personal" | "platform" | null;
}) {
  const ui = useTranslations();
  const t = (fr: string, en: string) => ui.locale === "en" ? en : fr;
  const [section, setSection] = useState<"create" | "library">("create");
  const [method, setMethod] = useState<RenderingMode>(serverRender ? "server" : "cloud");

  const [aiUnavailable, setAiUnavailable] = useState<string | null>("Vérification des IA disponibles…");
  const [professionalPrompt, setProfessionalPrompt] = useState(basePrompt);
  const [ideaPrompt, setIdeaPrompt] = useState("");
  // Le mode simple suit la scène actuelle, le mode Pro peut affiner son prompt technique.
  // L'idée personnelle s'ajoute dans les deux modes sans remplacer les consignes de scène.
  const finalPrompt = [mode === "pro" ? professionalPrompt : basePrompt, ideaPrompt.trim()].filter(Boolean).join("\n\n");
  const [historyError, setHistoryError] = useState(false);
  const [pendingGeneration, setPendingGeneration] = useState<(() => void) | null>(null);
  const [showRejectedComparison, setShowRejectedComparison] = useState(false);
  const [previewedRenderId, setPreviewedRenderId] = useState<string | null>(null);
  const [history, setHistory] = useState<RenderMetadata[] | null>(null);
  // `refreshKey` (plutôt qu'une fonction loadHistory() appelée depuis l'effet) : même principe que
  // use-dynamic-furniture-catalog.ts — un effet ne fait QUE dériver l'état depuis ses dépendances,
  // jamais un appel impératif à une fonction référencée qui déclenche elle-même setState.
  // `status === "done"` (nouveau rendu généré) et `refreshKey` (suppression manuelle) redéclenchent
  // tous deux ce même effet.
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    fetch(`/api/projects/${projectId}/renders?review=1`)
      .then((response) => { if (!response.ok) throw new Error("History unavailable"); return response.json(); })
      .then((payload: { renders?: RenderMetadata[] }) => { if (!cancelled) { setHistory(payload.renders ?? []); setHistoryError(false); } })
      .catch(() => { if (!cancelled) setHistoryError(true); });
    return () => { cancelled = true; };
  }, [projectId, status, refreshKey]);

  const rejectedResult = (status === "failed" || status === "review") && evidenceJobId ? history?.find(item => item.renderJobId === evidenceJobId) : undefined;

  // Source IA (point 2) : l'état RÉEL des clés de l'utilisateur, lu sur la même route que
  // Paramètres → IA — jamais une supposition. Tant qu'il n'a pas de clé personnelle pour le rendu,
  // l'option « Ma clé API » est visible mais désactivée, avec le chemin pour en ajouter une : la
  // masquer laisserait croire que la fonctionnalité n'existe pas.
  const [editInstruction, setEditInstruction] = useState("");

  const deleteRender = useCallback(async (renderId: string) => {
    if (!projectId) return;
    const response = await fetch(`/api/projects/${projectId}/renders/${renderId}`, { method: "DELETE" });
    if (!response.ok) throw new Error("Suppression impossible");
    setRefreshKey((key) => key + 1);
  }, [projectId]);

  const activeMetadata = history?.find(item=>item.id===activeRenderId);
  const activeUsable = !!activeMetadata && usableFaithfulRender(activeMetadata);
  const latestRenderId = activeRenderId ?? history?.[0]?.id ?? null;
  const delivered = activeMetadata ?? rejectedResult ?? (status === "idle" ? history?.[0] : undefined);
  const deliveredId = activeRenderId ?? delivered?.id;
  const deliveredImage = image ?? (delivered && projectId ? `/api/projects/${projectId}/renders/${delivered.id}?review=1` : null);

  return <aside className={`entity-panel ${styles.panel}`} data-guide="render" aria-label={ui("Rendu réaliste")}>
    {pendingGeneration && <RenderGenerationConfirm ai={ai} retry={status === "failed" || status === "review"} onCancel={() => setPendingGeneration(null)} onConfirm={() => { const run = pendingGeneration; setPendingGeneration(null); run(); }} onLocal={localRender ? () => { setPendingGeneration(null); setMethod("local"); } : undefined} />}
    <div className="entity-panel-head">
      <p className="eyebrow">{ui("Rendu réaliste")}</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>
    </div>
    <h2 className={styles.title}>{t("Votre prochaine belle image.", "Your next great image.")}</h2>
    <p className={styles.intro}>{t("Cadrez la maquette, choisissez votre méthode et préparez votre présentation.", "Frame your model, choose a method and prepare your presentation.")}</p>
    <div className={styles.tabs} role="group" aria-label={t("Espace rendu", "Render workspace")}>
      <button type="button" aria-pressed={section === "create"} onClick={() => setSection("create")}><Icon name="render" size={16} />{t("Créer", "Create")}</button>
      <button type="button" data-guide="render-library" aria-pressed={section === "library"} onClick={() => setSection("library")}><Icon name="library" size={16} />{t("Mes rendus", "My renders")}{history !== null && <span>{history.length}</span>}</button>
    </div>
    {section === "create" && <>
    {method === "cloud" && status !== "loading" && projectId && deliveredId && deliveredImage && <>
      {status === "idle" && <p className="edit-hint">{ui("Dernière image enregistrée — aucune nouvelle génération lancée")}</p>}
      <RenderDelivery key={deliveredId} projectId={projectId} renderId={deliveredId} image={deliveredImage} unverified={!delivered || !usableFaithfulRender(delivered)} autoOpen={(status === "done" || status === "review") && previewedRenderId !== deliveredId} onSeen={() => setPreviewedRenderId(deliveredId)} onCompare={delivered ? () => setShowRejectedComparison(true) : undefined} />
      {showRejectedComparison && delivered && <RenderComparison key={delivered.id} item={delivered} projectId={projectId} onChanged={() => setRefreshKey(k => k + 1)} onClose={() => setShowRejectedComparison(false)} />}
    </>}
    {framingControl && <section className={styles.settingsGroup}>
      <h3>{ui("Cadrer sans couper")}</h3>
      <div className="edit-actions" role="group" aria-label={ui("Cadrage du rendu")}>
        <button type="button" aria-pressed={framingControl.whole} className={framingControl.whole ? "is-selected" : undefined} disabled={!framingControl.available || framingControl.busy} onClick={() => framingControl.onChange(true)}>{ui("Projet entier")}</button>
        <button type="button" aria-pressed={!framingControl.whole} className={!framingControl.whole ? "is-selected" : undefined} disabled={framingControl.busy} onClick={() => framingControl.onChange(false)}>{ui("Mon cadrage actuel")}</button>
      </div>
      <p>{ui(framingControl.whole ? "Format paysage 16:9 : bâtiment, terrain et objets visibles sont cadrés avec une marge, indépendamment de votre écran. Les niveaux masqués restent masqués." : "Le rendu garde votre vue actuelle. Pour un intérieur ou un détail, vérifiez les bords avant de générer.")}</p>
      <button type="button" className="button button-secondary" disabled={framingControl.busy} onClick={framingControl.onPreview}>{ui("Vérifier le cadrage · sans crédit")}</button>
      {framingControl.preview && <figure style={{ margin: "12px 0 0" }}><img src={framingControl.preview} alt={ui("Aperçu du cadrage avant génération")} style={{ width: "100%", height: "auto", objectFit: "contain", borderRadius: 12 }} /><figcaption>{ui("Aperçu 3D du cadrage. Vérifiez-le à nouveau après avoir déplacé la caméra ou un objet.")}</figcaption></figure>}
      {framingControl.error && <p role="status">{ui(framingControl.error)}</p>}
    </section>}
    {mockup&&<section className={styles.settingsGroup}><button type="button" disabled={!mockup.enabled} onClick={mockup.onExport}>{ui("Studio Mockup · PNG transparent")}</button><p>{ui("Sélectionnez un meuble : exportez-le seul avec son ombre, sans les murs, le sol ni le plafond.")}</p></section>}
      <RenderingModeSelector serverAvailable={!!serverRender} value={method} onChange={setMethod} localAvailable={!!localRender} disabled={status === "loading" || localRender?.busy} />
    {method === "cloud" && disabledReason && <p className="entity-panel-empty">{ui(disabledReason)}</p>}
    {method === "server" && serverRender && <ServerRenderCard {...serverRender} />}
    {method === "local" && localRender && <FaithfulRenderCard {...localRender} onPhotorealistic={() => setMethod("cloud")} />}
    {method === "local" && tourVideo && <TourVideoCard {...tourVideo} />}
    {method === "cloud" && !disabledReason && <>
      <details className={styles.settingsGroup}>
        <summary><span>01</span>{t("Point de vue", "Viewpoint")}<small>{ui(activeViewName)}</small></summary>
      <div className="structure-group" style={{ marginTop: 12 }}>
        <p className="structure-group-title">{ui("Point de vue — ")}{ui(activeViewName)}</p>
        <div className="edit-actions" style={{ marginBottom: 8 }}>
          <button type="button" className={activeViewId === null ? "is-selected" : undefined} aria-pressed={activeViewId === null} onClick={() => onSelectView(null)}>{ui("Vue actuelle")}</button>
          <button type="button" onClick={onRecenter}>{ui("Recentrer")}</button>
          <button type="button" onClick={onSaveView}>{ui("Mémoriser")}</button>
        </div>
        {VIEW_GROUPS.map((group) => {
          const groupViews = views.filter((view) => view.group === group);
          if (groupViews.length === 0) return null;
          return <div key={group} style={{ marginBottom: 6 }}>
            <p className="render-view-group">{ui(group)}</p>
            <div className="catalog-filters" style={{ marginBottom: 4 }}>
              {groupViews.map((view) => (
                <button key={view.id} type="button" title={ui(view.description)} className={`catalog-filter${activeViewId === view.id ? " is-active" : ""}`} onClick={() => onSelectView(view.id)}>{view.name}</button>
              ))}
            </div>
          </div>;
        })}
        <p className="edit-hint">{ui("Choisissez l’angle de vue, puis vérifiez le cadrage ci-dessus. « Projet entier » ajoute une marge autour des éléments visibles. « Mon cadrage actuel » conserve votre zoom.")}</p>
      </div>

      </details>
      <details className={styles.settingsGroup}>
        <summary><span>02</span>{t("Décor et lumière", "Setting and lighting")}<Icon name="plus" size={14} /></summary>
      {/* 3 — Saison, et 4 — Ambiance : mêmes réglages que le panneau Lumière, accessibles sans
         quitter l'écran de rendu. Ils sont transmis au fournisseur via le RenderSnapshot. */}
      <div className="structure-group" data-section="season">
        <p className="structure-group-title">{ui("Saison")}</p>
        <div className="season-grid">
          {SEASON_PRESETS.map((season) => (
            <button key={season.id} type="button" className={`season-choice${season.id === activeSeasonId ? " is-active" : ""}`} aria-pressed={season.id === activeSeasonId} title={ui(season.description)} onClick={() => onPickSeason(season.id === activeSeasonId ? null : season.id)}>
              <span className="season-swatch" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${season.foliage}, ${season.groundTint ?? season.shrub})` }} />
              <strong>{season.name}</strong>
            </button>
          ))}
        </div>
        <p className="edit-hint" role="status">{ui(SEASON_PRESETS.find(season => season.id === activeSeasonId)?.description ?? "Choisissez une saison pour adapter le gazon, les feuillages et la lumière.")}</p>
        <p className="edit-hint">{ui("La saison est visible dans la maquette et transmise à l’IA. Les palmiers restent verts. Le choix d’une autre ambiance remplace ensuite l’éclairage saisonnier.")}</p>
      </div>

      {/* MISE EN SITUATION : le sélecteur vit maintenant dans son propre composant, partagé avec
         DÉCORER (voir StagingPicker.tsx) — un seul catalogue, un seul balisage, jamais deux systèmes
         concurrents. */}
      <StagingPicker stagingId={stagingId} onStagingChange={onStagingChange} />

      <div className="structure-group" data-section="ambiance">
        <p className="structure-group-title">{ui("Ambiance")}</p>
        {AMBIANCE_GROUPS.map((group) => (
          <div key={group} className="catalog-filters" style={{ marginBottom: 6 }}>
            {AMBIANCE_PRESETS.filter((choice) => choice.group === group).map((choice) => (
              <button key={choice.id} type="button" className={`catalog-filter${choice.id === activeAmbianceId ? " is-active" : ""}`} aria-pressed={choice.id === activeAmbianceId} onClick={() => onPickAmbiance(choice)}>{ui(choice.label)}</button>
            ))}
          </div>
        ))}
      </div>

      </details>
      <p className={styles.currentView}><Icon name="camera" size={15} />{t("Vue utilisée : ", "Using view: ")}{ui(activeViewName)}</p>
      {selectionRetouch && <section className={styles.settingsGroup}>
        <label><input type="checkbox" checked={selectionRetouch.enabled} disabled={!selectionRetouch.label || status === "loading"} onChange={e => selectionRetouch.onChange(e.target.checked)} />{ui("Retoucher uniquement la sélection")}</label>
        <p>{ui(selectionRetouch.label ?? "Sélectionnez un meuble ou une surface dans la scène, puis revenez ici.")}</p>
        {selectionRetouch.enabled && <p>{ui("Un masque délimite les pixels visibles à modifier. Le reste de l’image est conservé. Décrivez la nouvelle matière ou le style souhaité ci-dessous.")}</p>}
      </section>}
      <ProjectIdeas key={projectId ?? "sample"} projectId={projectId} context="render" value={ideaPrompt} onChange={setIdeaPrompt} disabled={status === "loading"} />
      {/* Le Studio conserve son prompt de scène ; les idées personnelles s'y ajoutent.
         Le mode Pro permet aussi d'affiner les réglages techniques. */}
      {mode === "pro" && <ProfessionalRenderControls key={projectId} projectId={projectId} basePrompt={basePrompt} stagingId={stagingId} onPromptChange={setProfessionalPrompt} />}
      {/* 5, 6, 7 — Source IA, Fournisseur, Modèle : un seul composant partagé avec Photo Studio et
         Décorer (AiChoice.tsx). En mode Simple il n'affiche qu'une ligne — « Recommandée pour cette
         tâche » — et en mode Pro le détail complet, filtré sur les capacités RÉELLEMENT requises par
         un rendu d'architecture. « Ma clé API » n'utilise QUE la clé de l'utilisateur : si elle
         manque ou échoue, le rendu échoue en le disant — jamais de bascule silencieuse sur la clé
         plateforme (garanti côté serveur, voir resolveImageRenderCredentials). */}
      <AiChoice referenceImageCount={selectionRetouch?.enabled ? 2 : 1} capability="image-render" task={stagingId ? "render-staging" : "render-architecture"} mode={mode} value={ai} onChange={onAiChange} resultSource={resultSource} onAvailabilityChange={setAiUnavailable} />

      {/* 8 — Qualité, en vraies cartes de choix (étape "REFONTE VISUELLE", point 13) : chacune dit
         ce qu'elle produit, au lieu de deux boutons interchangeables. */}
      <div className="structure-group" data-section="quality">
        <p className="structure-group-title">{ui("Qualité")}</p>
        <div className="render-quality-grid">
          <button type="button" className={`render-quality${quality === "preview" ? " is-active" : ""}`} aria-pressed={quality === "preview"} onClick={() => onQualityChange("preview")} disabled={status === "loading"}>
            <strong>{ui("Aperçu")}</strong><small>{t("Pour explorer une ambiance.", "Explore a visual direction.")}</small>
          </button>
          <button type="button" className={`render-quality${quality === "high" ? " is-active" : ""}`} aria-pressed={quality === "high"} onClick={() => onQualityChange("high")} disabled={status === "loading"}>
            <strong>{ui("Haute qualité")}</strong><small>{t("Définition supérieure selon le modèle.", "Higher resolution, depending on the model.")}</small>
          </button>
        </div>
      </div>
      <p className="edit-hint">{t("La définition finale dépend du modèle sélectionné. Le format de votre vue est transmis à l’IA.", "Final resolution depends on the selected model. Your view’s format is sent to the AI.")}</p>
      {/* Coût AVANT le clic (ticket « CRÉDITS ») : ce que la génération va coûter en crédits
         Real3DRender, et le solde qu'il restera. Avec « Ma clé API », le bloc dit à la place
         qu'aucun crédit n'est consommé — la source choisie ici est la même que celle envoyée au
         serveur, qui la revérifie de son côté. */}
      {/* CTA dominant (point 13) : c'est l'action du panneau, elle ne ressemble plus aux autres. */}
      <button type="button" className="button button-primary render-generate" data-testid="render-generate" title={ui(status === "loading" ? "Génération en cours." : aiUnavailable ?? "Vérifier le coût avant de lancer")} onClick={() => setPendingGeneration(() => () => onGenerate(finalPrompt))} disabled={status === "loading" || !!aiUnavailable || (selectionRetouch?.enabled && (!selectionRetouch.label || ai.provider !== "openrouter"))}>
        {ui(status === "loading" ? "Génération en cours…" : (status === "failed" || status === "review") ? "Préparer un nouvel essai IA" : "Préparer le rendu IA")}
      </button>
      {/* ANNULER (point 1) : interrompt RÉELLEMENT la requête en cours via AbortController — ce
         n'est pas un bouton qui se contente de masquer le spinner. Un appel déjà parti chez le
         fournisseur peut néanmoins aboutir de son côté : l'écran le dit plutôt que de le taire. */}
      {selectionRetouch?.enabled && ai.provider !== "openrouter" && <p role="status">{ui("Choisissez OpenRouter pour retoucher une sélection.")}</p>}
      {aiUnavailable && status !== "loading" && <p className="edit-hint" role="status" data-testid="render-blocked">{ui(aiUnavailable)}</p>}
      {status === "loading" && onCancel && <button type="button" className="button button-secondary" data-testid="render-cancel" onClick={onCancel}>{ui("Annuler la génération")}</button>}
      {status === "loading" && <OperationProgress label={ui("Création de votre rendu")} steps={PIPELINE_STEPS.imageRender} note="Laissez cette page ouverte : le rendu s'affiche ici dès qu'il est prêt. Délai maximum : 120 secondes." compact />}
      {architectureValidation?.mode === "shadow" && <p data-architecture-validation-mode="shadow">{ui("Validation architecturale : shadow — observation uniquement, sans effet sur votre rendu.")}</p>}
      {architectureValidation?.mode === "enforced" && <p data-architecture-validation-mode="enforced">{ui("Contrôle architectural actif — fidélité à vérifier, aucune conformité certifiée.")}</p>}
      {(status === "failed" || status === "review") && error && <p className={status === "review" ? "edit-hint" : "edit-rejected"} role="status">{ui(error)}</p>}
      {status === "failed" && localRender && <button type="button" className="button button-secondary" onClick={() => setMethod("local")}>{ui("Choisir le rendu sans IA — aucun appel payant")}</button>}
      {comparison && <details><summary>{ui("Voir les mesures et la frame source")}</summary>
        <p>{ui(comparison.status === "rejected" ? (status === "failed" ? "Architecture modifiée — résultat rejeté" : "Écarts architecturaux détectés — fidélité à vérifier") : "Contours contrôlés — fidélité architecturale à vérifier.")}</p>
        {projectId && evidenceJobId && <a href={`/api/projects/${projectId}/renders/jobs/${evidenceJobId}`} download>{ui("Télécharger la frame source, la proposition et les mesures")}</a>}
        <ul>{comparison.groups.map(group => <li key={group.name}>{({ silhouette: "Silhouette bâtiment", building: "RDC", upper: "Étage", opening: "Ouvertures", pool: "Piscine", terrace: "Terrasses", fence: "Clôture", vegetation: "Végétation", stairs: "Escalier", roof: "Toiture" } as Record<string,string>)[group.name] ?? group.name} : {ui(group.samples ? ui("{0} % de contours manquants ; écart moyen {1} px", (group.missingFraction * 100).toFixed(1), group.meanDistancePixels.toFixed(2)) : "non mesurable dans cette frame")}</li>)}</ul>
        {comparison.overlay && <img src={comparison.overlay} alt={ui("Superposition Studio et proposition : contours concordants en cyan, écarts en rouge. Comparaison en observation.")} style={{ width: "100%" }} />}
        <p>{ui("Comparaison à ")}{comparison.width} × {comparison.height} {ui(" pixels ; tolérance ")}{comparison.tolerancePixels} {ui(" pixels. Cette mesure ne certifie pas la fidélité architecturale.")}</p>
      </details>}
      {/* Résultat : grande image centrale + actions groupées (point 13). */}
      {status === "done" && image && <div className="render-result">
        
        {!deliveredId && <img src={image} alt={ui("Sortie générée à vérifier")} className="render-result-image" />}
        {/* Origine RÉELLE de la clé utilisée, telle que rapportée par le serveur (point 2) : la
           preuve, à l'écran, qu'un rendu demandé avec « Ma clé API » n'est pas parti sur la clé
           plateforme. */}
        {resultSource && <p className="render-result-source" data-source={resultSource}>{ui("Généré avec ")}{ui(resultSource === "personal" ? "votre clé API personnelle" : "les crédits Real3DRender")}.</p>}
        {/* Téléchargement du rendu qui vient d'être généré (point 6) : il n'existait auparavant que
           dans l'historique, plus bas dans le panneau — le geste le plus attendu juste après une
           génération demandait donc de faire défiler et de retrouver la bonne vignette. Quand le
           rendu a été RÉELLEMENT sauvegardé (id présent dans l'historique), le lien pointe vers le
           fichier servi par notre route ; sinon il retombe sur la data URL affichée ci-dessus, qui
           est le seul exemplaire existant. */}
        {!activeUsable && <p>{t("Votre illustration est disponible. Vous pouvez la télécharger ou choisir de vérifier sa fidélité à la maquette.", "Your illustration is available. Download it or choose to check its fidelity to the model.")}</p>}
        <button type="button" className={styles.libraryAction} onClick={() => setSection("library")}><Icon name="plan" size={17} />{t("Retrouver mes images", "View my images")}<Icon name="arrow-right" size={16} /></button>
        {activeUsable && <div className="render-result-actions">
          <a className="button button-secondary" href={projectId && latestRenderId ? `/api/projects/${projectId}/renders/${latestRenderId}` : image} download={`rendu-real3drender-${latestRenderId ?? "apercu"}.png`}>{ui("Télécharger")}</a>
          {projectId && latestRenderId && <a className="button button-secondary" href={`/api/projects/${projectId}/renders/${latestRenderId}`} target="_blank" rel="noreferrer">{ui("Ouvrir en grand")}</a>}
          <button type="button" className="button button-secondary" onClick={() => setPendingGeneration(() => () => onGenerate(finalPrompt))}>{ui("Variante")}</button>
          {onCreateVideo && <button type="button" className="button button-primary" onClick={onCreateVideo}>{ui("Créer une vidéo ↗")}</button>}
        </div>}

        {/* « Modifier ce rendu » (point 18) : un rendu terminé n'est pas une image morte. On repart
           de CETTE image, on décrit ce qu'on veut ajouter ou changer, et le résultat devient une
           VERSION de plus — l'originale reste ouvrable (point 19). Le bâtiment, lui, ne bouge pas :
           le snapshot de la scène part avec la demande et verrouille l'architecture (point 20). */}
        {activeUsable && latestRenderId && <div className="render-edit" data-section="edit-render">
          <p className="structure-group-title">{ui("Modifier ce rendu")}</p>
          <textarea
            className="render-edit-input"
            rows={2}
            maxLength={400}
            aria-label={ui("Ce que vous voulez ajouter ou changer")}
            placeholder={ui("Enduit blanc, éclairage chaud, eau plus réaliste…")}
            value={editInstruction}
            onChange={(event) => setEditInstruction(event.target.value)}
          />
          <div className="render-edit-actions">
            <button type="button" className="button button-primary" data-testid="apply-render-edit" disabled={editInstruction.trim().length === 0}
              title={ui(editInstruction.trim().length === 0 ? "Écrivez d’abord la modification voulue." : undefined)}
              onClick={() => setPendingGeneration(() => () => { onEditRender(activeRenderId ?? latestRenderId, editInstruction, finalPrompt); setEditInstruction(""); })}>
              {ui("Appliquer la modification")}</button>
          </div>
          {/* Le champ vide est la seule raison possible d'un bouton gris ici : on la dit, comme
              partout ailleurs, plutôt que de laisser deviner lequel des deux attend l'autre. */}
          {editInstruction.trim().length === 0 && <p className="edit-hint" data-field="render-edit-reason">{ui("Écrivez la modification voulue pour activer le bouton.")}</p>}
          <p className="edit-hint">{ui("La modification repart de la vue Studio actuelle. Les consignes demandent de préserver la géométrie ; le contrôle de contours ne certifie pas sa conformité.")}</p>
        </div>}

        {versions.length > 1 && <div className="render-versions" data-section="versions">
          <p className="structure-group-title">{ui("Versions (")}{versions.length})</p>
          <div className="render-version-strip">
            {versions.map((version, index) => (
              <button key={version.id} type="button" data-version={version.id}
                className={`render-version${version.id === activeRenderId ? " is-active" : ""}`}
                aria-pressed={version.id === activeRenderId}
                title={ui(version.instruction ?? "Rendu initial")}
                onClick={() => onSelectVersion(version)}>
                
                <img src={version.image} alt="" />
                <span>V{index + 1}</span>
              </button>
            ))}
          </div>
          <p className="edit-hint">{ui("Chaque modification crée une version sans écraser la précédente. Vous pouvez voir et télécharger chaque image ; la comparaison reste disponible pour vérifier sa fidélité.")}</p>
        </div>}
      </div>}
      <p className="edit-hint">{ui("Le contrôle de contours reste limité : « À vérifier » ne signifie pas « Conforme ». Les choix du preset précisent l’apparence demandée ; la scène reste la référence géométrique.")}</p>
      <p className="entity-panel-note">{ui("Le rendu est une image générée à partir de la vue actuelle : il ne modifie jamais l'architecture, les matériaux, le mobilier ou la caméra du projet. La toiture, la terrasse, la piscine, la végétation, les revêtements extérieurs et la saison choisie sont transmis au moteur de rendu.")}</p>


    </>}

    </>}
    {section === "library" && <>
    <p className={styles.intro}>{t("Ouvrez ou téléchargez directement vos images. La comparaison avec la maquette est facultative pour conserver une illustration.", "Open or download your images directly. Comparing with the model is optional to keep an illustration.")}</p>
    {!projectId ? <div className={styles.empty}><Icon name="projects" size={28} /><h3>{t("Gardez vos créations dans un projet.", "Keep your creations in a project.")}</h3><p>{t("Dans un projet d'exemple, utilisez « Dupliquer dans mes projets » pour enregistrer des rendus IA. Vous pouvez déjà télécharger une image calculée depuis la maquette.", "In an example project, use “Duplicate into my projects” to save AI renders. You can already download an image computed from the model.")}</p><button type="button" onClick={() => { setSection("create"); setMethod(localRender ? "local" : "cloud"); }}>{t("Revenir à la création", "Back to creation")}<Icon name="arrow-right" size={16} /></button></div> : historyError ? <div className={styles.empty} role="status"><p>{t("Impossible de charger vos rendus pour le moment.", "Your renders could not be loaded.")}</p><button type="button" onClick={() => { setHistoryError(false); setHistory(null); setRefreshKey(key => key + 1); }}>{t("Réessayer", "Retry")}</button></div> : history === null ? <p role="status" className={styles.empty}>{t("Chargement de vos rendus…", "Loading your renders…")}</p> : history.length === 0 ? <div className={styles.empty}><Icon name="render" size={32} /><h3>{t("Votre galerie commence ici.", "Your gallery starts here.")}</h3><p>{t("Les propositions IA enregistrées apparaîtront ici, avec leur comparaison et leurs versions. Les images calculées sur votre appareil se téléchargent après leur création.", "Saved AI proposals will appear here with their comparisons and versions. Images computed on your device are downloaded after creation.")}</p><button type="button" onClick={() => setSection("create")}>{t("Préparer une image", "Prepare an image")}<Icon name="arrow-right" size={16} /></button></div> : null}
    {projectId && history && history.length > 0 && <div className="render-history">
      {(["pending","accepted","rejected"] as const).map(state=>{
        const items=history.filter(item=>renderReviewStatus(item)===state);
        return items.length ? <section key={state} aria-label={ui(state==="pending"?"Illustrations disponibles":state==="accepted"?"Rendus validés par comparaison":"Illustrations avec écarts signalés")}><h3>{ui(state==="pending"?"Illustrations disponibles":state==="accepted"?"Validés par comparaison utilisateur":"Illustrations — écarts à vérifier")} ({items.length})</h3><ul>{items.map(item=><RenderReviewCard key={item.id} item={item} projectId={projectId} onChanged={()=>setRefreshKey(k=>k+1)} onVideo={onUseForVideo?()=>onUseForVideo(item.id):undefined} onDelete={()=>deleteRender(item.id)}/>)}</ul></section>:null;
      })}
    </div>}
    </>}
  </aside>;
}
