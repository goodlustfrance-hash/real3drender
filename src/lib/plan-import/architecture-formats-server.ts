// Résolution SERVEUR des formats d'import (ticket « IMPORT CAD INDÉPENDANT »).
//
// Séparé de architecture-formats.ts parce qu'il interroge le registre d'adapters CAD, donc le
// système de fichiers et l'environnement : ce module ne doit jamais partir dans un bundle client.
import { cadEngineStatus } from "../cad/cad-registry.ts";
import { RASTER_FORMATS, type FormatSupport } from "./architecture-formats.ts";

/** Statuts RÉELS, résolus côté serveur. À n'appeler que depuis un Server Component ou un handler :
 *  la résolution interroge le système de fichiers (moteurs installés) et l'environnement. */
export async function resolveArchitectureFormats(): Promise<FormatSupport[]> {
  const status = await cadEngineStatus();
  const byId = new Map(status.adapters.map((adapter) => [adapter.id, adapter] as const));
  const dwgEngines = ["dwg-local", "oda-dwg", "autodesk-aps"] as const;
  const activeDwg = dwgEngines.map((id) => byId.get(id)).find((adapter) => adapter?.available);
  const ifc = byId.get("ifc");

  return [
    ...RASTER_FORMATS,
    { id: "dxf", label: "DXF", status: "disponible", note: "Lu nativement sur ce serveur (lignes, polylignes, arcs, calques, blocs, textes, cotes, unités) — aucun service externe." },
    {
      id: "dwg",
      label: "DWG",
      status: activeDwg ? "disponible" : "moteur-requis",
      note: activeDwg
        ? `Moteur actif : ${activeDwg.label}${activeDwg.processing === "external" ? " — attention, ce moteur transmet le fichier à un service externe." : " — traitement entièrement local."}`
        : `Nécessite l'activation du moteur DWG. ${byId.get("dwg-local")?.reason ?? ""}`.trim(),
    },
    {
      id: "ifc",
      label: "IFC",
      status: ifc?.available ? "disponible" : "prepare",
      // Depuis le ticket « IMPORT IFC BIM RÉEL », le lecteur sémantique est embarqué dans
      // l'application : la note doit dire ce qui est RÉELLEMENT lu, pas ce qui était attendu.
      note: ifc?.available
        ? "Maquette BIM lue localement : étages et leurs altitudes, murs paramétriques, portes et fenêtres rattachées à leur mur, pièces nommées avec leur surface, matériaux et propriétés — sans passer par un maillage, sans service externe."
        : ifc?.reason ?? "Format BIM : le modèle canonique attend déjà sa sémantique (murs, ouvertures, niveaux).",
    },
  ];
}
