"use client";
import { useEffect, useState } from "react";
import type { AssetDefinition, FurnitureAssetRef, MaterialDefinition } from "@/lib/3d/types";
import { assetCatalog as staticAssetDefinitions } from "@/lib/3d/asset-catalog";
import { demoFurnitureCatalog as staticFurnitureRefs } from "@/lib/3d/furniture-catalog";
import { materialCatalog as staticMaterials } from "@/lib/3d/material-catalog";

interface DynamicCatalogResponse { definitions: AssetDefinition[]; refs: FurnitureAssetRef[]; materials: MaterialDefinition[]; }

/** Fusionne le catalogue STATIQUE de démonstration (toujours disponible immédiatement, aucun
 *  flash à vide) avec les produits catalogue RÉELS publiés par un vendeur/admin — voir
 *  catalog-product-bridge.ts. Un échec réseau retombe silencieusement sur le seul catalogue
 *  statique, jamais une scène cassée pour un problème de connectivité au chargement du catalogue
 *  additionnel (étape "PASSE PRODUCT CREDIBILITY / PRO", point 2). */
export function useDynamicFurnitureCatalog(): { definitions: AssetDefinition[]; refs: FurnitureAssetRef[]; materials: MaterialDefinition[] } {
  const [dynamic, setDynamic] = useState<DynamicCatalogResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => { void fetch("/api/catalog/furniture-assets")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: DynamicCatalogResponse | null) => { if (!cancelled && data) setDynamic(data); })
      .catch(() => {}); };
    refresh();
    window.addEventListener("real3d:catalog-updated",refresh);
    return () => { cancelled = true; window.removeEventListener("real3d:catalog-updated",refresh); };
  }, []);

  if (!dynamic) return { definitions: staticAssetDefinitions, refs: staticFurnitureRefs, materials: staticMaterials };
  // Depuis l'étape "CONSOLIDATION PRODUIT" (point 16), `dynamic.definitions` contient DÉJÀ la
  // collection commune résolue (surcharges d'administration appliquées, assets archivés retirés) —
  // les concaténer à `staticAssetDefinitions` réafficherait justement les assets archivés et
  // ignorerait les renommages. Les trois listes viennent donc désormais telles quelles du serveur.
  return { definitions: dynamic.definitions, refs: dynamic.refs, materials: dynamic.materials };
}
