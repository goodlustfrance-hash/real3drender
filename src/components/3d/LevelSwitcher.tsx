"use client";
import type { Level } from "@/types";
import type { LevelVisibility } from "@/lib/3d/types";
import { ALL_LEVELS } from "@/lib/3d/level-visibility";

export function LevelSwitcher({ levels, active, onChange }: { levels: Level[]; active: LevelVisibility; onChange: (next: LevelVisibility) => void }) {
  if (levels.length < 2) return null;
  const ordered = [...levels].sort((first, second) => first.index - second.index);
  return <div className="level-switcher" role="group" aria-label="Niveaux visibles">
    <span className="level-switcher-label">Niveaux</span>
    <button type="button" className={`level-chip${active === ALL_LEVELS ? " is-active" : ""}`} aria-pressed={active === ALL_LEVELS} onClick={() => onChange(ALL_LEVELS)}>Tous</button>
    {ordered.map((level) => <button key={level.id} type="button" className={`level-chip${active === level.id ? " is-active" : ""}`} aria-pressed={active === level.id} onClick={() => onChange(level.id)}>{level.name}</button>)}
  </div>;
}
