// Lecture d'un fichier IFC-SPF (ISO 10303-21), la forme texte d'un fichier .ifc
// (ticket « IMPORT IFC BIM RÉEL UNIQUEMENT »).
//
// Pourquoi un lecteur écrit ici plutôt qu'un convertisseur externe : les moteurs IFC disponibles
// (IfcOpenShell/IfcConvert) produisent des MAILLAGES — un tas de triangles. Or l'IFC est justement
// le seul format de la liste qui porte une vraie sémantique de bâtiment : des murs, des portes
// rattachées à ces murs, des étages avec leur altitude, des pièces nommées avec leur surface. La
// convertir en triangles, ce serait détruire précisément ce qu'on est venu chercher, et livrer un
// visualiseur non éditable au lieu d'un projet modifiable.
//
// Ce module ne fait qu'UNE chose : transformer le texte en instances (#id = TYPE(attributs)). Il ne
// connaît aucun concept de bâtiment — c'est ifc-model.ts qui les lit. Il est PUR : aucune lecture
// disque, aucun réseau, aucune dépendance.

/** Une valeur d'attribut telle qu'écrite dans le fichier. `null` = `$` (non renseigné) — une
 *  absence, jamais un zéro : c'est ce qui permet de ne jamais inventer une donnée absente. */
export type IfcValue = number | string | IfcRef | IfcEnum | IfcValue[] | IfcTyped | null;
export interface IfcRef { ref: number }
export interface IfcEnum { enum: string }
/** Valeur typée : `IFCLENGTHMEASURE(2.5)`, `IFCLABEL('Béton')`… La valeur portée est ce qui compte. */
export interface IfcTyped { typed: string; value: IfcValue }

export interface IfcEntity { id: number; type: string; attrs: IfcValue[] }

export interface IfcModel {
  entities: Map<number, IfcEntity>;
  byType: Map<string, IfcEntity[]>;
  /** Schéma déclaré dans l'en-tête (« IFC2X3 », « IFC4 »…), tel quel. */
  schema: string;
}

export function isRef(value: IfcValue): value is IfcRef { return typeof value === "object" && value !== null && "ref" in value; }
export function isEnum(value: IfcValue): value is IfcEnum { return typeof value === "object" && value !== null && "enum" in value; }
export function isTyped(value: IfcValue): value is IfcTyped { return typeof value === "object" && value !== null && "typed" in value; }

/** Le nombre porté par une valeur, en dépliant les valeurs typées. `null` si ce n'en est pas une —
 *  jamais 0 par défaut. */
export function asNumber(value: IfcValue): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (isTyped(value)) return asNumber(value.value);
  return null;
}

export function asText(value: IfcValue): string | null {
  if (typeof value === "string") return value;
  if (isTyped(value)) return asText(value.value);
  if (isEnum(value)) return value.enum;
  return null;
}

export function asRefId(value: IfcValue): number | null { return isRef(value) ? value.ref : null; }
export function asList(value: IfcValue): IfcValue[] { return Array.isArray(value) ? value : []; }

/** Déséchappe une chaîne IFC : `''` pour une apostrophe, et les séquences `\X2\…\X0\` /`\S\` de
 *  l'encodage ISO 10303-21 pour les caractères non ASCII (accents des noms de pièces). */
export function decodeIfcString(raw: string): string {
  let text = raw.replace(/''/g, "'");
  text = text.replace(/\\X2\\([0-9A-Fa-f]+)\\X0\\/g, (_match, hex: string) =>
    (hex.match(/.{1,4}/g) ?? []).map((code) => String.fromCharCode(Number.parseInt(code, 16))).join(""));
  text = text.replace(/\\X\\([0-9A-Fa-f]{2})/g, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  text = text.replace(/\\S\\(.)/g, (_match, character: string) => String.fromCharCode(character.charCodeAt(0) + 128));
  return text;
}

/** Découpe une liste d'attributs au premier niveau : les virgules à l'intérieur d'une chaîne ou de
 *  parenthèses imbriquées n'y coupent pas. C'est tout le travail délicat du format. */
function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inString = false;
  let start = 0;
  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (inString) {
      // `''` est une apostrophe échappée, PAS la fin de la chaîne.
      if (character === "'") { if (body[index + 1] === "'") index += 1; else inString = false; }
      continue;
    }
    if (character === "'") { inString = true; continue; }
    if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    else if (character === "," && depth === 0) { parts.push(body.slice(start, index)); start = index + 1; }
  }
  parts.push(body.slice(start));
  return parts;
}

function parseValue(raw: string): IfcValue {
  const text = raw.trim();
  if (text === "" || text === "$") return null;
  if (text === "*") return null;
  if (text.startsWith("#")) {
    const id = Number.parseInt(text.slice(1), 10);
    return Number.isFinite(id) ? { ref: id } : null;
  }
  if (text.startsWith("'")) return decodeIfcString(text.slice(1, -1));
  if (text.startsWith(".") && text.endsWith(".")) return { enum: text.slice(1, -1) };
  if (text.startsWith("(")) return splitTopLevel(text.slice(1, -1)).map(parseValue).filter((value, index, all) => !(value === null && all.length === 1 && text === "()"));
  // Valeur typée : IFCLENGTHMEASURE(2.5), IFCBOOLEAN(.T.)…
  const typed = /^([A-Za-z0-9_]+)\s*\(([^]*)\)$/.exec(text);
  if (typed) return { typed: typed[1].toUpperCase(), value: parseValue(typed[2]) };
  const numeric = Number(text.replace(/([0-9])[Dd]([+-]?[0-9])/, "$1e$2"));
  return Number.isFinite(numeric) ? numeric : text;
}

/** Parse le fichier complet. Les instances mal formées sont IGNORÉES plutôt que de faire échouer
 *  tout l'import : un fichier BIM réel contient couramment des entités exotiques dont on n'a pas
 *  besoin. */
export function parseIfcStep(text: string): IfcModel {
  const entities = new Map<number, IfcEntity>();
  const byType = new Map<string, IfcEntity[]>();
  const schemaMatch = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(text.slice(0, 4000));

  // Découpage en instances : on avance caractère par caractère pour ignorer les `;` qui se trouvent
  // à l'intérieur d'une chaîne (les noms d'objets Revit en contiennent).
  let index = text.indexOf("DATA;");
  if (index < 0) index = 0;
  let inString = false;
  let start = index;
  const push = (statement: string): void => {
    const match = /^\s*#(\d+)\s*=\s*([A-Za-z0-9_]+)\s*\(([\s\S]*)\)\s*$/.exec(statement);
    if (!match) return;
    const id = Number.parseInt(match[1], 10);
    const type = match[2].toUpperCase();
    const entity: IfcEntity = { id, type, attrs: splitTopLevel(match[3]).map(parseValue) };
    entities.set(id, entity);
    const bucket = byType.get(type);
    if (bucket) bucket.push(entity); else byType.set(type, [entity]);
  };
  for (let cursor = index; cursor < text.length; cursor += 1) {
    const character = text[cursor];
    if (inString) {
      if (character === "'") { if (text[cursor + 1] === "'") cursor += 1; else inString = false; }
      continue;
    }
    if (character === "'") { inString = true; continue; }
    if (character === ";") { push(text.slice(start, cursor)); start = cursor + 1; }
  }
  return { entities, byType, schema: schemaMatch ? schemaMatch[1].toUpperCase() : "" };
}

/** Toutes les instances d'un type, y compris ses variantes déjà nommées par l'appelant. */
export function entitiesOfTypes(model: IfcModel, types: string[]): IfcEntity[] {
  return types.flatMap((type) => model.byType.get(type) ?? []);
}

export function entityAt(model: IfcModel, value: IfcValue): IfcEntity | null {
  const id = asRefId(value);
  return id === null ? null : model.entities.get(id) ?? null;
}
