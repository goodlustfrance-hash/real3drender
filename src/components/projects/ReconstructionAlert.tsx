"use client";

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
// UN CONSTAT QUI SE TRANCHE SE TRANCHE ICI. Une planche réduite garde le cartouche de son original,
// et rien sur le tirage ne dit de combien : le contrôle de surface PROUVE que l'échelle annoncée
// est impossible sans pouvoir donner la vraie. Aucune mesure ne tranchera — seul l'utilisateur le
// peut. Lui dire « indiquez l'échelle réelle » sans lui donner où l'écrire laissait le dossier
// bloqué sur un bâtiment lu deux fois trop petit, dont les murs passent pour de la menuiserie.
export function ReconstructionAlert({ reliability, projectId, onResolved }: {
  reliability?: PlanReliability | null;
  /** Sans lui, les constats restent affichés — mais sans action : une correction s'enregistre sur
   *  un projet, et ce composant sert aussi là où il n'y en a pas encore. */
  projectId?: string;
  /** Appelé après l'enregistrement d'une échelle : à l'appelant de relancer la reconstruction, la
   *  géométrie devant être RECALCULÉE pour que la décision ait un effet. */
  onResolved?: () => void;
}) {
  if (!reliability || reliability.findings.length === 0) return null;
  const blocking = !reliability.trustworthy;
  return (
    <div className={`reconstruction-alert${blocking ? " is-blocking" : ""}`} role="alert" data-reconstruction-alert={blocking ? "blocking" : "warning"}>
      <p className="reconstruction-alert-title">
        {blocking
          ? "Reconstruction à vérifier — la géométrie ne correspond pas au dossier."
          : "Reconstruction incomplète — certains éléments n’ont pas pu être résolus."}
      </p>
      <ul className="reconstruction-alert-list">
        {reliability.findings.map((finding) => (
          <li key={`${finding.code}-${finding.levelId ?? "plan"}`}>
            <strong>{finding.message}</strong>
            <span>{finding.measured}</span>
            {finding.resolution && projectId
              ? <PageScaleResolution resolution={finding.resolution} projectId={projectId} onResolved={onResolved} />
              : null}
          </li>
        ))}
      </ul>
      <p className="reconstruction-alert-note">
        Les documents d’origine sont intacts&nbsp;: corrigez le type ou le niveau d’un document dans
        «&nbsp;Vérifier mon dossier&nbsp;», puis relancez la reconstruction. Les murs et les
        ouvertures restent modifiables à la main dans le Studio.
      </p>
    </div>
  );
}

/** L'ÉCHELLE D'UNE PLANCHE, TRANCHÉE PAR CELUI QUI A LE DOCUMENT SOUS LES YEUX. Le minimum prouvé
 *  est rappelé et imposé : en dessous, la planche ne pourrait pas contenir le plancher qu'elle
 *  imprime, et ce serait une deuxième échelle impossible. Rien n'est proposé par défaut — une
 *  suggestion serait une valeur inventée. */
function PageScaleResolution({ resolution, projectId, onResolved }: { resolution: FindingResolution; projectId: string; onResolved?: () => void }) {
  const [value, setValue] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [error, setError] = useState<string | null>(null);
  const floor = Math.max(resolution.minimumDenominator, MIN_SCALE_DENOMINATOR);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const denominator = Number(value);
    if (!Number.isFinite(denominator) || denominator < floor || denominator > MAX_SCALE_DENOMINATOR) {
      setError(`Indiquez un dénominateur entre ${floor} et ${MAX_SCALE_DENOMINATOR}.`);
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
      Échelle enregistrée pour la page {resolution.page}. Relancez la reconstruction pour que la
      géométrie soit recalculée à cette échelle.
    </p>;
  }
  return (
    <form className="reconstruction-alert-resolution" onSubmit={submit}>
      <label htmlFor={`page-scale-${resolution.documentId}`}>Échelle réelle de la page {resolution.page}</label>
      <div className="reconstruction-alert-resolution-row">
        <span aria-hidden="true">1/</span>
        <input
          id={`page-scale-${resolution.documentId}`} type="number" inputMode="numeric"
          min={floor} max={MAX_SCALE_DENOMINATOR} step={1} value={value}
          placeholder={`≥ ${floor}`} onChange={(event) => setValue(event.target.value)}
          aria-describedby={`page-scale-help-${resolution.documentId}`}
        />
        <button type="submit" className="button button-quiet" disabled={state === "saving"}>
          {state === "saving" ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
      <p id={`page-scale-help-${resolution.documentId}`} className="reconstruction-alert-resolution-help">
        Le cartouche annonce 1/{resolution.statedDenominator}, ce que la planche dément : au moins
        1/{floor}. Si ce tirage est une réduction, l’échelle est écrite sur l’original ou se mesure
        sur une cote connue.
      </p>
      {error ? <p role="status" className="reconstruction-alert-resolution-error">{error}</p> : null}
    </form>
  );
}
