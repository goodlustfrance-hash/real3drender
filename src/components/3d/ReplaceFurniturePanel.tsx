"use client";
import { assetsByCategory, findAssetDefinition } from "@/lib/3d/asset-catalog";
import type { AssetDefinition } from "@/lib/3d/types";
import type { PlanUnit } from "@/types";
import type { SceneEditMode } from "@/lib/3d/entity-panel-view";
import { AssetCard } from "@/components/3d/AssetCard";

/** "Remplacer" (Smart Placement + Duplication + Replace, puis catalogue visuel premium) : ne
 *  propose que des alternatives de la MÊME catégorie que l'asset actuel (assetsByCategory, déjà
 *  utilisé par AddFurniturePanel — jamais un second catalogue, jamais reconstruit ici), pour rester
 *  une substitution raisonnable (position/rotation/échelle conservées côté moteur, voir
 *  scene-edits.ts furniture-replace — logique inchangée par le catalogue visuel). Si l'asset actuel
 *  n'a pas de catégorie connue, ou si aucune autre entrée du catalogue ne partage sa catégorie,
 *  l'absence d'alternative est dite explicitement plutôt que de proposer un choix hors sujet — le
 *  catalogue de démonstration ne compte aujourd'hui qu'un seul asset par catégorie, donc ce cas est
 *  le cas courant tant qu'il n'est pas enrichi. AssetCard (partagée avec AddFurniturePanel) affiche
 *  ici les mêmes dimensions/fabricant/SKU en Mode Pro, jamais glissable (remplacer un meuble déjà en
 *  place n'a pas de position à déposer). */
export function ReplaceFurniturePanel({ currentAssetId, mode, unit, onPick, onClose }: { currentAssetId: string; mode: SceneEditMode; unit: PlanUnit; onPick: (asset: AssetDefinition) => void; onClose: () => void }) {
  const current = findAssetDefinition(currentAssetId);
  const alternatives = current ? assetsByCategory(current.category).filter((asset) => asset.id !== currentAssetId) : [];
  return <aside className="entity-panel" aria-label="Remplacer ce mobilier">
    <div className="entity-panel-head">
      <p className="eyebrow">Remplacer</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>Fermer</button>
    </div>
    {!current && <p className="entity-panel-empty">Cet objet n&apos;est pas rattaché à une catégorie du catalogue : aucun remplacement compatible ne peut être proposé pour le moment.</p>}
    {current && alternatives.length === 0 && <p className="entity-panel-empty">Aucune autre option dans « {current.category} » pour le moment.</p>}
    {current && alternatives.length > 0 && <div className="panel-catalog-grid" style={{ marginTop: 16 }}>
      {alternatives.map((asset) => <AssetCard key={asset.id} asset={asset} mode={mode} unit={unit} actionLabel="Remplacer" onPick={() => onPick(asset)} />)}
    </div>}
    <p className="entity-panel-note">Position et rotation sont conservées. L&apos;échelle n&apos;est conservée que si le nouvel objet est structurellement comparable ; sinon elle repart de sa taille d&apos;origine.</p>
  </aside>;
}
