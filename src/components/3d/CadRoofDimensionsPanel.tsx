"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";


import { useState } from 'react';
import type { CadRoof, PlanUnit } from '@/types';
import { roofDimensions, resizeRoofToward, type CadRoofDimensions } from '@/lib/3d/roof-dimensions';
import styles from './WallEditing.module.css';

export function CadRoofDimensionsPanel({ roof, unit, value, onChange, error }: {
  roof: CadRoof; unit: PlanUnit; value?: CadRoofDimensions;
  onChange: (dimensions: CadRoofDimensions | null) => void; error: string | null;
}) {
  const ui = useTranslations();
  const dimensions = value ?? roofDimensions(roof, unit);
  const [directions, setDirections] = useState<{length: -1|0|1; width: -1|0|1}>({ length: 1, width: 1 });
  const fields = [
    { key: 'length', label: 'Longueur du toit (m)', factor: 1, min: .1, max: 1000 },
    { key: 'width', label: 'Largeur du toit (m)', factor: 1, min: .1, max: 1000 },
    { key: 'thickness', label: 'Épaisseur du toit (cm)', factor: 100, min: 1, max: 500 },
    { key: 'elevationZ', label: 'Altitude de la base du toit (m)', factor: 1, min: -1000, max: 1000 },
    { key: 'offsetX', label: 'Déplacement X (cm)', factor: 100, min: -100000, max: 100000 },
    { key: 'offsetY', label: 'Déplacement Z (cm)', factor: 100, min: -100000, max: 100000 },
  ] as const;
  return <section className={styles.editor} aria-label={ui("Dimensions du toit")}>
    <h4>{ui("Mon toit, au bon endroit")}</h4>
    <p>{ui("Repérez les bords A, B, C et D sur la 3D. Choisissez celui à agrandir ; le bord opposé reste en place.")}</p>
    <div className={styles.roofDiagram} aria-label={ui("Repères des bords du toit")}><span>C</span><div><span>A</span><strong>{ui("Toit · vue de dessus")}</strong><span>B</span></div><span>D</span></div>
    <div className="edit-fields">{fields.map(field => <div key={field.key}>
      {(field.key === 'length' || field.key === 'width') && <label className="edit-field"><span>{ui(field.key === 'length' ? 'La longueur change vers…' : 'La largeur change vers…')}</span>
        <select aria-label={ui(field.key === 'length' ? 'Sens de la longueur' : 'Sens de la largeur')} value={directions[field.key]} onChange={e => setDirections({ ...directions, [field.key]: Number(e.target.value) })}>
          <option value={-1}>{ui("Bord ")}{field.key === 'length' ? 'A' : 'C'}</option><option value={1}>{ui("Bord ")}{field.key === 'length' ? 'B' : 'D'}</option><option value={0}>{ui("Les deux côtés")}</option>
        </select></label>}
      <label className="edit-field"><span>{field.label}</span>
      <input key={`${roof.id}:${dimensions[field.key]}`} aria-label={field.label} type="number" min={field.min} max={field.max} step={field.factor === 100 ? 1 : .01}
        defaultValue={Number(((dimensions[field.key] ?? 0) * field.factor).toFixed(3))}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
        onBlur={event => { const input = event.currentTarget, n = Number(input.value) / field.factor;
          if (input.value.trim() && input.checkValidity() && Number.isFinite(n)) {
            if (Math.abs(n - (dimensions[field.key] ?? 0)) > 1e-6) onChange(field.key === 'length' || field.key === 'width' ? resizeRoofToward(dimensions, field.key, n, directions[field.key]) : { ...dimensions, [field.key]: n });
          } else input.value = String(Number(((dimensions[field.key] ?? 0) * field.factor).toFixed(3)));
        }} /></label>
    </div>)}</div>
    <p><strong>{ui("Déplacer :")}</strong>{ui(" tirez les flèches sur le toit, ou saisissez le décalage ci-dessus. X et Z suivent les flèches rouge et bleue. 30 cm = 0,30 m.")}</p>
    <p>{ui("Seule la dalle change. Les murs se règlent en les sélectionnant. Annuler permet de revenir en arrière.")}</p>
    <button type="button" disabled={!value} onClick={() => onChange(null)}>{ui("Rétablir le toit d’origine")}</button>
    {error && <p role="alert">{error}</p>}
  </section>;
}
