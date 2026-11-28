// « JE VEUX POUVOIR ENVOYER MES FICHIERS ARCHICAD, REVIT, BLENDER… »
//
// Les fichiers NATIFS de ces logiciels (.pln, .rvt, .skp, .blend…) sont des formats fermés ou
// internes : seul le logiciel qui les a écrits sait les relire, et aucun service ne les ouvre
// fidèlement sans lui. Les accepter pour répondre « format non pris en charge » — ou pire, faire
// semblant — ne sert personne. Chacun de ces logiciels exporte en revanche vers un format ouvert
// que Real3D lit réellement : IFC (la maquette entière, murs, dalles, niveaux, ouvertures), DWG/DXF
// (les planches), PDF (les plans). Ce module dit, pour le fichier déposé, QUEL export faire et OÙ
// il se trouve dans le logiciel — au lieu d'un refus muet.
export interface NativeFormatGuidance { software: string; message: string }

const GUIDES: Array<{ extensions: string[]; software: string; message: string }> = [
  { extensions: ["pln", "pla", "tpl", "mod", "bpn"], software: "ArchiCAD",
    message: "exportez la maquette en IFC (Fichier → Enregistrer sous → Fichier IFC) pour obtenir le bâtiment complet avec ses niveaux, ou publiez vos plans en DWG ou en PDF." },
  { extensions: ["rvt", "rfa", "rte"], software: "Revit",
    message: "exportez la maquette en IFC (Fichier → Exporter → IFC) pour obtenir le bâtiment complet avec ses niveaux, ou exportez vos vues en DWG ou en PDF." },
  { extensions: ["skp"], software: "SketchUp",
    message: "exportez en IFC (Fichier → Exporter → Modèle 3D → IFC) ou en DWG/DXF (Exporter → Graphique 2D ou Modèle 3D)." },
  { extensions: ["blend", "blend1"], software: "Blender",
    message: "pour un bâtiment, exportez en IFC avec l'extension Bonsai (BlenderBIM) ; pour un meuble ou un objet, exportez en glTF/GLB et déposez-le dans l'Atelier d'objets 3D." },
  { extensions: ["vwx"], software: "Vectorworks", message: "exportez en IFC (Fichier → Exporter → Exporter projet IFC) ou en DWG/DXF." },
  { extensions: ["3dm"], software: "Rhino", message: "exportez en DWG/DXF (Fichier → Exporter la sélection), ou en IFC avec un module BIM." },
  { extensions: ["dgn"], software: "MicroStation", message: "exportez en DWG (Fichier → Enregistrer sous → DWG)." },
  { extensions: ["max", "c4d", "ma", "mb"], software: "un logiciel d'images de synthèse", message: "ces scènes ne décrivent pas un bâtiment mesurable : exportez un objet en glTF/GLB pour l'Atelier d'objets 3D, ou déposez les plans du projet (PDF, DWG, IFC)." },
  { extensions: ["glb", "gltf", "fbx", "obj", "stl", "dae", "usdz"], software: "un modèle 3D",
    message: "un modèle maillé ne porte ni murs ni niveaux mesurables : déposez-le comme objet dans l'Atelier d'objets 3D, ou déposez les plans du bâtiment (IFC, DWG, PDF)." },
];

/** Ce qu'il faut exporter pour ce fichier, ou `null` si ce n'est pas un format natif connu. */
export function nativeFormatGuidance(filename: string): NativeFormatGuidance | null {
  const extension = /\.([a-z0-9]+)$/i.exec(filename.trim())?.[1]?.toLowerCase();
  const guide = extension ? GUIDES.find((entry) => entry.extensions.includes(extension)) : undefined;
  if (!guide) return null;
  return { software: guide.software, message: `« ${filename} » est un fichier ${/^un /.test(guide.software) ? `de ${guide.software.slice(3)}` : guide.software} : ${guide.message}` };
}
