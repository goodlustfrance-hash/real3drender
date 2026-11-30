"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { OperationProgress } from "@/components/ui/OperationProgress";
import { REBUILD_STEPS, REBUILD_STEP_LABELS } from "@/lib/projects/rebuild-steps";
import { REBUILD_WARNING, describeAiNeeds } from "@/lib/projects/rebuild-messages";
import { useRebuildJob } from "@/components/projects/use-rebuild-job";
import { DossierAnalysisLauncher } from "./DossierAnalysisLauncher";

// LANCER UNE RECONSTRUCTION, PARTOUT PAREIL (ticket « STUDIO : RELANCER LA RECONSTRUCTION DU
// DOSSIER »).
//
// Le même composant sert le dossier d'un projet encore vide et le panneau Sources d'un Studio déjà
// ouvert. Ce qu'il refuse de faire :
//
//   - lancer sans dire ce qui sera recalculé (point 4) ;
//   - déclencher une analyse IA payante sans l'avoir annoncée et fait accepter (point 5) ;
//   - promettre qu'une édition manuelle sera préservée : la géométrie repart des documents ;
//   - laisser croire que le bâtiment actuel est perdu pendant le calcul — il ne l'est jamais, le
//     nouveau plan ne remplace l'ancien qu'une fois la reconstruction réussie (point 3).
export function RebuildLauncher({ projectId, disabled = false, disabledReason, ctaLabel, busyLabel, onRebuilt, variant = "page", aside }: {
  projectId: string | null;
  disabled?: boolean;
  /** Pourquoi le dossier ne peut pas être reconstruit, quand c'est le cas. */
  disabledReason?: string | null;
  ctaLabel: string;
  busyLabel: string;
  onRebuilt?: (projectId: string) => void;
  /** `panel` : colonne étroite de l'inspecteur du Studio. `page` : pleine largeur du dossier. */
  variant?: "page" | "panel";
  /** Texte propre à l'appelant affiché à côté du bouton (état du dossier, par exemple). */
  aside?: ReactNode;
}) {
  const ui = useTranslations();

  const rebuild = useRebuildJob({ projectId, ...(onRebuilt ? { onRebuilt } : {}) });
  const { phase, job, preflight, error, result, startedAt, checkProgress, checkStartedAt } = rebuild;
  const busy = phase !== "idle";
  const blocked = disabled || !projectId;

  // Ce que la vérification a RÉELLEMENT trouvé. `ready: false` vient du même contrôle que la
  // reconstruction elle-même : le dire ici évite de lancer un job qui répondrait 409.
  const needs = preflight?.needsAi ?? [];
  const refused = preflight !== null && preflight.ready === false;
  // Les plans mesurés que l'IA peut qualifier sur demande, et l'accord — toujours décoché au départ.
  const optional = preflight?.optionalAi ?? [];
  const aiConfigured = Boolean((preflight as { analysisProvider?: { provider: string | null } } | null)?.analysisProvider?.provider);
  const [enrichMeasured, setEnrichMeasured] = useState(false);

  const confirmBlock = phase === "confirm" && preflight && <div className="rebuild-confirm" data-testid="rebuild-confirm">
    <strong>{ui("Reconstruire ce bâtiment ?")}</strong>
    <p>{ui(REBUILD_WARNING)}</p>
    {refused
      ? <p className="rebuild-confirm-blocked" data-field="blocked">{ui(preflight.reason)}</p>
      : <p className={needs.length > 0 ? "rebuild-confirm-ai" : "rebuild-confirm-free"} data-field="ai">
          {ui(describeAiNeeds(needs))}
          {preflight.local > 0 && <span> — {preflight.local} {ui(" page")}{ui(preflight.local > 1 ? "s lues" : " lue")} {ui(" localement, sans appel.")}</span>}
        </p>}
    {needs.length > 0 && <ul className="rebuild-confirm-list">
      {needs.map((need) => <li key={need.documentId}><strong>{ui(need.label)}</strong> ({ui(need.role)}) — {ui(need.reason)}</li>)}
    </ul>}
    {/* L'IA QUALIFIE, ELLE NE MESURE PAS : facultatif, payant, jamais coché d'office. Proposé seulement
        si un fournisseur est configuré — sinon la case promettrait ce qui ne peut pas avoir lieu. */}
    {!refused && optional.length > 0 && aiConfigured && <label className="rebuild-confirm-option" data-testid="rebuild-enrich-option">
      <input type="checkbox" checked={enrichMeasured} onChange={(event) => setEnrichMeasured(event.target.checked)} />
      <span>
        <strong>{ui("Faire aussi nommer les pièces et identifier les ouvertures par l'IA")}</strong>
        {" — "}{optional.length} {ui(optional.length > 1 ? "appels payants, un par plan." : "appel payant.")} {ui("Les murs et les dimensions restent ceux mesurés dans vos fichiers : l'IA n'ajoute que des noms et la nature des ouvertures.")}
      </span>
    </label>}
    <div className="rebuild-confirm-actions">
      <Button type="button" variant="secondary" onClick={rebuild.cancel}>{ui("Annuler")}</Button>
      {!refused && <Button type="button" onClick={() => void rebuild.confirm({ enrichMeasured })} data-testid="rebuild-continue">{ui("Continuer")}</Button>}
    </div>
  </div>;

  const progressBlock = phase === "running" && <OperationProgress
    label={ui(job?.label ?? "Préparation du dossier")}
    steps={REBUILD_STEPS.map((step) => REBUILD_STEP_LABELS[step])}
    activeStep={job && job.stepIndex >= 0 ? job.stepIndex : null}
    startedAt={startedAt}
    // Vrai, et vérifié : le job vit côté serveur, et le bâtiment actuel reste affiché jusqu'à ce
    // que le nouveau soit enregistré.
    // Et le document en cours, quand le serveur le dit : dix minutes sur « Lecture des plans de
    // niveau » sans savoir LEQUEL ne disaient rien — ni que ça avance, ni quelle planche est lourde.
    note={`${job?.detail ? `${ui("Document en cours :")} « ${job.detail} ». ` : ""}${ui("Le traitement continue côté serveur : vous pouvez revenir sur cette page, la reconstruction reprend son suivi. Le bâtiment actuel reste en place jusqu'à la fin.")}`}
    compact={variant === "panel"}
  />;

  // LA VÉRIFICATION SE VOIT. Elle relit réellement chaque plan du dossier et peut durer plusieurs
  // minutes : l'écran dit quel document est en cours et combien il en reste — un pourcentage RÉEL,
  // celui des documents effectivement lus, et le chronomètre du temps écoulé.
  const reading = checkProgress && checkProgress.total > 0 && checkProgress.label
    ? `${ui("Lecture de")} « ${checkProgress.label} » — ${ui("document")} ${Math.min(checkProgress.done + 1, checkProgress.total)} ${ui("sur")} ${checkProgress.total}. `
    : `${ui("Ouverture du dossier.")} `;
  const checkingBlock = phase === "checking" && <OperationProgress
    label="Vérification du dossier"
    steps={[]}
    // Tant qu'aucun document n'est fini, la barre reste animée : un « 0 % » immobile ferait croire
    // que rien ne se passe pendant la lecture du premier plan.
    percent={checkProgress && checkProgress.total > 0 && checkProgress.done > 0 ? (checkProgress.done / checkProgress.total) * 100 : null}
    startedAt={checkStartedAt}
    note={`${reading}${ui("Chaque plan est relu pour vous dire ce que la création du bâtiment va faire. Aucun appel payant pendant cette vérification.")}`}
    compact={variant === "panel"}
  />;

  const label = phase === "checking" ? "Vérification du dossier…" : phase === "running" ? busyLabel : ctaLabel;

  if (variant === "panel") {
    return <div className="panel-group rebuild-launcher" data-section="rebuild">
      <p className="side-label">{ui("Reconstruction")}</p>
      {checkingBlock}
      {confirmBlock}
      {progressBlock}
      {error && <p className="upload-error" role="alert">{ui(error)}</p>}
      {result && <p className="panel-hint" role="status" data-field="rebuild-result">{ui(result)}</p>}
      {phase !== "confirm" && <button type="button" className="panel-action is-primary" onClick={() => void rebuild.check()} disabled={blocked || busy} data-testid="rebuild-project">
        <Icon name="plan" size={15} /> {ui(label)}
      </button>}
      {!busy && disabledReason && <p className="panel-hint">{ui(disabledReason)}</p>}
      {!busy && <p className="panel-hint">{ui("Repart des documents du dossier. Le bâtiment actuel reste en place tant que la reconstruction n'a pas abouti.")}</p>}
      {projectId && <DossierAnalysisLauncher key={projectId} projectId={projectId} disabled={busy || disabled} />}
    </div>;
  }

  return <div className="rebuild-launcher">
    {checkingBlock}
    {confirmBlock}
    {progressBlock}
    <div className="documents-footer">
      <div>
        {aside}
        {error && <p className="upload-error" role="alert">{ui(error)}</p>}
        {result && <p className="documents-progress" role="status">{ui(result)}</p>}
      </div>
      <Button type="button" onClick={() => void rebuild.check()} disabled={blocked || busy} data-testid="rebuild-project">{ui(label)}</Button>
    </div>
    {projectId && <DossierAnalysisLauncher key={projectId} projectId={projectId} disabled={busy || disabled} />}
  </div>;
}
