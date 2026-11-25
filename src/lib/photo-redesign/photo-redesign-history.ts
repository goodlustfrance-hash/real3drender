// Logique pure de l'historique de versions du Photo Studio (étape "Photo Studio V1" : "Original →
// Version 1 → Version 2..."), extraite de use-photo-redesign.ts pour rester testable en Node nu —
// contrairement au hook (src/components/projects/use-photo-redesign.ts), ce module n'importe RIEN
// via l'alias `@/` ni React : mêmes principes que les autres modules de src/lib (imports relatifs
// uniquement).
import type { PhotoRedesignProposal } from "../projects/project-types";

/** A descendant of a reframed version still uses the wrong camera, even when its own
 * generation preserved that already incorrect format. Keep history but require a sound base. */
export function photoFramingIssue(proposals: PhotoRedesignProposal[], id: string | null): PhotoRedesignProposal["framingChanged"] {
  const visited = new Set<string>();
  while (id && !visited.has(id)) {
    visited.add(id);
    const proposal = proposals.find(item => item.id === id);
    if (!proposal) break;
    if (proposal.framingChanged) return proposal.framingChanged;
    id = proposal.basedOn ?? null;
  }
  return undefined;
}

export function latestUsablePhotoVersion(proposals: PhotoRedesignProposal[]): string | null {
  return [...proposals].reverse().find(proposal => !photoFramingIssue(proposals, proposal.id))?.id ?? null;
}

/** Image actuellement "active" : celle affichée dans le comparateur ET celle envoyée comme base de
 *  la PROCHAINE génération (voir usePhotoRedesign.generate) — soit une version déjà générée, soit
 *  la photo originale si aucune version n'est sélectionnée (`activeProposalId` `null`). Fonction
 *  pure. */
export function activeImageFor(photo: string | null, proposals: PhotoRedesignProposal[], activeProposalId: string | null): string | null {
  const active = activeProposalId ? proposals.find((item) => item.id === activeProposalId) : undefined;
  return active ? active.image : photo;
}

/** Version vers laquelle "Annuler" doit déplacer le curseur actif : celle juste avant la version
 *  active dans l'ordre de GÉNÉRATION (l'ordre de `proposals`, pas une éventuelle chaîne de filiation
 *  — voir PhotoRedesignProposal.basedOn, une simple métadonnée d'affichage), ou l'originale (`null`)
 *  si la version active est la première de l'historique. Ne retire jamais rien de `proposals` :
 *  "annuler" ne fait que déplacer le curseur, une génération suivante ajoute toujours une NOUVELLE
 *  version — historique non destructif. Renvoie `undefined` si déjà sur l'originale (rien à annuler
 *  plus loin). Fonction pure. */
export function previousVersionId(proposals: PhotoRedesignProposal[], activeProposalId: string | null): string | null | undefined {
  if (!activeProposalId) return undefined;
  const index = proposals.findIndex((item) => item.id === activeProposalId);
  if (index <= 0) return null;
  return proposals[index - 1].id;
}

/** Nom de fichier de téléchargement pour une image en data URI (voir PhotoRedesignForm.tsx, bouton
 *  "Télécharger"), dérivé de son type MIME réel — jamais une extension inventée pour un format
 *  inattendu, retombe alors sur .jpg. Fonction pure. */
export function downloadFileNameFor(dataUri: string, label: string): string {
  const match = /^data:image\/(png|jpeg|jpg|webp)/.exec(dataUri);
  const extension = match ? (match[1] === "jpeg" ? "jpg" : match[1]) : "jpg";
  return `${label}.${extension}`;
}
