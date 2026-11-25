"use client";

import { useTranslations } from "@/components/i18n/LanguageProvider";
import styles from "./MaterialPickerPanel.module.css";

export const QUICK_TINTS = [
  ["#f4f1ea", "Blanc"], ["#e0cfa8", "Sable"], ["#7f9c7a", "Vert"], ["#5d7f96", "Bleu"],
  ["#c07a52", "Terracotta"], ["#2f3437", "Anthracite"], ["#c9a3a0", "Rose"], ["#d8b45c", "Ocre"],
] as const;

/** The same colour action in Structure and in the complete materials panel. */
export function SurfaceColorControl({ color, disabled, onColor, label, replacesMaterial = false }: {
  color?: string; disabled?: boolean; onColor: (color: string) => void; label?: string | null; replacesMaterial?: boolean;
}) {
  const ui = useTranslations();
  return <div className={styles.colorQuick} data-guide="surface-color">
    <label htmlFor="surface-color">{ui("Changer la couleur")}</label>
    {label && !disabled && <p className={styles.target} role="status">{ui(label)}</p>}
    <div className="material-color-line">
      <input id="surface-color" type="color" disabled={disabled} value={color ?? "#f4f1ea"} onChange={event => onColor(event.target.value)} />
      <div className="material-tints">
        {QUICK_TINTS.map(([value, name]) => <button key={value} type="button" disabled={disabled} data-tint={value} title={ui(name)} aria-label={ui(name)} aria-pressed={color === value} className={`material-tint${color === value ? " is-active" : ""}`} style={{ background: value }} onClick={() => onColor(value)} />)}
      </div>
    </div>
    <p>{ui(disabled ? "Cliquez sur le mur, le poteau ou l’habillage de façade à changer dans la 3D. La palette s’active pour cet élément." : replacesMaterial ? "Une couleur unie remplacera cette matière. Pour conserver son motif, choisissez une autre matière." : "Choisissez une pastille ou le carré de couleur. Le changement est immédiat et peut être annulé.")}</p>
  </div>;
}
