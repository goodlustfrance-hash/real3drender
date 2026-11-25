"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { ExteriorKind, ExteriorObject, MaterialDefinition, SceneSelection } from "@/lib/3d/types";
import { EXTERIOR_KINDS } from "@/lib/3d/exterior-catalog";
import { outdoorGroundMaterials } from "@/lib/3d/material-catalog";
import { useDynamicFurnitureCatalog } from "@/components/3d/use-dynamic-furniture-catalog";
import { STUDIO_PANEL_LABELS, routeAssetToPanel } from "@/lib/3d/asset-panel-routing";
import Image from "next/image";

// Panneau Extérieur (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 2 ; enrichi à l'étape "PASSE
// CIBLÉE STUDIO 3D", points 1 et 2). Chaque nature disponible vient de EXTERIOR_KINDS — jamais une
// liste dupliquée ici : ce qui est proposé à l'ajout est exactement ce que le moteur sait valider
// et rendre. Idem pour les revêtements : outdoorGroundMaterials() lit le catalogue matériaux réel.
const GROUP_ORDER = ["Terrain", "Toiture", "Eau", "Végétation", "Jardin", "Mobilier"] as const;

export interface ExteriorPanelApi {
  objects: ExteriorObject[];
  selection: SceneSelection | null;
  onAdd: (kind: ExteriorKind, materialId?: string) => void;
  /** Pose un asset RÉEL du catalogue (ticket « ASSETS IMPORTÉS → STUDIO ») : sa nature d'extérieur
   *  vient de routeAssetToPanel, son modèle 3D est celui réellement importé. */
  onAddAsset: (assetId: string, kind: ExteriorKind, name: string) => void;
  onSelect: (entityId: string) => void;
  onDelete: (entityId: string) => void;
  /** Applique un revêtement au sol extérieur SÉLECTIONNÉ. `null` tant qu'aucun objet extérieur n'est
   *  sélectionné : la liste des revêtements reste alors visible mais inactive, avec la raison
   *  affichée — jamais un bouton qui ne ferait rien sans dire pourquoi. */
  onPickGround: ((material: MaterialDefinition) => void) | null;
  selectedMaterialId: string | null;
}

export function ExteriorPanel({ api, onClose }: { api: ExteriorPanelApi; onClose: () => void }) {
  const ui = useTranslations();

  const selectedId = api.selection?.entityType === "exterior" ? api.selection.entityId : null;
  const grounds = outdoorGroundMaterials();
  // Assets RÉELS de la bibliothèque (collection commune publiée + « Mes produits », voir
  // use-dynamic-furniture-catalog.ts) dont la nature les destine au dehors. Chacun garde son
  // panneau d'origine — Végétation, Extérieur ou Façade — au lieu d'être noyé dans le Mobilier.
  const { definitions } = useDynamicFurnitureCatalog();
  const libraryAssets = definitions
    .map((asset) => ({ asset, route: routeAssetToPanel({ name: asset.name, category: asset.category }) }))
    .filter((entry): entry is { asset: typeof entry.asset; route: { panel: "vegetation" | "exterieur" | "facade"; exteriorKind: ExteriorKind } } =>
      entry.route.exteriorKind !== undefined && entry.route.panel !== "mobilier" && entry.route.panel !== "eclairage");
  const libraryGroups = ["vegetation", "exterieur", "facade"] as const;
  return <aside className="entity-panel" aria-label={ui("Extérieur")}>
    <div className="entity-panel-head">
      <p className="eyebrow">{ui("Extérieur")}</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>
    </div>
    <h3 className="entity-panel-title">{ui("Terrain, piscine, végétation et jardin")}</h3>

    <p className="edit-hint">{ui("Choisissez un élément : il apparaît dans la 3D, sans IA ni crédit. Glissez ses flèches pour le placer, puis ajustez ses dimensions dans le panneau. Chaque ajout est enregistré avec le projet et apparaît dans vos rendus.")}</p>
    <div className="structure-group">
      <p className="structure-group-title">{ui("Commencer mon jardin")}</p>
      <div className="exterior-grid">
        <button type="button" className="exterior-choice" onClick={() => api.onAdd("pool")}><strong>{ui("Ajouter une piscine")}</strong><span>8 × 4 m · {ui("modifiable")}</span></button>
        <button type="button" className="exterior-choice" onClick={() => api.onAdd("palm")}><strong>{ui("Ajouter un palmier")}</strong><span>{ui("Hauteur 7 m · modifiable")}</span></button>
        <button type="button" className="exterior-choice" onClick={() => api.onAdd("ground", "outdoor-grass-natural")}><strong>{ui("Ajouter du gazon")}</strong><span>{ui("Terrain autour du bâtiment")}</span></button>
        <button type="button" className="exterior-choice" onClick={() => api.onAdd("terrace")}><strong>{ui("Ajouter une terrasse")}</strong><span>5 × 3 m · {ui("modifiable")}</span></button>
      </div>
      <p className="edit-hint">{ui("Après la pose, cliquez à nouveau sur « Piscine, jardin & extérieur » pour ajouter d’autres éléments. Annuler permet de revenir en arrière.")}</p>
    </div>

    {GROUP_ORDER.map((group) => {
      const definitions = EXTERIOR_KINDS.filter((definition) => definition.group === group);
      if (definitions.length === 0) return null;
      return <div className="structure-group" key={group}>
        <p className="structure-group-title">{ui(group)}</p>
        <div className="exterior-grid">
          {definitions.map((definition) => (
            <button key={definition.kind} type="button" className="exterior-choice" onClick={() => api.onAdd(definition.kind)} title={ui(definition.description)}>
              <strong>{ui(definition.label)}</strong>
              <span>{definition.defaultDimensions.width} × {definition.defaultDimensions.depth} m</span>
            </button>
          ))}
        </div>
      </div>;
    })}

    {/* Bibliothèque (ticket « ASSETS IMPORTÉS → STUDIO ») : les modèles 3D réellement importés,
       classés par leur nature. Un palmier apparaît sous Végétation, une piscine sous Extérieur,
       un mur végétal sous Façade — jamais tous en vrac dans le Mobilier. */}
    {libraryAssets.length > 0 && <div className="structure-group" data-section="library-assets">
      <p className="structure-group-title">{ui("Depuis ma bibliothèque")}</p>
      {libraryGroups.map((panel) => {
        const entries = libraryAssets.filter((entry) => entry.route.panel === panel);
        if (entries.length === 0) return null;
        return <div key={panel} className="exterior-library-group">
          <p className="exterior-library-label">{ui(STUDIO_PANEL_LABELS[panel])}</p>
          <div className="exterior-grid">
            {entries.map(({ asset, route }) => (
              <button key={asset.id} type="button" className="exterior-choice" data-asset={asset.id} title={ui("{0} — modèle 3D réel", asset.name)} onClick={() => api.onAddAsset(asset.id, route.exteriorKind, asset.name)}>
                {asset.thumbnailRef
                  ? <Image src={asset.thumbnailRef} alt="" width={40} height={40} unoptimized className="exterior-choice-thumb" />
                  : null}
                <strong>{asset.name}</strong>
                <span>{ui(asset.category)}</span>
              </button>
            ))}
          </div>
        </div>;
      })}
      <p className="edit-hint">{ui("Ces objets sont posés avec leur VRAI modèle 3D, pas une primitive. Ils se déplacent, se tournent et se redimensionnent comme tout objet d'extérieur, et sont enregistrés avec le projet.")}</p>
    </div>}

    {/* Revêtements de sol extérieur (point 2) : appliqués à l'objet SÉLECTIONNÉ via la même
       opération "exterior-transform" que l'inspecteur — jamais un second chemin d'écriture. */}
    <div className="structure-group">
      <p className="structure-group-title">{ui("Revêtements de sol extérieur")}</p>
      {!api.onPickGround && <p className="edit-hint">{ui("Sélectionnez d'abord un terrain, une terrasse, une allée ou une piscine dans la scène pour lui appliquer un revêtement.")}</p>}
      <div className="ground-grid">
        {grounds.map((material) => (
          <button
            key={material.id}
            type="button"
            className={`ground-choice${api.selectedMaterialId === material.id ? " is-active" : ""}`}
            disabled={!api.onPickGround}
            title={ui(material.name)}
            onClick={() => api.onPickGround?.(material)}
          >
            <span className="ground-swatch" aria-hidden="true" style={{ backgroundColor: material.baseColor, backgroundImage: material.textures?.colorMapRef ? `url(${material.textures.colorMapRef})` : undefined }} />
            <span>{material.name}</span>
          </button>
        ))}
      </div>
    </div>

    {api.objects.length > 0 && <div className="structure-group">
      <p className="structure-group-title">{ui("Dans la scène (")}{api.objects.length})</p>
      <ul className="exterior-list">
        {api.objects.map((object) => (
          <li key={object.entityId} className={selectedId === object.entityId ? "is-selected" : undefined}>
            <button type="button" className="exterior-list-name" onClick={() => api.onSelect(object.entityId)}>
              {object.name}
              <em>{Math.round(object.dimensions.width * 10) / 10} × {Math.round(object.dimensions.depth * 10) / 10} m</em>
            </button>
            <button type="button" className="exterior-list-delete" onClick={() => api.onDelete(object.entityId)} aria-label={ui("Supprimer {0}", object.name)}>×</button>
          </li>
        ))}
      </ul>
      <p className="edit-hint">{ui("Sélectionnez un élément pour le déplacer dans la scène, régler sa taille, sa rotation et son matériau dans l'inspecteur.")}</p>
    </div>}
  </aside>;
}
