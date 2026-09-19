"use client";
import { useState, type CSSProperties } from "react";
import { MATERIAL_CATEGORIES, materialsByCategory, findMaterialDefinition } from "@/lib/3d/material-catalog";
import type { MaterialCategory, MaterialDefinition, SurfaceMaterialOverride } from "@/lib/3d/types";

// Catégories RÉELLEMENT servies : une catégorie sans contenu n'est jamais affichée désactivée
// (règle « masquer plutôt que Bientôt »).
const AVAILABLE_CATEGORIES = MATERIAL_CATEGORIES.filter((category) => materialsByCategory(category).length > 0);

const TARGET_LABEL: Record<"wall" | "room" | "surface", { title: string; empty: string }> = {
  wall: { title: "Matériau du mur", empty: "Sélectionnez un mur dans la scène pour lui appliquer un matériau." },
  room: { title: "Matériau du sol", empty: "Sélectionnez une pièce (son sol) dans la scène pour lui appliquer un matériau." },
  surface: { title: "Revêtement de la surface", empty: "Sélectionnez un terrain, un jardin, une terrasse, une dalle ou un toit dans la scène." },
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

// Teintes proposées d'un clic pour les matières recolorables (point 14 : « ZELLIGE : blanc, sable,
// vert, bleu, terracotta, autres teintes »). Le sélecteur de couleur libre reste à côté — ces
// pastilles ne sont qu'un raccourci vers les teintes les plus demandées, jamais une limite.
const QUICK_TINTS = [
  ["#f4f1ea", "Blanc"], ["#e0cfa8", "Sable"], ["#7f9c7a", "Vert"], ["#5d7f96", "Bleu"],
  ["#c07a52", "Terracotta"], ["#2f3437", "Anthracite"], ["#c9a3a0", "Rose"], ["#d8b45c", "Ocre"],
] as const;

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
export function MaterialPickerPanel({ target, onPick, onClose, currentMaterialId, override, onOverride, suggestedMaterialId, embedded = false, preferredCategory, surfaceLabel }: {
  suggestedMaterialId?: string;
  embedded?: boolean;
  /** La famille ouverte d'abord pour la surface sélectionnée : « Extérieur » pour un jardin. */
  preferredCategory?: MaterialCategory;
  /** Ce qui est sélectionné, en clair (« Jardin · 458 m² ») : l'utilisateur sait toujours sur quoi il agit. */
  surfaceLabel?: string | null;
  target: "wall" | "room" | "surface" | null;
  onPick: (material: MaterialDefinition) => void;
  onClose: () => void;
  currentMaterialId?: string | null;
  override?: SurfaceMaterialOverride;
  onOverride?: (patch: SurfaceMaterialOverride | null) => void;
}) {
  const current = currentMaterialId ? findMaterialDefinition(currentMaterialId) : undefined;
  const [category, setCategory] = useState<MaterialCategory>((suggestedMaterialId ? findMaterialDefinition(suggestedMaterialId)?.category : undefined) ?? current?.category ?? preferredCategory ?? AVAILABLE_CATEGORIES[0] ?? "Peinture");
  const materials = materialsByCategory(category);
  const label = target ? TARGET_LABEL[target] : null;
  const canTune = Boolean(target && current && onOverride);
  const tint = override?.color;
  const roughness = override?.roughness ?? current?.roughness ?? 0.8;
  const scale = override?.scale ?? 1;
  const rotation = override?.rotationDegrees ?? 0;
  const textured = Boolean(current?.textures?.colorMapRef);

  return <section className={embedded ? "context-materials" : "entity-panel"} aria-label="Choisir un matériau">
    <div className="entity-panel-head">
      <p className="eyebrow">{label?.title ?? "Matériaux"}</p>
      {!embedded && <button type="button" className="entity-panel-clear" onClick={onClose}>Fermer</button>}
    </div>
    {!target && <p className="entity-panel-empty">Sélectionnez un mur, une pièce (son sol), un terrain, une terrasse ou un toit dans la scène pour lui appliquer un matériau.</p>}
    {target && surfaceLabel && <p className="edit-hint" data-field="material-target">{surfaceLabel}{current ? ` · ${current.name}` : " · aucun revêtement choisi"}</p>}

    {suggestedMaterialId && <p className="edit-hint">Matière reconnue : {findMaterialDefinition(suggestedMaterialId)?.name}. Sélectionnez la surface, puis cliquez sur la matière pour l’appliquer.</p>}
    <div className="material-categories">
      {AVAILABLE_CATEGORIES.map((item) => (
        <button key={item} type="button" data-category={item} className={`catalog-filter${item === category ? " is-active" : ""}`} onClick={() => setCategory(item)}>{item}</button>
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
          title={material.name}
          onClick={() => onPick(material)}
        >
          <span aria-hidden="true" className="material-swatch-visual" style={swatchStyle(material, material.id === currentMaterialId ? tint : undefined)} />
          <span className="material-swatch-name">{material.name}</span>
        </button>
      ))}
    </div>

    {canTune && current && <div className="material-tuning" data-surface={target}>
      <p className="structure-group-title">Réglages — {current.name}</p>

      {/* Couleur : proposée pour les matières dont la teinte EST un paramètre (peintures, zellige).
         Sur une matière dont la couleur est la matière même — un marbre, un chêne — la recolorier
         fabriquerait un matériau qui n'existe pas : le sélecteur n'est alors pas proposé. */}
      {current.tintable && <div className="material-tune-row">
        <label htmlFor="material-color">COULEUR</label>
        <div className="material-color-line">
          <input id="material-color" type="color" value={tint ?? current.baseColor} onChange={(event) => onOverride?.({ color: event.target.value })} />
          <div className="material-tints">
            {QUICK_TINTS.map(([value, name]) => (
              <button key={value} type="button" data-tint={value} title={name} aria-label={name} className={`material-tint${tint === value ? " is-active" : ""}`} style={{ background: value }} onClick={() => onOverride?.({ color: value })} />
            ))}
          </div>
          {tint && <button type="button" className="material-reset" onClick={() => onOverride?.({ color: undefined })}>Teinte d&apos;origine</button>}
        </div>
      </div>}

      <div className="material-tune-row">
        <label htmlFor="material-roughness">FINITION — {roughness < 0.25 ? "brillante" : roughness < 0.55 ? "satinée" : roughness < 0.8 ? "mate" : "très mate"}</label>
        <input id="material-roughness" type="range" min={0} max={1} step={0.05} value={roughness} onChange={(event) => onOverride?.({ roughness: Number(event.target.value) })} />
      </div>

      {/* Échelle et rotation n'ont de sens que sur un motif : une peinture unie n'a rien à répéter
         ni à faire pivoter. Les proposer quand même serait un réglage sans effet visible. */}
      {textured && <>
        <div className="material-tune-row">
          <label htmlFor="material-scale">ÉCHELLE DU MOTIF</label>
          <div className="material-steps">
            {SCALE_STEPS.map(([value, name]) => (
              <button key={value} type="button" data-scale={value} className={`catalog-filter${Math.abs(scale - value) < 0.01 ? " is-active" : ""}`} onClick={() => onOverride?.({ scale: value })}>{name}</button>
            ))}
          </div>
          <input id="material-scale" type="range" min={0.1} max={6} step={0.1} value={scale} onChange={(event) => onOverride?.({ scale: Number(event.target.value) })} />
        </div>
        <div className="material-tune-row">
          <label htmlFor="material-rotation">ORIENTATION DU MOTIF — {Math.round(rotation)}°</label>
          <input id="material-rotation" type="range" min={-90} max={90} step={15} value={rotation} onChange={(event) => onOverride?.({ rotationDegrees: Number(event.target.value) })} />
        </div>
      </>}

      <button type="button" className="material-reset-all" data-action="reset-override" onClick={() => onOverride?.(null)}>Réinitialiser les réglages</button>
      <p className="edit-hint">Ces réglages ne s&apos;appliquent qu&apos;à la surface sélectionnée, et sont enregistrés avec le projet.</p>
    </div>}

    {target && !current && <p className="edit-hint" style={{ marginTop: 12 }}>Choisissez une matière ci-dessus pour pouvoir régler sa couleur, sa finition et son échelle.</p>}
  </section>;
}
