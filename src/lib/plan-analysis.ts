import type { Coordinate, Dimensions, ImageToPlanTransform, Point, ProjectPlan } from "../types";

const units = ["m", "cm", "mm"];
// Hauteur de prévisualisation existante, utilisée depuis toujours par normalizeProjectPlan quand
// aucun niveau n'est fourni. Valeur inchangée par ce correctif : on ne fait que la rendre
// traçable (Level.heightStatus/"preview-default") au lieu de la laisser indiscernable d'une
// hauteur réellement observée — jamais présentée comme "known".
const DEFAULT_LEVEL_HEIGHT = 2.5;
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isPoint = (value: unknown): value is Coordinate => typeof value === "object" && value !== null && isNumber((value as Point).x) && isNumber((value as Point).y);
const isConfidence = (value: unknown) => isNumber(value) && value >= 0 && value <= 1;
const isId = (value: unknown) => typeof value === "string" && value.trim().length > 0;
// Garde d'entrée de tableau (rooms/walls/openings/levels) : la sortie IA n'est jamais garantie
// conforme au schéma structuré malgré la promesse "strict" du provider (voir les commentaires de
// plan-analysis-provider.ts) — un élément null, une chaîne ou un nombre à la place d'un objet doit
// être rejeté proprement par getProjectPlanValidationErrors, jamais provoquer un TypeError natif en
// accédant à une propriété d'une valeur non-objet.
const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isPositive = (value: unknown) => isNumber(value) && value > 0;
const isCoordinate = (value: unknown): value is Coordinate => isPoint(value) && value.x >= 0 && value.y >= 0;
const isFiniteCoordinate = (value: unknown): value is Coordinate => isPoint(value);
const dimensionsAreValid = (value: unknown) => typeof value === "object" && value !== null && isPositive((value as { width?: unknown }).width) && isPositive((value as { height?: unknown }).height);
const within = (point: Coordinate, dimensions: Dimensions) => point.x <= dimensions.width && point.y <= dimensions.height;
const distance = (a: Coordinate, b: Coordinate) => Math.hypot(a.x - b.x, a.y - b.y);
const orientation = (a: Coordinate, b: Coordinate, c: Coordinate) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const onSegment = (a: Coordinate, b: Coordinate, point: Coordinate) => Math.abs(orientation(a, b, point)) < 1e-6 && point.x >= Math.min(a.x, b.x) - 1e-6 && point.x <= Math.max(a.x, b.x) + 1e-6 && point.y >= Math.min(a.y, b.y) - 1e-6 && point.y <= Math.max(a.y, b.y) + 1e-6;
const segmentsIntersect = (a: Coordinate, b: Coordinate, c: Coordinate, d: Coordinate) => { const first = orientation(a, b, c); const second = orientation(a, b, d); const third = orientation(c, d, a); const fourth = orientation(c, d, b); return (first * second < 0 && third * fourth < 0) || (first === 0 && onSegment(a, b, c)) || (second === 0 && onSegment(a, b, d)) || (third === 0 && onSegment(c, d, a)) || (fourth === 0 && onSegment(c, d, b)); };

export function polygonArea(points: Point[]): number { if (points.length < 3) return 0; return Math.abs(points.reduce((area, point, index) => { const next = points[(index + 1) % points.length]; return area + point.x * next.y - next.x * point.y; }, 0) / 2); }
export function hasSelfIntersection(points: Point[]): boolean { if (points.length < 4) return false; return points.some((start, index) => { const end = points[(index + 1) % points.length]; return points.some((otherStart, otherIndex) => { const otherEnd = points[(otherIndex + 1) % points.length]; if (index === otherIndex || (index + 1) % points.length === otherIndex || (otherIndex + 1) % points.length === index) return false; return segmentsIntersect(start, end, otherStart, otherEnd); }); }); }
export function documentOrientation(dimensions: Dimensions): "portrait" | "landscape" | "square" { return dimensions.width === dimensions.height ? "square" : dimensions.width > dimensions.height ? "landscape" : "portrait"; }

export function getProjectPlanValidationErrors(input: unknown): string[] {
  if (!input || typeof input !== "object") return ["plan: objet attendu"];
  const value = input as Record<string, unknown>; const errors: string[] = [];
  if (value.schemaVersion !== undefined && value.schemaVersion !== "1.0") errors.push("schemaVersion: valeur non supportée");
  if (!units.includes(String(value.unit))) errors.push("unit: unité m, cm ou mm attendue");
  for (const field of ["rooms", "walls", "doors", "windows", "openings", "stairs", "detectedElements"]) if (!Array.isArray(value[field])) errors.push(`${field}: tableau attendu`);
  if (!isConfidence(value.confidence)) errors.push("confidence: nombre entre 0 et 1 attendu");
  if (value.dimensions !== undefined && !dimensionsAreValid(value.dimensions)) errors.push("dimensions: width et height doivent être strictement positifs");
  if (errors.length) return errors;
  const dimensions = value.dimensions as Dimensions | undefined; const rooms = value.rooms as Array<Record<string, unknown>>; const roomIds = new Set<string>();
  rooms.forEach((room, index) => { if (!isPlainObject(room)) { errors.push(`rooms[${index}]: objet attendu`); return; } if (!isId(room.id)) errors.push(`rooms[${index}].id: identifiant non vide attendu`); else if (roomIds.has(room.id as string)) errors.push(`rooms[${index}].id: identifiant dupliqué`); else roomIds.add(room.id as string); if (!isId(room.name) || !isId(room.type)) errors.push(`rooms[${index}]: nom et type obligatoires`); if (!isCoordinate(room.position) || (dimensions && !within(room.position, dimensions))) errors.push(`rooms[${index}].position: coordonnée hors limites`); if (!isConfidence(room.confidence)) errors.push(`rooms[${index}].confidence: valeur invalide`); if (room.estimatedArea !== undefined && !isPositive(room.estimatedArea)) errors.push(`rooms[${index}].estimatedArea: surface positive attendue`); if (room.dimensions !== undefined && !dimensionsAreValid(room.dimensions)) errors.push(`rooms[${index}].dimensions: dimensions positives attendues`); if (room.polygon !== undefined && (!Array.isArray(room.polygon) || room.polygon.length < 3 || !room.polygon.every(isCoordinate) || (dimensions && !room.polygon.every((point) => within(point, dimensions))) || hasSelfIntersection(room.polygon as Point[]) || polygonArea(room.polygon as Point[]) <= 0)) errors.push(`rooms[${index}].polygon: polygon invalide ou auto-intersectant`); if (isPositive(room.estimatedArea) && Array.isArray(room.polygon) && polygonArea(room.polygon as Point[]) > 0 && Math.abs((room.estimatedArea as number) - polygonArea(room.polygon as Point[])) > Math.max(1, room.estimatedArea as number) * .25) errors.push(`rooms[${index}].estimatedArea: incohérente avec le polygon`); });
  const walls = value.walls as Array<Record<string, unknown>>; const wallIds = new Set<string>();
  walls.forEach((wall, index) => { if (!isPlainObject(wall)) { errors.push(`walls[${index}]: objet attendu`); return; } if (!isId(wall.id)) errors.push(`walls[${index}].id: identifiant non vide attendu`); else wallIds.add(wall.id as string); if (!isCoordinate(wall.start) || !isCoordinate(wall.end) || (dimensions && (!within(wall.start as Coordinate, dimensions) || !within(wall.end as Coordinate, dimensions)))) errors.push(`walls[${index}]: coordonnées invalides ou hors limites`); else if (distance(wall.start as Coordinate, wall.end as Coordinate) === 0) errors.push(`walls[${index}]: longueur non nulle attendue`); if (wall.thickness !== undefined && !isPositive(wall.thickness) || wall.estimatedThickness !== undefined && !isPositive(wall.estimatedThickness)) errors.push(`walls[${index}].thickness: épaisseur positive attendue`); if (!isPositive(wall.height)) errors.push(`walls[${index}].height: hauteur positive attendue`); if (!isNumber(wall.baseElevationZ)) errors.push(`walls[${index}].baseElevationZ: altitude finie attendue`); if (!isConfidence(wall.confidence)) errors.push(`walls[${index}].confidence: valeur invalide`); });
  walls.forEach((wall, index) => { if (!isPlainObject(wall)) return; if (wall.connectedWallIds !== undefined && (!Array.isArray(wall.connectedWallIds) || !wall.connectedWallIds.every((id) => wallIds.has(id as string)))) errors.push(`walls[${index}].connectedWallIds: référence de mur invalide`); });
  const openings = [...value.doors as Array<Record<string, unknown>>, ...value.windows as Array<Record<string, unknown>>, ...value.openings as Array<Record<string, unknown>>]; openings.forEach((opening, index) => { if (!isPlainObject(opening)) { errors.push(`openings[${index}]: objet attendu`); return; } if (!isId(opening.id)) errors.push(`openings[${index}].id: identifiant non vide attendu`); if (!isCoordinate(opening.position) || (dimensions && !within(opening.position, dimensions))) errors.push(`openings[${index}].position: coordonnée hors limites`); if (opening.roomId !== undefined && !roomIds.has(opening.roomId as string)) errors.push(`openings[${index}].roomId: pièce inexistante`); if (opening.hostWallId !== undefined && (!wallIds.has(opening.hostWallId as string))) errors.push(`openings[${index}].hostWallId: mur inexistant`); if (opening.width !== undefined && !isPositive(opening.width) || opening.estimatedWidth !== undefined && !isPositive(opening.estimatedWidth)) errors.push(`openings[${index}].width: largeur positive attendue`); if (opening.height !== undefined && !isPositive(opening.height)) errors.push(`openings[${index}].height: hauteur positive attendue`); if (opening.positionOnWall !== undefined && (!isNumber(opening.positionOnWall) || opening.positionOnWall < 0 || opening.positionOnWall > 1)) errors.push(`openings[${index}].positionOnWall: valeur entre 0 et 1 attendue`); if (opening.hostWallId && wallIds.has(opening.hostWallId as string)) { const wall = walls.find((candidate) => candidate.id === opening.hostWallId); if (wall && isCoordinate(wall.start) && isCoordinate(wall.end) && !onSegment(wall.start, wall.end, opening.position as Coordinate)) errors.push(`openings[${index}].position: ouverture hors du mur hôte`); } if (!isConfidence(opening.confidence)) errors.push(`openings[${index}].confidence: valeur invalide`); });
  const levelIds = new Set((value.levels as Array<Record<string, unknown>> | undefined)?.map((level) => level.id).filter((id): id is string => isId(id)) || []); const levels = value.levels as Array<Record<string, unknown>> | undefined; levels?.forEach((level, index) => { if (!isPlainObject(level) || !isId(level.id) || !isId(level.name) || !Number.isInteger(level.index) || !isNumber(level.elevationZ) || !isPositive(level.height) || !units.includes(String(level.unit))) errors.push(`levels[${index}]: niveau invalide`); });
  const coordinateSystem = value.coordinateSystem as Record<string, unknown> | undefined; if (coordinateSystem) { if (coordinateSystem.unit !== value.unit || !isFiniteCoordinate(coordinateSystem.origin) || !isFiniteCoordinate(coordinateSystem.axisX) || !isFiniteCoordinate(coordinateSystem.axisY) || !["right", "left"].includes(String(coordinateSystem.positiveX)) || !["up", "down"].includes(String(coordinateSystem.positiveY)) || !["portrait", "landscape", "square"].includes(String(coordinateSystem.documentOrientation))) errors.push("coordinateSystem: repère incomplet ou incohérent"); const transform = coordinateSystem.imageToPlan as Record<string, unknown> | undefined; if (transform && (!isPositive(transform.scaleX) || !isPositive(transform.scaleY) || !isNumber(transform.offsetX) || !isNumber(transform.offsetY) || !isNumber(transform.rotationDegrees))) errors.push("coordinateSystem.imageToPlan: transformation invalide"); if (coordinateSystem.sourceDimensions !== undefined && !dimensionsAreValid(coordinateSystem.sourceDimensions)) errors.push("coordinateSystem.sourceDimensions: dimensions positives attendues"); if (coordinateSystem.planDimensions !== undefined && !dimensionsAreValid(coordinateSystem.planDimensions)) errors.push("coordinateSystem.planDimensions: dimensions positives attendues"); }
  for (const entity of [...rooms, ...walls, ...openings, ...(value.stairs as Array<Record<string, unknown>>)]) { if (!isPlainObject(entity)) continue; if (entity.levelId !== undefined && !levelIds.has(entity.levelId as string)) errors.push(`${String(entity.id)}.levelId: niveau inexistant`); }
  return errors;
}

export function normalizeProjectPlan(input: unknown): ProjectPlan | null { const errors = getProjectPlanValidationErrors(input); if (errors.length) return null; const value = input as Record<string, unknown>; const unit = value.unit as ProjectPlan["unit"]; const levels = Array.isArray(value.levels) && value.levels.length > 0 ? (value.levels as Array<Record<string, unknown>>).map((level) => ({ ...level, heightStatus: level.heightStatus || "known" })) : [{ id: "level-0", name: "Niveau 0", index: 0, elevationZ: 0, height: DEFAULT_LEVEL_HEIGHT, unit, heightStatus: "preview-default" }]; const dimensions = value.dimensions as Dimensions | undefined; const coordinateSystem = value.coordinateSystem && typeof value.coordinateSystem === "object" ? value.coordinateSystem : { unit, origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: dimensions ? documentOrientation(dimensions) : "landscape" }; const walls = (value.walls as Array<Record<string, unknown>>).map((wall) => ({ ...wall, thicknessStatus: wall.thicknessStatus || (wall.thickness || wall.estimatedThickness ? "known" : "unknown") })); const doors = (value.doors as Array<Record<string, unknown>>).map((opening) => ({ ...opening, type: "door" })); const windows = (value.windows as Array<Record<string, unknown>>).map((opening) => ({ ...opening, type: "window" })); const openings = (value.openings as Array<Record<string, unknown>>).map((opening) => ({ ...opening, type: "opening" })); return { ...value, schemaVersion: "1.0", coordinateSystem, levels, walls, doors, windows, openings } as unknown as ProjectPlan; }
// Diagnostic temporaire (débogage d'un échec de validation avec un provider IA) : journalise
// uniquement les messages déjà produits par getProjectPlanValidationErrors (chemin de champ +
// règle violée, ex. "walls[4].height: hauteur positive attendue") ainsi que des métadonnées
// numériques agrégées (bornes utilisées, min/max des positions, présence d'une transformation) —
// jamais la clé API, le fichier, le prompt, une coordonnée individuelle, un nom de pièce ou le
// ProjectPlan complet, qui ne sont jamais construits ni référencés ici.
// Silencieux par défaut ; à retirer une fois le diagnostic terminé.
function numericRange(values: number[]): { min: number; max: number } | null {
  return values.length ? { min: Math.min(...values), max: Math.max(...values) } : null;
}

function positionRange(entities: Array<Record<string, unknown>>): { xMin: number; xMax: number; yMin: number; yMax: number } | null {
  const xs: number[] = []; const ys: number[] = [];
  for (const entity of entities) {
    if (!isPlainObject(entity)) continue;
    const position = entity.position as { x?: unknown; y?: unknown } | undefined;
    if (position && isNumber(position.x)) xs.push(position.x);
    if (position && isNumber(position.y)) ys.push(position.y);
  }
  const x = numericRange(xs); const y = numericRange(ys);
  return x && y ? { xMin: x.min, xMax: x.max, yMin: y.min, yMax: y.max } : null;
}

// Ne révèle jamais le contenu de name/type : uniquement combien de pièces en sont dépourvues et
// quels types JS ont été observés pour ces champs (ex. "string", "undefined", "object").
function roomFieldPresence(rooms: Array<Record<string, unknown>>): { missingName: number; missingType: number; nameJsTypes: string[]; typeJsTypes: string[] } {
  const nameJsTypes = new Set<string>(); const typeJsTypes = new Set<string>();
  let missingName = 0; let missingType = 0;
  for (const room of rooms) {
    if (!isPlainObject(room)) { missingName += 1; missingType += 1; nameJsTypes.add(typeof room); typeJsTypes.add(typeof room); continue; }
    nameJsTypes.add(typeof room.name);
    typeJsTypes.add(typeof room.type);
    if (!isId(room.name)) missingName += 1;
    if (!isId(room.type)) missingType += 1;
  }
  return { missingName, missingType, nameJsTypes: [...nameJsTypes], typeJsTypes: [...typeJsTypes] };
}

function logValidationDiagnostic(input: unknown, errors: string[]): void {
  if (process.env.PLAN_VALIDATION_DEBUG !== "1") return;
  const value = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const rooms = Array.isArray(value.rooms) ? value.rooms as Array<Record<string, unknown>> : [];
  const openings = [
    ...(Array.isArray(value.doors) ? value.doors : []),
    ...(Array.isArray(value.windows) ? value.windows : []),
    ...(Array.isArray(value.openings) ? value.openings : []),
  ] as Array<Record<string, unknown>>;
  const coordinateSystem = value.coordinateSystem && typeof value.coordinateSystem === "object" ? value.coordinateSystem as Record<string, unknown> : undefined;
  const bounds = value.dimensions !== undefined && dimensionsAreValid(value.dimensions) ? value.dimensions as Dimensions : null;
  const sourceDimensions = coordinateSystem?.sourceDimensions !== undefined && dimensionsAreValid(coordinateSystem.sourceDimensions) ? coordinateSystem.sourceDimensions as Dimensions : null;
  console.log(JSON.stringify({
    type: "plan_validation_diagnostic",
    errorCount: errors.length,
    errors,
    unit: typeof value.unit === "string" ? value.unit : undefined,
    bounds,
    roomPositionRange: positionRange(rooms),
    openingPositionRange: positionRange(openings),
    hasImageToPlanTransform: Boolean(coordinateSystem?.imageToPlan && typeof coordinateSystem.imageToPlan === "object"),
    sourceDimensions,
    roomFields: roomFieldPresence(rooms),
  }));
}

const round4 = (value: number) => Math.round(value * 1e4) / 1e4;

// Diagnostic géométrique TEMPORAIRE (débogage d'"openings[N].position: ouverture hors du mur
// hôte") : ne recalcule ces métriques QUE pour les ouvertures qui échouent déjà onSegment() avec
// un hostWallId par ailleurs valide — jamais pour les autres. Ne journalise que des grandeurs
// agrégées (distances, ratios, booléens) — jamais une coordonnée absolue, le plan, l'image ou le
// prompt. Silencieux par défaut (PLAN_VALIDATION_DEBUG=1) ; à retirer une fois le diagnostic
// terminé.
//
// computedPosition/gapToComputedPosition/widthFitsOnWall instrumentent l'hypothèse hostWallId +
// positionOnWall + width comme source de vérité canonique (opening.position n'étant utilisée nulle
// part par le rendu 3D — voir geometry.ts/WallMesh.tsx, qui recalculent tout depuis positionOnWall)
// : computedPosition = wall.start + positionOnWall * (wall.end - wall.start), comparée à
// opening.position déclarée par l'IA. widthFitsOnWall reproduit exactement la même règle que
// l'exclusion silencieuse de geometry.ts#openingInterval (intervalle [t-w/2L, t+w/2L] ⊆ [0,1]),
// dupliquée ici plutôt qu'importée pour ne pas faire dépendre plan-analysis.ts de src/lib/3d.
function logHostWallMisalignmentDiagnostic(input: unknown): void {
  if (process.env.PLAN_VALIDATION_DEBUG !== "1") return;
  if (!input || typeof input !== "object") return;
  const value = input as Record<string, unknown>;
  const walls = Array.isArray(value.walls) ? value.walls as Array<Record<string, unknown>> : [];
  const wallById = new Map<string, Record<string, unknown>>();
  for (const wall of walls) if (isPlainObject(wall) && isId(wall.id)) wallById.set(wall.id as string, wall);
  const openings = [
    ...(Array.isArray(value.doors) ? value.doors : []),
    ...(Array.isArray(value.windows) ? value.windows : []),
    ...(Array.isArray(value.openings) ? value.openings : []),
  ] as Array<Record<string, unknown>>;
  const misaligned: Array<Record<string, unknown>> = [];
  openings.forEach((opening, index) => {
    if (!isPlainObject(opening)) return;
    if (typeof opening.hostWallId !== "string") return;
    const wall = wallById.get(opening.hostWallId);
    if (!wall || !isCoordinate(wall.start) || !isCoordinate(wall.end) || !isCoordinate(opening.position)) return;
    const a = wall.start as Coordinate; const b = wall.end as Coordinate; const point = opening.position as Coordinate;
    if (onSegment(a, b, point)) return;
    const wallLength = distance(a, b);
    if (wallLength === 0) return;
    const perpendicularDistance = Math.abs(orientation(a, b, point)) / wallLength;
    const projectionT = ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (wallLength * wallLength);

    const positionOnWall = opening.positionOnWall;
    const validPositionOnWall = isNumber(positionOnWall) && positionOnWall >= 0 && positionOnWall <= 1;
    const validWidth = isPositive(opening.width);
    const levelCoherent = opening.levelId === undefined || wall.levelId === undefined || opening.levelId === wall.levelId;

    let gapToComputedPosition: number | null = null;
    let widthFitsOnWall: boolean | null = null;
    if (validPositionOnWall) {
      const t = positionOnWall as number;
      const computedPosition = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      gapToComputedPosition = distance(point, computedPosition);
      if (validWidth) {
        const halfWidthRatio = (opening.width as number) / 2 / wallLength;
        widthFitsOnWall = t - halfWidthRatio >= 0 && t + halfWidthRatio <= 1;
      }
    }

    misaligned.push({
      index,
      hostWallLength: round4(wallLength),
      perpendicularDistance: round4(perpendicularDistance),
      projectionT: round4(projectionT),
      width: isNumber(opening.width) ? round4(opening.width as number) : null,
      currentToleranceMeters: round4(1e-6 / wallLength),
      positionOnWall: validPositionOnWall ? round4(positionOnWall as number) : null,
      gapToComputedPosition: gapToComputedPosition === null ? null : round4(gapToComputedPosition),
      widthFitsOnWall,
      levelCoherent,
    });
  });
  if (misaligned.length) console.log(JSON.stringify({ type: "opening_host_wall_diagnostic", openings: misaligned }));
}

// ProjectPlan.dimensions (racine) n'a aucun rôle hors d'un bornage optionnel interne à ce fichier
// (voir within()) : il n'est consommé ni par le moteur 3D ni par aucune autre validation. Un
// provider IA (constaté avec google/gemini-2.5-flash via OpenRouter) peut renvoyer une valeur non
// exploitable pour ce champ optionnel (0, négative, non numérique) sans que le reste du plan soit
// en cause. On la traite alors comme absente plutôt que de rejeter tout le plan — sans jamais
// inventer de valeur, et sans toucher à room.dimensions ni aux autres validations géométriques.
function withoutInvalidRootDimensions(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const value = input as Record<string, unknown>;
  if (value.dimensions === undefined || dimensionsAreValid(value.dimensions)) return input;
  const rest = { ...value };
  delete rest.dimensions;
  return rest;
}

// wall.baseElevationZ est une altitude LOCALE au LevelGroup du mur (voir LevelGroup.tsx, qui
// translate déjà le groupe de son level.elevationZ, et WallMesh.tsx, qui n'ajoute que
// wall.baseElevationZ par-dessus) : un mur sans baseElevationZ repose donc par défaut sur le
// plancher de son niveau, d'où le 0 injecté ci-dessous. Cette valeur est un calcul déterministe
// (jamais une observation IA) et ne remplace jamais une valeur présente, même invalide — une
// valeur présente mais invalide continue de faire échouer la validation existante, sans être
// masquée.
//
// wall.height n'a en revanche pas d'équivalent au couple thickness/thicknessStatus : c'est un
// champ obligatoire unique, sans statut "estimé". Quand l'IA ne fournit pas de hauteur exploitable
// pour un mur, on ne tente de la dériver QUE d'un Level.height déjà présent et valide dans le plan
// reçu, et seulement quand le niveau du mur est déterminable sans ambiguïté (wall.levelId résolu,
// ou un unique niveau déclaré et wall.levelId absent) ; heightStatus: "derived-from-level" marque
// alors explicitement que cette valeur est calculée, jamais lue sur le plan. Si aucun niveau
// exploitable n'existe, rien n'est inventé (pas de 2.5/2.7/3 m par défaut) : la validation
// existante échoue normalement, exactement comme avant ce correctif.
function withDerivedWallDefaults(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const value = input as Record<string, unknown>;
  if (!Array.isArray(value.walls) || value.walls.length === 0) return input;
  // providedLevels distingue "aucun niveau réellement déclaré" (levels absent OU explicitement
  // vide — les deux traités identiquement, cf. normalizeProjectPlan) d'un tableau non vide : seul
  // le premier cas correspond exactement au déclenchement du niveau par défaut, c'est la SEULE
  // situation où l'on dérive une hauteur "preview-default" (jamais "derived-from-level", qui
  // suppose un niveau réellement déclaré par l'IA avec une hauteur valide).
  const providedLevels = Array.isArray(value.levels) && value.levels.length > 0 ? value.levels as Array<Record<string, unknown>> : null;
  const levels = providedLevels || [];
  const levelById = new Map<string, Record<string, unknown>>();
  for (const level of levels) if (isId(level.id)) levelById.set(level.id as string, level);
  const derivableHeightFor = (wall: Record<string, unknown>): { height: number; status: "derived-from-level" | "preview-default" } | null => {
    if (isId(wall.levelId)) { const level = levelById.get(wall.levelId as string); return level && isPositive(level.height) ? { height: level.height as number, status: "derived-from-level" } : null; }
    if (levels.length === 1 && isPositive(levels[0].height)) return { height: levels[0].height as number, status: "derived-from-level" };
    if (providedLevels === null) return { height: DEFAULT_LEVEL_HEIGHT, status: "preview-default" };
    return null;
  };
  let changed = false;
  const walls = (value.walls as unknown[]).map((entry) => {
    if (!isPlainObject(entry)) return entry;
    const wall = entry;
    const patch: Record<string, unknown> = {};
    if (wall.baseElevationZ === undefined) patch.baseElevationZ = 0;
    if (isPositive(wall.height)) { if (wall.heightStatus === undefined) patch.heightStatus = "known"; }
    else { const derived = derivableHeightFor(wall); if (derived !== null) { patch.height = derived.height; patch.heightStatus = derived.status; } }
    if (Object.keys(patch).length === 0) return wall;
    changed = true;
    return { ...wall, ...patch };
  });
  return changed ? { ...value, walls } : input;
}

// opening.position n'est utilisée nulle part par le rendu 3D : segmentWallWithOpenings (geometry.ts)
// recalcule systématiquement la position de rendu depuis wall.start/end + positionOnWall + width,
// jamais depuis opening.position — hostWallId + positionOnWall + width en sont donc la source de
// vérité de fait (voir l'audit géométrique qui a précédé ce correctif). Quand position est absente
// ou géométriquement incohérente avec son mur hôte (onSegment échoue), on ne la recalcule que si
// TOUS les invariants suivants sont vérifiés — jamais par tolérance de proximité, jamais par clamp :
// hostWallId résolu vers un mur existant, niveau cohérent entre l'ouverture et ce mur,
// positionOnWall fini dans [0,1], width strictement positive, et l'intervalle [positionOnWall ±
// width/2] entièrement contenu dans [0,1] (même règle que l'exclusion silencieuse de
// geometry.ts#openingInterval, dupliquée ici pour ne pas faire dépendre plan-analysis.ts de
// src/lib/3d). Le mur, positionOnWall, hostWallId et width ne sont jamais modifiés par ce
// mécanisme ; positionStatus rend la dérivation traçable et distincte d'une position lue sur le
// plan. Si les invariants ne sont pas tous vérifiés, rien n'est corrigé : la validation existante
// échoue normalement, exactement comme avant ce correctif.
function withDerivedOpeningPositions(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const value = input as Record<string, unknown>;
  const walls = Array.isArray(value.walls) ? value.walls as Array<Record<string, unknown>> : [];
  const wallById = new Map<string, Record<string, unknown>>();
  for (const wall of walls) if (isPlainObject(wall) && isId(wall.id)) wallById.set(wall.id as string, wall);
  let changed = false;
  const processOpenings = (list: unknown): unknown => {
    if (!Array.isArray(list)) return list;
    return list.map((entry) => {
      if (!entry || typeof entry !== "object") return entry;
      const opening = entry as Record<string, unknown>;
      const wall = typeof opening.hostWallId === "string" ? wallById.get(opening.hostWallId) : undefined;
      const wallGeometry = wall && isCoordinate(wall.start) && isCoordinate(wall.end) ? { start: wall.start as Coordinate, end: wall.end as Coordinate, levelId: wall.levelId } : null;
      const alreadyValid = isCoordinate(opening.position) && (!wallGeometry || onSegment(wallGeometry.start, wallGeometry.end, opening.position as Coordinate));
      if (alreadyValid) {
        if (opening.positionStatus === undefined) { changed = true; return { ...opening, positionStatus: "known" }; }
        return opening;
      }
      if (!wallGeometry) return opening;
      const levelCoherent = opening.levelId === undefined || wallGeometry.levelId === undefined || opening.levelId === wallGeometry.levelId;
      const positionOnWall = opening.positionOnWall;
      const validPositionOnWall = isNumber(positionOnWall) && positionOnWall >= 0 && positionOnWall <= 1;
      const validWidth = isPositive(opening.width);
      if (!levelCoherent || !validPositionOnWall || !validWidth) return opening;
      const { start: a, end: b } = wallGeometry;
      const wallLength = distance(a, b);
      if (wallLength === 0) return opening;
      const t = positionOnWall as number;
      const halfWidthRatio = (opening.width as number) / 2 / wallLength;
      if (t - halfWidthRatio < 0 || t + halfWidthRatio > 1) return opening;
      changed = true;
      return { ...opening, position: { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, positionStatus: "derived-from-host-wall" };
    });
  };
  const doors = processOpenings(value.doors);
  const windows = processOpenings(value.windows);
  const openings = processOpenings(value.openings);
  return changed ? { ...value, doors, windows, openings } : input;
}

export function validateAndNormalizePlan(input: unknown): ProjectPlan {
  const sanitized = withDerivedOpeningPositions(withDerivedWallDefaults(withoutInvalidRootDimensions(input)));
  const plan = normalizeProjectPlan(sanitized);
  if (!plan) { logValidationDiagnostic(sanitized, getProjectPlanValidationErrors(sanitized)); logHostWallMisalignmentDiagnostic(sanitized); throw new Error("PLAN_SCHEMA_INVALID"); }
  return plan;
}

export interface ArchitecturalCompletenessResult { complete: boolean; missing: string[]; }

// Diagnostic de complétude FONCTIONNELLE, distinct de la validité structurelle ci-dessus : un plan
// peut respecter le contrat (validateAndNormalizePlan ne lève pas) sans contenir assez
// d'information pour reconstruire une scène 3D exploitable (ex. aucun mur, une pièce sans contour).
// Ne rejette rien et n'invente rien : se contente de signaler ce qui manquerait à la 3D, en se
// basant uniquement sur ce que src/lib/3d consomme réellement (walls pour l'enveloppe et le
// cadrage caméra, room.polygon ou room.dimensions pour la surface de sol, opening.hostWallId pour
// rattacher une ouverture à un mur existant).
export function assessArchitecturalCompleteness(plan: ProjectPlan): ArchitecturalCompletenessResult {
  const missing: string[] = [];
  if (plan.walls.length === 0) missing.push("walls: aucun mur détecté, l'enveloppe du logement et le cadrage de la caméra ne peuvent pas être construits");
  plan.rooms.forEach((room, index) => {
    const hasPolygon = Array.isArray(room.polygon) && room.polygon.length >= 3;
    if (!hasPolygon && room.dimensions === undefined) missing.push(`rooms[${index}]: ni polygon ni dimensions, aucune surface de sol ne sera générée`);
  });
  const openings = [...plan.doors, ...plan.windows, ...plan.openings];
  if (plan.walls.length > 0 && openings.length === 0) missing.push("openings: aucune porte, fenêtre ni ouverture détectée, les murs seront pleins dans la scène 3D");
  const wallIds = new Set(plan.walls.map((wall) => wall.id));
  const danglingOpenings = openings.filter((opening) => opening.hostWallId !== undefined && !wallIds.has(opening.hostWallId));
  if (danglingOpenings.length > 0) missing.push(`openings: ${danglingOpenings.length} ouverture(s) rattachée(s) à un mur inexistant, seront ignorées dans la scène 3D`);
  return { complete: missing.length === 0, missing };
}

export function pixelToPlan(pixel: Coordinate, transform: ImageToPlanTransform): Coordinate { const radians = transform.rotationDegrees * Math.PI / 180; const scaledX = pixel.x * transform.scaleX + transform.offsetX; const scaledY = pixel.y * transform.scaleY + transform.offsetY; return { x: scaledX * Math.cos(radians) - scaledY * Math.sin(radians), y: scaledX * Math.sin(radians) + scaledY * Math.cos(radians), space: "plan" }; }
export function planToWorld(point: Coordinate, elevationZ: number, scale = 1): { x: number; y: number; z: number } { return { x: point.x * scale, y: elevationZ, z: point.y * scale }; }
