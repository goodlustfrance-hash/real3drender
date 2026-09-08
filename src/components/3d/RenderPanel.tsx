"use client";
import { CreditCost } from "@/components/credits/CreditCost";
import { useCallback, useEffect, useState } from "react";
import type { RenderQuality } from "@/lib/render/types";
import type { RenderMetadata } from "@/lib/render/render-store";
import type { CameraPresetTemplate } from "@/lib/3d/camera-catalog";
import { STAGING_GROUPS, STAGING_PRESETS } from "@/lib/render/staging-catalog";
import { SEASON_PRESETS } from "@/lib/3d/season-catalog";
import { AMBIANCE_PRESETS, type AmbianceChoice } from "@/lib/3d/ambiance-presets";
import type { RenderSource } from "@/lib/render/render-key-selection";
import type { CompatibleModel } from "@/lib/ai-guard/provider-catalog";
import { OperationProgress } from "@/components/ui/OperationProgress";
import { PIPELINE_STEPS } from "@/lib/ui/operation-progress";

export type RenderPanelStatus = "idle" | "loading" | "done" | "failed";

const DATE_FORMATTER = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const QUALITY_LABEL: Record<RenderQuality, string> = { preview: "Aperçu", high: "Haute qualité" };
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
// C'est un point important à comprendre : le rendu part TOUJOURS d'une capture de la vue affichée à
// l'écran (voir Real3DScene.generateRender -> SceneCapture.captureFrame). Choisir une vue ici
// déplace donc réellement la caméra de la scène, et c'est ce nouveau cadrage qui sera capturé — il
// n'existe aucun second chemin où le rendu utiliserait une vue différente de celle qu'on voit.
// Étape "FINITION RENDU + CLÉS API UTILISATEURS" (points 2 et 4) : le panneau porte désormais la
// chaîne COMPLÈTE demandée — Vue → Paysage → Saison → Ambiance → Source IA → Provider → Modèle →
// Qualité → Générer. Saison et Ambiance ne sont pas dupliquées ici : ce sont les MÊMES réglages que
// le panneau Lumière (mêmes catalogues, mêmes callbacks remontant au même SceneEdits) — les
// afficher aussi dans le Render Studio évite d'avoir à quitter l'écran de rendu pour les changer,
// mais il n'existe toujours qu'un seul état.
export function RenderPanel({ architectureValidation, evidenceJobId, comparison, projectId, status, quality, onQualityChange, onGenerate, onEditRender, versions, activeRenderId, onSelectVersion, image, error, disabledReason, views, activeViewId, activeViewName, onSelectView, onRecenter, onSaveView, onClose, onCreateVideo, onUseForVideo, stagingId, onStagingChange, activeSeasonId, onPickSeason, activeAmbianceId, onPickAmbiance, source, onSourceChange, provider, onProviderChange, model, onModelChange, resultSource }: {
  architectureValidation?: import("@/lib/render/shadow-validation").ArchitectureValidation | null;
  evidenceJobId?: string | null;
  comparison?: import("@/lib/render/geometry-validation").GeometryComparison | null;
  projectId?: string;
  status: RenderPanelStatus;
  quality: RenderQuality;
  onQualityChange: (quality: RenderQuality) => void;
  onGenerate: () => void;
  /** « Modifier ce rendu » (points 18 à 20) : relance une génération EN PARTANT du rendu choisi,
   *  avec l'instruction saisie. L'architecture reste verrouillée par le snapshot de la scène. */
  onEditRender: (baseRenderId: string, instruction: string) => void;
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
  stagingId: string | null;
  onStagingChange: (id: string | null) => void;
  activeSeasonId: string | null;
  onPickSeason: (seasonId: string | null) => void;
  activeAmbianceId: string | null;
  onPickAmbiance: (choice: AmbianceChoice) => void;
  source: RenderSource;
  onSourceChange: (source: RenderSource) => void;
  provider: string;
  onProviderChange: (provider: string) => void;
  model: string;
  onModelChange: (model: string) => void;
  resultSource: "personal" | "platform" | null;
}) {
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
    fetch(`/api/projects/${projectId}/renders`)
      .then((response) => response.json().catch(() => ({})))
      .then((payload: { renders?: RenderMetadata[] }) => { if (!cancelled) setHistory(payload.renders ?? []); })
      .catch(() => { /* historique indisponible ponctuellement : le panneau reste utilisable sans lui */ });
    return () => { cancelled = true; };
  }, [projectId, status, refreshKey]);

  // Source IA (point 2) : l'état RÉEL des clés de l'utilisateur, lu sur la même route que
  // Paramètres → IA — jamais une supposition. Tant qu'il n'a pas de clé personnelle pour le rendu,
  // l'option « Ma clé API » est visible mais désactivée, avec le chemin pour en ajouter une : la
  // masquer laisserait croire que la fonctionnalité n'existe pas.
  const [editInstruction, setEditInstruction] = useState("");
  const [keyState, setKeyState] = useState<{ hasPersonal: boolean; providers: Array<{ id: string; name: string }>; models: CompatibleModel[] } | null>(null);
  // Ticket « PROVIDERS IA » : la liste des modèles dépend du FOURNISSEUR sélectionné — celle
  // d'OpenRouter ne dit rien de ce que fal.ai ou Google acceptent. On la redemande donc à chaque
  // changement de fournisseur, et le modèle choisi est remis à « par défaut » : un identifiant
  // OpenRouter envoyé à fal.run serait refusé, autant ne pas le laisser sélectionné.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/account/api-keys?provider=${encodeURIComponent(provider)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("keys"))))
      .then((payload: { keys?: Array<{ capability: string; personal: { configured: boolean }; providers: Array<{ id: string; name: string }> }>; imageModels?: CompatibleModel[] }) => {
        if (cancelled) return;
        const entry = payload.keys?.find((item) => item.capability === "image-render");
        setKeyState({ hasPersonal: entry?.personal.configured ?? false, providers: entry?.providers ?? [], models: payload.imageModels ?? [] });
      })
      .catch(() => { /* état des clés indisponible : le panneau reste utilisable en crédits plateforme */ });
    return () => { cancelled = true; };
  }, [provider]);

  const deleteRender = useCallback(async (renderId: string) => {
    if (!projectId) return;
    await fetch(`/api/projects/${projectId}/renders/${renderId}`, { method: "DELETE" }).catch(() => {});
    setRefreshKey((key) => key + 1);
  }, [projectId]);

  const latestRenderId = history?.[0]?.id ?? null;

  return <aside className="entity-panel" aria-label="Rendu réaliste">
    <div className="entity-panel-head">
      <p className="eyebrow">Rendu réaliste</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>Fermer</button>
    </div>
    {disabledReason && <p className="entity-panel-empty">{disabledReason}</p>}
    {!disabledReason && <>
      <div className="structure-group" style={{ marginTop: 12 }}>
        <p className="structure-group-title">Point de vue — {activeViewName}</p>
        <div className="edit-actions" style={{ marginBottom: 8 }}>
          <button type="button" className={activeViewId === null ? "is-selected" : undefined} aria-pressed={activeViewId === null} onClick={() => onSelectView(null)}>Vue actuelle</button>
          <button type="button" onClick={onRecenter}>Recentrer</button>
          <button type="button" onClick={onSaveView}>Mémoriser</button>
        </div>
        {VIEW_GROUPS.map((group) => {
          const groupViews = views.filter((view) => view.group === group);
          if (groupViews.length === 0) return null;
          return <div key={group} style={{ marginBottom: 6 }}>
            <p className="render-view-group">{group}</p>
            <div className="catalog-filters" style={{ marginBottom: 4 }}>
              {groupViews.map((view) => (
                <button key={view.id} type="button" title={view.description} className={`catalog-filter${activeViewId === view.id ? " is-active" : ""}`} onClick={() => onSelectView(view.id)}>{view.name}</button>
              ))}
            </div>
          </div>;
        })}
        <p className="edit-hint">Le rendu part exactement du cadrage affiché : choisir une vue déplace la caméra, et c&apos;est cette image-là qui est envoyée. « Vues piscine / jardin » n&apos;apparaissent que si la scène contient réellement ces éléments.</p>
      </div>

      {/* 2 — Paysage / Mise en situation (point 4) : cartes visuelles. Un preset habille le
         CONTEXTE (environnement, végétation, ciel, lumière, ambiance) et porte lui-même une clause
         interdisant toute modification du bâtiment (voir staging-catalog.ts). */}
      <div className="structure-group" data-section="staging">
        <p className="structure-group-title">Ambiance — architecture conservée</p>
        <div className="staging-grid">
          <button type="button" className={`staging-card${stagingId === null ? " is-active" : ""}`} aria-pressed={stagingId === null} onClick={() => onStagingChange(null)} data-staging="none">
            <strong>Aucune</strong><small>Garder le contexte tel qu&apos;il est dans la scène.</small>
          </button>
        </div>
        {STAGING_GROUPS.map((group) => {
          const presets = STAGING_PRESETS.filter((preset) => preset.group === group);
          if (presets.length === 0) return null;
          return <div key={group} className="staging-block">
            <p className="render-view-group">{group}</p>
            <div className="staging-grid">
              {presets.map((preset) => (
                <button key={preset.id} type="button" data-staging={preset.id} className={`staging-card${stagingId === preset.id ? " is-active" : ""}`} aria-pressed={stagingId === preset.id} onClick={() => onStagingChange(preset.id === stagingId ? null : preset.id)}>
                  {/* Vignette RÉELLE : la même villa de démonstration sous l'atmosphère du preset
                     (point 16). Le bâtiment est identique d'une carte à l'autre — c'est ce qui
                     rend visible la promesse « le paysage change, l'architecture ne change pas ». */}
                  {/* eslint-disable-next-line @next/next/no-img-element -- vignette locale servie depuis public/, jamais optimisée par next/image dans un panneau 3D monté à la volée */}
                  <img className="staging-thumb" src={preset.thumbnail} alt="" loading="lazy" width={240} height={150} />
                  <strong>{preset.name}</strong><small>{"Lumière et matériaux uniquement ; implantation conservée."}</small>
                </button>
              ))}
            </div>
          </div>;
        })}
        <p className="edit-hint">Une mise en situation ne touche jamais l&apos;architecture : ni les murs, ni les ouvertures, ni la toiture, ni la piscine ou la terrasse. Elle décrit uniquement le décor autour du bâtiment — c&apos;est pourquoi la même villa apparaît sur toutes les vignettes, seule l&apos;ambiance change. Ces vignettes indiquent l&apos;atmosphère demandée, elles ne sont pas des exemples de rendus.</p>
      </div>

      {/* 3 — Saison, et 4 — Ambiance : mêmes réglages que le panneau Lumière, accessibles sans
         quitter l'écran de rendu. Ils sont transmis au fournisseur via le RenderSnapshot. */}
      <div className="structure-group" data-section="season">
        <p className="structure-group-title">Saison</p>
        <div className="season-grid">
          {SEASON_PRESETS.map((season) => (
            <button key={season.id} type="button" className={`season-choice${season.id === activeSeasonId ? " is-active" : ""}`} aria-pressed={season.id === activeSeasonId} title={season.description} onClick={() => onPickSeason(season.id === activeSeasonId ? null : season.id)}>
              <span className="season-swatch" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${season.foliage}, ${season.groundTint ?? season.shrub})` }} />
              <strong>{season.name}</strong>
            </button>
          ))}
        </div>
      </div>

      <div className="structure-group" data-section="ambiance">
        <p className="structure-group-title">Ambiance</p>
        {AMBIANCE_GROUPS.map((group) => (
          <div key={group} className="catalog-filters" style={{ marginBottom: 6 }}>
            {AMBIANCE_PRESETS.filter((choice) => choice.group === group).map((choice) => (
              <button key={choice.id} type="button" className={`catalog-filter${choice.id === activeAmbianceId ? " is-active" : ""}`} aria-pressed={choice.id === activeAmbianceId} onClick={() => onPickAmbiance(choice)}>{choice.label}</button>
            ))}
          </div>
        ))}
      </div>

      {/* 5 — Source IA, 6 — Provider, 7 — Modèle (point 2). « Ma clé API » n'utilise QUE la clé de
         l'utilisateur : si elle manque ou échoue, le rendu échoue en le disant — il ne bascule
         jamais silencieusement sur la clé de la plateforme (garanti côté serveur, voir
         resolveImageRenderCredentials). */}
      <div className="structure-group" data-section="source">
        <p className="structure-group-title">Source IA</p>
        <div className="render-source-grid">
          <button type="button" data-source="credits" className={`render-source${source === "credits" ? " is-active" : ""}`} aria-pressed={source === "credits"} onClick={() => onSourceChange("credits")}>
            <strong>Crédits Real3DRender</strong><small>Inclus dans votre compte, décompté de votre quota mensuel.</small>
          </button>
          <button type="button" data-source="personal" className={`render-source${source === "personal" ? " is-active" : ""}`} aria-pressed={source === "personal"} disabled={keyState !== null && !keyState.hasPersonal} onClick={() => onSourceChange("personal")}>
            <strong>Ma clé API</strong>
            <small>{keyState && !keyState.hasPersonal ? "Aucune clé enregistrée pour le rendu." : "Facturé sur votre propre compte fournisseur, sans décompte de quota."}</small>
          </button>
        </div>
        {keyState && !keyState.hasPersonal && <p className="edit-hint">Pour utiliser votre propre clé : <a href="/parametres" target="_blank" rel="noreferrer">Paramètres → IA → Mes clés API ↗</a></p>}
      </div>

      {keyState && keyState.providers.length > 0 && <div className="structure-group" data-section="provider">
        <p className="structure-group-title">Provider</p>
        <div className="catalog-filters">
          {keyState.providers.map((choice) => (
            <button key={choice.id} type="button" data-provider={choice.id} className={`catalog-filter${provider === choice.id ? " is-active" : ""}`} aria-pressed={provider === choice.id} onClick={() => { if (choice.id === provider) return; onModelChange(""); onProviderChange(choice.id); }}>{choice.name}</button>
          ))}
        </div>
        <p className="edit-hint">Seuls les fournisseurs dont le rendu photoréaliste est réellement implémenté apparaissent ici.</p>
      </div>}

      {keyState && <div className="structure-group" data-section="model">
        <p className="structure-group-title">Modèle</p>
        {keyState.models.length > 0
          ? <>
            <select className="render-model-select" value={model} onChange={(event) => onModelChange(event.target.value)} aria-label="Modèle image">
              <option value="">Modèle par défaut de Real3DRender</option>
              {keyState.models.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <p className="edit-hint">Liste réelle du catalogue de {provider}, filtrée sur les modèles sachant partir d&apos;une image de référence ET en produire une — condition nécessaire pour conserver l&apos;architecture.</p>
          </>
          : <p className="edit-hint" data-testid="no-models">Ce fournisseur ne publie sa liste de modèles qu&apos;avec une clé. Enregistrez la vôtre dans <a href="/parametres?tab=ia" target="_blank" rel="noreferrer">Paramètres → IA ↗</a> et elle apparaîtra ici. Aucun modèle n&apos;est inventé en attendant.</p>}
      </div>}

      {/* 8 — Qualité, en vraies cartes de choix (étape "REFONTE VISUELLE", point 13) : chacune dit
         ce qu'elle produit, au lieu de deux boutons interchangeables. */}
      <div className="structure-group" data-section="quality">
        <p className="structure-group-title">Qualité</p>
        <div className="render-quality-grid">
          <button type="button" className={`render-quality${quality === "preview" ? " is-active" : ""}`} aria-pressed={quality === "preview"} onClick={() => onQualityChange("preview")} disabled={status === "loading"}>
            <strong>Aperçu</strong><small>Rapide, pour valider un cadrage.</small>
          </button>
          <button type="button" className={`render-quality${quality === "high" ? " is-active" : ""}`} aria-pressed={quality === "high"} onClick={() => onQualityChange("high")} disabled={status === "loading"}>
            <strong>Haute qualité</strong><small>Image finale, exploitable en présentation.</small>
          </button>
        </div>
      </div>
      {/* Coût AVANT le clic (ticket « CRÉDITS ») : ce que la génération va coûter en crédits
         Real3DRender, et le solde qu'il restera. Avec « Ma clé API », le bloc dit à la place
         qu'aucun crédit n'est consommé — la source choisie ici est la même que celle envoyée au
         serveur, qui la revérifie de son côté. */}
      <CreditCost capability="image-render" refreshKey={status} personalOverride={source === "personal"} />
      {/* CTA dominant (point 13) : c'est l'action du panneau, elle ne ressemble plus aux autres. */}
      <button type="button" className="button button-primary render-generate" onClick={onGenerate} disabled={status === "loading"}>
        {status === "loading" ? "Génération en cours…" : "Générer le rendu"}
      </button>
      {status === "loading" && <OperationProgress label="Création de votre rendu" steps={PIPELINE_STEPS.imageRender} note="Laissez cette page ouverte : le rendu s'affiche ici dès qu'il est prêt." compact />}
      {architectureValidation?.mode === "shadow" && <p data-architecture-validation-mode="shadow">Validation architecturale : shadow — observation uniquement, sans effet sur votre rendu.</p>}
      {status === "failed" && error && <p className="edit-rejected" role="status">{error}</p>}
      {architectureValidation?.mode === "shadow" && comparison && <details><summary>Voir les mesures et la frame source</summary>
        <p>Mesures expérimentales, sans validation ni rejet du résultat.</p>
        {projectId && evidenceJobId && <a href={`/api/projects/${projectId}/renders/jobs/${evidenceJobId}`} download>Télécharger la frame source, la proposition et les mesures</a>}
        <ul>{comparison.groups.map(group => <li key={group.name}>{({ silhouette: "Silhouette bâtiment", building: "RDC", upper: "Étage", opening: "Ouvertures", pool: "Piscine", terrace: "Terrasses", fence: "Clôture", vegetation: "Végétation", stairs: "Escalier", roof: "Toiture" } as Record<string,string>)[group.name] ?? group.name} : {group.samples ? `${(group.missingFraction * 100).toFixed(1)} % de contours manquants ; écart moyen ${group.meanDistancePixels.toFixed(2)} px` : "non mesurable dans cette frame"}</li>)}</ul>
        {comparison.overlay && <img src={comparison.overlay} alt="Superposition Studio et proposition : contours concordants en cyan, écarts en rouge. Comparaison en observation." style={{ width: "100%" }} />}
        <p>Comparaison à {comparison.width} × {comparison.height} pixels ; tolérance {comparison.tolerancePixels} pixels. Cette mesure ne certifie pas la fidélité architecturale.</p>
      </details>}
      {/* Résultat : grande image centrale + actions groupées (point 13). */}
      {status === "done" && image && <div className="render-result">
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL générée côté client, jamais une ressource statique du site */}
        <img src={image} alt="Rendu photoréaliste généré" className="render-result-image" />
        {/* Origine RÉELLE de la clé utilisée, telle que rapportée par le serveur (point 2) : la
           preuve, à l'écran, qu'un rendu demandé avec « Ma clé API » n'est pas parti sur la clé
           plateforme. */}
        {resultSource && <p className="render-result-source" data-source={resultSource}>Généré avec {resultSource === "personal" ? "votre clé API personnelle" : "les crédits Real3DRender"}.</p>}
        {/* Téléchargement du rendu qui vient d'être généré (point 6) : il n'existait auparavant que
           dans l'historique, plus bas dans le panneau — le geste le plus attendu juste après une
           génération demandait donc de faire défiler et de retrouver la bonne vignette. Quand le
           rendu a été RÉELLEMENT sauvegardé (id présent dans l'historique), le lien pointe vers le
           fichier servi par notre route ; sinon il retombe sur la data URL affichée ci-dessus, qui
           est le seul exemplaire existant. */}
        <div className="render-result-actions">
          <a className="button button-secondary" href={projectId && latestRenderId ? `/api/projects/${projectId}/renders/${latestRenderId}` : image} download={`rendu-real3drender-${latestRenderId ?? "apercu"}.png`}>Télécharger</a>
          {projectId && latestRenderId && <a className="button button-secondary" href={`/api/projects/${projectId}/renders/${latestRenderId}`} target="_blank" rel="noreferrer">Ouvrir en grand</a>}
          <button type="button" className="button button-secondary" onClick={onGenerate}>Variante</button>
          {onCreateVideo && <button type="button" className="button button-primary" onClick={onCreateVideo}>Créer une vidéo ↗</button>}
        </div>

        {/* « Modifier ce rendu » (point 18) : un rendu terminé n'est pas une image morte. On repart
           de CETTE image, on décrit ce qu'on veut ajouter ou changer, et le résultat devient une
           VERSION de plus — l'originale reste ouvrable (point 19). Le bâtiment, lui, ne bouge pas :
           le snapshot de la scène part avec la demande et verrouille l'architecture (point 20). */}
        {latestRenderId && <div className="render-edit" data-section="edit-render">
          <p className="structure-group-title">Modifier ce rendu</p>
          <textarea
            className="render-edit-input"
            rows={2}
            maxLength={400}
            aria-label="Ce que vous voulez ajouter ou changer"
            placeholder="Ajouter un palmier à gauche, deux fauteuils sur la terrasse, un éclairage extérieur chaud…"
            value={editInstruction}
            onChange={(event) => setEditInstruction(event.target.value)}
          />
          <div className="render-edit-actions">
            <button type="button" className="button button-primary" data-testid="apply-render-edit" disabled={editInstruction.trim().length === 0}
              onClick={() => { onEditRender(latestRenderId, editInstruction); setEditInstruction(""); }}>
              Appliquer la modification
            </button>
          </div>
          <p className="edit-hint">Mobilier, plantes, lumière, décoration, matières : seul ce que vous demandez change. Volumes, murs, toiture, ouvertures, terrasse, piscine et perspective sont conservés à l&apos;identique.</p>
        </div>}

        {versions.length > 1 && <div className="render-versions" data-section="versions">
          <p className="structure-group-title">Versions ({versions.length})</p>
          <div className="render-version-strip">
            {versions.map((version, index) => (
              <button key={version.id} type="button" data-version={version.id}
                className={`render-version${version.id === activeRenderId ? " is-active" : ""}`}
                aria-pressed={version.id === activeRenderId}
                title={version.instruction ?? "Rendu initial"}
                onClick={() => onSelectVersion(version)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- image en data URI déjà en mémoire, jamais une ressource distante à optimiser */}
                <img src={version.image} alt="" />
                <span>V{index + 1}</span>
              </button>
            ))}
          </div>
          <p className="edit-hint">Chaque modification crée une version : aucune n&apos;écrase la précédente. Choisissez-en une pour la rouvrir, la télécharger, la modifier à nouveau ou en faire une vidéo.</p>
        </div>}
      </div>}
      <p className="entity-panel-note">Le rendu est une image générée à partir de la vue actuelle : il ne modifie jamais l&apos;architecture, les matériaux, le mobilier ou la caméra du projet. La toiture, la terrasse, la piscine, la végétation, les revêtements extérieurs et la saison choisie sont transmis au moteur de rendu.</p>

      {projectId && history && history.length > 0 && <div className="render-history" style={{ marginTop: 20 }}>
        <p className="eyebrow">Historique de ce projet</p>
        <ul className="render-history-list">
          {history.map((item) => {
            const fileUrl = `/api/projects/${projectId}/renders/${item.id}`;
            return <li key={item.id} className="render-history-item">
              {/* eslint-disable-next-line @next/next/no-img-element -- servie par notre propre route (octets bruts), jamais un asset statique */}
              <img src={fileUrl} alt={`Rendu du ${DATE_FORMATTER.format(new Date(item.createdAt))}`} loading="lazy" />
              <p className="render-history-meta">{DATE_FORMATTER.format(new Date(item.createdAt))} · {QUALITY_LABEL[item.quality]}</p>
              <div className="render-history-actions">
                <a href={fileUrl} target="_blank" rel="noreferrer">Ouvrir</a>
                <a href={fileUrl} download={`rendu-${item.id}`}>Télécharger</a>
                {onUseForVideo && <button type="button" onClick={() => onUseForVideo(item.id)}>Vidéo</button>}
                <button type="button" onClick={() => void deleteRender(item.id)} aria-label="Supprimer ce rendu">Supprimer</button>
              </div>
            </li>;
          })}
        </ul>
      </div>}
    </>}
  </aside>;
}
