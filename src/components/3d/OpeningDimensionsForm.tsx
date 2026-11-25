"use client";

import { useId, useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import type { OpeningTransformOverride, ResolvedEntity } from "@/lib/3d/types";

/** Height and sill belong to one edit: checking each on blur can reject a valid final aperture. */
export function OpeningDimensionsForm({ entity, hostHeight, onApply }: {
  entity: ResolvedEntity; hostHeight?: number; onApply: (patch: OpeningTransformOverride) => void;
}) {
  const ui = useTranslations(), hintId = useId();
  const [draft, setDraft] = useState({ width: String(entity.width ?? ""), height: String(entity.height ?? ""), elevationZ: String(entity.elevationZ ?? 0) });
  const width = Number(draft.width), height = Number(draft.height), elevationZ = Number(draft.elevationZ);
  const numeric = Object.values(draft).every(v => v.trim() !== "" && Number.isFinite(Number(v)));
  const wallKnown = hostHeight !== undefined && Number.isFinite(hostHeight) && hostHeight > 0;
  const exceeds = numeric && wallKnown && height + elevationZ > hostHeight;
  const valid = numeric && width > 0 && height > 0 && elevationZ >= 0 && !exceeds;
  const changed = width !== entity.width || height !== entity.height || elevationZ !== (entity.elevationZ ?? 0);
  const measure = (n: number) => Number(n.toFixed(4)).toLocaleString(ui.locale, { maximumFractionDigits: 4 });
  const step = entity.unit === "m" ? .01 : entity.unit === "cm" ? 1 : 10;
  return <form className="opening-dimensions" data-guide="opening-dimensions" aria-label={ui("Dimensions de l’ouverture")} onSubmit={e => {
    e.preventDefault();
    if (valid && changed) onApply({ width, height, elevationZ });
  }}>
    <p className="edit-hint">{ui("Réglez les dimensions, puis appliquez-les ensemble à la 3D.")}</p>
    <div className="edit-grid">
      {([{ key: "width", label: "Largeur" }, { key: "height", label: "Hauteur" }, { key: "elevationZ", label: "Distance au sol" }] as const).map(field => <label className="edit-field" key={field.key}>
        <span>{ui(field.label)} ({entity.unit})</span>
        <input type="number" step={step} min={field.key === "elevationZ" ? 0 : step} required
          aria-label={ui(field.label)} aria-describedby={hintId}
          aria-invalid={exceeds && field.key !== "width" ? true : undefined}
          value={draft[field.key]} onChange={e => setDraft({ ...draft, [field.key]: e.target.value })} />
      </label>)}
    </div>
    <p id={hintId} className="edit-hint">{ui("La distance au sol situe le bas de l’ouverture. Pour une porte-fenêtre, mettez 0.")}</p>
    <div className="opening-dimensions-feedback" aria-live="polite">
      {numeric && wallKnown && <p className={exceeds ? "edit-rejected" : "edit-hint"}>
        {exceeds
          ? ui("L’ouverture dépasse le mur de {0} {1}. Réduisez sa hauteur ou sa distance au sol.", measure(height + elevationZ - hostHeight), entity.unit)
          : ui("Sommet de l’ouverture : {0} {1} · hauteur du mur : {2} {1}.", measure(height + elevationZ), entity.unit, measure(hostHeight))}
      </p>}
      {changed && <p className="edit-hint">{ui("Dimensions non appliquées.")}</p>}
    </div>
    <div className="edit-actions">
      <button type="button" disabled={draft.elevationZ === "0"} onClick={() => setDraft({ ...draft, elevationZ: "0" })}>{ui("Poser au sol")}</button>
      <button type="submit" className="opening-dimensions-apply" disabled={!valid || !changed}>{ui("Appliquer les dimensions")}</button>
    </div>
  </form>;
}
