"use client";

import Image from "next/image";
import { useId, useState } from "react";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { DESIGN_WORKFLOWS, DESIGN_SPACES, DESIGN_STYLES, DESIGN_PALETTES, DESIGN_LIGHTS, DESIGN_ELEMENTS, newPhotoDesignBrief, type PhotoDesignBrief, type DesignOption } from "@/lib/photo-redesign/photo-design-brief";
import styles from "./PhotoDesignWorkspace.module.css";

type Props = { value: PhotoDesignBrief | null; onChange: (value: PhotoDesignBrief | null) => void; disabled?: boolean };
export function PhotoDesignChooser({ value, onChange, disabled }: Props) {
  const ui = useTranslations();
  const en = ui.locale === "en";
  return <section className={styles.chooser} aria-label={en ? "Design journeys" : "Parcours de conception"}>
    <div className={styles.heading}><div><span>{en ? "PHOTO STUDIO / DESIGN" : "PHOTO STUDIO / CONCEPTION"}</span><h2>{en ? "One photo. So many possibilities." : "Une photo. Un nouvel horizon."}</h2></div><p>{en ? "Choose a goal. We guide the next steps." : "Choisissez un objectif. On vous guide pour la suite."}</p></div>
    <div className={styles.cards}>
      {DESIGN_WORKFLOWS.map(item => <button type="button" data-design-workflow={item.id} key={item.id} disabled={disabled} aria-pressed={value?.workflow === item.id} onClick={() => onChange(newPhotoDesignBrief(item.id))}>
        <div className={styles.cover}><Image src={item.image} alt="" width={260} height={140} /><span aria-hidden="true">{value?.workflow === item.id ? "✓" : "↗"}</span></div>
        <strong>{en ? item.en : item.fr}</strong><small>{en ? item.hintEn : item.hint}</small>
      </button>)}
    </div>
    <button className={styles.targeted} type="button" disabled={disabled} aria-pressed={!value} onClick={() => onChange(null)}>{en ? "Edit a specific area or insert my products" : "Retoucher une zone ou intégrer mes produits"}<span aria-hidden="true"> →</span></button>
  </section>;
}

const limits = {
  interior: ["Les catégories choisies changent. Murs, ouvertures et perspective servent de repères à conserver.", "Only selected categories change. Walls, openings and perspective are the reference to preserve."],
  staging: ["Le mobilier s’ajoute dans les espaces libres. Sols, murs et équipements fixes sont à conserver.", "Furniture is added in available space. Floors, walls and fixed fittings must be preserved."],
  exterior: ["Vous travaillez les finitions. La forme du bâtiment, sa toiture, ses portes et ses fenêtres sont à conserver.", "Work on finishes. The building shape, roof, doors and windows must be preserved."],
  landscape: ["Vous aménagez le jardin. Le bâtiment, la piscine, les arbres existants et les limites du terrain sont à conserver.", "Design the garden. The building, pool, existing trees and property boundaries must be preserved."],
  enhance: ["Vous améliorez la lumière et la clarté. Les objets, leurs couleurs et l’architecture sont à conserver.", "Improve light and clarity. Objects, their colours and architecture must be preserved."],
};
export function PhotoDesignBriefEditor({ value, onChange, disabled }: Props) {
  const ui = useTranslations();
  const en = ui.locale === "en";
  const id = useId();
  const [help, setHelp] = useState(false);
  if (!value) return null;
  const change = <K extends keyof PhotoDesignBrief>(key: K, next: PhotoDesignBrief[K]) => onChange({ ...value, [key]: next });
  const select = (field: "space" | "style" | "palette" | "lighting", fr: string, eng: string, options: DesignOption[]) => <div className={styles.field}>
    <label htmlFor={`${id}-${field}`}>{en ? eng : fr}</label><select id={`${id}-${field}`} value={value[field]} disabled={disabled} onChange={event => change(field, event.target.value)}>{options.map(item => <option key={item.id} value={item.id}>{en ? item.en : item.fr}</option>)}</select>
  </div>;
  return <section className={styles.brief} data-section="design-brief">
    <div className={styles.heading}><h3>{en ? "Your design brief" : "Votre direction créative"}</h3><button type="button" aria-expanded={help} onClick={() => setHelp(!help)}>{en ? "Guide" : "Mode d’emploi"} {help ? "−" : "+"}</button></div>
    {help && <ol className={styles.guide}>
      <li>{en ? "Select the categories to change and choose your atmosphere below." : "Cochez les éléments à transformer et choisissez une ambiance ci-dessous."}</li>
      <li>{en ? "Check the selected AI and its cost. Generate creates one new version." : "Vérifiez l’IA sélectionnée et son coût. Générer crée une nouvelle version."}</li>
      <li>{en ? "Compare with the source photo. Check doors, windows, proportions and objects before using the result." : "Comparez avec la photo source. Contrôlez les portes, fenêtres, proportions et objets avant d’utiliser le résultat."}</li>
    </ol>}
    <p className={styles.scope}>{limits[value.workflow][en ? 1 : 0]}</p>
    <div className={styles.fields}>
      {["interior", "staging"].includes(value.workflow) && select("space", "Type de pièce", "Room type", DESIGN_SPACES)}
      {value.workflow !== "enhance" && select("style", "Style", "Style", DESIGN_STYLES)}
      {value.workflow !== "enhance" && select("palette", value.workflow === "staging" ? "Palette du mobilier" : "Palette", value.workflow === "staging" ? "Furniture palette" : "Palette", DESIGN_PALETTES)}
      {select("lighting", "Lumière", "Lighting", DESIGN_LIGHTS)}
    </div>
    <fieldset className={styles.elements} disabled={disabled}><legend>{en ? "What should change?" : "Que souhaitez-vous transformer ?"}</legend>
      {DESIGN_ELEMENTS[value.workflow].map(item => <label key={item.id}><input type="checkbox" checked={value.elements.includes(item.id)} onChange={event => change("elements", event.target.checked ? [...value.elements, item.id] : value.elements.filter(id => id !== item.id))} /><span>{en ? item.en : item.fr}</span></label>)}
    </fieldset>
    <p className={styles.note}>{en ? "A visual proposal to review. Your source photo is always kept." : "Une proposition visuelle à vérifier. Votre photo source reste toujours disponible."}</p>
  </section>;
}
