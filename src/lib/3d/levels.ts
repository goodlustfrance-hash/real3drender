import type { Level, Opening, Wall } from "../../types";
import type { LevelOverride, ResolvedLevel, SceneEdits } from "./types";

// Gestion réelle des niveaux (ticket « NIVEAUX + TOITURE/TERRASSE »). Tout vit dans SceneEdits, la
// même couche versionnée/annulable que les murs, le mobilier ou la toiture : le ProjectPlan issu de
// l'analyse n'est JAMAIS réécrit. Un étage renommé, surélevé ou supprimé reste donc réversible, et
// réanalyser le plan ne perd pas le travail de l'utilisateur.

/** Bornes RÉELLES d'un niveau, en mètres — refusées à la validation plutôt que corrigées en
 *  silence, même principe que ROOF_LIMITS (roof.ts). */
export const LEVEL_LIMITS = { height: { min: 1, max: 8 }, elevationZ: { min: -30, max: 200 } };

/** Épaisseur de plancher entre deux niveaux empilés (m) — même valeur que l'assemblage multi-plans
 *  (multi-level-plan.ts, DEFAULT_SLAB_M) : un étage ajouté ici doit se poser exactement comme un
 *  étage reconstruit depuis un document importé. */
export const DEFAULT_SLAB_M = 0.25;
export const DEFAULT_LEVEL_HEIGHT_M = 2.7;
/** Hauteur d'un niveau « terrasse sur toit » : la hauteur d'un garde-corps réglementaire, pas celle
 *  d'un étage habité — c'est un espace à ciel ouvert. */
export const ROOF_TERRACE_HEIGHT_M = 1.1;

const ROOF_TERRACE_MARKER = "terrasse";

/** Un niveau est une terrasse de toit s'il a été créé comme tel. Aucun héritage à migrer : les
 *  niveaux issus de l'analyse sont tous des étages, et un niveau ajouté porte son intention dans
 *  son nom (« Terrasse toiture »), le seul champ que Level offre sans en changer le schéma. */
export function levelKind(level: Level): "floor" | "roof-terrace" {
  if (level.role === "roof" || level.role === "roof_terrace") return "roof-terrace";
  return level.name.toLowerCase().includes(ROOF_TERRACE_MARKER) ? "roof-terrace" : "floor";
}

function applyOverride(level: Level, override: LevelOverride | undefined, origin: "plan" | "user"): ResolvedLevel {
  const merged: Level = override
    ? { ...level, name: override.name ?? level.name, height: override.height ?? level.height, elevationZ: override.elevationZ ?? level.elevationZ, userConfirmedAt: override.confirmedAt ?? level.userConfirmedAt, heightStatus: override.height !== undefined ? "known" : level.heightStatus }
    : level;
  return { ...merged, hidden: override?.hidden === true, origin, kind: levelKind(merged) };
}

/** Les niveaux tels qu'ils sont RÉELLEMENT affichés : plan + ajouts − suppressions, overrides
 *  appliqués, triés du plus bas au plus haut. Fonction pure, jamais de mutation du plan. */
export function resolveLevels(planLevels: Level[], edits: Pick<SceneEdits, "levels" | "addedLevels" | "deletedLevels">): ResolvedLevel[] {
  const deleted = new Set(edits.deletedLevels ?? []);
  const overrides = edits.levels ?? {};
  const fromPlan = planLevels.filter((level) => !deleted.has(level.id)).map((level) => applyOverride(level, overrides[level.id], "plan"));
  const added = (edits.addedLevels ?? []).filter((level) => !deleted.has(level.id)).map((level) => applyOverride(level, overrides[level.id], "user"));
  return [...fromPlan, ...added].sort((first, second) => first.index - second.index || first.elevationZ - second.elevationZ);
}

/** Identifiants des niveaux masqués. Un mur SANS levelId appartient à tous les niveaux (même
 *  convention que belongsToLevel, scene-model.ts) : masquer un niveau ne le fait donc jamais
 *  disparaître, ce qui est le comportement voulu pour un plan importé sans niveaux. */
export function hiddenLevelIds(levels: ResolvedLevel[]): string[] { return levels.filter((level) => level.hidden).map((level) => level.id); }

export function isLevelShown(levelId: string | undefined, hidden: ReadonlyArray<string>): boolean { return levelId === undefined || !hidden.includes(levelId); }

export function describeLevelProblem(level: Level): string | null {
  if (typeof level.id !== "string" || level.id.length === 0) return "identifiant de niveau invalide";
  if (typeof level.name !== "string" || level.name.trim().length === 0) return "un niveau doit avoir un nom";
  if (level.name.length > 60) return "nom de niveau trop long";
  if (!Number.isInteger(level.index)) return "index de niveau invalide";
  if (!Number.isFinite(level.height) || level.height < LEVEL_LIMITS.height.min || level.height > LEVEL_LIMITS.height.max) return `hauteur attendue entre ${LEVEL_LIMITS.height.min} et ${LEVEL_LIMITS.height.max} m`;
  if (!Number.isFinite(level.elevationZ) || level.elevationZ < LEVEL_LIMITS.elevationZ.min || level.elevationZ > LEVEL_LIMITS.elevationZ.max) return `élévation attendue entre ${LEVEL_LIMITS.elevationZ.min} et ${LEVEL_LIMITS.elevationZ.max} m`;
  return null;
}

export function describeLevelOverrideProblem(patch: LevelOverride): string | null {
  if (patch.confirmedAt !== undefined && !Number.isFinite(Date.parse(patch.confirmedAt))) return "date de confirmation invalide";
  if (patch.name !== undefined && (typeof patch.name !== "string" || patch.name.trim().length === 0)) return "un niveau doit avoir un nom";
  if (patch.name !== undefined && patch.name.length > 60) return "nom de niveau trop long";
  if (patch.height !== undefined && (!Number.isFinite(patch.height) || patch.height < LEVEL_LIMITS.height.min || patch.height > LEVEL_LIMITS.height.max)) return `hauteur attendue entre ${LEVEL_LIMITS.height.min} et ${LEVEL_LIMITS.height.max} m`;
  if (patch.elevationZ !== undefined && (!Number.isFinite(patch.elevationZ) || patch.elevationZ < LEVEL_LIMITS.elevationZ.min || patch.elevationZ > LEVEL_LIMITS.elevationZ.max)) return `élévation attendue entre ${LEVEL_LIMITS.elevationZ.min} et ${LEVEL_LIMITS.elevationZ.max} m`;
  if (patch.hidden !== undefined && typeof patch.hidden !== "boolean") return "visibilité invalide";
  return null;
}

const topOf = (levels: ResolvedLevel[]): ResolvedLevel | null => levels.length === 0 ? null : levels.reduce((highest, level) => level.elevationZ + level.height >= highest.elevationZ + highest.height ? level : highest);

/** Niveau proposé à la création, EMPILÉ sur le plus haut niveau existant : jamais une élévation
 *  inventée, toujours « sommet du dernier niveau + plancher ». `unit` est reprise du niveau existant
 *  pour qu'un plan en centimètres ne reçoive pas un étage en mètres. */
export function nextLevelTemplate(levels: ResolvedLevel[], kind: "floor" | "roof-terrace", id: string): Level {
  const top = topOf(levels);
  const height = kind === "roof-terrace" ? ROOF_TERRACE_HEIGHT_M : top?.height ?? DEFAULT_LEVEL_HEIGHT_M;
  const elevationZ = top ? top.elevationZ + top.height + DEFAULT_SLAB_M : 0;
  const index = top ? top.index + 1 : 0;
  const floorCount = levels.filter((level) => level.kind === "floor").length;
  const name = kind === "roof-terrace" ? "Terrasse toiture" : floorCount === 0 ? "Rez-de-chaussée" : `Étage ${floorCount}`;
  return { id, name, index, elevationZ, height, heightStatus: "known", unit: top?.unit ?? "m" };
}

/** Duplication RÉELLE d'un étage : le niveau ET les murs/ouvertures qui lui appartiennent, recopiés
 *  au-dessus avec de nouveaux identifiants. Sans les murs, « dupliquer » ne produirait qu'une ligne
 *  vide dans une liste — l'utilisateur devrait tout redessiner, ce qui est exactement ce que la
 *  duplication doit éviter. Fonction pure : `newId` fabrique les identifiants (injecté pour rester
 *  testable sans aléatoire). */
export function duplicateLevelPayload(source: ResolvedLevel, levels: ResolvedLevel[], walls: Wall[], openings: Opening[], newId: (prefix: string) => string): { level: Level; walls: Wall[]; openings: Opening[] } {
  const top = topOf(levels);
  const elevationZ = top ? top.elevationZ + top.height + DEFAULT_SLAB_M : source.elevationZ;
  const level: Level = { ...source, id: newId("level"), name: `${source.name} (copie)`, index: (top?.index ?? source.index) + 1, elevationZ, heightStatus: "known" };
  // Un mur sans levelId appartient à TOUS les niveaux : le dupliquer créerait un doublon superposé
  // à lui-même. Seuls les murs explicitement rattachés au niveau source sont recopiés.
  const sourceWalls = walls.filter((wall) => wall.levelId === source.id);
  const wallIdMap = new Map<string, string>();
  const copiedWalls = sourceWalls.map((wall) => {
    const id = newId("wall");
    wallIdMap.set(wall.id, id);
    // `baseElevationZ` est RELATIF à son niveau (la scène place déjà chaque niveau à son élévation,
    // voir LevelGroup) : il se recopie tel quel. Le décaler de la différence d'élévation ajoutait
    // cette hauteur une seconde fois — l'étage dupliqué, et la toiture qui s'y appuyait ensuite,
    // partaient au double de leur altitude réelle.
    return { ...wall, id, levelId: level.id, baseElevationZ: wall.baseElevationZ };
  });
  const copiedOpenings = openings
    .filter((opening) => opening.hostWallId !== undefined && wallIdMap.has(opening.hostWallId))
    .map((opening) => ({ ...opening, id: newId("opening"), hostWallId: wallIdMap.get(opening.hostWallId as string) as string, levelId: level.id }));
  return { level, walls: copiedWalls, openings: copiedOpenings };
}
