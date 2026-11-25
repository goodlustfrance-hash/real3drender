"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { AiChoice, type AiChoiceValue } from "@/components/ai/AiChoice";
import { StagingPicker } from "./StagingPicker";
import { OperationProgress } from "@/components/ui/OperationProgress";
import { PIPELINE_STEPS } from "@/lib/ui/operation-progress";
import { DECOR_SECTION_LABELS, readDecorIntent, type DecorIntent, type DecorSection } from "@/lib/workspace/decor-intent";
import type { StudioMode } from "@/lib/workspace/studio-mode";

// DÉCORER — l'outil unique du ticket « SIMPLIFIER REAL3DRENDER » (points 2, 3 et 4).
//
// Ce qu'il regroupe, et qui vivait avant dans CINQ entrées distinctes de la barre principale :
// mobilier, matériaux, extérieur/végétation, lumière/ambiance, style. Rien n'a été réécrit : les
// panneaux existants (AddFurniturePanel, MaterialPickerPanel, ExteriorPanel, LightingPanel,
// ImaginePanel) sont passés tels quels en `ReactNode` par Real3DScene et rendus ici sous l'onglet
// correspondant. C'est délibéré — dupliquer leur logique aurait créé un second parcours pour la
// même intention, ce que le point 4 interdit explicitement.
//
// L'onglet « Tout » ajoute ce qui n'existait nulle part : une demande en langage naturel, lue par
// readDecorIntent (decor-intent.ts) qui dit QUELLE fonction interne elle va ouvrir, avant d'agir. Un
// utilisateur voit donc toujours ce que le système a compris ; il n'y a pas d'aiguillage silencieux.
export interface DecorPanelSections {
  furniture: ReactNode;
  materials: ReactNode;
  exterior: ReactNode;
  light: ReactNode;
  style: ReactNode;
}

const SECTIONS: DecorSection[] = ["all", "furniture", "materials", "exterior", "light", "style"];

export function DecorPanel({ onCancel, section, onSectionChange, mode, onClose, request, onRequestChange, onRun, stagingId, onStagingChange, ai, onAiChange, status, error, image, disabledReason, resultSource, sections }: {
  section: DecorSection;
  onSectionChange: (section: DecorSection) => void;
  mode: StudioMode;
  onClose: () => void;
  request: string;
  onRequestChange: (value: string) => void;
  /** Exécute l'intention lue : ouvrir la bonne sous-section, ou lancer une génération. */
  onRun: (intent: DecorIntent) => void;
  /** Interrompt la génération en cours (point 1). */
  onCancel?: () => void;
  stagingId: string | null;
  onStagingChange: (stagingId: string | null) => void;
  ai: AiChoiceValue;
  onAiChange: (value: AiChoiceValue) => void;
  status: "idle" | "loading" | "done" | "review" | "failed";
  error: string | null;
  image: string | null;
  disabledReason: string | null;
  resultSource: "personal" | "platform" | null;
  sections: DecorPanelSections;
}) {
  const ui = useTranslations();

  // L'intention est relue à CHAQUE frappe : l'utilisateur voit le système comprendre pendant qu'il
  // écrit, plutôt que de découvrir l'aiguillage après avoir payé une génération.
  const [aiUnavailable, setAiUnavailable] = useState<string | null>("Vérification des IA disponibles…");
  const intent = useMemo(() => readDecorIntent(request), [request]);
  // POURQUOI « APPLIQUER » EST GRIS — même règle que partout : un bouton inactif porte sa raison à
  // l'écran. Ici, la première est presque toujours la bonne : le champ de demande est vide.
  const runBlockedReason = request.trim().length === 0 ? "Écrivez ce que vous voulez : « ajoute une table basse », « mur beige », « parquet clair », « ambiance soirée »."
    : status === "loading" ? "Génération en cours."
    : (intent.kind === "render" || intent.kind === "staging") && (disabledReason || aiUnavailable) ? (disabledReason ?? aiUnavailable)
    : null;
  // La tâche envoyée au sélecteur d'IA dépend de ce que l'utilisateur demande : avec un décor, le
  // modèle doit savoir composer un environnement EN PLUS de préserver l'architecture.
  const task = stagingId || intent.kind === "staging" ? "render-staging" : "render-architecture";

  return <div className="decor-stack">
    <nav className="decor-tabs" aria-label={ui("Sections de Décorer")}>
      {SECTIONS.map((entry) => (
        <button key={entry} type="button" data-decor-section={entry} className={`decor-tab${section === entry ? " is-active" : ""}`} aria-pressed={section === entry} onClick={() => onSectionChange(entry)}>{ui(DECOR_SECTION_LABELS[entry])}</button>
      ))}
    </nav>

    {section === "all" && <aside className="entity-panel" aria-label={ui("Décorer")}>
      <div className="entity-panel-head">
        <p className="eyebrow">{ui("Décorer")}</p>
        <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>
      </div>

      <div className="structure-group" data-section="surface-colors">
        <button type="button" className="button button-secondary" onClick={() => onSectionChange("materials")}>{ui("Changer les couleurs & matières →")}</button>
        <p className="edit-hint">{ui("Cliquez sur le mur, le toit ou le meuble à personnaliser. Vos choix s’affichent directement dans la 3D, sans génération.")}</p>
      </div>
      <div className="structure-group" data-section="request">
        <p className="structure-group-title">{ui("Demande")}</p>
        <textarea
          className="decor-request"
          rows={2}
          aria-label={ui("Décrivez ce que vous voulez faire")}
          placeholder={ui("ex. Crée un jardin méditerranéen · Change le sol en parquet clair · Ajoute une table basse")}
          value={request}
          onChange={(event) => onRequestChange(event.target.value)}
        />
        {/* Ce que le système a compris, AVANT d'agir. `matched` montre les mots réellement reconnus :
           une phrase mal lue se corrige d'un mot, elle ne coûte pas une génération. */}
        {request.trim().length > 0 && <p className="decor-intent" data-testid="decor-intent" data-intent={intent.kind}>
          <strong>{ui("Compris :")}</strong> {ui(intent.explanation)}
          {intent.matched.length > 0 && <span className="decor-intent-words"> {ui(" (reconnu : ")}{ui(intent.matched.join(", "))})</span>}
        </p>}
        <button type="button" className="button button-secondary" data-testid="decor-run" title={ui(runBlockedReason ?? undefined)} disabled={request.trim().length === 0 || status === "loading" || ((intent.kind === "render" || intent.kind === "staging") && Boolean(disabledReason || aiUnavailable))} onClick={() => onRun(intent)}>
          {ui(intent.kind === "staging" || intent.kind === "render" ? "Appliquer et générer" : intent.ambianceId ? "Appliquer cette ambiance" : ui("Ouvrir {0}", DECOR_SECTION_LABELS[intent.section]))}
        </button>
        {/* Le bouton reste gris tant que rien n'est demandé : c'est juste, mais un champ vide à côté
            d'un bouton gris ne dit pas lequel des deux attend l'autre. On le dit. */}
        {runBlockedReason && <p className="edit-hint" data-field="decor-run-reason">{ui(runBlockedReason)}</p>}
      </div>

      {/* Produit (point 3). Dans le Studio 3D, un produit se pose depuis l'onglet Mobilier : les deux
         bibliothèques y sont déjà réunies (useDynamicFurnitureCatalog fusionne la collection commune
         et vos produits publiés). Un second sélecteur ici serait le doublon que le point 4 interdit. */}
      <div className="structure-group" data-section="product">
        <p className="structure-group-title">{ui("Produit")}</p>
        <div className="catalog-filters">
          <button type="button" className="catalog-filter" onClick={() => onSectionChange("furniture")}>{ui("Choisir dans mes bibliothèques →")}</button>
        </div>
        <p className="edit-hint">{ui("Bibliothèque personnelle et collection commune sont réunies dans l'onglet Mobilier. Un produit sans modèle 3D (GLB) n'est pas plaçable dans la scène : il est signalé comme tel, et reste utilisable dans « Modifier ma photo ».")}</p>
      </div>

      <StagingPicker stagingId={stagingId} onStagingChange={onStagingChange} />

      <AiChoice capability="image-render" task={task} mode={mode} value={ai} onChange={onAiChange} resultSource={resultSource} onAvailabilityChange={setAiUnavailable} />

      {disabledReason
        ? <p className="entity-panel-empty">{ui(disabledReason)}</p>
        : <button type="button" className="button button-primary render-generate" data-testid="decor-generate" title={ui(status === "loading" ? "Génération en cours." : aiUnavailable ?? "Lancer la génération")} disabled={status === "loading" || !!aiUnavailable} onClick={() => onRun({ ...intent, kind: "render", section: "all", ...(stagingId ? { stagingId } : {}) })}>
          {ui(status === "loading" ? "Génération en cours…" : status === "failed" ? "Réessayer" : "Générer")}
        </button>}
      {aiUnavailable && status !== "loading" && <p className="edit-hint" role="status" data-testid="decor-blocked">{ui(aiUnavailable)}</p>}
      {status === "loading" && onCancel && <button type="button" className="button button-secondary" data-testid="decor-cancel" onClick={onCancel}>{ui("Annuler la génération")}</button>}
      {status === "loading" && <OperationProgress label={ui("Création de votre visuel")} steps={PIPELINE_STEPS.imageRender} note="Laissez cette page ouverte : le résultat s'affiche ici dès qu'il est prêt. Délai maximum : 120 secondes." compact />}
      {(status === "failed" || status === "review") && error && <p className={status === "review" ? "edit-hint" : "edit-rejected"} role="status">{ui(error)}</p>}
      {(status === "done" || status === "review") && image && <div className="render-result">
        {status === "review" && <p>{ui("Illustration IA non validée. Ouvrez Rendu → Mes rendus pour la consulter en grand ou la télécharger sans relancer l’IA.")}</p>}
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL générée côté client, jamais une ressource statique du site */}
        <img src={image} alt={ui("Visuel généré depuis Décorer")} className="render-result-image" />
      </div>}
    </aside>}

    {section === "furniture" && sections.furniture}
    {section === "materials" && sections.materials}
    {section === "exterior" && sections.exterior}
    {section === "light" && sections.light}
    {section === "style" && sections.style}
  </div>;
}
