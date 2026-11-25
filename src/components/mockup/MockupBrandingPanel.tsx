'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { useMockupBranding } from './useMockupBranding';
import styles from './MockupStudio.module.css';

export function MockupBrandingPanel({tool, disabled}: {tool: ReturnType<typeof useMockupBranding>; disabled: boolean}) {
  const ui = useTranslations();
  return <section aria-label={ui("Personnaliser le meuble")} className={styles.branding}>
    <h2>{ui("Votre marque sur votre meuble.")}</h2>
    <p>{ui("Importez un visuel, puis cliquez sur la partie du meuble à personnaliser.")}</p>
    <fieldset disabled={disabled || tool.busy}>
      <label>{ui("1 · Mon logo ou mon motif")}<input type="file" accept=".svg,image/png,image/jpeg,image/webp" onChange={event => {const file = event.target.files?.[0]; event.target.value = ''; if (file) void tool.upload(file);}}/></label>
      <p className={styles.hint}>{ui("SVG, PNG, JPG ou WebP · 2 Mo maximum")}</p>
      {tool.artwork && <><p className={styles.assetName}>{tool.artwork.name}</p><button type="button" onClick={tool.crop}>{ui("Retirer les marges transparentes")}</button></>}
      <div className={styles.actions}><button type="button" aria-pressed={tool.mode === 'logo'} onClick={() => tool.setMode('logo')}>{ui("Logo / image entière")}</button><button type="button" aria-pressed={tool.mode === 'pattern'} onClick={() => tool.setMode('pattern')}>{ui("Motif répété")}</button></div>
      <p className={styles.hint}>{ui(tool.mode === 'logo' ? 'Glissez le cadre bleu pour déplacer le logo, un coin pour changer sa taille et la poignée « Tourner » pour l’orienter. Les commandes sous le meuble permettent aussi de régler le visuel.' : 'Cliquez sur une partie du meuble pour y appliquer le motif. Réglez ensuite sa répétition et son orientation.')}</p>
      {tool.mode==='logo'&&!!tool.decorations.logos.length&&<label>{ui("Visuel à modifier")}<select aria-label={ui("Visuel à modifier")} value={tool.selectedId??''} onChange={e=>tool.select(e.target.value)}><option value="">{ui("Nouveau visuel")}</option>{tool.decorations.logos.map((logo,i)=><option key={logo.id} value={logo.id}>{i+1} · {logo.artwork.name}</option>)}</select></label>}
      <div className={styles.actions}><button type="button" disabled={!tool.artwork} aria-pressed={tool.placing} onClick={() => tool.setPlacing(true)}>{ui(tool.selectedId&&tool.mode==='logo'?'Déplacer le visuel par clic':'Appliquer par clic')}</button><button type="button" aria-pressed={!tool.placing} onClick={() => tool.setPlacing(false)}>{ui("Tourner le meuble")}</button></div>
      {tool.mode === 'logo' ? <label>{ui("Taille du logo : ")}{tool.width} %<input aria-label={ui("Taille du logo")} type="range" min="1" max="100" step="1" value={tool.width} onChange={event => tool.settings({width: Number(event.target.value)})}/></label> : <label>{ui("Répétitions du motif : ")}{tool.repeat}<input aria-label={ui("Répétitions du motif")} type="range" min="1" max="12" step="1" value={tool.repeat} onChange={event => tool.settings({repeat: Number(event.target.value)})}/></label>}
      {tool.mode==='logo'&&<p className={styles.hint}>{ui("100 % correspond à la taille maximale sur cette surface. Les marges transparentes du logo sont retirées à l’import ; son image reste entière.")}</p>}
      <label>{ui("Orientation du visuel : ")}{tool.rotation}°<input aria-label={ui("Orientation du visuel")} type="range" min="-180" max="180" step="1" value={tool.rotation} onChange={event => tool.settings({rotation: Number(event.target.value)})}/></label>
      {tool.mode==='logo'&&tool.selectedId&&<button type="button" onClick={tool.add}>{ui("Ajouter un autre visuel")}</button>}
      <div className={styles.actions}><button type="button" disabled={!tool.selectedId} onClick={tool.removeLast}>{ui("Retirer le visuel sélectionné")}</button><button type="button" disabled={!tool.decorations.patterns.length} onClick={tool.restorePatterns}>{ui("Retirer les motifs")}</button></div>
    </fieldset>
    {tool.busy && <p role="status">{ui("Préparation du visuel…")}</p>}
    {tool.target && <p className={styles.hint}>{ui("Partie choisie : ")}{tool.target.name}</p>}
    {tool.error && <p role="alert" className={styles.error}>{tool.error}</p>}
    <p className={styles.hint}>{ui("Vos logos et motifs apparaissent dans le PNG exporté. Le produit original de la bibliothèque reste intact.")}</p>
  </section>;
}
