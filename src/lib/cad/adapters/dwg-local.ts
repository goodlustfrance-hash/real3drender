// Adapter « dwg-local » : DWG traité ENTIÈREMENT sur le serveur, sans aucun service tiers.
//
// Le DWG est un format binaire propriétaire : écrire son parseur serait déraisonnable et le ticket
// l'interdit explicitement. Ce que fait cet adapter, c'est utiliser un moteur libre RÉELLEMENT
// installé sur la machine — LibreDWG (`dwg2dxf`, GNU, open source) ou tout binaire équivalent
// désigné par DWG_LOCAL_CONVERTER — pour obtenir un DXF, puis confier ce DXF au lecteur natif.
//
// S'il n'y a aucun moteur installé, l'adapter le DIT (available: false, avec la commande à
// installer). Il ne simule rien, ne convertit rien en ligne, et n'envoie aucun fichier nulle part.
import { CADImportError, extensionOf, type CADAdapterAvailability, type CADImportAdapter, type CADImportInput } from "../cad-adapter.ts";
import type { CanonicalCADDocument } from "../canonical-cad.ts";
import { readDxfDocument } from "./dxf-native.ts";
import { convertLocallyToDxf, findExecutable } from "./local-converter.ts";

/** Signature DWG réelle (jamais l'extension seule) : les 6 premiers octets ASCII forment un tag de
 *  version stable depuis AutoCAD 2000, documenté par l'Open Design Alliance. */
const DWG_VERSION_TAGS = ["AC1015", "AC1018", "AC1021", "AC1024", "AC1027", "AC1032"];

export function matchesDwgSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 6) return false;
  return DWG_VERSION_TAGS.includes(new TextDecoder().decode(bytes.slice(0, 6)));
}

/** Binaires cherchés, dans l'ordre. `DWG_LOCAL_CONVERTER` permet de pointer un moteur installé
 *  ailleurs sans toucher au code. */
const CANDIDATES = () => [process.env.DWG_LOCAL_CONVERTER ?? "", "dwg2dxf", "dwgread"];

export const dwgLocalAdapter: CADImportAdapter = {
  id: "dwg-local",
  label: "DWG local (LibreDWG)",
  formats: ["dwg"],
  processing: "local",
  supports(input) {
    return input.mimeType === "application/acad" || input.mimeType === "image/vnd.dwg" || input.mimeType === "application/dwg" || extensionOf(input.filename) === "dwg";
  },
  validate(input: CADImportInput): void {
    if (!matchesDwgSignature(new Uint8Array(input.bytes))) {
      throw new CADImportError("PARSE_FAILED", "Ce fichier ne semble pas être un DWG valide (signature de version absente ou non reconnue).", "dwg-local");
    }
  },
  async availability(): Promise<CADAdapterAvailability> {
    const executable = await findExecutable(CANDIDATES());
    return {
      id: "dwg-local",
      label: "DWG local (LibreDWG)",
      available: executable !== null,
      processing: "local",
      ...(executable === null
        ? { reason: "Aucun moteur DWG local installé sur ce serveur. Installez LibreDWG (GNU, https://ftp.gnu.org/gnu/libredwg/ — il n'existe aucun paquet Debian/Ubuntu : la compilation depuis les sources fournit dwg2dxf) puis renseignez DWG_LOCAL_CONVERTER avec le chemin du binaire, ou placez dwg2dxf dans le PATH du serveur." }
        : {}),
      capabilities: executable
        ? [`Moteur détecté : ${executable}`, "Conversion DWG→DXF sur le serveur", "Aucun envoi du fichier à un tiers", "Lignes, polylignes, arcs, calques, blocs, textes, cotes (via le lecteur DXF natif)"]
        : ["Traitement 100 % local une fois le moteur installé", "Aucun envoi du fichier à un tiers"],
    };
  },
  async read(input: CADImportInput): Promise<CanonicalCADDocument> {
    if (!matchesDwgSignature(new Uint8Array(input.bytes))) {
      throw new CADImportError("PARSE_FAILED", "Ce fichier ne semble pas être un DWG valide (signature de version absente ou non reconnue).", "dwg-local");
    }
    const executable = await findExecutable(CANDIDATES());
    if (!executable) throw new CADImportError("ENGINE_NOT_AVAILABLE", "Aucun moteur DWG local n'est installé sur ce serveur.", "dwg-local");
    let dxfText: string;
    try {
      dxfText = await convertLocallyToDxf({
        executable,
        // LibreDWG : `dwg2dxf -o sortie.dxf entree.dwg`. Un convertisseur désigné par
        // DWG_LOCAL_CONVERTER doit accepter la même forme — c'est documenté dans .env.example.
        args: ({ input: file, outputDir }) => ["-o", `${outputDir}/converted.dxf`, file],
        bytes: input.bytes,
        filename: input.filename,
      });
    } catch (error) {
      throw new CADImportError("PARSE_FAILED", `Conversion DWG locale échouée : ${error instanceof Error ? error.message : "erreur inconnue"}.`, "dwg-local");
    }
    const document = readDxfDocument(dxfText, input.filename);
    return { ...document, sourceFormat: "dwg", producedBy: "dwg-local", warnings: [...document.warnings, `Converti localement depuis un DWG par ${executable} — le fichier n'a jamais quitté ce serveur.`] };
  },
};
