'use client';
import { ARCHITECTURAL_CATEGORIES, type ArchitecturalCompleteness } from '@/lib/architecture/completeness';

const labels = { missing: "Manquant dans la scène", reconstructed: 'Reconstruit', partially_reconstructed: 'Reconstruction incomplète', unresolved: 'Non résolu', intentionally_not_modeled: 'Non modélisé volontairement' };
export function ArchitecturalCompletenessPanel({ report }: { report?: ArchitecturalCompleteness | null }) {
  if (!report) return <p className="panel-hint">Complétude du dossier non contrôlée — la confiance des murs ne certifie pas les façades.</p>;
  const outstanding = report.entries.filter(entry => entry.state !== 'reconstructed');
  return <section data-section="architectural-completeness">
    <p className="side-label">{report.ready ? 'Complétude architecturale contrôlée' : 'Reconstruction architecturale incomplète'}</p>
    <p className="panel-hint">{report.entries.filter(entry => entry.state === "missing").length} élément(s) manquant(s). {outstanding.length} constat(s) ouvert(s). {report.coverage.filter(review => review.status === 'requires_review').length} catégories nécessitent encore une revue des dessins non légendés.</p>
    <details><summary>Éléments documentés ({report.entries.length})</summary>
      {report.entries.map(entry => <div className="source-issue" key={entry.id} data-completion-state={entry.state}>
        <strong>{ARCHITECTURAL_CATEGORIES[entry.category]} — {labels[entry.state]}</strong>
        <p>{entry.label} : {entry.reason}</p>
        <small>Document {entry.source.documentId}, p.{entry.source.page} · {entry.classification === 'presentation' ? 'Présentation non documentaire' : entry.classification === 'documented_finish' ? 'Finition documentée' : 'Géométrie documentaire'}</small>
      </div>)}
    </details>
    <details><summary>Couverture du dossier</summary><ul>
      {report.coverage.map(review => <li key={review.category}>{ARCHITECTURAL_CATEGORIES[review.category]} — {review.status === 'reviewed' ? 'dessins examinés' : 'dessins à examiner'}</li>)}
    </ul></details>
  </section>;
}
