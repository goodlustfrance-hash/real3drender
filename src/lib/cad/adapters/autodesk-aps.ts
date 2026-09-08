// Adapter « autodesk-aps » : DWG via Autodesk Platform Services (Design Automation).
//
// SEUL adapter du registre qui ENVOIE le fichier du client à un service tiers — d'où
// `processing: "external"`, affiché comme tel dans l'administration et systématiquement classé
// APRÈS les moteurs locaux à la résolution. Optionnel de bout en bout : sans identifiants
// Autodesk, il se déclare indisponible et rien d'autre ne change dans le produit.
//
// Il enveloppe le provider Autodesk déjà écrit (autodesk-dwg-conversion-provider.ts) sans que le
// reste de l'application ne le connaisse : le registre ne manipule que CADImportAdapter, et le
// modèle métier ne voit qu'un CanonicalCADDocument.
import { CADImportError, extensionOf, type CADAdapterAvailability, type CADImportAdapter, type CADImportInput } from "../cad-adapter.ts";
import type { CanonicalCADDocument } from "../canonical-cad.ts";
import { readDxfDocument } from "./dxf-native.ts";
import { matchesDwgSignature } from "./dwg-local.ts";
import { getAutodeskDwgConversionProvider } from "../../plan-import/autodesk-dwg-conversion-provider.ts";

export const autodeskApsAdapter: CADImportAdapter = {
  id: "autodesk-aps",
  label: "DWG via Autodesk APS (service externe)",
  formats: ["dwg"],
  processing: "external",
  supports(input) {
    return input.mimeType === "application/acad" || input.mimeType === "image/vnd.dwg" || input.mimeType === "application/dwg" || extensionOf(input.filename) === "dwg";
  },
  validate(input: CADImportInput): void {
    if (!matchesDwgSignature(new Uint8Array(input.bytes))) {
      throw new CADImportError("PARSE_FAILED", "Ce fichier ne semble pas être un DWG valide (signature de version absente ou non reconnue).", "autodesk-aps");
    }
  },
  async availability(): Promise<CADAdapterAvailability> {
    const provider = getAutodeskDwgConversionProvider();
    return {
      id: "autodesk-aps",
      label: "DWG via Autodesk APS (service externe)",
      available: provider !== null && provider.configured,
      processing: "external",
      ...(provider === null || !provider.configured
        ? { reason: "Non configuré. Exige DWG_CONVERSION_PROVIDER=autodesk, AUTODESK_CLIENT_ID et AUTODESK_CLIENT_SECRET." }
        : { reason: "Attention : ce moteur TÉLÉVERSE le fichier du client chez Autodesk. Préférez un moteur local si la confidentialité des plans l'exige." }),
      capabilities: ["DWG natif (moteur AutoCAD)", "Conversion DWG→DXF dans le cloud Autodesk", "Le fichier quitte le serveur"],
    };
  },
  async read(input: CADImportInput): Promise<CanonicalCADDocument> {
    if (!matchesDwgSignature(new Uint8Array(input.bytes))) {
      throw new CADImportError("PARSE_FAILED", "Ce fichier ne semble pas être un DWG valide (signature de version absente ou non reconnue).", "autodesk-aps");
    }
    const provider = getAutodeskDwgConversionProvider();
    if (!provider || !provider.configured) throw new CADImportError("ENGINE_NOT_AVAILABLE", "La conversion DWG via Autodesk n'est pas configurée sur ce serveur.", "autodesk-aps");
    let dxfText: string;
    try { dxfText = (await provider.convertToDxf({ bytes: input.bytes, filename: input.filename })).dxfText; }
    catch (error) { throw new CADImportError("PARSE_FAILED", `Conversion DWG→DXF échouée : ${error instanceof Error ? error.message : "erreur inconnue"}.`, "autodesk-aps"); }
    const document = readDxfDocument(dxfText, input.filename);
    return { ...document, sourceFormat: "dwg", producedBy: "autodesk-aps", warnings: [...document.warnings, "Converti depuis un fichier DWG via Autodesk Platform Services (le fichier a été transmis à un service externe)."] };
  },
};
