import type { ProjectPlan } from "../../types";

// LA CONFIANCE, RAMENÉE À CE QU'ELLE COUVRE RÉELLEMENT.
//
// Le Studio affichait « 0 pièce · 206 murs · 28 ouvertures · 100 % de confiance ». Les trois
// premiers chiffres sont justes ; le quatrième affirmait une certitude TOTALE sur un plan où le
// découpage en pièces n'a rien produit. C'est la même faute que celle corrigée par
// ReconstructionAlert : un chiffre rond qui rassure sur ce qu'il n'a pas regardé.
//
// Ce module ne fabrique aucune note. Il fait deux choses, et seulement deux :
//   • il MOYENNE les confiances réellement portées par les éléments reconstruits, au lieu de lire
//     `plan.confidence`, qui vaut 1 quoi qu'il arrive ;
//   • il NOMME ce que cette moyenne couvre, et ce sur quoi elle ne dit rien.
// Un pourcentage qui dit sur quoi il porte n'est plus une fausse assurance.

export interface PlanCertainty {
  /** Moyenne des confiances RÉELLEMENT portées par les éléments du plan. `null` quand rien n'a été
   *  reconstruit : mieux vaut « — » qu'un chiffre sans objet. */
  percent: number | null;
  /** Les familles que ce pourcentage couvre, nommées. */
  covers: string[];
  /** Les familles ABSENTES du plan : le pourcentage ne dit rien d'elles. */
  missing: string[];
  /** Les mêmes, écrites telles qu'elles se lisent dans une phrase (« aucune pièce »). */
  absent: string[];
}

const FAMILIES = [
  { label: "pièces", none: "aucune pièce", pick: (plan: ProjectPlan) => plan.rooms },
  { label: "murs", none: "aucun mur", pick: (plan: ProjectPlan) => plan.walls },
  { label: "ouvertures", none: "aucune ouverture", pick: (plan: ProjectPlan) => [...plan.doors, ...plan.windows, ...plan.openings] },
];

const join = (parts: string[]): string => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}`);

export function planCertainty(plan: ProjectPlan): PlanCertainty {
  const scores: number[] = [];
  const covers: string[] = [];
  const missing: string[] = [];
  const absent: string[] = [];
  for (const family of FAMILIES) {
    const elements = family.pick(plan) as Array<{ confidence?: number }>;
    if (elements.length === 0) { missing.push(family.label); absent.push(family.none); continue; }
    const scored = elements.map((element) => element.confidence).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    if (scored.length === 0) continue;
    scores.push(...scored);
    covers.push(family.label);
  }
  return { percent: scores.length > 0 ? Math.round((scores.reduce((sum, value) => sum + value, 0) / scores.length) * 100) : null, covers, missing, absent };
}

/** Ce que le pourcentage couvre, en toutes lettres — « confiance murs et ouvertures », jamais
 *  « confiance » tout court quand une famille manque. */
export function certaintyLabel(certainty: PlanCertainty): string {
  if (certainty.percent === null) return "aucun élément reconstruit";
  return certainty.missing.length === 0 ? "confiance" : `confiance ${join(certainty.covers)}`;
}

/** La phrase qui dit ce que le chiffre NE couvre pas. `null` quand il couvre tout. */
export function certaintyGap(certainty: PlanCertainty): string | null {
  if (certainty.absent.length === 0) return null;
  const what = certainty.absent.join(" ni ");
  if (certainty.percent === null || certainty.covers.length === 0) return `Ce plan ne contient ${what} : il n'y a rien sur quoi porter une confiance.`;
  return `Ce plan ne contient ${what} : le pourcentage affiché ne porte que sur ${join(certainty.covers.map((family) => `les ${family}`))}.`;
}
