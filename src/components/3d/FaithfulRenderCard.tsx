"use client";

import { useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { Icon } from "@/components/ui/Icon";
import { FINISH_PALETTES, type FinishPaletteId } from "@/lib/3d/finish-palettes";
import styles from "./FaithfulRenderCard.module.css";

export function FaithfulRenderCard({ busy, blocked, resolution, onResolution, onRender, onHighQuality, onCancel, onReopen, error, onApplyPalette, paletteScope, stage, onStage, onPhotorealistic }: {
  busy: boolean; blocked: boolean; resolution: number;
  onResolution: (size: number) => void; onRender: () => void; onHighQuality?: () => void; onCancel: () => void;
  onReopen?: () => void; error: string | null;
  onApplyPalette?: (id: FinishPaletteId, replace: boolean) => boolean; paletteScope?: string;
  stage?: boolean; onStage?: (value: boolean) => void;
  onPhotorealistic?: () => void;
}) {
  const ui = useTranslations();
  const [quality, setQuality] = useState<"preview" | "physical">("preview");
  const [palette, setPalette] = useState<FinishPaletteId>("mineral");
  const [replace, setReplace] = useState(false);
  const [applied, setApplied] = useState(false);
  return <section className={styles.card} aria-labelledby="faithful-render-title">
    <div className={styles.badge}><Icon name="render" size={16} />{ui("DIRECTEMENT DEPUIS LA 3D")}</div>
    <h3 id="faithful-render-title">{ui("L’aperçu exact de votre maquette.")}</h3>
    <p>{ui("Cet export rapide sert à vérifier le projet ; ce n’est pas une photographie. Sur un GPU intégré, le mode léger limite la définition et les effets pour protéger votre ordinateur.")}</p>
    {onPhotorealistic && <button type="button" className={styles.secondary} disabled={busy} onClick={onPhotorealistic}>{ui("Passer à l’image réaliste avec IA")}</button>}
    {onApplyPalette && <details className={styles.finishes}>
      <summary>{ui("Des matières, une ambiance")}</summary>
      <p className={styles.note}>{ui("Habillez les murs, les sols et les toitures documentées. Toits en pente : ardoise. Vous pourrez ensuite modifier chaque surface.")}</p>
      <div className={styles.palettes} role="group" aria-label={ui("Palettes de matières")}>
        {FINISH_PALETTES.map(item => <button key={item.id} type="button" className={styles.palette} aria-pressed={palette===item.id} disabled={busy||blocked} onClick={()=>{setPalette(item.id);setApplied(false);}}>
          <span aria-hidden="true" className={styles.swatch} style={{backgroundImage:`url(/assets/textures/${item.swatch}/color.jpg)`}} />
          <span><strong>{ui(item.name)}</strong><small>{ui(item.description)}</small></span>
        </button>)}
      </div>
      <label className={styles.check}><input type="checkbox" checked={replace} disabled={busy||blocked} onChange={event=>{setReplace(event.target.checked);setApplied(false);}} />{ui("Remplacer aussi mes matières actuelles")}</label>
      <span className={styles.note}>{ui("Portée : {0}. La lumière change pour toute la scène.", ui(paletteScope ?? "Tout le bâtiment"))}</span>
      <button type="button" className={styles.secondary} disabled={busy||blocked} onClick={()=>setApplied(onApplyPalette(palette,replace))}>{ui("Appliquer les finitions")}</button>
      {applied && <p role="status" className={styles.note}>{ui("Finitions appliquées. Cliquez une surface pour la personnaliser, ou utilisez Annuler pour revenir en arrière.")}</p>}
    </details>}
    {onHighQuality && <label className={styles.field}>{ui(ui.locale === "en" ? "Rendering quality" : "Qualité du rendu")}<select aria-label={ui(ui.locale === "en" ? "Rendering quality" : "Qualité du rendu")} value={quality} disabled={busy || blocked} onChange={event => setQuality(event.target.value as "preview" | "physical")}>
      <option value="physical">{ui(ui.locale === "en" ? "Physical lighting · path tracing" : "Lumière physique · haute qualité")}</option>
      <option value="preview">{ui(ui.locale === "en" ? "Quick 3D preview" : "Aperçu 3D rapide")}</option>
    </select></label>}
    {quality === "physical" && <p className={styles.note}>{ui(ui.locale === "en" ? "Light bounces, reflections and soft shadows, computed on your graphics card. Choose framing and materials first. The next window lets you adjust and start the calculation." : "Rebonds de lumière, reflets et ombres douces calculés sur votre carte graphique. Choisissez d’abord le cadrage et les matières. La fenêtre suivante permet de régler et lancer le calcul.")}</p>}
    {quality === "preview" && <label className={styles.field}>{ui("Taille de l’image")}
      <select aria-label={ui("Taille de l’image")} value={resolution} disabled={busy || blocked} onChange={event => onResolution(Number(event.target.value))}>
        <option value={1200}>{ui("Rapide · 1 200 px")}</option>
        <option value={2048}>{ui("2 048 px · selon votre GPU")}</option>
        <option value={2560}>{ui("2 560 px · selon votre GPU")}</option>
      </select>
    </label>}
    {onStage && <label className={styles.check}><input type="checkbox" checked={stage} disabled={busy||blocked} onChange={event=>onStage(event.target.checked)} />{ui("Sol neutre de présentation avec ombres")}</label>}
    {onStage && <span className={styles.note}>{ui("Ce fond de présentation ne crée pas de terrain dans votre projet.")}</span>}
    <span className={styles.note}>{ui("Grand côté · PNG · calcul sur votre appareil · aucun crédit IA")}</span>
    <button className={styles.primary} type="button" disabled={busy || blocked} onClick={quality === "physical" && onHighQuality ? onHighQuality : onRender}>
      <Icon name="render" size={17} />{busy ? ui("Préparation de votre image…") : quality === "physical" ? (ui.locale === "en" ? "Prepare a high-quality image" : "Préparer une image haute qualité") : (ui.locale === "en" ? "Export the 3D preview" : "Exporter l’aperçu 3D")}
    </button>
    {busy && <button className={styles.secondary} type="button" onClick={onCancel}>{ui("Annuler la préparation")}</button>}
    {!busy && onReopen && <button className={styles.secondary} type="button" onClick={onReopen}>{ui("Revoir mon dernier rendu 3D")}</button>}
    {error && <p role="alert" className={styles.error}>{ui(error)}</p>}
    <p className={styles.note}>{ui("La fidélité concerne la maquette actuelle. Vérifiez d’abord les éléments manquants ou incertains dans le plan.")}</p>
  </section>;
}
