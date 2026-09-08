import type { EditCommit, EditHistory, SceneEditContext, SceneEditOperation, SceneEdits } from "./types";
import { applySceneEditOperation, createSceneEdits } from "./scene-edits.ts";

export const HISTORY_LIMIT = 50;

export function createEditHistory(present: SceneEdits = createSceneEdits(), limit: number = HISTORY_LIMIT): EditHistory { if (!Number.isInteger(limit) || limit <= 0) throw new RangeError("La taille de l'historique doit être un entier strictement positif."); return { past: [], present, future: [], limit }; }

export function canUndo(history: EditHistory): boolean { return history.past.length > 0; }
export function canRedo(history: EditHistory): boolean { return history.future.length > 0; }
export function historyDepth(history: EditHistory): { past: number; future: number } { return { past: history.past.length, future: history.future.length }; }

export function pushEdits(history: EditHistory, next: SceneEdits): EditHistory { if (next === history.present) return history; const past = [...history.past, history.present]; return { ...history, past: past.length > history.limit ? past.slice(past.length - history.limit) : past, present: next, future: [] }; }

export function undo(history: EditHistory): EditHistory { if (!canUndo(history)) return history; const past = [...history.past]; const previous = past.pop() as SceneEdits; return { ...history, past, present: previous, future: [history.present, ...history.future] }; }

export function redo(history: EditHistory): EditHistory { if (!canRedo(history)) return history; const [next, ...future] = history.future; return { ...history, past: [...history.past, history.present], present: next, future }; }

export function commitSceneEdit(history: EditHistory, operation: SceneEditOperation, context: SceneEditContext): EditCommit { const result = applySceneEditOperation(history.present, operation, context); if (!result.ok) return { history, rejected: result.reason }; return { history: pushEdits(history, result.edits), rejected: null }; }
