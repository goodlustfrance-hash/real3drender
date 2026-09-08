import type { Level } from "../../types";
import type { LevelVisibility, LevelView, SceneSelection } from "./types";

export const ALL_LEVELS: LevelVisibility = null;

export function isLevelVisible(levelId: string | undefined, active: LevelVisibility): boolean { if (active === null) return true; if (levelId === undefined) return true; return levelId === active; }

export function normalizeLevelVisibility(levels: Level[], active: LevelVisibility): LevelVisibility { return active !== null && levels.some((level) => level.id === active) ? active : ALL_LEVELS; }

export function visibleLevelIds(levels: Level[], active: LevelVisibility): string[] { return levels.filter((level) => isLevelVisible(level.id, active)).map((level) => level.id); }

export function visibleLevelViews(model: LevelView[], active: LevelVisibility): LevelView[] { return active === null ? model : model.filter((view) => view.level.id === active); }

export function isSelectionVisible(selection: SceneSelection | null, active: LevelVisibility): boolean { return selection !== null && isLevelVisible(selection.levelId, active); }

export function retainSelection(selection: SceneSelection | null, active: LevelVisibility): SceneSelection | null { return isSelectionVisible(selection, active) ? selection : null; }
