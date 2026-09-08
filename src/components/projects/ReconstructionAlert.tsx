import type { PlanReliability } from "@/types";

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
export function ReconstructionAlert({ reliability }: { reliability?: PlanReliability | null }) {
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
