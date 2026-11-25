"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { DesignVariant } from "@/lib/3d/types";

export type ImaginePanelStatus = "idle" | "loading" | "done" | "failed";

// Styles proposés en un clic (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 6). Ce sont des
// AMORCES de description, jamais des styles appliqués automatiquement : cliquer remplit le champ
// texte avec une consigne complète et modifiable, que l'utilisateur relit avant de générer. Chaque
// style décrit une ambiance réelle (matériaux, palette, lumière) plutôt qu'un simple mot-clé, car
// c'est ce texte qui part réellement au fournisseur (voir design-suggestion-instruction.ts).
const INSPIRATIONS: Array<{ label: string; prompt: string }> = [
  { label: "Contemporain", prompt: "Ambiance contemporaine : lignes nettes, palette neutre et chaude, bois clair, textiles unis, lumière naturelle généreuse." },
  { label: "Japandi", prompt: "Ambiance japandi : bois clair, tons sable et grège, mobilier bas et épuré, très peu d'objets, lumière douce." },
  { label: "Minimaliste", prompt: "Ambiance minimaliste : palette blanc cassé et gris, surfaces lisses, mobilier strictement fonctionnel, aucun objet décoratif superflu." },
  { label: "Méditerranéen", prompt: "Ambiance méditerranéenne : murs blanchis, terracotta, bois patiné, céramique, lumière chaude de fin d'après-midi." },
  { label: "Scandinave", prompt: "Ambiance scandinave : bois blond, blanc lumineux, textiles en lin, touches de vert sauge, lumière froide et douce." },
  { label: "Luxe", prompt: "Ambiance luxe : marbre, métal brossé, velours profond, palette sombre et contrastée, éclairage travaillé et directionnel." },
  { label: "Moderne chaleureux", prompt: "Ambiance moderne et chaleureuse : bois foncé, terracotta, tissus épais, lumière tamisée, matériaux naturels." },
  { label: "Extérieur paysagé", prompt: "Ambiance extérieure paysagée : terrasse en bois, végétation dense, mobilier d'extérieur bas, lumière de fin de journée." },
];

/** Panneau "Imagine" (V1) : sélectionner une pièce -> décrire une ambiance -> 3 propositions ->
 *  prévisualiser -> appliquer/annuler. Ne modifie JAMAIS SceneEdits directement — seul Real3DScene
 *  (le seul détenteur de `history`) décide de committer, via les callbacks onApply/onCancelPreview
 *  (voir son commentaire sur `previewResult`/`displayEdits` pour le mécanisme de prévisualisation
 *  sans écriture). Aucune donnée technique (assetId brut, materialId) n'est montrée ici : le Mode
 *  Simple/Pro existant (EntityPropertiesPanel) reste le seul endroit pour ce niveau de détail, une
 *  DesignVariant appliquée s'y reflète simplement comme n'importe quel autre override. */
export function ImaginePanel({ rooms, selectedRoomId, onSelectRoom, prompt, onPromptChange, status, error, disabledReason, variants, previewingVariantId, onGenerate, onPreview, onApply, onCancelPreview, onClose }: {
  rooms: Array<{ id: string; name: string }>;
  selectedRoomId: string | null;
  onSelectRoom: (roomId: string) => void;
  prompt: string;
  onPromptChange: (prompt: string) => void;
  status: ImaginePanelStatus;
  error: string | null;
  disabledReason: string | null;
  variants: DesignVariant[];
  previewingVariantId: string | null;
  onGenerate: () => void;
  onPreview: (variantId: string) => void;
  onApply: () => void;
  onCancelPreview: () => void;
  onClose: () => void;
}) {
  const ui = useTranslations();

  // Un style pré-remplit une description COMPLÈTE et modifiable ; s'il y a déjà du texte, il est
  // ajouté à la suite plutôt que de remplacer ce que l'utilisateur a écrit.
  const onInspiration = (style: { label: string; prompt: string }) => { const trimmed = prompt.trim(); onPromptChange(trimmed.length > 0 ? `${trimmed} ${style.prompt}` : style.prompt); };
  const canGenerate = !disabledReason && selectedRoomId !== null && prompt.trim().length > 0 && status !== "loading";

  return <aside className="entity-panel" aria-label={ui("Imagine — propositions d'ambiance IA")}>
    <div className="entity-panel-head">
      <p className="eyebrow">{ui("Imaginez cet espace")}</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>
    </div>
    {disabledReason && <p className="entity-panel-empty">{ui(disabledReason)}</p>}
    {!disabledReason && <>
      <label className="edit-field" style={{ marginTop: 16 }}><span>{ui("Pièce")}</span>
        <div className="catalog-filters">
          {rooms.map((room) => <button key={room.id} type="button" className={`catalog-filter${selectedRoomId === room.id ? " is-active" : ""}`} onClick={() => onSelectRoom(room.id)}>{room.name}</button>)}
        </div>
      </label>
      <label className="edit-field" style={{ marginTop: 14 }}><span>{ui("Décrivez votre ambiance")}</span>
        <textarea className="imagine-prompt" rows={3} placeholder={ui("ex. salon japandi chaleureux, bois clair, beige…")} value={prompt} onChange={(event) => onPromptChange(event.target.value)} />
      </label>
      <label className="edit-field" style={{ marginTop: 10 }}><span>{ui("Styles proposés")}</span>
        <div className="catalog-filters">
          {INSPIRATIONS.map((style) => <button key={style.label} type="button" className="catalog-filter" title={ui(style.prompt)} onClick={() => onInspiration(style)}>{ui(style.label)}</button>)}
        </div>
      </label>
      <div className="edit-actions" style={{ marginTop: 14 }}>
        <button type="button" onClick={onGenerate} disabled={!canGenerate}>{ui("Créer 3 propositions")}</button>
      </div>
      {status === "loading" && <p className="edit-hint" role="status">{ui("Génération de vos propositions…")}</p>}
      {status === "failed" && error && <p className="edit-rejected" role="status">{ui(error)}</p>}
      {status === "done" && variants.length > 0 && <div className="design-variant-list">
        {variants.map((variant) => <div key={variant.id} className="design-variant-card">
          <p className="design-variant-name">{variant.name}</p>
          <p className="design-variant-summary">{ui(variant.summary)}</p>
          {previewingVariantId === variant.id
            ? <div className="edit-actions"><button type="button" onClick={onApply}>{ui("Appliquer")}</button><button type="button" onClick={onCancelPreview}>{ui("Annuler")}</button></div>
            : <div className="edit-actions"><button type="button" onClick={() => onPreview(variant.id)}>{ui("Prévisualiser")}</button></div>}
        </div>)}
      </div>}
      <p className="entity-panel-note">{ui("Imagine propose des matériaux, du mobilier, de la lumière et de l'ambiance — jamais les murs, portes, fenêtres, dimensions ou la caméra. Prévisualiser n'enregistre rien : seul « Appliquer » écrit la variante choisie.")}</p>
    </>}
  </aside>;
}
