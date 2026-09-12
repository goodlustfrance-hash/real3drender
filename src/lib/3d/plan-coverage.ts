// COUVERTURE : « SUR COMBIEN ? » — la question que le pourcentage de fiabilité ne pose jamais.
//
// CE QUI N'ALLAIT PAS (ticket « LIVRAISON PRODUIT », point 18)
//
//   « 98 % de confiance » sur un dossier dont cinq espaces seulement ont été reconstruits est une
//   phrase vraie qui trompe. Les 98 % décrivent la QUALITÉ de ce qui a été reconstruit ; ils ne
//   disent rien de la PART du dossier qui l'a été. Un moteur qui ne reconstruit qu'un mur, mais
//   très bien, affiche 100 %.
//
//   plan-certainty.ts avait déjà traité la moitié du problème : le pourcentage y dit sur quelles
//   FAMILLES il porte (« confiance murs et ouvertures »). Il restait muet sur la seconde moitié :
//   parmi ce que le dossier DOCUMENTE, combien a été effectivement modélisé.
//
// D'OÙ VIENT LE CHIFFRE
//
//   D'aucun nouveau calcul. Le rapport de complétude (architecture/completeness.ts) énumère déjà,
//   pièce par pièce, ce que le dossier documente et l'état de chacun : reconstruit, partiellement
//   reconstruit, en attente d'une décision, absent, ou volontairement non modélisé. Ce module ne
//   fait que COMPTER ces états et les nommer. Il n'invente aucune note, ne pondère rien par une
//   heuristique, et ne peut pas être plus optimiste que le rapport qu'il lit.
//
//   Règle qui prime sur toutes les autres : « Complète » n'est prononcé que si RIEN n'est en
//   attente, absent, ni partiel. Un seul élément non tranché suffit à dire « Bonne » au mieux —
//   jamais l'inverse (voir tests).
import type { ArchitecturalCompleteness, CompletionState } from "../architecture/completeness.ts";

/** États qui comptent comme RÉELLEMENT reconstruit. Une décision utilisateur vaut reconstruction :
 *  c'est tout l'intérêt du parcours assisté — ce qui a été tranché n'est plus en attente. */
const COVERED: CompletionState[] = ["reconstructed", "user_resolved"];
/** Reconstruit en partie : ni un succès, ni un manque. Compté à part, jamais arrondi vers le haut. */
const PARTIAL: CompletionState[] = ["partially_reconstructed"];
/** En attente d'une décision : c'est exactement ce que le parcours assisté doit demander. */
const PENDING: CompletionState[] = ["requires_user_resolution", "unresolved"];
/** Documenté mais absent de la reconstruction. */
const ABSENT: CompletionState[] = ["missing"];
/** Écarté volontairement : hors du dénominateur, sinon on reprocherait au moteur un choix assumé. */
const EXCLUDED: CompletionState[] = ["intentionally_not_modeled"];

export type PlanCoverageGrade = "complete" | "bonne" | "partielle";

export interface PlanCoverage {
  /** `null` = aucun dossier analysé : on écrit « non mesurée », jamais un niveau par défaut. */
  grade: PlanCoverageGrade | null;
  covered: number;
  partial: number;
  pending: number;
  absent: number;
  excluded: number;
  /** Dénominateur réel : tout ce que le dossier documente, moins ce qui est volontairement écarté. */
  documented: number;
  /** Mentions de texte (un mot lu dans le dossier) comptées À PART : une mention prouve qu'un sujet
   *  est évoqué, jamais qu'un objet existe (voir completeness.ts). Elles ne gonflent donc pas la
   *  couverture, mais elles ne sont pas perdues non plus. */
  mentionsOnly: number;
}

export const PLAN_COVERAGE_LABELS: Record<PlanCoverageGrade, string> = {
  complete: "Complète",
  bonne: "Bonne",
  partielle: "Partielle",
};

/** Seuil de « Bonne ». En dessous, « Partielle » : la moitié d'un dossier reconstruit ne se dit pas
 *  « bonne couverture ». Au-dessus, « Bonne » — mais jamais « Complète », qui exige zéro reste. */
const GOOD_RATIO = 0.75;

export function planCoverage(report: ArchitecturalCompleteness | undefined | null): PlanCoverage {
  const empty: PlanCoverage = { grade: null, covered: 0, partial: 0, pending: 0, absent: 0, excluded: 0, documented: 0, mentionsOnly: 0 };
  if (!report || report.entries.length === 0) return empty;

  // Une mention n'est pas un objet : elle est comptée à part et sort du dénominateur.
  const elements = report.entries.filter((entry) => entry.evidenceKind !== "mention");
  const mentionsOnly = report.entries.length - elements.length;
  if (elements.length === 0) return { ...empty, mentionsOnly };

  const count = (states: CompletionState[]) => elements.filter((entry) => states.includes(entry.state)).length;
  const covered = count(COVERED);
  const partial = count(PARTIAL);
  const pending = count(PENDING);
  const absent = count(ABSENT);
  const excluded = count(EXCLUDED);
  const documented = elements.length - excluded;
  if (documented <= 0) return { ...empty, excluded, mentionsOnly };

  // Un partiel vaut une demi-reconstruction : il serait faux de le compter pour rien, et malhonnête
  // de le compter pour un.
  const ratio = (covered + partial * 0.5) / documented;
  const grade: PlanCoverageGrade =
    pending === 0 && absent === 0 && partial === 0 ? "complete"
    : ratio >= GOOD_RATIO ? "bonne"
    : "partielle";

  return { grade, covered, partial, pending, absent, excluded, documented, mentionsOnly };
}

/** La phrase du point 18 : « 5 espaces reconstruits sur les espaces documentés. Certaines cloisons
 *  restent à confirmer. » Elle est CALCULÉE, jamais rédigée d'avance : chaque nombre vient du
 *  rapport. Renvoie `null` quand il n'y a rien à dire — on n'affiche pas une phrase creuse. */
export function coverageSentence(coverage: PlanCoverage): string | null {
  if (coverage.grade === null) {
    return coverage.mentionsOnly > 0
      ? "Le dossier évoque des éléments d'architecture, mais aucun n'a encore été rattaché à une géométrie : la couverture n'est pas mesurable."
      : null;
  }
  const parts: string[] = [`${coverage.covered} élément${coverage.covered > 1 ? "s" : ""} documenté${coverage.covered > 1 ? "s" : ""} sur ${coverage.documented} ${coverage.covered > 1 ? "sont reconstruits" : "est reconstruit"}.`];
  if (coverage.partial > 0) parts.push(`${coverage.partial} ${coverage.partial > 1 ? "sont reconstruits partiellement" : "est reconstruit partiellement"}.`);
  if (coverage.pending > 0) parts.push(`${coverage.pending} ${coverage.pending > 1 ? "restent à confirmer" : "reste à confirmer"}.`);
  if (coverage.absent > 0) parts.push(`${coverage.absent} ${coverage.absent > 1 ? "n'ont pas été retrouvés" : "n'a pas été retrouvé"} dans la reconstruction.`);
  if (coverage.excluded > 0) parts.push(`${coverage.excluded} ${coverage.excluded > 1 ? "sont volontairement non modélisés" : "est volontairement non modélisé"} et ${coverage.excluded > 1 ? "ne comptent" : "ne compte"} pas dans ce total.`);
  if (coverage.mentionsOnly > 0) parts.push(`${coverage.mentionsOnly} mention${coverage.mentionsOnly > 1 ? "s" : ""} du dossier ${coverage.mentionsOnly > 1 ? "n'ont" : "n'a"} pas de géométrie associée et ${coverage.mentionsOnly > 1 ? "ne comptent" : "ne compte"} pas ici.`);
  return parts.join(" ");
}

/** Libellé court affiché à côté de la fiabilité. Jamais un pourcentage : la couverture se lit en
 *  niveaux, pour qu'on ne puisse pas la confondre avec le taux de fiabilité juste à côté. */
export function coverageLabel(coverage: PlanCoverage): string {
  return coverage.grade === null ? "non mesurée" : PLAN_COVERAGE_LABELS[coverage.grade];
}
