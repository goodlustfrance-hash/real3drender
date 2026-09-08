// Adapter « ifc » : lecture BIM RÉELLE, entièrement locale (ticket « IMPORT IFC BIM RÉEL »).
//
// L'IFC est le format le plus riche de la liste : il porte une vraie sémantique de bâtiment (murs,
// portes rattachées à ces murs, étages avec leur altitude, pièces nommées, matériaux), là où un DWG
// de dessin ne porte que des traits. C'est exactement pourquoi le format canonique possède déjà des
// champs `walls`, `doors`, `windows`, `levels`, `spaces` : le lecteur les remplit DIRECTEMENT, sans
// passer par un DXF ni par un maillage — les deux détruiraient cette sémantique.
//
// Aucun binaire, aucun service : le lecteur (ifc/) est écrit dans le projet, en TypeScript pur. Le
// fichier ne quitte donc jamais la machine, et l'adapter est disponible partout où l'application
// tourne — pas de moteur à installer, pas de licence à obtenir.
import { CADImportError, extensionOf, type CADAdapterAvailability, type CADImportAdapter, type CADImportInput } from "../cad-adapter.ts";
import { createCanonicalDocument, type CanonicalCADDocument } from "../canonical-cad.ts";
import { parseIfcStep } from "../ifc/ifc-step.ts";
import { readIfcModel } from "../ifc/ifc-model.ts";

/** En-tête ISO 10303-21 : tout fichier IFC-SPF commence par là. Vérifiée sur le CONTENU, jamais sur
 *  la seule extension — un .ifc qui n'en est pas un doit être refusé comme tel. */
export function matchesIfcSignature(bytes: Uint8Array): boolean {
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 512)).trimStart();
  return head.startsWith("ISO-10303-21");
}

const CAPABILITIES = [
  "Étages IfcBuildingStorey avec leur altitude réelle",
  "Murs paramétriques (axe, épaisseur, hauteur) — jamais un maillage",
  "Portes et fenêtres rattachées à leur mur par la relation du fichier",
  "Pièces IfcSpace : nom, surface, contour, niveau",
  "Dalles, toitures, escaliers, poteaux, poutres conservés avec leur provenance",
  "Matériaux, unités et propriétés (Pset/Qto) lus tels quels",
  "GlobalId, type IFC et étage conservés sur chaque objet",
  "Traitement 100 % local : aucun service externe, aucun moteur à installer",
];

export const ifcAdapter: CADImportAdapter = {
  id: "ifc",
  label: "IFC (BIM)",
  formats: ["ifc"],
  processing: "local",
  supports(input) {
    return input.mimeType === "application/x-step" || input.mimeType === "model/ifc" || extensionOf(input.filename) === "ifc";
  },
  validate(input: CADImportInput): void {
    if (!matchesIfcSignature(new Uint8Array(input.bytes))) {
      throw new CADImportError("PARSE_FAILED", "Ce fichier ne semble pas être un IFC valide (en-tête ISO-10303-21 absent). Les IFC compressés (.ifczip) doivent être décompressés avant import.", "ifc");
    }
  },
  async availability(): Promise<CADAdapterAvailability> {
    // Le lecteur est embarqué dans l'application : rien à installer, donc rien qui puisse manquer.
    return { id: "ifc", label: "IFC (BIM)", available: true, processing: "local", capabilities: CAPABILITIES };
  },
  async read(input: CADImportInput): Promise<CanonicalCADDocument> {
    if (!matchesIfcSignature(new Uint8Array(input.bytes))) {
      throw new CADImportError("PARSE_FAILED", "Ce fichier ne semble pas être un IFC valide (en-tête ISO-10303-21 absent).", "ifc");
    }
    let read;
    let schema = "";
    try {
      const model = parseIfcStep(new TextDecoder("utf-8", { fatal: false }).decode(input.bytes));
      schema = model.schema;
      read = readIfcModel(model);
    } catch (error) {
      throw new CADImportError("PARSE_FAILED", `Lecture IFC impossible : ${error instanceof Error ? error.message : "fichier illisible"}.`, "ifc");
    }
    if (read.walls.length === 0 && read.spaces.length === 0) {
      throw new CADImportError("EMPTY_GEOMETRY", "Ce fichier IFC ne contient ni mur ni espace exploitable (il ne porte peut-être que des éléments techniques ou un maillage).", "ifc");
    }
    return createCanonicalDocument({
      sourceFormat: "ifc",
      producedBy: "ifc",
      units: read.units,
      levels: read.levels,
      walls: read.walls,
      doors: read.doors,
      windows: read.windows,
      spaces: read.spaces,
      elements: read.elements,
      // Les « calques » d'un IFC, ce sont ses types d'objets : c'est l'information équivalente, et
      // elle garde son sens dans l'écran d'import comme dans le filtrage.
      layers: [...new Set([...read.walls.map((wall) => wall.layer), ...read.doors.map((door) => door.layer), ...read.windows.map((window) => window.layer)])]
        .map((name) => ({ name, visible: true })),
      metadata: {
        filename: input.filename,
        schema,
        ...(read.projectName ? { project: read.projectName } : {}),
        ...(read.siteName ? { site: read.siteName } : {}),
        ...(read.buildingName ? { building: read.buildingName } : {}),
        levels: read.levels.length, walls: read.walls.length, doors: read.doors.length,
        windows: read.windows.length, spaces: read.spaces.length, elements: read.elements.length,
      },
      warnings: [
        `Modèle BIM lu localement (${schema || "IFC"}) : ${read.levels.length} niveau(x), ${read.walls.length} mur(s), ${read.doors.length} porte(s), ${read.windows.length} fenêtre(s), ${read.spaces.length} espace(s) — le fichier n'a jamais quitté ce serveur.`,
        ...read.warnings,
      ],
    });
  },
};
