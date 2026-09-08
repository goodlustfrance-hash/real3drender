// Contrat d'un adapter d'import CAD (ticket « IMPORT CAD INDÉPENDANT / DWG PROFESSIONNEL »).
//
// Un adapter transforme UN fichier en CanonicalCADDocument. Il ne connaît pas ProjectPlan, ne
// touche jamais au store, et n'est jamais appelé directement par le reste de l'application : le
// registre (cad-registry.ts) est le seul point d'entrée. Ajouter, retirer ou remplacer un adapter
// ne change donc rien au produit.
//
// `availability()` est la pièce qui rend le ticket honnête : un adapter dont le moteur n'est pas
// réellement installé le DIT, avec la raison, et l'interface affiche « Nécessite l'activation du
// moteur DWG » plutôt qu'un format faussement disponible.
import type { CanonicalCADDocument } from "./canonical-cad.ts";

/** Les cinq adapters PRÉVUS par le ticket. Cette union est fermée : un nouvel adapter s'ajoute
 *  ici, il ne se glisse pas dans le produit par une chaîne libre. */
export type CADAdapterId = "dxf-native" | "dwg-local" | "oda-dwg" | "autodesk-aps" | "ifc";

/** Où le fichier du client est réellement traité. C'est une information de CONFIDENTIALITÉ : elle
 *  est affichée dans l'administration, et le mode local est toujours privilégié à la résolution. */
export type CADProcessing = "local" | "external";

export interface CADAdapterAvailability {
  id: CADAdapterId;
  label: string;
  available: boolean;
  processing: CADProcessing;
  /** Pourquoi l'adapter n'est pas disponible, et ce qu'il faudrait pour l'activer. Jamais un
   *  « bientôt » : une phrase actionnable. */
  reason?: string;
  /** Ce que l'adapter sait réellement extraire quand il est actif — affiché à l'administrateur. */
  capabilities: string[];
}

export interface CADImportInput { bytes: ArrayBuffer; filename: string; mimeType?: string }

export interface CADImportAdapter {
  readonly id: CADAdapterId;
  readonly label: string;
  /** Extensions de fichier prises en charge, en minuscules, sans point. */
  readonly formats: string[];
  readonly processing: CADProcessing;
  supports(input: { mimeType?: string; filename: string }): boolean;
  /** Résolue à CHAQUE appel, jamais mise en cache au chargement du module : installer un moteur ou
   *  renseigner une variable d'environnement doit prendre effet sans redéployer. */
  availability(): Promise<CADAdapterAvailability>;
  /** Vérification de format INDÉPENDANTE du moteur (signature du fichier), exécutée par le registre
   *  AVANT de chercher un moteur disponible. Un fichier qui n'est pas du DWG doit être refusé comme
   *  tel — « ce n'est pas un DWG » est une information utile, « aucun moteur DWG » ne l'est pas
   *  quand le fichier n'en est pas un. Lève CADImportError("PARSE_FAILED"). */
  validate?(input: CADImportInput): void;
  read(input: CADImportInput): Promise<CanonicalCADDocument>;
}

export type CADImportErrorCode =
  | "UNSUPPORTED_FORMAT"
  /** Le format est reconnu, mais aucun moteur capable de le lire n'est activé sur ce serveur. */
  | "ENGINE_NOT_AVAILABLE"
  | "PARSE_FAILED"
  | "EMPTY_GEOMETRY";

export class CADImportError extends Error {
  readonly code: CADImportErrorCode;
  readonly adapterId?: CADAdapterId;
  constructor(code: CADImportErrorCode, message: string, adapterId?: CADAdapterId) {
    super(message);
    this.name = "CADImportError";
    this.code = code;
    this.adapterId = adapterId;
  }
}

export function extensionOf(filename: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(filename.trim());
  return match ? match[1].toLowerCase() : "";
}
