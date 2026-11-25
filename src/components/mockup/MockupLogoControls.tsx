'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { useMockupBranding } from './useMockupBranding';
import styles from './MockupStudio.module.css';

/** Keep the selected logo's controls beside the canvas, including on small screens. */
export function MockupLogoControls({tool}:{tool:ReturnType<typeof useMockupBranding>}) {
  const ui = useTranslations();
  if(tool.mode!=='logo'||!tool.selectedId)return null;
  const turn=(delta:number)=>tool.settings({rotation:((tool.rotation+delta+540)%360)-180});
  return <fieldset className={styles.logoControls} disabled={tool.busy||tool.placing} aria-label={ui("Réglages rapides du logo")}>
    <legend>{ui("Modifier mon logo")}</legend>
    <div><span>{ui("Taille · ")}<strong>{tool.width} %</strong></span>
      <button type="button" aria-label={ui("Réduire le logo")} disabled={tool.width<=1} onClick={()=>tool.settings({width:Math.max(1,tool.width-10)})}>−</button>
      <button type="button" aria-label={ui("Agrandir le logo")} disabled={tool.width>=100} onClick={()=>tool.settings({width:Math.min(100,tool.width+10)})}>+</button>
    </div>
    <div><label htmlFor="mockup-logo-angle">{ui("Orientation")}</label>
      <button type="button" aria-label={ui("Tourner le logo de 15° vers la gauche")} onClick={()=>turn(-15)}>↶</button>
      <input id="mockup-logo-angle" aria-label={ui("Angle du logo en degrés")} type="number" min="-180" max="180" step="1" value={tool.rotation} onChange={e=>{if(e.target.value!==''&&Number.isFinite(e.target.valueAsNumber))tool.settings({rotation:Math.max(-180,Math.min(180,e.target.valueAsNumber))});}}/><span>°</span>
      <button type="button" aria-label={ui("Tourner le logo de 15° vers la droite")} onClick={()=>turn(15)}>↷</button>
    </div>
    <p>{ui(tool.width>=100?'Taille maximale atteinte sur cette surface.':'Tirez un coin bleu pour agrandir. Glissez « Tourner » pour orienter.')}</p>
  </fieldset>;
}
