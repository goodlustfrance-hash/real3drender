// Source UNIQUE de vérité sur les formats d'entrée — consommée par la homepage (bandeau de
// formats) et par NewProjectForm (zone d'import), pour qu'un format ne puisse jamais être annoncé
// différemment à deux endroits.
//
// Ce module est PUR et importable depuis un composant client : il ne contient que des types, des
// libellés et la liste des formats image. La résolution des formats CAD, elle, interroge le
// système de fichiers (moteurs installés) — elle vit donc dans architecture-formats-server.ts, et
// son résultat est transmis en prop. Sans cette séparation, importer ce fichier dans un composant
// « use client » embarquerait node:child_process dans le bundle navigateur.
//
// Depuis le ticket « IMPORT CAD INDÉPENDANT », les formats CAD ne sont plus écrits en dur : leur
// statut est DEMANDÉ au registre d'adapters (cad-registry.ts) au moment de l'affichage. Un format
// n'est « disponible » que si un adapter réel peut le traiter maintenant, sur ce serveur ; sinon il
// est marqué « moteur requis » avec la marche à suivre — jamais « à l'étude », jamais un faux
// support.

export type FormatSupportStatus = "disponible" | "moteur-requis" | "prepare";
export interface FormatSupport { id: string; label: string; status: FormatSupportStatus; note: string; }

export const FORMAT_STATUS_LABELS: Record<FormatSupportStatus, string> = {
  disponible: "Disponible",
  "moteur-requis": "Nécessite l'activation du moteur",
  prepare: "Préparé, non activé",
};

/** Formats traités par le pipeline IMAGE/IA (plan-analysis-service.ts) : toujours disponibles, ils
 *  ne dépendent d'aucun moteur CAD. */
export const RASTER_FORMATS: FormatSupport[] = [
  { id: "pdf", label: "PDF", status: "disponible", note: "Première page rasterisée puis analysée par le même pipeline que PNG/JPG." },
  { id: "png", label: "PNG", status: "disponible", note: "Analysé directement." },
  { id: "jpg", label: "JPG / JPEG", status: "disponible", note: "Analysé directement." },
  { id: "webp", label: "WEBP", status: "disponible", note: "Analysé directement, comme PNG/JPG." },
  { id: "sketch", label: "Croquis / dessin scanné", status: "disponible", note: "Pris en charge via le pipeline PDF/PNG/JPG/WEBP existant, sans promesse de précision CAD — un croquis à main levée reste interprété comme une image, pas un plan vectoriel." },
  { id: "svg", label: "SVG", status: "disponible", note: "Géométrie vectorielle réelle (lignes, rectangles, polygones, tracés) convertie directement en murs — aucune analyse IA, aucune rastérisation." },
];

/** Extensions réellement acceptables par la zone d'import, pour l'attribut `accept` : un format
 *  dont le moteur n'est pas actif n'est pas proposé au choix — l'utilisateur ne doit pas pouvoir
 *  déposer un fichier que le serveur refusera. */
export function acceptAttributeFor(formats: FormatSupport[]): string {
  const base = [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".svg"];
  const extra = formats.filter((format) => format.status === "disponible").flatMap((format) => (format.id === "dxf" ? [".dxf"] : format.id === "dwg" ? [".dwg"] : format.id === "ifc" ? [".ifc"] : []));
  return [...base, ...extra].join(",");
}

/** Libellé COURT d'un format, pour la ligne « Formats acceptés » (ticket « FINITION PRODUIT ») —
 *  l'extension telle qu'un utilisateur la connaît, jamais la description technique. Les entrées qui
 *  ne sont pas une extension en sont absentes (« Croquis / dessin scanné » décrit un usage du
 *  pipeline image, pas un format à déposer). */
const SHORT_LABELS: Record<string, string> = { pdf: "PDF", png: "PNG", jpg: "JPG", webp: "WEBP", svg: "SVG", dxf: "DXF", dwg: "DWG", ifc: "IFC" };

/** Une seule ligne « PDF · PNG · JPG · WEBP · SVG · DXF · DWG · IFC », construite à partir des
 *  statuts RÉELS de ce serveur : un format dont le moteur n'est pas actif n'y figure pas (voir
 *  unavailableFormats pour ce qui est dit à son sujet). Remplace la colonne répétitive
 *  « PDF Disponible / PNG Disponible / … » : répéter « Disponible » huit fois n'apprend rien à un
 *  utilisateur, et donnait au passage l'impression que certains formats ne l'étaient pas. */
export function acceptedFormatsLabel(formats: FormatSupport[]): string {
  return formats
    .filter((format) => format.status === "disponible" && SHORT_LABELS[format.id])
    .map((format) => SHORT_LABELS[format.id])
    .join(" · ");
}

/** Les formats qui ne sont PAS disponibles sur ce serveur, avec la raison réelle — la seule
 *  information de statut qui reste utile à un utilisateur (le reste appartient au Super Admin). */
export function unavailableFormats(formats: FormatSupport[]): FormatSupport[] {
  return formats.filter((format) => format.status !== "disponible" && SHORT_LABELS[format.id]);
}
