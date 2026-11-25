"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { Room, Level, PlanUnit, ProjectPlan } from "@/types";
import { AddDimensionedRoom } from "./AddDimensionedRoom";
import type { SceneEditOperation } from "@/lib/3d/types";
import { FurnishingZoneEditor } from "./FurnishingZoneEditor";
import type { FurnishingZone } from "@/lib/3d/furnishing-zones";
import type { LevelVisibility } from "@/lib/3d/types";
import { ALL_LEVELS } from "@/lib/3d/level-visibility";
import { toMeters } from "@/lib/3d/coordinates";

export function RoomWorkshopPanel({ rooms, levels, activeLevelId, selectedId, activeId, unit, onSelect, onEnter, onWhole, plan, onZone, onCommit }: { rooms: Room[]; levels: Level[]; activeLevelId: LevelVisibility; selectedId?: string; activeId: string | null; unit: PlanUnit; onSelect: (id: string) => void; onEnter: (id: string) => void; onWhole: () => void; plan: ProjectPlan; onZone: (zone: FurnishingZone) => boolean; onCommit:(op:SceneEditOperation)=>boolean }) {
  const ui = useTranslations();

  const visible = rooms.filter(r => activeLevelId === ALL_LEVELS || !r.levelId || r.levelId === activeLevelId);
  const points = activeLevelId === ALL_LEVELS ? [] : visible.flatMap(r => r.polygon ?? []);
  const minX = Math.min(0, ...points.map(p => p.x)), minY = Math.min(0, ...points.map(p => p.y));
  const width = Math.max(1, ...points.map(p => p.x)) - minX, height = Math.max(1, ...points.map(p => p.y)) - minY;
  const selected = rooms.find(r => r.id === selectedId), active = rooms.find(r => r.id === activeId);
  return <details className="room-workshop">
    <summary>{ui("Atelier par pièce")}{ui(active ? ` · ${active.name} · ${levels.find(l => l.id === active.levelId)?.name ?? "Niveau non renseigné"}` : "")}</summary>
    <label>{ui("Pièce et niveau")}<select aria-label={ui("Pièce à aménager")} value={selectedId ?? ""} onChange={e => onSelect(e.target.value)}><option value="">{ui("Sélectionner une pièce")}</option>{visible.map(r => <option key={r.id} value={r.id}>{ui(levels.find(l => l.id === r.levelId)?.name ?? "Sans niveau")} — {r.name}</option>)}</select></label>
    {!!points.length && <svg aria-label={ui("Plan des pièces du niveau")} viewBox={`${minX - width * .03} ${minY - height * .03} ${width * 1.06} ${height * 1.06}`} style={{ width: "100%", height: 100 }}>
      {visible.map(r => r.polygon && <polygon key={r.id} points={r.polygon.map(p => `${p.x},${p.y}`).join(" ")} fill={r.id === selectedId ? "#a9c4ff" : "#e5e7eb"} stroke="#596579" strokeWidth={width / 180} role="button" tabIndex={0} aria-label={ui("Sélectionner {0}", r.name)} onClick={() => onSelect(r.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") onSelect(r.id); }}><title>{r.name}</title></polygon>)}
    </svg>}
    {selected && <p>{selected.name} · {ui(selected.estimatedArea !== undefined ? `${(selected.estimatedArea * toMeters(1, unit) ** 2).toFixed(2)} m²` : "Surface non renseignée")}</p>}
    <button disabled={!selected} onClick={event => { if (selected) { onEnter(selected.id); const panel = event.currentTarget.closest("details"); if (panel) panel.open = false; } }}>{ui("Aménager cette pièce")}</button>

    {!active && <button onClick={onWhole}>{ui("Toute la maison")}</button>}
    {activeLevelId && activeLevelId !== ALL_LEVELS && <FurnishingZoneEditor key={activeLevelId} plan={plan} levelId={activeLevelId} onSave={onZone}/>}
    {(activeLevelId || levels.length===1) && <AddDimensionedRoom key={`create-${activeLevelId}`} plan={plan} levelId={activeLevelId ?? levels[0].id} onCommit={onCommit}/>}
    {activeLevelId === ALL_LEVELS && <p>{ui("Choisissez un niveau pour délimiter une zone non reconnue.")}</p>}
  </details>;
}
