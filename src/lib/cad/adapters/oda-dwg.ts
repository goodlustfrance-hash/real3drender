// Adapter « oda-dwg » : DWG via l'Open Design Alliance (ODA File Converter / SDK Drawings).
//
// Pourquoi il existe : c'est le moteur professionnel de référence pour le DWG natif (calques,
// blocs, cotes, textes, et les objets AutoCAD Architecture). Pourquoi il n'est pas obligatoire :
// il exige une licence ODA. Real3DRender fonctionne sans lui — DXF nativement, DWG par LibreDWG
// quand il est installé.
//
// Il reste LOCAL : le convertisseur ODA s'exécute sur le serveur, le fichier client ne part pas
// chez un tiers. Tant que ODA_FILE_CONVERTER_PATH ne pointe pas sur un binaire réellement exécutable,
// l'adapter se déclare indisponible — jamais un faux support.
import { CADImportError, extensionOf, type CADAdapterAvailability, type CADImportAdapter, type CADImportInput } from "../cad-adapter.ts";
import type { CanonicalCADDocument } from "../canonical-cad.ts";
import { readDxfDocument } from "./dxf-native.ts";
import { matchesDwgSignature } from "./dwg-local.ts";
import { convertLocallyToDxf, findExecutable } from "./local-converter.ts";

const CANDIDATES = () => [process.env.ODA_FILE_CONVERTER_PATH ?? "", "ODAFileConverter"];
/** Version DXF de sortie. ACAD2018 est le format le plus complet accepté par le lecteur natif. */
const OUTPUT_VERSION = "ACAD2018";

export const odaDwgAdapter: CADImportAdapter = {
  id: "oda-dwg",
  label: "DWG professionnel (ODA)",
  formats: ["dwg"],
  processing: "local",
  supports(input) {
    return input.mimeType === "application/acad" || input.mimeType === "image/vnd.dwg" || input.mimeType === "application/dwg" || extensionOf(input.filename) === "dwg";
  },
  validate(input: CADImportInput): void {
    if (!matchesDwgSignature(new Uint8Array(input.bytes))) {
      throw new CADImportError("PARSE_FAILED", "Ce fichier ne semble pas être un DWG valide (signature de version absente ou non reconnue).", "oda-dwg");
    }
  },
  async availability(): Promise<CADAdapterAvailability> {
    const executable = await findExecutable(CANDIDATES());
    return {
      id: "oda-dwg",
      label: "DWG professionnel (ODA)",
      available: executable !== null,
      processing: "local",
      ...(executable === null ? { reason: "SDK/convertisseur ODA absent. Installez ODA File Converter (licence Open Design Alliance requise) et renseignez ODA_FILE_CONVERTER_PATH." } : {}),
      capabilities: executable
        ? [`Convertisseur détecté : ${executable}`, "DWG natif toutes versions", "Calques, blocs, cotes, textes", "Exécution sur ce serveur, aucun envoi externe"]
        : ["DWG natif toutes versions", "Objets AutoCAD Architecture", "Licence ODA requise"],
    };
  },
  async read(input: CADImportInput): Promise<CanonicalCADDocument> {
    if (!matchesDwgSignature(new Uint8Array(input.bytes))) {
      throw new CADImportError("PARSE_FAILED", "Ce fichier ne semble pas être un DWG valide (signature de version absente ou non reconnue).", "oda-dwg");
    }
    const executable = await findExecutable(CANDIDATES());
    if (!executable) throw new CADImportError("ENGINE_NOT_AVAILABLE", "Le convertisseur ODA n'est pas configuré sur ce serveur.", "oda-dwg");
    let dxfText: string;
    try {
      // ODA File Converter travaille par DOSSIERS : <entrée> <sortie> <version> <type> <récursif> <audit>.
      dxfText = await convertLocallyToDxf({
        executable,
        args: ({ workDir, outputDir }) => [workDir, outputDir, OUTPUT_VERSION, "DXF", "0", "1"],
        bytes: input.bytes,
        filename: input.filename,
      });
    } catch (error) {
      throw new CADImportError("PARSE_FAILED", `Conversion DWG (ODA) échouée : ${error instanceof Error ? error.message : "erreur inconnue"}.`, "oda-dwg");
    }
    const document = readDxfDocument(dxfText, input.filename);
    return { ...document, sourceFormat: "dwg", producedBy: "oda-dwg", warnings: [...document.warnings, "Converti sur ce serveur par le convertisseur ODA — le fichier n'a jamais quitté la machine."] };
  },
};
