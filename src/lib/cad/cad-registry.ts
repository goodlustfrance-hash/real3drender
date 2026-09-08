// Registre des adapters CAD (ticket « IMPORT CAD INDÉPENDANT / DWG PROFESSIONNEL »).
//
// C'est le SEUL point par lequel l'application accède à un import CAD. Conséquences voulues :
//   - aucun module métier n'importe jamais un adapter, ni ne connaît le nom d'un fournisseur ;
//   - changer de moteur DWG ne touche aucune ligne de code métier ;
//   - un format n'est annoncé « disponible » que si un adapter RÉEL peut le traiter maintenant.
//
// Ordre de résolution : les moteurs LOCAUX d'abord, le cloud ensuite. Le fichier d'un client ne
// part chez un tiers que s'il n'existe aucune autre façon de le lire — et seulement si cet adapter
// externe a été explicitement configuré.
import { CADImportError, extensionOf, type CADAdapterAvailability, type CADAdapterId, type CADImportAdapter, type CADImportInput } from "./cad-adapter.ts";
import type { CanonicalCADDocument } from "./canonical-cad.ts";
import { dxfNativeAdapter } from "./adapters/dxf-native.ts";
import { dwgLocalAdapter } from "./adapters/dwg-local.ts";
import { odaDwgAdapter } from "./adapters/oda-dwg.ts";
import { autodeskApsAdapter } from "./adapters/autodesk-aps.ts";
import { ifcAdapter } from "./adapters/ifc.ts";

/** Les adapters, dans l'ordre de PRÉFÉRENCE : natif, puis moteurs DWG locaux, puis le cloud, puis
 *  l'IFC. Cet ordre est la politique de confidentialité du produit, écrite une seule fois. */
export const CAD_ADAPTERS: CADImportAdapter[] = [dxfNativeAdapter, dwgLocalAdapter, odaDwgAdapter, autodeskApsAdapter, ifcAdapter];

/** Moteur DWG préféré, quand plusieurs sont réellement disponibles. `CAD_DWG_ENGINE` accepte
 *  "local", "oda" ou "autodesk" ; toute autre valeur est ignorée (l'ordre par défaut s'applique).
 *  Un moteur choisi mais non configuré ne prend jamais la main : la préférence ne peut pas rendre
 *  un import impossible. */
export function preferredDwgEngine(env: NodeJS.ProcessEnv = process.env): CADAdapterId | null {
  const raw = (env.CAD_DWG_ENGINE ?? "").trim().toLowerCase();
  if (raw === "local") return "dwg-local";
  if (raw === "oda") return "oda-dwg";
  if (raw === "autodesk") return "autodesk-aps";
  return null;
}

export function adaptersFor(input: { filename: string; mimeType?: string }): CADImportAdapter[] {
  return CAD_ADAPTERS.filter((adapter) => adapter.supports(input));
}

export function isCADFile(input: { filename: string; mimeType?: string }): boolean {
  return adaptersFor(input).length > 0;
}

export interface CADResolution {
  adapter: CADImportAdapter | null;
  /** Les candidats qui savent lire ce format, avec leur disponibilité réelle — c'est ce qui permet
   *  d'expliquer précisément pourquoi un DWG n'est pas importable ici et maintenant. */
  candidates: CADAdapterAvailability[];
}

/** Choisit l'adapter à utiliser pour CE fichier. Renvoie `adapter: null` quand le format est
 *  reconnu mais qu'aucun moteur n'est actif : l'appelant affiche alors la raison, jamais un échec
 *  générique et jamais un plan fabriqué. */
export async function resolveCADAdapter(input: { filename: string; mimeType?: string }, env: NodeJS.ProcessEnv = process.env): Promise<CADResolution> {
  const candidates = adaptersFor(input);
  if (candidates.length === 0) return { adapter: null, candidates: [] };
  const availabilities = await Promise.all(candidates.map((adapter) => adapter.availability()));
  const usable = candidates.filter((_, index) => availabilities[index].available);

  const preferred = preferredDwgEngine(env);
  const chosen = (preferred ? usable.find((adapter) => adapter.id === preferred) : undefined)
    // À défaut de préférence explicite : le premier moteur LOCAL disponible, puis seulement le
    // premier moteur externe. Le local prime toujours, quel que soit l'ordre du tableau.
    ?? usable.find((adapter) => adapter.processing === "local")
    ?? usable[0]
    ?? null;
  return { adapter: chosen ?? null, candidates: availabilities };
}

/** Lit un fichier CAD et renvoie le document CANONIQUE. Aucune autre fonction du produit n'a le
 *  droit d'appeler un adapter directement. */
export async function readCADDocument(input: CADImportInput, env: NodeJS.ProcessEnv = process.env): Promise<CanonicalCADDocument> {
  const { adapter, candidates } = await resolveCADAdapter({ filename: input.filename, mimeType: input.mimeType }, env);
  if (candidates.length === 0) {
    throw new CADImportError("UNSUPPORTED_FORMAT", `Format non pris en charge par l'import CAD (.${extensionOf(input.filename) || "?"}).`);
  }
  // La validation de format passe AVANT la disponibilité du moteur : elle ne dépend que du
  // fichier. Tous les adapters d'un même format partagent la même signature, le premier suffit.
  adaptersFor({ filename: input.filename, mimeType: input.mimeType })[0]?.validate?.(input);
  if (!adapter) {
    const reasons = candidates.map((candidate) => `${candidate.label} : ${candidate.reason ?? "non disponible"}`).join(" — ");
    throw new CADImportError("ENGINE_NOT_AVAILABLE", `Aucun moteur activé sur ce serveur ne peut lire ce fichier. ${reasons}`);
  }
  return adapter.read(input);
}

export interface CADEngineStatus {
  adapters: CADAdapterAvailability[];
  /** Moteur DWG réellement utilisé aujourd'hui pour un .dwg, ou `null` si aucun n'est actif. */
  activeDwgEngine: CADAdapterId | null;
  /** Moteur DWG demandé par la configuration, même s'il n'est pas disponible — l'administrateur
   *  doit voir l'écart entre ce qui est demandé et ce qui s'applique. */
  preferredDwgEngine: CADAdapterId | null;
  /** Extensions réellement importables maintenant. */
  availableFormats: string[];
  /** `true` si le moteur DWG actif envoie les fichiers à un service externe. */
  externalProcessing: boolean;
}

/** État complet pour l'écran d'administration (« Import CAD »). Résolu à chaque appel : installer
 *  un moteur doit se voir sans redémarrage. */
export async function cadEngineStatus(env: NodeJS.ProcessEnv = process.env): Promise<CADEngineStatus> {
  const adapters = await Promise.all(CAD_ADAPTERS.map((adapter) => adapter.availability()));
  const dwg = await resolveCADAdapter({ filename: "plan.dwg", mimeType: "application/acad" }, env);
  const availableFormats = [...new Set(CAD_ADAPTERS.flatMap((adapter, index) => (adapters[index].available ? adapter.formats : [])))].sort();
  return {
    adapters,
    activeDwgEngine: dwg.adapter?.id ?? null,
    preferredDwgEngine: preferredDwgEngine(env),
    availableFormats,
    externalProcessing: dwg.adapter?.processing === "external",
  };
}
