import { getAutodeskDwgConversionProvider } from "./autodesk-dwg-conversion-provider.ts";

// Architecture DWG (étape "DWG EST MAINTENANT UNE PRIORITÉ PRODUIT BLOQUANTE") : DWG est un format
// binaire propriétaire (Autodesk) — aucun parseur DWG fiable et libre n'existe côté Node/
// JavaScript, contrairement à DXF (texte structuré, voir dxf-import-adapter.ts). Le pipeline réel
// est donc DWG -> conversion vers DXF (implémentation réelle : autodesk-dwg-conversion-provider.ts,
// Autodesk Platform Services / Design Automation API pour AutoCAD, un vrai moteur AutoCAD dans le
// cloud) -> dxfImportAdapter (déjà réel, inchangé) -> ProjectPlan — jamais un parseur DWG maison,
// jamais une conversion simulée.
//
// DwgConversionProvider découple le reste de l'app de CE provider précis : dxfImportAdapter n'a
// jamais besoin de savoir comment un .dxf a été obtenu (upload direct ou converti depuis un DWG).
export interface DwgConversionProvider {
  readonly configured: boolean;
  convertToDxf(input: { bytes: ArrayBuffer; filename: string }): Promise<{ dxfText: string }>;
}

export class DwgConversionNotConfiguredError extends Error {
  constructor() { super("DWG_CONVERSION_NOT_CONFIGURED: aucun convertisseur DWG->DXF n'est configuré sur ce serveur (voir DWG_CONVERSION_PROVIDER dans .env.example)."); this.name = "DwgConversionNotConfiguredError"; }
}

const notConfiguredProvider: DwgConversionProvider = {
  configured: false,
  async convertToDxf(): Promise<{ dxfText: string }> { throw new DwgConversionNotConfiguredError(); },
};

// Résolution dynamique (jamais un singleton figé au chargement du module) : DWG_CONVERSION_PROVIDER
// peut changer entre deux appels dans les tests (withEnv), et surtout ce module ne doit JAMAIS
// décider tout seul qu'aucun provider n'est configuré avant que l'env réel n'ait été lu — même
// principe que getVideoGenerationProvider()/getDesignSuggestionProvider().
export function getDwgConversionProvider(): DwgConversionProvider {
  return getAutodeskDwgConversionProvider() ?? notConfiguredProvider;
}
