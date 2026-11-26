import type { Level } from "../../types";
import type { LevelVisibility, LevelView, SceneSelection } from "./types";

export const ALL_LEVELS: LevelVisibility = null;

export function isLevelVisible(levelId: string | undefined, active: LevelVisibility): boolean { if (active === null) return true; if (levelId === undefined) return true; return levelId === active; }

export function normalizeLevelVisibility(levels: Level[], active: LevelVisibility): LevelVisibility { return active !== null && levels.some((level) => level.id === active) ? active : ALL_LEVELS; }

export function visibleLevelIds(levels: Level[], active: LevelVisibility): string[] { return levels.filter((level) => isLevelVisible(level.id, active)).map((level) => level.id); }

export function visibleLevelViews(model: LevelView[], active: LevelVisibility): LevelView[] { return active === null ? model : model.filter((view) => view.level.id === active); }

export function isSelectionVisible(selection: SceneSelection | null, active: LevelVisibility): boolean { return selection !== null && isLevelVisible(selection.levelId, active); }

export function retainSelection(selection: SceneSelection | null, active: LevelVisibility): SceneSelection | null { return isSelectionVisible(selection, active) ? selection : null; }

/** LE NIVEAU MONTRÉ À L'OUVERTURE. Un bâtiment qui a un sous-sol ne s'ouvre pas sur « Tous » : ses
 *  niveaux empilés en transparence, le sous-sol pendu sous le sol, sont illisibles sous tous les
 *  angles (mesuré : un restaurant sous-sol + RDC + mezzanine, pris pour une maquette ratée). Il
 *  s'ouvre sur son rez-de-chaussée — le plus bas niveau qui n'est pas enterré ; « Tous » reste à
 *  un clic. Une maison sans sous-sol s'ouvre entière, comme avant. */
export function initialLevelVisibility(levels: Level[]): LevelVisibility {
  const floors = levels.filter((level) => level.role !== "roof" && level.role !== "roof_terrace");
  if (floors.length < 2 || !floors.some((level) => level.elevationZ < 0)) return ALL_LEVELS;
  const ground = floors.filter((level) => level.elevationZ >= 0).sort((first, second) => first.elevationZ - second.elevationZ)[0];
  return ground ? ground.id : ALL_LEVELS;
}
