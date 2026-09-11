"use client";
import { useMemo, useState } from "react";
import { filterAssets } from "@/lib/3d/asset-catalog";
import { useDynamicFurnitureCatalog } from "@/components/3d/use-dynamic-furniture-catalog";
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
 *  place n'a pas de position à déposer).
 *
 *  Ticket « SIMPLIFIER REAL3DRENDER », point 20. Ce panneau lisait le catalogue STATIQUE de
 *  démonstration, quand « Ajouter » lit depuis longtemps le catalogue RÉEL (useDynamicFurnitureCatalog :
 *  collection commune résolue + produits publiés). Conséquences mesurables : aucun produit des
 *  bibliothèques n'était jamais proposé en remplacement, et un meuble POSÉ depuis ces bibliothèques
 *  n'était même pas reconnu — findAssetDefinition ne le trouvait pas, et le panneau annonçait
 *  « objet non rattaché à une catégorie ». Autrement dit : « remplacer mon canapé par le mien »,
 *  exactement le geste du critère final, était impossible. Les deux panneaux lisent maintenant la
 *  même source. */
export function ReplaceFurniturePanel({ currentAssetId, mode, unit, onPick, onClose, initialQuery = "" }: { currentAssetId: string; mode: SceneEditMode; unit: PlanUnit; initialQuery?: string; onPick: (asset: AssetDefinition) => void; onClose: () => void }) {
  const { definitions } = useDynamicFurnitureCatalog();
  const [query, setQuery] = useState(initialQuery);
  const current = useMemo(() => definitions.find((asset) => asset.id === currentAssetId), [definitions, currentAssetId]);
  // Même catégorie, comme avant — une substitution doit rester raisonnable. Le tri place les
  // modèles porteurs d'une vraie miniature devant, exactement comme « Ajouter ».
  const alternatives = useMemo(() => (current
    ? filterAssets(definitions.filter((asset) => asset.id !== currentAssetId), { category: current.category, query })
      .sort((a, b) => Number(Boolean(b.thumbnailRef)) - Number(Boolean(a.thumbnailRef)))
    : []), [definitions, current, currentAssetId, query]);
  return <aside className="entity-panel" aria-label="Remplacer ce mobilier">
    <div className="entity-panel-head">
      <p className="eyebrow">Remplacer</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>Fermer</button>
    </div>
    {current && <div className="catalog-search">
      <input type="search" aria-label="Rechercher un remplacement" placeholder={`Rechercher dans « ${current.category} »…`} value={query} onChange={(event) => setQuery(event.target.value)} />
    </div>}
    {!current && <p className="entity-panel-empty">Cet objet n&apos;est pas rattaché à une catégorie du catalogue : aucun remplacement compatible ne peut être proposé pour le moment.</p>}
    {current && alternatives.length === 0 && <p className="entity-panel-empty">{query.trim().length > 0 ? `Aucun résultat pour « ${query.trim()} » dans « ${current.category} ».` : `Aucune autre option dans « ${current.category} » pour le moment. Un produit de votre bibliothèque apparaît ici dès qu'il porte un modèle 3D et cette catégorie.`}</p>}
    {current && alternatives.length > 0 && <div className="panel-catalog-grid" style={{ marginTop: 16 }}>
      {alternatives.map((asset) => <AssetCard key={asset.id} asset={asset} mode={mode} unit={unit} actionLabel="Remplacer" onPick={() => onPick(asset)} />)}
    </div>}
    <p className="entity-panel-note">Position et rotation sont conservées. L&apos;échelle n&apos;est conservée que si le nouvel objet est structurellement comparable ; sinon elle repart de sa taille d&apos;origine.</p>
  </aside>;
}
