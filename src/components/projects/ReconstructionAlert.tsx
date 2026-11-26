"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";


import { useState } from "react";
import type { FindingResolution, PlanReliability } from "@/types";
import { MAX_SCALE_DENOMINATOR, MIN_SCALE_DENOMINATOR } from "@/lib/plan-import/pdf-vector-walls";

// AVERTISSEMENT DE RECONSTRUCTION (ticket « RECONSTRUCTION 3D FAUSSE SUR DOSSIER ARCHITECTURAL
// RÉEL », point 8 : « Ne jamais donner une fausse assurance »).
//
// Le défaut corrigé était affiché noir sur blanc dans le Studio : « 30 pièces · 74 murs ·
// 0 ouverture · 85 % de confiance », sur un dossier de six documents montrant des dizaines de
// portes et de fenêtres. Les trois premiers chiffres étaient faux et le quatrième affirmait qu'ils
// ne l'étaient pas.
//
// Ce composant n'invente aucune analyse : il affiche les constats DÉJÀ mesurés par
// plan-plausibility.ts et enregistrés avec le plan. Chaque constat vient avec les nombres qui l'ont
// déclenché, pour que l'utilisateur puisse le vérifier sur son propre dessin plutôt que d'avoir à
// croire un message. Rien n'est affiché quand rien n'a été relevé — un dossier correctement
// reconstruit ne doit pas être inquiété.
//
// Un contrôle de lecture non résolu n'invalide pas le dossier architectural. La saisie d'une
// échelle connue reste un recours facultatif ; l'utilisateur n'a pas à inventer une mesure.
export function ReconstructionAlert({ reliability, projectId, onResolved }: {
  reliability?: PlanReliability | null;
  /** Sans lui, les constats restent affichés — mais sans action : une correction s'enregistre sur
   *  un projet, et ce composant sert aussi là où il n'y en a pas encore. */
  projectId?: string;
  /** Appelé après l'enregistrement d'une échelle : à l'appelant de relancer la reconstruction, la
   *  géométrie devant être RECALCULÉE pour que la décision ait un effet. */
  onResolved?: () => void;
}) {
  const ui = useTranslations();

  if (!reliability || reliability.findings.length === 0) return null;
  const blocking = !reliability.trustworthy;
  return (
    <div className={`reconstruction-alert${blocking ? " is-blocking" : ""}`} role="alert" data-reconstruction-alert={blocking ? "blocking" : "warning"}>
      <p className="reconstruction-alert-title">
        {ui(blocking
          ? "Reconstruction à vérifier — la géométrie ne correspond pas au dossier."
          : "Reconstruction incomplète — certains éléments n’ont pas pu être résolus.")}
      </p>
      <ul className="reconstruction-alert-list">
        {reliability.findings.map((finding) => (
          <li key={`${finding.code}-${finding.levelId ?? "plan"}`}>
            <strong>{ui(finding.code === "PAGE_SCALE_UNCONFIRMED" ? "L’application n’a pas encore résolu l’échelle du dessin." : finding.message)}</strong>
            <span>{ui(finding.code === "PAGE_SCALE_UNCONFIRMED" ? "Les dimensions du modèle restent provisoires. Les cotes et les repères du dossier doivent être recoupés par le lecteur automatique ; la validation du document n’est pas remise en cause." : finding.measured)}</span>
            {finding.resolution && projectId
              ? <details>
                  <summary>{ui("Saisir une échelle connue (facultatif)")}</summary>
                  <PageScaleResolution resolution={finding.resolution} projectId={projectId} onResolved={onResolved} />
                </details>
              : null}
          </li>
        ))}
      </ul>
      <p className="reconstruction-alert-note">
        {ui("Les documents d’origine sont intacts. La reconstruction doit être vérifiée contre ces sources avant de produire un rendu fidèle.")}</p>
    </div>
  );
}

/** L'ÉCHELLE D'UNE PLANCHE, TRANCHÉE PAR CELUI QUI A LE DOCUMENT SOUS LES YEUX. Le minimum prouvé
 *  est rappelé et imposé : en dessous, la planche ne pourrait pas contenir le plancher qu'elle
 *  imprime, et ce serait une deuxième échelle impossible. Rien n'est proposé par défaut — une
 *  suggestion serait une valeur inventée. */
function PageScaleResolution({ resolution, projectId, onResolved }: { resolution: FindingResolution; projectId: string; onResolved?: () => void }) {
  const ui = useTranslations();

  const [value, setValue] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [error, setError] = useState<string | null>(null);
  const floor = Math.max(resolution.minimumDenominator, MIN_SCALE_DENOMINATOR);
  // ÉCHELLE ESTIMÉE (image sans cotes) : on ne demande pas un dénominateur, qui ne veut rien dire
  // pour une capture d'écran, mais UNE dimension réelle — la plus grande du bâtiment. L'échelle
  // s'en déduit par une règle de trois.
  const estimatedExtent = resolution.estimatedExtentM;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const typed = Number(value.replace(",", "."));
    const denominator = estimatedExtent ? resolution.statedDenominator * (typed / estimatedExtent) : typed;
    if (estimatedExtent && !(Number.isFinite(typed) && typed > 0)) { setError("Indiquez la longueur réelle en mètres, par exemple 27,5."); return; }
    if (!Number.isFinite(denominator) || denominator < floor || denominator > MAX_SCALE_DENOMINATOR) {
      setError(estimatedExtent ? "Cette longueur donne une échelle hors des valeurs acceptées. Vérifiez la dimension saisie." : `Indiquez un dénominateur entre ${floor} et ${MAX_SCALE_DENOMINATOR}.`);
      return;
    }
    setState("saving"); setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/documents`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documents: [{ id: resolution.documentId, scaleDenominator: Math.round(denominator) }] }),
      });
      if (!response.ok) { setState("failed"); setError("L’échelle n’a pas pu être enregistrée. Réessayez."); return; }
      setState("saved");
      onResolved?.();
    } catch {
      setState("failed"); setError("L’échelle n’a pas pu être enregistrée. Réessayez.");
    }
  }

  if (state === "saved") {
    return <p className="reconstruction-alert-resolved">
      {ui("Échelle enregistrée pour la page ")}{resolution.page}{ui(". Relancez la reconstruction pour que la géométrie soit recalculée à cette échelle.")}</p>;
  }
  if (estimatedExtent) {
    return (
      <form className="reconstruction-alert-resolution" onSubmit={submit}>
        <label htmlFor={`page-scale-${resolution.documentId}`}>{ui("Longueur réelle de la plus grande dimension du bâtiment (m)")}</label>
        <div className="reconstruction-alert-resolution-row">
          <input
            id={`page-scale-${resolution.documentId}`} type="text" inputMode="decimal" value={value}
            placeholder={estimatedExtent.toFixed(2)} onChange={(event) => setValue(event.target.value)}
            aria-describedby={`page-scale-help-${resolution.documentId}`}
          />
          <span aria-hidden="true">m</span>
          <button type="submit" className="button button-quiet" disabled={state === "saving"}>
            {ui(state === "saving" ? "Enregistrement…" : "Enregistrer")}
          </button>
        </div>
        <p id={`page-scale-help-${resolution.documentId}`} className="reconstruction-alert-resolution-help">
          {ui("L’image ne porte pas de cotes lisibles : l’échelle a été estimée sur l’épaisseur des murs, et la plus grande dimension du bâtiment sort à ")}{estimatedExtent.toFixed(2)}{ui(" m. Indiquez sa vraie longueur pour remettre tout le plan à l’échelle. Les dimensions restent provisoires tant que ce n’est pas fait.")}</p>
        {error ? <p role="status" className="reconstruction-alert-resolution-error">{ui(error)}</p> : null}
      </form>
    );
  }
  return (
    <form className="reconstruction-alert-resolution" onSubmit={submit}>
      <label htmlFor={`page-scale-${resolution.documentId}`}>{ui("Échelle connue du dessin — page ")}{resolution.page}</label>
      <div className="reconstruction-alert-resolution-row">
        <span aria-hidden="true">1/</span>
        <input
          id={`page-scale-${resolution.documentId}`} type="number" inputMode="numeric"
          min={floor} max={MAX_SCALE_DENOMINATOR} step={1} value={value}
          placeholder={ui("≥ {0}", floor)} onChange={(event) => setValue(event.target.value)}
          aria-describedby={`page-scale-help-${resolution.documentId}`}
        />
        <button type="submit" className="button button-quiet" disabled={state === "saving"}>
          {ui(state === "saving" ? "Enregistrement…" : "Enregistrer")}
        </button>
      </div>
      <p id={`page-scale-help-${resolution.documentId}`} className="reconstruction-alert-resolution-help">
        {ui("Échelle lue dans le cartouche : 1/")}{resolution.statedDenominator}{ui(". Utilisez cette correction uniquement si vous connaissez l’échelle applicable à ce fichier. Ne renseignez pas de valeur estimée. Les dimensions du modèle restent provisoires tant que la lecture n’est pas résolue.")}</p>
      {error ? <p role="status" className="reconstruction-alert-resolution-error">{ui(error)}</p> : null}
    </form>
  );
}
