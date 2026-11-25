import type { PlanCertainty } from "../3d/plan-certainty";
import type { PlanCoverage } from "../3d/plan-coverage";

// Presentation only: reuse measured counts without altering reconstruction or confidence.
const families: Record<string, string> = { pièces: "rooms", murs: "walls", ouvertures: "openings" };
const list = (items: string[]) => new Intl.ListFormat("en-GB", { type: "conjunction" }).format(items.map(item => families[item] ?? item));

export function englishCertaintyLabel(certainty: PlanCertainty): string {
  if (certainty.percent === null) return "no reconstructed elements";
  return certainty.missing.length === 0 ? "confidence" : `confidence in ${list(certainty.covers)}`;
}

export function englishCertaintyGap(certainty: PlanCertainty): string | null {
  if (!certainty.absent.length) return null;
  const missing = list(certainty.missing);
  if (certainty.percent === null || !certainty.covers.length) return `This plan has no ${missing}: there are no elements on which to assess confidence.`;
  return `This plan has no ${missing}: the percentage shown applies only to ${list(certainty.covers)}.`;
}

export function englishCoverageSentence(coverage: PlanCoverage): string | null {
  if (coverage.grade === null) return coverage.mentionsOnly > 0
    ? "The documents mention architectural elements, but none have been linked to geometry yet: coverage cannot be measured."
    : null;
  const parts = [`${coverage.covered} of ${coverage.documented} documented elements reconstructed.`];
  if (coverage.partial) parts.push(`${coverage.partial} partially reconstructed.`);
  if (coverage.pending) parts.push(`${coverage.pending} awaiting confirmation.`);
  if (coverage.absent) parts.push(`${coverage.absent} not found in the reconstruction.`);
  if (coverage.excluded) parts.push(`${coverage.excluded} intentionally unmodelled and excluded from this total.`);
  if (coverage.mentionsOnly) parts.push(`${coverage.mentionsOnly} ${coverage.mentionsOnly === 1 ? "mention in the documents has" : "mentions in the documents have"} no associated geometry and ${coverage.mentionsOnly === 1 ? "is" : "are"} excluded here.`);
  return parts.join(" ");
}
