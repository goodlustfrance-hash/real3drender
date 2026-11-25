"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useMemo, useState } from "react";
import { filterAssets } from "@/lib/3d/asset-catalog";
import { useDynamicFurnitureCatalog } from "@/components/3d/use-dynamic-furniture-catalog";
import type { AssetDefinition } from "@/lib/3d/types";
import type { PlanUnit } from "@/types";
import type { SceneEditMode } from "@/lib/3d/entity-panel-view";
import { AssetCard } from "@/components/3d/AssetCard";
import { ImportFromDevice, type ImportedAsset } from "@/components/catalog/ImportFromDevice";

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
export function ReplaceFurniturePanel({ currentAssetId, mode, unit, onPick, onClose, initialQuery = "", projectId, onImported, onImportedToLibrary, libraryNotice }: { projectId?: string; onImported?: (asset: ImportedAsset) => void;
  /** « Ajouter à ma bibliothèque » : absent = l'écran ne propose que « Utiliser une fois ». */
  onImportedToLibrary?: (asset: ImportedAsset, file: File) => void;
  /** Résultat du dernier ajout à la bibliothèque, réussi ou non — jamais tu. */
  libraryNotice?: string | null;
  currentAssetId: string; mode: SceneEditMode; unit: PlanUnit; initialQuery?: string; onPick: (asset: AssetDefinition) => void; onClose: () => void }) {
  const ui = useTranslations();

  // Point 5F : « Remplacer par : Ma bibliothèque · Bibliothèque commune · Importer un fichier »,
  // « sans obliger l'utilisateur à quitter son projet ». Les deux bibliothèques sont déjà réunies
  // dans la liste ci-dessous ; l'import les rejoint ici, sans changer d'écran.
  const [source, setSource] = useState<"catalog" | "device">("catalog");
  const { definitions } = useDynamicFurnitureCatalog();
  const [query, setQuery] = useState(initialQuery);
  const current = useMemo(() => definitions.find((asset) => asset.id === currentAssetId), [definitions, currentAssetId]);
  // Même catégorie, comme avant — une substitution doit rester raisonnable. Le tri place les
  // modèles porteurs d'une vraie miniature devant, exactement comme « Ajouter ».
  const alternatives = useMemo(() => (current
    // Un vrai produit remplace un produit : jamais une boîte générique sans modèle (voir « Ajouter »).
    ? filterAssets(definitions.filter((asset) => asset.id !== currentAssetId && !asset.modelRef?.startsWith("placeholder:")), { category: current.category, query })
      .sort((a, b) => Number(Boolean(b.thumbnailRef)) - Number(Boolean(a.thumbnailRef)))
    : []), [definitions, current, currentAssetId, query]);
  return <aside className="entity-panel" aria-label={ui("Remplacer ce mobilier")}>
    <div className="entity-panel-head">
      <p className="eyebrow">{ui("Remplacer")}</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>
    </div>
    {projectId && onImported && <div className="catalog-filters" data-section="replace-source">
      <button type="button" data-source="catalog" className={`catalog-filter${source === "catalog" ? " is-active" : ""}`} aria-pressed={source === "catalog"} onClick={() => setSource("catalog")}>{ui("Mes bibliothèques")}</button>
      <button type="button" data-source="device" className={`catalog-filter${source === "device" ? " is-active" : ""}`} aria-pressed={source === "device"} onClick={() => setSource("device")}>{ui("Importer un fichier")}</button>
    </div>}
    {source === "device" && projectId && onImported && <><ImportFromDevice projectId={projectId} target="scene" onUse={onImported} onAddToLibrary={onImportedToLibrary} />
      {libraryNotice && <p className="edit-hint" role="status" data-testid="library-notice">{ui(libraryNotice)}</p>}</>}
    {source === "catalog" && current && <div className="catalog-search">
      <input type="search" aria-label={ui("Rechercher un remplacement")} placeholder={ui("Rechercher dans « {0} »…", current.category)} value={query} onChange={(event) => setQuery(event.target.value)} />
    </div>}
    {source === "catalog" && !current && <p className="entity-panel-empty">{ui("Cet objet n'est pas rattaché à une catégorie du catalogue : aucun remplacement compatible ne peut être proposé pour le moment.")}</p>}
    {source === "catalog" && current && alternatives.length === 0 && <p className="entity-panel-empty">{ui(query.trim().length > 0 ? ui("Aucun résultat pour « {0} » dans « {1} ».", query.trim(), current.category) : ui("Aucune autre option dans « {0} » pour le moment. Un produit de votre bibliothèque apparaît ici dès qu'il porte un modèle 3D et cette catégorie.", current.category))}</p>}
    {source === "catalog" && current && alternatives.length > 0 && <div className="panel-catalog-grid" style={{ marginTop: 16 }}>
      {alternatives.map((asset) => <AssetCard key={asset.id} asset={asset} mode={mode} unit={unit} actionLabel="Remplacer" onPick={() => onPick(asset)} />)}
    </div>}
    <p className="entity-panel-note">{ui("Position et rotation sont conservées. L'échelle n'est conservée que si le nouvel objet est structurellement comparable ; sinon elle repart de sa taille d'origine.")}</p>
  </aside>;
}
