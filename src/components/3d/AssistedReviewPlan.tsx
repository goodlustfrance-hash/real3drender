"use client";
import type { Coordinate, ProjectPlan } from "@/types";
import type { AssistedQuestion } from "@/lib/architecture/assisted-review";
import { useTranslations } from "@/components/i18n/LanguageProvider";

export function reviewLevel(plan: ProjectPlan, question?: AssistedQuestion) {
  const target = question && [...plan.walls, ...plan.rooms, ...plan.doors, ...plan.windows, ...plan.openings].find(item => question.targetIds.includes(item.id));
  return target?.levelId;
}

/** Positions stay in plan units. A legible schematic stroke keeps short walls distinguishable. */
export function AssistedReviewPlan({ plan, question, whole = false, drawing = false, start, end, onPoint, onHover }: {
  plan: ProjectPlan; question?: AssistedQuestion; whole?: boolean; drawing?: boolean;
  start?: Coordinate | null; end?: Coordinate | null;
  onPoint?: (point: Coordinate) => void; onHover?: (point: Coordinate) => void;
}) {
  const ui = useTranslations();
  // The existing add-wall API uses the first wall's level. Show that exact level when tracing.
  const levelId = drawing ? plan.walls[0]?.levelId ?? plan.levels[0]?.id : reviewLevel(plan, question);
  const walls = plan.walls.filter(wall => !levelId || wall.levelId === levelId);
  const rooms = plan.rooms.filter(room => !levelId || room.levelId === levelId);
  const singleWallLevel = new Set(plan.walls.map(wall => wall.levelId)).size <= 1;
  const sourceLabels = (plan.documentedSpaces ?? []).filter(space => space.levelId ? space.levelId === levelId : singleWallLevel);
  const labels = sourceLabels.length ? sourceLabels.map(space => ({ label: space.label, point: space.point })) : rooms.map(room => ({ label: room.name, point: room.position }));
  const points = question && !whole && !drawing ? question.outline : walls.flatMap(wall => [wall.start, wall.end]);
  const safe = points.length ? points : [{ x: 0, y: 0 }, { x: 10, y: 10 }];
  const minX = Math.min(...safe.map(p => p.x)), maxX = Math.max(...safe.map(p => p.x));
  const minY = Math.min(...safe.map(p => p.y)), maxY = Math.max(...safe.map(p => p.y));
  const size = Math.max(maxX - minX, maxY - minY, 4) * (whole || drawing ? 1.15 : 1.7);
  const x = (minX + maxX - size) / 2, y = (minY + maxY - size) / 2;
  function pointOf(event: React.MouseEvent<SVGSVGElement>): Coordinate | null {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return null;
    const point = event.currentTarget.createSVGPoint();
    point.x = event.clientX; point.y = event.clientY;
    const local = point.matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  }
  const marker = question?.outline;
  return <svg className={`guided-plan${drawing ? " is-drawing" : ""}`} viewBox={`${x} ${y} ${size} ${size}`} role="img"
    aria-label={ui(drawing ? "Plan complet : cliquez le départ puis l'arrivée du mur" : "Le point orange indique l’élément à vérifier")}
    data-field="assisted-plan" onClick={event => { if (drawing) { const p = pointOf(event); if (p) onPoint?.(p); } }}
    onMouseMove={event => { if (drawing) { const p = pointOf(event); if (p) onHover?.(p); } }}>
    {rooms.map(room => room.polygon && <polygon key={room.id} points={room.polygon.map(p => `${p.x},${p.y}`).join(" ")} fill="#e5eae1" />)}
    {walls.map(wall => <line key={wall.id} x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} stroke="#344c44" strokeWidth={3.5} vectorEffect="non-scaling-stroke" strokeLinecap="square" />)}
    {labels.map((label, index) => <text key={index} x={label.point.x} y={label.point.y} textAnchor="middle" fontSize={size * .026} fill="#40564a" stroke="#fcfdfa" strokeWidth={size * .007} paintOrder="stroke">{label.label}</text>)}
    {!drawing && marker && (question?.kind === "zone" && marker.length >= 3
      ? <polygon points={marker.map(p => `${p.x},${p.y}`).join(" ")} fill="#cc71332b" stroke="#aa4921" strokeWidth={3} vectorEffect="non-scaling-stroke" />
      : marker.length > 1 ? <polyline points={marker.map(p => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#b34c23" strokeWidth={6} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      : <g><circle cx={marker[0].x} cy={marker[0].y} r={size * .047} fill="#d7783922" stroke="#b34c23" strokeWidth={2} vectorEffect="non-scaling-stroke" /><circle cx={marker[0].x} cy={marker[0].y} r={size * .014} fill="#b34c23" /></g>)}
    {drawing && start && end && <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="#b34c23" strokeWidth={4} strokeDasharray="8 5" vectorEffect="non-scaling-stroke" data-field="wall-preview" />}
    {drawing && [start, end].map((point, index) => point && <g key={index}><circle cx={point.x} cy={point.y} r={size * .019} fill="#b34c23" /><text x={point.x} y={point.y} dy=".35em" textAnchor="middle" fill="white" fontSize={size * .023} fontWeight={700}>{index + 1}</text></g>)}
  </svg>;
}
