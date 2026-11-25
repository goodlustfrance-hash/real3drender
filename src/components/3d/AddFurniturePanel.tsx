"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ASSET_CATEGORIES, filterAssets } from "@/lib/3d/asset-catalog";
import type { AssetCategory, AssetDefinition } from "@/lib/3d/types";
import type { PlanUnit } from "@/types";
import type { SceneEditMode } from "@/lib/3d/entity-panel-view";
import { AssetCard } from "@/components/3d/AssetCard";
import { ImportFromDevice, type ImportedAsset } from "@/components/catalog/ImportFromDevice";
import { useDynamicFurnitureCatalog } from "@/components/3d/use-dynamic-furniture-catalog";

/** Catalogue visuel du Studio (Smart Placement + Duplication + Replace, catalogue visuel premium) :
 *  recherche + filtre catégorie sur les 8 catégories réelles (voir ASSET_CATEGORIES), même celles
 *  encore vides. Fusionne (étape "PASSE PRODUCT CREDIBILITY / PRO") les 3 placeholders de
 *  démonstration avec les produits catalogue réellement publiés ET pourvus d'un modèle 3D validé
 *  (voir use-dynamic-furniture-catalog.ts, catalog-product-bridge.ts) — aucune entrée n'est
 *  inventée pour paraître plus riche. Chaque carte est glissable vers la scène (voir
 *  Real3DScene.tsx, handleAssetDrop) ET cliquable via "Ajouter" — le clic reste la seule voie sur
 *  tactile, où le glisser-déposer HTML5 natif n'est pas disponible. */
export function AddFurniturePanel({ mode, unit, onPick, onClose, initialQuery = "", initialAssetId, projectId, onImported, onImportedToLibrary, libraryNotice, projectAssets = [] }: {
  projectAssets?: AssetDefinition[];
  mode: SceneEditMode; unit: PlanUnit; initialQuery?: string; initialAssetId?: string;
  onPick: (asset: AssetDefinition) => void; onClose: () => void;
  /** Projet auquel rattacher un fichier importé. Absent : la source « appareil » n'est pas
   *  proposée — un import a besoin d'un projet où être stocké. */
  projectId?: string;
  onImported?: (asset: ImportedAsset) => void;
  /** « Ajouter à ma bibliothèque » : absent = l'écran ne propose que « Utiliser une fois ». */
  onImportedToLibrary?: (asset: ImportedAsset, file: File) => void;
  /** Résultat du dernier ajout à la bibliothèque, réussi ou non — jamais tu. */
  libraryNotice?: string | null;
}) {
  const ui = useTranslations();

  // TROISIÈME SOURCE (ticket « IMPORT LOCAL », point 5E) : la bibliothèque personnelle et la
  // collection commune ne sont plus les seules entrées. Un GLB valide entre réellement dans la
  // scène ; une image seule ne le peut pas, et le panneau d'import le dit au lieu de fabriquer un
  // faux volume.
  const [source, setSource] = useState<"catalog" | "device">("catalog");
  const [category, setCategory] = useState<AssetCategory | null>(null);
  const [requestedId, setRequestedId] = useState(initialAssetId);
  const [query, setQuery] = useState(initialQuery);
  const { definitions: libraryCatalog } = useDynamicFurnitureCatalog();
  // UN PRODUIT PROPOSÉ EST UN VRAI PRODUIT : un modèle 3D et sa miniature. Les « placeholders » — des
  // boîtes génériques sans vignette — restaient listés comme des produits (« Tapis (1) » n'offrait
  // qu'une boîte). Ils ne sont plus proposés à l'ajout ; ceux déjà posés dans un projet restent
  // rendus tels quels (le rendu lit le catalogue complet, pas cette liste).
  const catalog = useMemo(()=>[...libraryCatalog,...projectAssets.filter(a=>!libraryCatalog.some(b=>b.id===a.id))].filter(asset=>!asset.modelRef?.startsWith("placeholder:")),[libraryCatalog,projectAssets]);
  const counts = useMemo(() => {
    const base = Object.fromEntries(ASSET_CATEGORIES.map((item) => [item, 0])) as Record<AssetCategory, number>;
    for (const asset of catalog) base[asset.category] += 1;
    return base;
  }, [catalog]);
  // Les vrais modèles GLTF (vraie miniature, voir AssetCard) d'abord — jamais mélangés au hasard
  // avec les placeholders (même principe que la bibliothèque publique, AssetLibraryBrowser.tsx) :
  // sans ce tri, les modèles réellement ajoutés au catalogue restaient noyés parmi les
  // placeholders, peu visibles dans le Studio malgré leur présence réelle.
  const results = useMemo(() => filterAssets(catalog, { category, query }).filter(asset => !requestedId || asset.id === requestedId).sort((a, b) => Number(Boolean(b.thumbnailRef)) - Number(Boolean(a.thumbnailRef))), [catalog, category, query, requestedId]);

  return <aside className="entity-panel" aria-label={ui("Catalogue mobilier")}>
    <div className="entity-panel-head">
      <p className="eyebrow">{ui("Ajouter un objet")}</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>
    </div>
    <p className="edit-hint"><Link href="/bibliotheque/atelier" target="_blank" rel="noopener noreferrer">{ui("Créer un objet à mes mesures ↗")}</Link></p>
    {projectId && onImported && <div className="catalog-filters" data-section="asset-source">
      <button type="button" data-source="catalog" className={`catalog-filter${source === "catalog" ? " is-active" : ""}`} aria-pressed={source === "catalog"} onClick={() => setSource("catalog")}>{ui("Mes bibliothèques")}</button>
      <button type="button" data-source="device" className={`catalog-filter${source === "device" ? " is-active" : ""}`} aria-pressed={source === "device"} onClick={() => setSource("device")}>{ui("Importer depuis mon appareil")}</button>
    </div>}
    {source === "device" && projectId && onImported
      ? <><ImportFromDevice projectId={projectId} target="scene" onUse={onImported} onAddToLibrary={onImportedToLibrary} />
      {libraryNotice && <p className="edit-hint" role="status" data-testid="library-notice">{ui(libraryNotice)}</p>}</>
      : <>
    <div className="catalog-search">
      <input type="search" aria-label={ui("Rechercher un objet")} placeholder={ui("Rechercher un objet, une marque…")} value={query} onChange={(event) => { setRequestedId(undefined); setQuery(event.target.value); }} />
    </div>
    <div className="catalog-filters" role="group" aria-label={ui("Filtrer par catégorie")}>
      <button type="button" className={`catalog-filter${category === null ? " is-active" : ""}`} onClick={() => { setRequestedId(undefined); setCategory(null); }}>{ui("Toutes (")}{catalog.length})</button>
      {ASSET_CATEGORIES.filter((item) => counts[item] > 0).map((item) => <button key={item} type="button" className={`catalog-filter${category === item ? " is-active" : ""}`} onClick={() => { setRequestedId(undefined); setCategory(item); }}>{ui(item)} ({counts[item]})</button>)}
    </div>
    {results.length === 0 && <p className="entity-panel-empty">{ui(query.trim() ? ui("Aucun résultat pour « {0} ».", query.trim()) : "Aucun objet disponible dans cette catégorie pour le moment.")}</p>}
    {results.length > 0 && <div className="panel-catalog-grid">
      {results.map((asset) => <AssetCard key={asset.id} asset={asset} mode={mode} unit={unit} draggable actionLabel="Ajouter" onPick={() => onPick(asset)} />)}
    </div>}
    <p className="entity-panel-note">{ui("Glissez un objet dans la scène pour le déposer au sol à cet endroit précis, ou cliquez sur « Ajouter » pour le placer au centre de la vue, puis le déplacer.")}</p>
  </>}
  </aside>;
}
