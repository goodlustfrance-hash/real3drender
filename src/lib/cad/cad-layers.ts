// Rôle des CALQUES d'un fichier CAD (ticket « DWG PROFESSIONNEL : DÉTECTION DES VUES / CALQUES »).
//
// Le problème réel : dans un plan d'architecte, la plupart des traits ne sont PAS des murs. Il y a
// les cotations, les hachures de remplissage, les axes de trame, le mobilier, les textes. Tout
// promouvoir en mur produit exactement ce que le ticket interdit — un bâtiment fait de flèches de
// cote et de canapés.
//
// Ce module est PUR et ne décide rien tout seul : il DIT ce qu'un nom de calque désigne, d'après
// les conventions réellement observées (AIA/ISO : A-WALL, A-DOOR, A-GLAZ, A-ANNO-DIMS… ; et les
// nommages d'agence dans les langues où les plans sont dessinés : français, anglais, espagnol,
// portugais, italien, allemand, néerlandais). Un calque qu'il ne reconnaît pas reste "other" —
// jamais rangé au hasard dans « mur ».
import type { CanonicalCADDocument } from "./canonical-cad.ts";

export type CADLayerRole =
  | "wall"       // murs, cloisons
  | "low_wall"   // murets, garde-corps, acrotères, parapets : des murs bas
  | "opening"    // portes, fenêtres, baies
  | "structure"  // poteaux, dalles, escaliers, balcons — de la géométrie de bâtiment
  | "elevation"  // traits de façade ou de coupe : un autre dessin, jamais un mur en plan
  | "annotation" // cotes, textes, repères, cartouche, niveaux, projections
  | "hatch"      // hachures, remplissages, calepinages
  | "furniture"  // mobilier, sanitaires, équipements, installations, végétation, véhicules
  | "axis"       // axes, trames, points de construction
  | "other";     // non reconnu : ni exclu, ni promu

interface LayerRule { pattern: RegExp; role: CADLayerRole }

// L'ordre compte : les règles d'EXCLUSION passent avant les règles de bâtiment, parce qu'un calque
// « A-WALL-PATT » (hachure de mur) ou « MUR-COTES » contient bien le mot « mur » sans être un mur.
const RULES: LayerRule[] = [
  { pattern: /patt|hatch|hachur|remplissage|\bfill\b|solid[\s_-]*fill|achur|sombra|shad(e|ow)|\bpiso\b|pavimento|solado|carrelage|calepin|revestimiento/i, role: "hatch" },
  { pattern: /anno|\bdim|cotation|\bcotes?\b|\bcotas?\b|\btext[eo]?s?\b|\btxt\b|\btexo\b|label|legend|l[ée]gende|leyenda|simbolog|titre|title|cartouche|cajet[ií]n|r[oó]tulo|solapa|\bmarco\b|border|frame|leader|rep[eè]re|nota|note|niveles|\bnpt\b|ejesnom|proyecci|projection|plaf[oó]n|faux[\s_-]*plafond|ceiling|lotifica|parcel|cadastr/i, role: "annotation" },
  { pattern: /fa[cç]ade|fachada|alzado|elevation|ansicht|gevel|prospetto|\bcoupe\b|\bcorte\b|secci[oó]n|schnitt|doorsnede/i, role: "elevation" },
  { pattern: /\baxe?s?\b|\baxis\b|\bejes?\b|\beixos?\b|\bassi\b|achsen?|center[\s_-]*line|centre[\s_-]*ligne|\bgrid\b|trame|defpoints|\bpoints?[\s_-]*de[\s_-]*construction\b|origin/i, role: "axis" },
  { pattern: /furn|mobilier|meuble|mueble|mobiliario|m[oó]veis|mobili\b|m[oö]bel|meubilair|\bequip|sanitari|fitting|appliance|\bplant(?!a)|v[ée]g[ée]ta|landscape|paysage|jard[ií]n|[aá]rbol|arbre|\bWC\b|kitchen[\s_-]*equip|inst[\s._-]|instala|install|hidr[aá]ul|el[eé]ctric|plomer|\bgas\b|simb|symbol|\bautos?\b|coches?|voiture|veh[ií]cul|parking/i, role: "furniture" },
  { pattern: /door|porte|puerta|\bportas?\b|t[uü]r(en)?\b|\bdeur|window|fen[eê]tre|ventana|janela|finestr|fenster|\braam|\bglaz\b|\bbaie\b|menuiserie|carpinter|cancel|ouvertur|opening|abertura|vano/i, role: "opening" },
  { pattern: /muro[\s_-]*bajo|muret|garde[\s_-]*corps|acrot[eè]re|parapet|pretil|antepecho|barandal|baranda|railing|brüstung|borstwering/i, role: "low_wall" },
  // Calques STANDARD d'ArchiCAD, tels qu'ils sortent d'un export DWG : les murs porteurs vivent sur
  // « Structural - Bearing », les cloisons sur « Interior - Partition ». Aucun ne contient le mot
  // « wall » (mesuré : un restaurant exporté d'ArchiCAD dont seuls les calques de portes étaient
  // reconnus — ses murs étaient écartés et ses portes extrudées à leur place).
  { pattern: /structural[\s_-]+(bearing|combined)|interior[\s_-]+partition|exterior[\s_-]+(wall|shell)|\bshell\b/i, role: "wall" },
  { pattern: /wall|\bmur|muro|pared|tabique|parede|parete|mauer|\bwand|\bmuur|alvenar|mamposter/i, role: "wall" },
  { pattern: /column|poteau|colonne|columna|castillo|pilar|pilier|st[uü]tze|\bslab\b|dalle|losa|laje|beam|poutre|viga|stair|escalier|escalera|escada|treppe|porch|balcon|balcony|terrass|\bstru(ct)?\b|\bflor\b|\bfloor\b/i, role: "structure" },
];

/** Rôle d'un calque d'après son nom. Les préfixes numériques d'agence (« 1.WALL », « 03-MURS »)
 *  sont ignorés : ils numérotent l'ordre d'affichage, pas le contenu. */
export function classifyLayerName(name: string): CADLayerRole {
  const cleaned = name.replace(/^[\s_.\-0-9]+/, "").trim();
  const haystack = cleaned || name;
  for (const rule of RULES) if (rule.pattern.test(haystack)) return rule.role;
  return "other";
}

/** Ce qui peut légitimement devenir de la GÉOMÉTRIE de bâtiment. Cotations, hachures, textes, axes,
 *  mobilier et traits de façade ne sont jamais des murs en plan. */
const BUILDING_ROLES: CADLayerRole[] = ["wall", "low_wall", "opening", "structure", "other"];

export interface LayerFilter {
  /** Le calque porte-t-il de la géométrie de bâtiment exploitable ? */
  keeps(layer: string): boolean;
  role(layer: string): CADLayerRole;
  /** `true` si le fichier nomme explicitement ses calques de murs/ouvertures : dans ce cas ils sont
   *  PRIVILÉGIÉS et les calques non reconnus sont écartés — c'est le fichier lui-même qui dit où
   *  sont les murs, il n'y a aucune raison de deviner en plus. */
  readonly prefersNamedLayers: boolean;
  /** Calques écartés, par rôle : sert à l'expliquer à l'utilisateur, jamais à masquer la décision. */
  readonly excluded: Array<{ layer: string; role: CADLayerRole }>;
  readonly kept: Array<{ layer: string; role: CADLayerRole }>;
}

/** Construit le filtre de calques d'un document RÉEL — il ne connaît que les calques présents. */
export function layerFilterFor(layers: string[]): LayerFilter {
  const roles = new Map(layers.map((layer) => [layer, classifyLayerName(layer)] as const));
  // LE FICHIER DIT OÙ SONT SES MURS seulement s'il nomme un calque de MURS. Des calques de portes
  // et de fenêtres seuls ne le disent pas : les murs sont alors sur un calque au nom non reconnu,
  // et l'écarter revenait à ne garder que les menuiseries — puis à les extruder comme des murs.
  const named = [...roles.values()].filter((role) => role === "wall" || role === "low_wall");
  const prefersNamedLayers = named.length > 0;
  const allowed = prefersNamedLayers ? BUILDING_ROLES.filter((role) => role !== "other") : BUILDING_ROLES;
  const role = (layer: string): CADLayerRole => roles.get(layer) ?? classifyLayerName(layer);
  const keeps = (layer: string): boolean => allowed.includes(role(layer));
  return {
    keeps, role, prefersNamedLayers,
    excluded: layers.filter((layer) => !keeps(layer)).map((layer) => ({ layer, role: role(layer) })),
    kept: layers.filter(keeps).map((layer) => ({ layer, role: role(layer) })),
  };
}

export function layerFilterOf(document: CanonicalCADDocument): LayerFilter {
  // Les calques RÉELLEMENT portés par de la géométrie, pas seulement ceux déclarés dans la table :
  // un fichier déclare couramment des dizaines de calques vides.
  const used = new Set<string>();
  for (const line of document.lines) used.add(line.layer);
  for (const polyline of document.polylines) used.add(polyline.layer);
  for (const arc of document.arcs) used.add(arc.layer);
  return layerFilterFor([...used]);
}

/** Retire du document tout ce qui n'est pas de la géométrie de bâtiment. Les textes, les cotes et
 *  les blocs sont CONSERVÉS dans le document (ils servent aux titres de vues et à la provenance) —
 *  ce sont les LIGNES, POLYLIGNES et ARCS des calques d'annotation, de hachure, d'axe, de façade et
 *  de mobilier qui disparaissent, parce que ce sont eux, et eux seuls, qui deviendraient des murs. */
export function keepBuildingGeometry(document: CanonicalCADDocument): { document: CanonicalCADDocument; filter: LayerFilter; removed: number } {
  const filter = layerFilterOf(document);
  const lines = document.lines.filter((line) => filter.keeps(line.layer));
  const polylines = document.polylines.filter((polyline) => filter.keeps(polyline.layer));
  const arcs = document.arcs.filter((arc) => filter.keeps(arc.layer));
  const removed = document.lines.length - lines.length + (document.polylines.length - polylines.length) + (document.arcs.length - arcs.length);
  if (removed === 0) return { document, filter, removed: 0 };
  return { document: { ...document, lines, polylines, arcs }, filter, removed };
}
