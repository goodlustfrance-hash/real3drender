"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import styles from './MaterialPickerPanel.module.css';
import { SurfaceColorControl, QUICK_TINTS } from './SurfaceColorControl';

import { useState, type CSSProperties } from "react";
import { MATERIAL_CATEGORIES, materialsByCategory, findMaterialDefinition } from "@/lib/3d/material-catalog";
import type { MaterialCategory, MaterialDefinition, SurfaceMaterialOverride } from "@/lib/3d/types";

// Catégories RÉELLEMENT servies : une catégorie sans contenu n'est jamais affichée désactivée
// (règle « masquer plutôt que Bientôt »).
const AVAILABLE_CATEGORIES = MATERIAL_CATEGORIES.filter((category) => materialsByCategory(category).length > 0);

const TARGET_LABEL: Record<"wall" | "room" | "surface" | "furniture", { title: string; empty: string }> = {
  furniture: { title: "Couleurs et matières du meuble", empty: "Sélectionnez un meuble dans la scène." },
  wall: { title: "Couleurs et matières du mur", empty: "Sélectionnez un mur dans la scène pour lui appliquer un matériau." },
  room: { title: "Matériau du sol", empty: "Sélectionnez une pièce (son sol) dans la scène pour lui appliquer un matériau." },
  surface: { title: "Couleurs et matières de la surface", empty: "Sélectionnez un terrain, un jardin, une terrasse, une dalle ou un toit dans la scène." },
};

// La pastille montre la MATIÈRE elle-même : la vraie carte de couleur pour un matériau texturé, la
// couleur pour une peinture — jamais une icône générique. C'est la seule façon de choisir un
// matériau en le reconnaissant plutôt qu'en lisant son nom.
function swatchStyle(material: MaterialDefinition, tint?: string): CSSProperties {
  const colorMap = material.textures?.colorMapRef;
  if (!colorMap) return { background: tint ?? material.baseColor };
  return {
    backgroundImage: `url(${colorMap})`,
    backgroundSize: "cover",
    backgroundPosition: "center",
    // Une matière recolorable est prévisualisée avec sa teinte réelle : le zellige vert doit
    // apparaître vert dans la grille, pas dans sa teinte d'usine.
    ...(tint && material.tintable ? { boxShadow: `inset 0 0 0 999px ${tint}`, filter: "saturate(1.15)" } : {}),
  };
}

const SCALE_STEPS = [
  [0.1, "Très grand"], [0.5, "Grand"], [1, "Normal"], [2, "Serré"], [4, "Très serré"],
] as const;

/** Panneau Matériaux (étape "FINAL PRODUCT PASS", points 13 et 14).
 *
 *  Deux niveaux volontairement séparés :
 *   - CHOISIR une matière du catalogue (grille de pastilles réelles) ;
 *   - RÉGLER la surface sélectionnée — couleur libre, rugosité, échelle et rotation du motif.
 *
 *  Les réglages n'apparaissent qu'une fois une matière posée : régler la rugosité d'une surface
 *  sans matériau n'aurait rien à modifier. `override` est l'état RÉEL de la surface sélectionnée
 *  (lu depuis SceneEdits), jamais un état local qui divergerait de la scène. */
export function MaterialPickerPanel({ target, onPick, onClose, currentMaterialId, override, onOverride, suggestedMaterialId, embedded = false, preferredCategory, surfaceLabel, onRestore, onColor, defaultColor }: {
  suggestedMaterialId?: string;
  embedded?: boolean;
  /** La famille ouverte d'abord pour la surface sélectionnée : « Extérieur » pour un jardin. */
  preferredCategory?: MaterialCategory;
  /** Ce qui est sélectionné, en clair (« Jardin · 458 m² ») : l'utilisateur sait toujours sur quoi il agit. */
  surfaceLabel?: string | null;
  target: "wall" | "room" | "surface" | "furniture" | null;
  onRestore?: () => void;
  onColor?: (color: string) => void;
  defaultColor?: string;
  onPick: (material: MaterialDefinition) => void;
  onClose: () => void;
  currentMaterialId?: string | null;
  override?: SurfaceMaterialOverride;
  onOverride?: (patch: SurfaceMaterialOverride | null) => void;
}) {
  const ui = useTranslations();

  const current = currentMaterialId ? findMaterialDefinition(currentMaterialId) : undefined;
  const [category, setCategory] = useState<MaterialCategory>((suggestedMaterialId ? findMaterialDefinition(suggestedMaterialId)?.category : undefined) ?? current?.category ?? preferredCategory ?? AVAILABLE_CATEGORIES[0] ?? "Peinture");
  const materials = materialsByCategory(category);
  const label = target ? TARGET_LABEL[target] : null;
  const canTune = Boolean(target && (current || target === "furniture") && onOverride);
  const tint = override?.color;
  const roughness = override?.roughness ?? current?.roughness ?? 0.8;
  const scale = override?.scale ?? 1;
  const rotation = override?.rotationDegrees ?? 0;
  const textured = Boolean(current?.textures?.colorMapRef);

  return <section className={`${styles.panel} ${embedded ? "context-materials" : "entity-panel"}`} aria-label={ui("Choisir un matériau")}>
    <div className="entity-panel-head">
      <p className="eyebrow">{ui(label?.title ?? "Couleurs & matières")}</p>
      {!embedded && <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>}
    </div>
    {!target && <p className={styles.guide}>{ui("1. Cliquez sur un mur, un toit, un sol ou un meuble dans la 3D. 2. Choisissez sa couleur ou sa matière ici. Le résultat apparaît immédiatement, sans crédit IA.")}</p>}
    {!target && <p className="entity-panel-empty">{ui("Sélectionnez un meuble, un mur, une pièce (son sol), un terrain, une terrasse ou un toit dans la scène pour lui appliquer un matériau.")}</p>}
    {target && surfaceLabel && <p className="edit-hint" data-field="material-target">{ui(surfaceLabel)}{ui(current ? ` · ${current.name}` : target === "furniture" ? " · matières d’origine" : " · aucun revêtement choisi")}</p>}

    {target === "furniture" && <p className="edit-hint">{ui("Ces choix habillent le meuble entier. Pour choisir les finitions de chaque élément d’un objet créé ici, rouvrez-le dans l’atelier de votre bibliothèque.")}</p>}
    {target === "furniture" && onRestore && <button type="button" className="material-reset-all" onClick={onRestore}>{ui("Retrouver les matières d’origine du meuble")}</button>}
    {suggestedMaterialId && <p className="edit-hint">{ui("Matière reconnue : ")}{findMaterialDefinition(suggestedMaterialId)?.name}{ui(". Sélectionnez la surface, puis cliquez sur la matière pour l’appliquer.")}</p>}
    {onColor && <SurfaceColorControl color={tint ?? current?.baseColor ?? defaultColor} disabled={!target} onColor={onColor} replacesMaterial={Boolean(current && !current.tintable && target !== "furniture")} />}
    <p className="structure-group-title">{ui("Choisir une matière")}</p>
    <div className="material-categories">
      {AVAILABLE_CATEGORIES.map((item) => (
        <button key={item} type="button" data-category={item} className={`catalog-filter${item === category ? " is-active" : ""}`} onClick={() => setCategory(item)}>{ui(item)}</button>
      ))}
    </div>

    <div className="material-grid">
      {materials.map((material) => (
        <button
          key={material.id}
          type="button"
          data-material={material.id}
          className={`material-swatch${material.id === currentMaterialId ? " is-active" : ""}`}
          disabled={!target}
          title={ui(material.name)}
          onClick={() => onPick(material)}
        >
          <span aria-hidden="true" className="material-swatch-visual" style={swatchStyle(material, material.id === currentMaterialId ? tint : undefined)} />
          <span className="material-swatch-name">{material.name}</span>
        </button>
      ))}
    </div>

    {canTune && <div className="material-tuning" data-surface={target}>
      <p className="structure-group-title">{ui("Réglages — ")}{current?.name ?? ui("Matières d’origine")}</p>

      {/* Couleur : proposée pour les matières dont la teinte EST un paramètre (peintures, zellige).
         Sur une matière dont la couleur est la matière même — un marbre, un chêne — la recolorier
         fabriquerait un matériau qui n'existe pas : le sélecteur n'est alors pas proposé. */}
      {!onColor && (current?.tintable || target === "furniture") && <div className="material-tune-row">
        <label htmlFor="material-color">{ui("COULEUR")}</label>
        <div className="material-color-line">
          <input id="material-color" type="color" value={tint ?? current?.baseColor ?? "#ffffff"} onChange={(event) => onOverride?.({ color: event.target.value })} />
          <div className="material-tints">
            {QUICK_TINTS.map(([value, name]) => (
              <button key={value} type="button" data-tint={value} title={ui(name)} aria-label={ui(name)} className={`material-tint${tint === value ? " is-active" : ""}`} style={{ background: value }} onClick={() => onOverride?.({ color: value })} />
            ))}
          </div>
          {tint && <button type="button" className="material-reset" onClick={() => onOverride?.({ color: undefined })}>{ui("Teinte d'origine")}</button>}
        </div>
      </div>}

      <div className="material-tune-row">
        <label htmlFor="material-roughness">{ui("FINITION — ")}{ui(roughness < 0.25 ? "brillante" : roughness < 0.55 ? "satinée" : roughness < 0.8 ? "mate" : "très mate")}</label>
        <input id="material-roughness" type="range" min={0} max={1} step={0.05} value={roughness} onChange={(event) => onOverride?.({ roughness: Number(event.target.value) })} />
      </div>

      {/* Échelle et rotation n'ont de sens que sur un motif : une peinture unie n'a rien à répéter
         ni à faire pivoter. Les proposer quand même serait un réglage sans effet visible. */}
      {textured && <>
        <div className="material-tune-row">
          <label htmlFor="material-scale">{ui("ÉCHELLE DU MOTIF")}</label>
          <div className="material-steps">
            {SCALE_STEPS.map(([value, name]) => (
              <button key={value} type="button" data-scale={value} className={`catalog-filter${Math.abs(scale - value) < 0.01 ? " is-active" : ""}`} onClick={() => onOverride?.({ scale: value })}>{ui(name)}</button>
            ))}
          </div>
          <input id="material-scale" type="range" min={0.1} max={6} step={0.1} value={scale} onChange={(event) => onOverride?.({ scale: Number(event.target.value) })} />
        </div>
        <div className="material-tune-row">
          <label htmlFor="material-rotation">{ui("ORIENTATION DU MOTIF — ")}{Math.round(rotation)}°</label>
          <input id="material-rotation" type="range" min={-90} max={90} step={15} value={rotation} onChange={(event) => onOverride?.({ rotationDegrees: Number(event.target.value) })} />
        </div>
      </>}

      <button type="button" className="material-reset-all" data-action="reset-override" onClick={() => onOverride?.(null)}>{ui("Réinitialiser les réglages")}</button>
      <p className="edit-hint">{ui("Ces réglages ne s'appliquent qu'à la surface sélectionnée, et sont enregistrés avec le projet.")}</p>
    </div>}

    {target && target !== "furniture" && !current && <p className="edit-hint" style={{ marginTop: 12 }}>{ui("Choisissez une couleur ou une matière pour commencer. Les réglages de finition apparaîtront ensuite.")}</p>}
  </section>;
}
