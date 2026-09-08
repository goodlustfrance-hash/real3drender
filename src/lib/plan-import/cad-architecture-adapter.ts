// Pont entre le registre CAD et le contrat d'import déjà utilisé par la route
// /api/plans/import-geometry (ArchitectureImportAdapter).
//
// Il ne contient AUCUNE logique de lecture : il demande le document canonique au registre
// (cad-registry.ts, seul point d'entrée), le convertit en ProjectPlan (canonical-to-plan.ts), et
// traduit les erreurs. C'est ce qui permet au reste de l'application — route, handler, interface —
// de continuer à ne connaître qu'un seul contrat, quel que soit le moteur qui a lu le fichier.
import type { ArchitectureImportAdapter, ArchitectureImportInput, ArchitectureImportResult } from "./architecture-import-adapter.ts";
import { ArchitectureImportError } from "./architecture-import-adapter.ts";
import { CADImportError, type CADImportErrorCode } from "../cad/cad-adapter.ts";
import { adaptersFor, readCADDocument } from "../cad/cad-registry.ts";
import { canonicalToProjectPlan } from "../cad/canonical-to-plan.ts";
import { hasUsableContent } from "../cad/canonical-cad.ts";

// Un moteur absent n'est pas une erreur de fichier : c'est un format que CE serveur ne sait pas
// lire aujourd'hui — donc 415, avec la marche à suivre dans le message (voir CADImportError).
const CODES: Record<CADImportErrorCode, ArchitectureImportError["code"]> = {
  UNSUPPORTED_FORMAT: "UNSUPPORTED_FORMAT",
  ENGINE_NOT_AVAILABLE: "UNSUPPORTED_FORMAT",
  PARSE_FAILED: "PARSE_FAILED",
  EMPTY_GEOMETRY: "EMPTY_GEOMETRY",
};

const MIME_BY_FORMAT: Record<string, string> = { dxf: "application/dxf", dwg: "application/acad", ifc: "model/ifc", ifczip: "model/ifc" };

/** Fabrique un adapter d'import pour un format CAD précis (ou pour TOUS quand `formats` est
 *  omis). `formatId` ne sert qu'à l'identification côté handler — il ne décide d'aucun moteur. */
export function createCadArchitectureAdapter(formatId: string, formats?: string[]): ArchitectureImportAdapter {
  return {
    formatId,
    supports(input) {
      const candidates = adaptersFor(input);
      if (candidates.length === 0) return false;
      return formats === undefined || candidates.some((adapter) => adapter.formats.some((format) => formats.includes(format)));
    },
    async convert(input: ArchitectureImportInput): Promise<ArchitectureImportResult> {
      let document;
      try {
        document = await readCADDocument({ bytes: input.bytes, filename: input.filename });
      } catch (error) {
        if (error instanceof CADImportError) throw new ArchitectureImportError(CODES[error.code], error.message);
        throw new ArchitectureImportError("PARSE_FAILED", "La lecture du fichier CAD a échoué.");
      }
      if (!hasUsableContent(document)) {
        throw new ArchitectureImportError("EMPTY_GEOMETRY", "Aucune entité exploitable (ligne, polyligne, arc ou élément de bâtiment) trouvée dans ce fichier.");
      }
      const mimeType = MIME_BY_FORMAT[document.sourceFormat] ?? "application/octet-stream";
      const { plan, warnings } = canonicalToProjectPlan(document, { filename: input.filename, mimeType });
      if (plan.walls.length === 0) {
        throw new ArchitectureImportError("EMPTY_GEOMETRY", "Toutes les géométries trouvées étaient trop petites pour former un mur exploitable.");
      }
      return { plan, warnings };
    },
  };
}

/** L'adapter générique utilisé par la route : il accepte tout format que le registre sait traiter,
 *  aujourd'hui comme demain, sans qu'aucune liste ne soit à tenir à jour ailleurs. */
export const cadImportAdapter = createCadArchitectureAdapter("cad");
