"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Coordinate } from "@/types";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import {
  DEFAULT_LEVEL_HEIGHT, DEFAULT_OPENING, DEFAULT_STAIR_WIDTH, DEFAULT_WALL_THICKNESS, calibrateLevel, openingFits, pointOnWall, projectOnWall, snapPoint, wallLength,
  quantitySurvey, type TraceRoom, type TraceBackground, type TraceDocument, type TraceFurniture, type TraceLevel, type TraceOpening, type TraceStair, type TraceWall,
} from "@/lib/plan-trace/trace-model";
import { demoFurnitureCatalog } from "@/lib/3d/furniture-catalog";
import { planSheet, SHEET_SCALES, type SheetFormat, type TitleBlock } from "@/lib/plan-trace/plan-sheet";
import dynamic from "next/dynamic";
import styles from "./PlanTracer.module.css";

// L'aperçu 3D n'est chargé que si on l'ouvre : le tracé 2D reste léger.
const TracePreview3D = dynamic(() => import("./TracePreview3D").then((module) => module.TracePreview3D), { ssr: false });
// LES CHOIX PRÊTS À POSER : on choisit dans une liste, on ne saisit pas de cotes (elles restent modifiables ensuite).
const WALL_PRESETS = [{ label: "Mur porteur 20 cm", value: .2 }, { label: "Mur extérieur 30 cm", value: .3 }, { label: "Cloison 10 cm", value: .1 }, { label: "Cloison 7 cm", value: .07 }];
const OPENING_PRESETS = {
  door: [{ label: "Porte 73", width: .73, height: 2.04, sill: 0 }, { label: "Porte 83", width: .83, height: 2.04, sill: 0 }, { label: "Porte 93", width: .93, height: 2.04, sill: 0 }, { label: "Porte d’entrée 100", width: 1, height: 2.15, sill: 0 }, { label: "Double porte 140", width: 1.4, height: 2.15, sill: 0 }, { label: "Baie vitrée 240", width: 2.4, height: 2.15, sill: 0 }, { label: "Porte de garage 240", width: 2.4, height: 2, sill: 0 }],
  window: [{ label: "Fenêtre 60 × 95", width: .6, height: .95, sill: 1.05 }, { label: "Fenêtre 100 × 125", width: 1, height: 1.25, sill: .9 }, { label: "Fenêtre 120 × 125", width: 1.2, height: 1.25, sill: .9 }, { label: "Fenêtre 140 × 135", width: 1.4, height: 1.35, sill: .9 }, { label: "Grande fenêtre 180 × 135", width: 1.8, height: 1.35, sill: .9 }, { label: "Fenêtre haute 80 × 60", width: .8, height: .6, sill: 1.6 }, { label: "Vitrine 300 × 220", width: 3, height: 2.2, sill: .2 }],
} as const;

// Les meubles que le tracé sait poser : ceux du catalogue qui se posent au sol et ont une emprise connue.
const FLOOR_ASSETS = demoFurnitureCatalog.filter((asset) => asset.kind === "gltf" && asset.nominalDimensions && (asset.mount ?? "floor") === "floor" && asset.category !== "eclairage");
const CATEGORY_LABELS: Record<string, string> = { assise: "Assises", table: "Tables", couchage: "Lits", bureau: "Bureau", rangement: "Rangements", cuisine: "Cuisine", electromenager: "Électroménager", "salle de bain": "Salle de bain", plante: "Plantes", decoration: "Décoration", exterieur: "Extérieur" };
const categoryOf = (asset: { category?: string }) => (asset.category ?? "autre").toLowerCase();
const ASSET_CATEGORIES = [...new Set(FLOOR_ASSETS.map(categoryOf))];
const assetOf = (id: string) => demoFurnitureCatalog.find((asset) => asset.id === id);

// L'ÉDITEUR 2D (ticket « UNE VRAIE APPLICATION »). Le plan est posé en fond, mis à l'échelle sur une
// cote connue, et l'utilisateur trace ses murs par-dessus, puis pose portes et fenêtres : la
// maquette 3D ne dépend plus d'une lecture automatique. Tout le calcul (accrochage, étalonnage,
// conversion en bâtiment) vit dans lib/plan-trace ; ce composant ne fait que dessiner et écouter.
type Tool = "select" | "wall" | "door" | "window" | "stair" | "furniture" | "scale" | "background";
type Selection = { kind: "wall" | "opening" | "stair" | "furniture"; id: string } | null;
interface Choice { documentId: string; page?: number; cad?: boolean; label: string }
interface View { scale: number; x: number; y: number }
const SNAP_PX = 12;
const TOOLS: Array<{ id: Tool; label: string; hint: string }> = [
  { id: "select", label: "Sélection", hint: "Cliquez un mur ou une ouverture pour le modifier. Glissez le fond pour vous déplacer ; molette ou deux doigts pour zoomer." },
  { id: "wall", label: "Mur", hint: "Cliquez pour poser chaque angle du mur. Double-clic ou Échap pour terminer la suite de murs." },
  { id: "door", label: "Porte", hint: "Cliquez sur un mur à l’endroit de la porte." },
  { id: "window", label: "Fenêtre", hint: "Cliquez sur un mur à l’endroit de la fenêtre." },
  { id: "stair", label: "Escalier", hint: "Cliquez le pied de l’escalier, puis chaque changement de direction. Double-clic sur l’arrivée (ou Entrée) pour terminer." },
  { id: "furniture", label: "Meubles", hint: "Choisissez un meuble à droite, puis cliquez sur le plan pour le poser." },
  { id: "scale", label: "Mettre à l’échelle", hint: "Cliquez deux points du plan dont vous connaissez la distance (une cote, une largeur de porte)." },
  { id: "background", label: "Déplacer le fond", hint: "Glissez le plan pour l’aligner sur les murs déjà tracés." },
];
const fresh = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const metres = (value: number) => `${value.toFixed(2).replace(".", ",")} m`;
const parse = (value: string) => Number(value.replace(",", "."));

export function PlanTracer({ projectId }: { projectId: string }) {
  const ui = useTranslations();
  const router = useRouter();
  const svg = useRef<SVGSVGElement>(null);
  const [trace, setTrace] = useState<TraceDocument | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [meta, setMeta] = useState({ name: "", hasBuilding: false });
  const [levelIndex, setLevelIndex] = useState(0);
  const [tool, setTool] = useState<Tool>("select");
  const [view, setView] = useState<View>({ scale: 40, x: 40, y: 40 });
  const [draft, setDraft] = useState<Coordinate | null>(null);
  const [cursor, setCursor] = useState<{ point: Coordinate; kind: string } | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [scalePoints, setScalePoints] = useState<Coordinate[]>([]);
  const [scaleValue, setScaleValue] = useState("");
  const [exact, setExact] = useState("");
  const [thickness, setThickness] = useState(DEFAULT_WALL_THICKNESS);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"loading" | "saving" | null>("loading");
  const [dirty, setDirty] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [loadingBackground, setLoadingBackground] = useState(false);
  const [pendingAsset, setPendingAsset] = useState(FLOOR_ASSETS[0]?.id ?? "");
  const [furnitureEditable, setFurnitureEditable] = useState(true);
  const [stairPath, setStairPath] = useState<Coordinate[]>([]);
  const [assetCategory, setAssetCategory] = useState(ASSET_CATEGORIES.includes("assise") ? "assise" : ASSET_CATEGORIES[0] ?? "");
  const [assetQuery, setAssetQuery] = useState("");
  const [panelOpen, setPanelOpen] = useState(true);
  const [readingCad, setReadingCad] = useState(false);
  const [rooms, setRooms] = useState<TraceRoom[]>([]);
  const [preview, setPreview] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  // Un clic sur une cote du plan ouvre directement le champ correspondant, prêt à être retapé.
  const [focusField, setFocusField] = useState<{ field: "length" | "width"; token: number } | null>(null);
  const [preset, setPreset] = useState({ door: 1, window: 2 });
  const history = useRef<TraceDocument[]>([]);
  const drag = useRef<{ kind: "pan" | "background"; x: number; y: number; moved: boolean } | { kind: "wall"; a: Coordinate; b: Coordinate; x: number; y: number; moved: boolean } | { kind: "furniture" | "stair" | "opening"; id: string; x: number; y: number; moved: boolean } | { kind: "end"; anchor: Coordinate; moved: boolean } | null>(null);
  // Deux doigts : zoom et déplacement. `pinched` écarte le clic qui suivrait le lever des doigts.
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; x: number; y: number } | null>(null);
  const pinched = useRef(false);

  const level = trace?.levels[Math.min(levelIndex, (trace?.levels.length ?? 1) - 1)] ?? null;
  const reach = SNAP_PX / view.scale;

  const commit = useCallback((next: TraceDocument) => {
    setTrace((current) => { if (current) history.current = [...history.current.slice(-80), current]; return next; });
    setDirty(true); setCanUndo(true); setMessage("");
  }, []);
  const updateLevel = useCallback((change: (level: TraceLevel) => TraceLevel) => {
    if (!trace || !level) return;
    commit({ ...trace, levels: trace.levels.map((item) => (item.id === level.id ? change(item) : item)) });
  }, [trace, level, commit]);
  const finishStair = useCallback(() => {
    const path = stairPath; setStairPath([]);
    if (path.length < 2) return;
    const run = path.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - path[index].x, point.y - path[index].y), 0);
    if (run < 1) { setMessage(ui("Un escalier fait au moins 1 m de long.")); return; }
    const stair: TraceStair = { id: fresh("escalier"), path, width: DEFAULT_STAIR_WIDTH };
    updateLevel((item) => ({ ...item, stairs: [...(item.stairs ?? []), stair] }));
    setSelection({ kind: "stair", id: stair.id }); setTool("select");
  }, [stairPath, ui, updateLevel]);
  const undo = useCallback(() => {
    const previous = history.current.pop();
    if (previous) { setTrace(previous); setSelection(null); setDraft(null); setDirty(true); }
    setCanUndo(history.current.length > 0);
  }, []);

  const fit = useCallback((target: TraceLevel | null) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box || !target) return;
    const xs = target.walls.flatMap((wall) => [wall.start.x, wall.end.x]), ys = target.walls.flatMap((wall) => [wall.start.y, wall.end.y]);
    if (target.background) { const o = target.background.origin ?? { x: 0, y: 0 }; xs.push(o.x, o.x + target.background.width * target.background.metresPerPixel); ys.push(o.y, o.y + target.background.height * target.background.metresPerPixel); }
    if (!xs.length) { setView({ scale: 40, x: box.width / 2 - 200, y: box.height / 2 - 150 }); return; }
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const scale = Math.min(400, Math.max(2, Math.min((box.width - 80) / Math.max(1, maxX - minX), (box.height - 80) / Math.max(1, maxY - minY))));
    setView({ scale, x: (box.width - (maxX - minX) * scale) / 2 - minX * scale, y: (box.height - (maxY - minY) * scale) / 2 - minY * scale });
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`/api/projects/${projectId}/trace`).then(async (response) => {
      const body = await response.json().catch(() => null);
      if (!alive) return;
      if (!response.ok || !body?.trace) { setMessage(ui(body?.error ?? "Le tracé n’a pas pu être ouvert.")); setBusy(null); return; }
      setTrace(body.trace); setChoices(body.backgrounds ?? []); setMeta({ name: body.name ?? "", hasBuilding: Boolean(body.hasBuilding) }); setFurnitureEditable(body.furnitureEditable !== false); setRooms(Array.isArray(body.rooms) ? body.rooms : []); setBusy(null);
      requestAnimationFrame(() => fit(body.trace.levels[0] ?? null));
    }).catch(() => { if (alive) { setMessage(ui("Le tracé n’a pas pu être ouvert.")); setBusy(null); } });
    return () => { alive = false; };
  }, [projectId, fit, ui]);

  // Quitter avec un tracé non enregistré : le navigateur demande confirmation.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const toPlan = (event: { clientX: number; clientY: number }): Coordinate => {
    const box = svg.current!.getBoundingClientRect();
    return { x: (event.clientX - box.left - view.x) / view.scale, y: (event.clientY - box.top - view.y) / view.scale };
  };
  const nearestWall = (point: Coordinate): { wall: TraceWall; t: number } | null => {
    let best: { wall: TraceWall; t: number; distance: number } | null = null;
    for (const wall of level?.walls ?? []) { const p = projectOnWall(wall, point); if (p.distance <= Math.max(reach, wall.thickness / 2 + reach / 2) && (!best || p.distance < best.distance)) best = { wall, t: p.t, distance: p.distance }; }
    return best;
  };

  const addWall = (start: Coordinate, end: Coordinate) => {
    if (Math.hypot(end.x - start.x, end.y - start.y) < .05) return false;
    updateLevel((item) => ({ ...item, walls: [...item.walls, { id: fresh("mur"), start, end, thickness }] }));
    return true;
  };
  const selectTool = (next: Tool) => { setTool(next); setStairPath([]); setDraft(null); setScalePoints([]); setSelection(null); setMessage(""); };

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!level) return;
    (event.target as Element).setPointerCapture?.(event.pointerId);
    touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.current.size === 2) {
      const [a, b] = [...touches.current.values()];
      pinch.current = { distance: Math.hypot(b.x - a.x, b.y - a.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      pinched.current = true; drag.current = null; setDraft(null);
      return;
    }
    const handle = (event.target as Element).getAttribute("data-handle");
    if (tool === "select" && handle && selection?.kind === "wall") {
      const wall = level.walls.find((item) => item.id === selection.id);
      if (wall) { drag.current = { kind: "end", anchor: handle === "start" ? wall.start : wall.end, moved: false }; return; }
    }
    const furnitureId = (event.target as Element).getAttribute("data-furniture");
    if (tool === "select" && furnitureId && event.button === 0) { setSelection({ kind: "furniture", id: furnitureId }); drag.current = { kind: "furniture", id: furnitureId, x: event.clientX, y: event.clientY, moved: false }; return; }
    const stairHit = (event.target as Element).getAttribute("data-stair"), openingHit = (event.target as Element).getAttribute("data-opening");
    if (tool === "select" && (stairHit || openingHit) && event.button === 0) {
      setSelection(stairHit ? { kind: "stair", id: stairHit } : { kind: "opening", id: openingHit! });
      drag.current = { kind: stairHit ? "stair" : "opening", id: (stairHit ?? openingHit)!, x: event.clientX, y: event.clientY, moved: false }; return;
    }
    const wallHit = (event.target as Element).getAttribute("data-wall");
    if (tool === "select" && wallHit && selection?.kind === "wall" && selection.id === wallHit && event.button === 0) {
      const wall = level.walls.find((item) => item.id === wallHit);
      if (wall) { drag.current = { kind: "wall", a: wall.start, b: wall.end, x: event.clientX, y: event.clientY, moved: false }; return; }
    }
    if (tool === "background" && level.background && event.button === 0) { drag.current = { kind: "background", x: event.clientX, y: event.clientY, moved: false }; return; }
    if (tool === "select" || event.button === 1) drag.current = { kind: "pan", x: event.clientX, y: event.clientY, moved: false };
  };
  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!level) return;
    if (touches.current.has(event.pointerId)) touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch.current && touches.current.size >= 2) {
      const [a, b] = [...touches.current.values()], box = svg.current!.getBoundingClientRect();
      const distance = Math.hypot(b.x - a.x, b.y - a.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, before = pinch.current;
      if (distance > 8 && before.distance > 8) zoomAt(x - box.left, y - box.top, distance / before.distance);
      setView((current) => ({ ...current, x: current.x + x - before.x, y: current.y + y - before.y }));
      pinch.current = { distance, x, y };
      return;
    }
    const raw = toPlan(event), active = drag.current;
    if (active?.kind === "wall") {
      // Le mur sélectionné se déplace d'un bloc ; les murs qui partagent ses angles suivent.
      const dx = (event.clientX - active.x) / view.scale, dy = (event.clientY - active.y) / view.scale;
      if (!active.moved && Math.hypot(dx, dy) * view.scale < 4) return;
      if (!active.moved && trace) { history.current = [...history.current.slice(-80), trace]; setCanUndo(true); }
      const near = (p: Coordinate, q: Coordinate) => Math.hypot(p.x - q.x, p.y - q.y) < .002;
      const shift = (p: Coordinate) => (near(p, active.a) || near(p, active.b) ? { x: p.x + dx, y: p.y + dy } : p);
      drag.current = { kind: "wall", a: { x: active.a.x + dx, y: active.a.y + dy }, b: { x: active.b.x + dx, y: active.b.y + dy }, x: event.clientX, y: event.clientY, moved: true };
      setTrace((current) => current && ({ ...current, levels: current.levels.map((item) => (item.id !== level.id ? item : { ...item, walls: item.walls.map((wall) => ({ ...wall, start: shift(wall.start), end: shift(wall.end) })) })) }));
      setDirty(true);
      return;
    }
    if (active?.kind === "stair" || active?.kind === "opening") {
      const dx = event.clientX - active.x, dy = event.clientY - active.y;
      if (!active.moved && Math.hypot(dx, dy) < 4) return;
      if (!active.moved && trace) { history.current = [...history.current.slice(-80), trace]; setCanUndo(true); }
      drag.current = { ...active, x: event.clientX, y: event.clientY, moved: true };
      // Un escalier suit le pointeur ; une ouverture glisse le long de son mur, ou passe sur le mur visé.
      const near = active.kind === "opening" ? nearestWall(raw) : null;
      setTrace((current) => current && ({ ...current, levels: current.levels.map((item) => (item.id !== level.id ? item : active.kind === "stair"
        ? { ...item, stairs: (item.stairs ?? []).map((stair) => (stair.id === active.id ? { ...stair, path: stair.path.map((point) => ({ x: point.x + dx / view.scale, y: point.y + dy / view.scale })) } : stair)) }
        : { ...item, openings: item.openings.map((opening) => {
          if (opening.id !== active.id || !near) return opening;
          const length = wallLength(near.wall), half = opening.width / 2 / length;
          return length > opening.width ? { ...opening, wallId: near.wall.id, t: Math.min(1 - half, Math.max(half, near.t)) } : opening;
        }) })) }));
      setDirty(true);
      return;
    }
    if (active?.kind === "furniture") {
      const dx = event.clientX - active.x, dy = event.clientY - active.y;
      if (!active.moved && Math.hypot(dx, dy) < 4) return;
      if (!active.moved && trace) { history.current = [...history.current.slice(-80), trace]; setCanUndo(true); }
      drag.current = { ...active, x: event.clientX, y: event.clientY, moved: true };
      setTrace((current) => current && ({ ...current, levels: current.levels.map((item) => (item.id !== level.id ? item : { ...item, furniture: (item.furniture ?? []).map((piece) => (piece.id === active.id ? { ...piece, position: { x: piece.position.x + dx / view.scale, y: piece.position.y + dy / view.scale } } : piece)) })) }));
      setDirty(true);
      return;
    }
    if (active?.kind === "background") {
      const dx = event.clientX - active.x, dy = event.clientY - active.y;
      if (!active.moved && Math.hypot(dx, dy) < 4) return;
      if (!active.moved && trace) { history.current = [...history.current.slice(-80), trace]; setCanUndo(true); }
      drag.current = { kind: "background", x: event.clientX, y: event.clientY, moved: true };
      setTrace((current) => current && ({ ...current, levels: current.levels.map((item) => (item.id !== level.id || !item.background ? item : { ...item, background: { ...item.background, origin: { x: (item.background.origin?.x ?? 0) + dx / view.scale, y: (item.background.origin?.y ?? 0) + dy / view.scale } } })) }));
      setDirty(true);
      return;
    }
    if (active?.kind === "pan") {
      const dx = event.clientX - active.x, dy = event.clientY - active.y;
      if (!active.moved && Math.hypot(dx, dy) < 4) return;
      drag.current = { kind: "pan", x: event.clientX, y: event.clientY, moved: true };
      setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
      return;
    }
    if (active?.kind === "end") {
      // Les murs qui partagent cet angle le suivent : un angle reste un angle.
      const anchor = active.anchor, shared = (p: Coordinate) => Math.hypot(p.x - anchor.x, p.y - anchor.y) < .002;
      const others = level.walls.filter((wall) => !shared(wall.start) && !shared(wall.end));
      const target = snapPoint(raw, others, reach).point;
      if (!active.moved && trace) { history.current = [...history.current.slice(-80), trace]; setCanUndo(true); }
      drag.current = { kind: "end", anchor: target, moved: true };
      setTrace((current) => current && ({ ...current, levels: current.levels.map((item) => (item.id !== level.id ? item : { ...item, walls: item.walls.map((wall) => ({ ...wall, start: shared(wall.start) ? target : wall.start, end: shared(wall.end) ? target : wall.end })) })) }));
      setDirty(true);
      return;
    }
    if (tool === "wall") setCursor(snapPoint(raw, level.walls, reach, draft ?? undefined));
    else if (tool === "stair") setCursor(snapPoint(raw, [], reach, stairPath[stairPath.length - 1]));
    else if (tool === "furniture") setCursor({ point: raw, kind: "free" });
    else if (tool === "door" || tool === "window") { const near = nearestWall(raw); setCursor(near ? { point: pointOnWall(near.wall, near.t), kind: "wall" } : { point: raw, kind: "free" }); }
    else if (tool === "scale") setCursor({ point: raw, kind: "free" });
    else setCursor(null);
  };
  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!level) return;
    touches.current.delete(event.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    if (pinched.current) { if (touches.current.size === 0) pinched.current = false; drag.current = null; return; }
    const active = drag.current; drag.current = null;
    if (active?.moved) { if (active.kind === "end" || active.kind === "wall") updateDegenerate(); return; }
    if (event.button !== 0) return;
    {
      // CLIQUER UNE COTE, C'EST LA MODIFIER — quel que soit l'outil en cours : le mur ou l'ouverture
      // est sélectionné et son champ de dimension est prêt à recevoir la nouvelle valeur.
      const dimWall = (event.target as Element).getAttribute("data-dim"), dimOpening = (event.target as Element).getAttribute("data-dim-opening");
      if (dimWall || dimOpening) {
        setTool("select"); setDraft(null); setStairPath([]); setScalePoints([]); setPanelOpen(true);
        setSelection(dimWall ? { kind: "wall", id: dimWall } : { kind: "opening", id: dimOpening! });
        setFocusField((previous) => ({ field: dimWall ? "length" : "width", token: (previous?.token ?? 0) + 1 }));
        return;
      }
    }
    const raw = toPlan(event);
    if (tool === "select") {
      const openingId = (event.target as Element).getAttribute("data-opening"), wallId = (event.target as Element).getAttribute("data-wall");
      const stairId = (event.target as Element).getAttribute("data-stair"), pieceId = (event.target as Element).getAttribute("data-furniture");
      setSelection(pieceId ? { kind: "furniture", id: pieceId } : stairId ? { kind: "stair", id: stairId } : openingId ? { kind: "opening", id: openingId } : wallId ? { kind: "wall", id: wallId } : null);
      return;
    }
    if (tool === "wall") {
      const snapped = snapPoint(raw, level.walls, reach, draft ?? undefined).point;
      if (!draft) { setDraft(snapped); return; }
      if (addWall(draft, snapped)) setDraft(snapped);
      return;
    }
    if (tool === "door" || tool === "window") {
      const near = nearestWall(raw);
      if (!near) { setMessage(ui("Cliquez directement sur un mur.")); return; }
      const chosen = OPENING_PRESETS[tool][preset[tool]] ?? DEFAULT_OPENING[tool];
      const opening: TraceOpening = { id: fresh(tool === "door" ? "porte" : "fenetre"), wallId: near.wall.id, type: tool, t: near.t, width: chosen.width, height: chosen.height, sill: chosen.sill };
      const length = wallLength(near.wall), half = opening.width / 2 / length;
      // Posée trop près d'un angle, l'ouverture glisse juste assez pour tenir dans le mur.
      if (length > opening.width + .02) opening.t = Math.min(1 - half, Math.max(half, opening.t));
      const roomUnder = near.wall.height ?? level.height;
      if (opening.sill + opening.height > roomUnder) { opening.sill = Math.min(opening.sill, Math.max(0, roomUnder - .5)); opening.height = Math.max(.2, roomUnder - opening.sill - .05); }
      if (!openingFits(opening, { ...level, openings: [...level.openings, opening] })) { setMessage(ui("Pas assez de place ici pour cette ouverture : le mur est trop court ou une autre ouverture s’y trouve déjà.")); return; }
      updateLevel((item) => ({ ...item, openings: [...item.openings, opening] }));
      // L'outil reste actif : on pose plusieurs portes ou fenêtres à la suite, Échap pour finir.
      return;
    }
    if (tool === "stair") {
      // Chaque clic ajoute un point de la montée (un par changement de direction) ; double-clic ou Entrée termine.
      const point = snapPoint(raw, [], reach, stairPath[stairPath.length - 1]).point;
      if (stairPath.length && Math.hypot(point.x - stairPath[stairPath.length - 1].x, point.y - stairPath[stairPath.length - 1].y) < .3) return;
      if (stairPath.length < 5) setStairPath([...stairPath, point]);
      return;
    }
    if (tool === "furniture") {
      if (!assetOf(pendingAsset)) return;
      const piece: TraceFurniture = { id: fresh("meuble"), assetId: pendingAsset, position: raw, rotation: 0, scale: { x: 1, y: 1 } };
      updateLevel((item) => ({ ...item, furniture: [...(item.furniture ?? []), piece] }));
      return;
    }
    if (tool === "scale") {
      if (!level.background) { setMessage(ui("Choisissez d’abord un plan en fond.")); return; }
      setScalePoints((points) => (points.length >= 2 ? [raw] : [...points, raw]));
    }
  };
  // Un angle ramené sur l'autre extrémité du même mur : le mur n'existe plus.
  const updateDegenerate = () => setTrace((current) => current && ({ ...current, levels: current.levels.map((item) => {
    const walls = item.walls.filter((wall) => wallLength(wall) >= .05), kept = new Set(walls.map((wall) => wall.id));
    return walls.length === item.walls.length ? item : { ...item, walls, openings: item.openings.filter((opening) => kept.has(opening.wallId)) };
  }) }));
  const onWheel = (event: React.WheelEvent<SVGSVGElement>) => {
    const box = svg.current!.getBoundingClientRect(), px = event.clientX - box.left, py = event.clientY - box.top;
    zoomAt(px, py, event.deltaY < 0 ? 1.15 : 1 / 1.15);
  };
  const zoomAt = (px: number, py: number, factor: number) => setView((current) => {
    const scale = Math.min(800, Math.max(1.5, current.scale * factor)), ratio = scale / current.scale;
    return { scale, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio };
  });
  const zoomButton = (factor: number) => { const box = svg.current?.getBoundingClientRect(); if (box) zoomAt(box.width / 2, box.height / 2, factor); };

  const removeSelection = useCallback(() => {
    if (!selection) return;
    updateLevel((item) => (selection.kind === "stair" ? { ...item, stairs: (item.stairs ?? []).filter((stair) => stair.id !== selection.id) }
      : selection.kind === "furniture" ? { ...item, furniture: (item.furniture ?? []).filter((piece) => piece.id !== selection.id) }
      : selection.kind === "opening" ? { ...item, openings: item.openings.filter((opening) => opening.id !== selection.id) }
      : { ...item, walls: item.walls.filter((wall) => wall.id !== selection.id), openings: item.openings.filter((opening) => opening.wallId !== selection.id) }));
    setSelection(null);
  }, [selection, updateLevel]);

  const duplicateSelection = useCallback(() => {
    if (!selection || !level) return;
    if (selection.kind === "furniture") {
      const piece = level.furniture?.find((item) => item.id === selection.id);
      if (!piece) return;
      const copy = { ...piece, id: fresh("meuble"), position: { x: piece.position.x + .5, y: piece.position.y + .5 } };
      updateLevel((item) => ({ ...item, furniture: [...(item.furniture ?? []), copy] })); setSelection({ kind: "furniture", id: copy.id });
    } else if (selection.kind === "wall") {
      const wall = level.walls.find((item) => item.id === selection.id);
      if (!wall) return;
      const copy = { ...wall, id: fresh("mur"), start: { x: wall.start.x + .5, y: wall.start.y + .5 }, end: { x: wall.end.x + .5, y: wall.end.y + .5 } };
      updateLevel((item) => ({ ...item, walls: [...item.walls, copy] })); setSelection({ kind: "wall", id: copy.id });
    }
  }, [selection, level, updateLevel]);
  const nudge = useCallback((dx: number, dy: number) => {
    if (selection?.kind !== "furniture") return false;
    updateLevel((item) => ({ ...item, furniture: (item.furniture ?? []).map((piece) => (piece.id === selection.id ? { ...piece, position: { x: piece.position.x + dx, y: piece.position.y + dy } } : piece)) }));
    return true;
  }, [selection, updateLevel]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = ["INPUT", "SELECT", "TEXTAREA"].includes((event.target as Element)?.tagName ?? "");
      if (event.key === "Escape") { setStairPath([]); setDraft(null); setScalePoints([]); if (!typing) setSelection(null); return; }
      if (typing) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); undo(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") { event.preventDefault(); duplicateSelection(); return; }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const step = event.shiftKey ? .5 : .05, arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (arrows[event.key] && nudge(...arrows[event.key])) { event.preventDefault(); return; }
      const shortcut = ({ v: "select", m: "wall", p: "door", f: "window", e: "stair", b: "furniture" } as Record<string, Tool>)[event.key.toLowerCase()];
      if (shortcut && (shortcut !== "furniture" || furnitureEditable)) { setTool(shortcut); setStairPath([]); setDraft(null); setScalePoints([]); if (shortcut !== "select") setSelection(null); return; }
      if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); removeSelection(); return; }
      if (event.key === "Enter") { setDraft(null); finishStair(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, removeSelection, finishStair, duplicateSelection, nudge, furnitureEditable]);

  const placeExact = () => {
    const length = parse(exact);
    if (!draft || !cursor || !(length >= .05)) return;
    const dx = cursor.point.x - draft.x, dy = cursor.point.y - draft.y, norm = Math.hypot(dx, dy);
    if (norm < 1e-6) { setMessage(ui("Indiquez d’abord la direction du mur avec la souris.")); return; }
    const end = { x: draft.x + (dx / norm) * length, y: draft.y + (dy / norm) * length };
    if (addWall(draft, end)) { setDraft(end); setExact(""); }
  };
  const applyScale = () => {
    const real = parse(scaleValue);
    if (!level || scalePoints.length !== 2 || !(real > 0)) { setMessage(ui("Indiquez la distance réelle entre les deux points, en mètres.")); return; }
    const next = calibrateLevel(level, scalePoints[0], scalePoints[1], real);
    updateLevel(() => next); setScalePoints([]); setScaleValue(""); setTool("wall");
    requestAnimationFrame(() => fit(next));
  };
  const chooseBackground = (value: string) => {
    if (!level) return;
    if (!value) { updateLevel((item) => ({ ...item, background: undefined })); return; }
    const choice = choices[Number(value)];
    if (!choice) return;
    const place = (width: number, height: number, widthMetres?: number) => {
      // Une planche CAO arrive À L'ÉCHELLE (unités du fichier). Un PDF ou une image est affiché sur
      // 20 m de large en attendant l'étalonnage : une taille de travail, pas une mesure.
      const background: TraceBackground = { documentId: choice.documentId, ...(choice.page ? { page: choice.page } : {}), ...(choice.cad ? { cad: true } : {}), label: choice.label, width, height,
        metresPerPixel: (widthMetres ?? 20) / width, calibrated: Boolean(widthMetres), opacity: .75 };
      const next = { ...level, background };
      updateLevel(() => next); setTool(widthMetres ? "wall" : "scale"); setLoadingBackground(false); requestAnimationFrame(() => fit(next));
    };
    const fail = (text?: string) => { setLoadingBackground(false); setMessage(ui(text ?? "Ce plan n’a pas pu être affiché.")); };
    setLoadingBackground(true); setMessage("");
    // L'image est demandée une fois ici (taille, et échelle d'une planche CAO dans les en-têtes) ;
    // l'affichage relit ensuite la même adresse dans le cache du navigateur.
    fetch(backgroundUrl(projectId, choice)).then(async (response) => {
      if (!response.ok) { fail((await response.json().catch(() => null))?.error); return; }
      const widthMetres = Number(response.headers.get("X-Extent-Width-M")), blob = await response.blob(), url = URL.createObjectURL(blob);
      const image = new Image();
      image.onload = () => { URL.revokeObjectURL(url); place(image.naturalWidth, image.naturalHeight, choice.cad && widthMetres > 0 ? widthMetres : undefined); };
      image.onerror = () => { URL.revokeObjectURL(url); fail(); };
      image.src = url;
    }).catch(() => fail());
  };
  // REPRENDRE CE QUE LE FICHIER MESURE : les murs et ouvertures lus localement dans la planche CAO ou
  // dans la page PDF vectorielle, posés sur le fond. Aucune IA ; tout se corrige ensuite à la main.
  const readFileWalls = async () => {
    const background = level?.background;
    if (!level || !background) return;
    if (level.walls.length > 0 && !window.confirm(ui("Remplacer les murs et ouvertures de ce niveau par ceux lus dans le fichier ?"))) return;
    setReadingCad(true); setMessage("");
    const response = await fetch(`/api/projects/${projectId}/documents/${background.documentId}${background.cad ? "?murs=1" : `/geometrie?page=${background.page ?? 1}`}`).catch(() => null);
    const body = await response?.json().catch(() => null);
    setReadingCad(false);
    if (!response?.ok || !Array.isArray(body?.walls)) { setMessage(ui(body?.error ?? "Les murs de ce fichier n’ont pas pu être lus.")); return; }
    if (body.walls.length === 0) { setMessage(ui("Aucun mur n’a été reconnu dans ce dessin : tracez-les par-dessus le plan.")); return; }
    // L'échelle du repère lu : celle de l'image CAO, ou celle que la page PDF tire de son cartouche et de ses cotes.
    const readScale: number = background.cad ? body.metresPerPixel : (body.page.width * body.scale.metresPerPoint) / background.width;
    const adopt = !background.calibrated && readScale > 0 && (background.cad || body.scale?.verified === true);
    const scale = adopt ? readScale : background.metresPerPixel, ratio = readScale > 0 ? scale / readScale : 1, origin = background.origin ?? { x: 0, y: 0 };
    const place = (point: Coordinate) => ({ x: origin.x + point.x * ratio, y: origin.y + point.y * ratio });
    const stamp = fresh("lu"), id = (value: string) => `${stamp}-${value}`.slice(0, 80);
    const walls: TraceWall[] = body.walls.map((wall: TraceWall) => ({ id: id(wall.id), start: place(wall.start), end: place(wall.end), thickness: Math.min(1.5, Math.max(.03, wall.thickness * ratio)) }));
    type Read = { id: string; wallId?: string; hostWallId?: string; type?: "door" | "window"; t?: number; positionOnWall?: number; width: number; height?: number; sill?: number };
    const openings: TraceOpening[] = (body.openings ?? []).map((opening: Read) => {
      // Un plan PDF ne dit pas si une interruption est une porte ou une fenêtre : jusqu'à 1,05 m, une porte.
      const type = opening.type ?? (opening.width * ratio <= 1.05 ? "door" : "window");
      return { id: id(opening.id), wallId: id(opening.wallId ?? opening.hostWallId ?? ""), type, t: Math.min(1, Math.max(0, opening.t ?? opening.positionOnWall ?? .5)), width: opening.width * ratio,
        height: Math.min(opening.height ?? DEFAULT_OPENING[type].height, level.height - .1), sill: opening.sill ?? DEFAULT_OPENING[type].sill };
    }).filter((opening: TraceOpening) => walls.some((wall) => wall.id === opening.wallId) && opening.width >= .2);
    updateLevel((item) => ({ ...item, background: item.background && adopt ? { ...item.background, metresPerPixel: scale, calibrated: true } : item.background, walls, openings }));
    setSelection(null); setTool("select");
    setMessage(`${walls.length} ${ui("murs et")} ${openings.length} ${ui("ouvertures lus dans le fichier. Vérifiez-les sur le plan et corrigez ce qui doit l’être.")}${!background.cad && !background.calibrated && !adopt ? ` ${ui("L’échelle du plan n’a pas pu être confirmée : mettez-le à l’échelle.")}` : ""}`);
  };
  // LA PLANCHE AVEC CARTOUCHE : le même tracé, mis en page à l'échelle. L'impression du navigateur en
  // fait un PDF vectoriel (« Enregistrer au format PDF », taille réelle) ; le SVG se télécharge aussi.
  const block: TitleBlock = trace?.titleBlock ?? {};
  // Le cartouche n'est pas de la géométrie : le modifier ne périme pas les noms et surfaces des pièces.
  const setBlock = (patch: Partial<TitleBlock>) => { if (trace) setTrace({ ...trace, titleBlock: { ...block, ...patch } }); };
  const sheet = useMemo(() => (sheetOpen && trace ? planSheet(trace, dirty ? [] : rooms, { project: meta.name, ...trace.titleBlock }, (assetId) => assetOf(assetId)?.nominalDimensions) : null), [sheetOpen, trace, rooms, dirty, meta.name]);
  const printSheet = () => {
    if (!sheet) return;
    const popup = window.open("", "_blank");
    if (!popup) { setMessage(ui("Autorisez les fenêtres pour imprimer la planche, ou téléchargez-la en SVG.")); return; }
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${(meta.name || "Plan").replace(/[<>&]/g, "")}</title><style>@page{size:${sheet.width}mm ${sheet.height}mm;margin:0}html,body{margin:0;background:#fff}svg{display:block;width:${sheet.width}mm;height:${sheet.height}mm}</style></head><body>${sheet.svg}</body></html>`);
    popup.document.close(); popup.focus(); setTimeout(() => popup.print(), 400);
  };
  const downloadSheet = () => {
    if (!sheet) return;
    const url = URL.createObjectURL(new Blob([sheet.svg], { type: "image/svg+xml" })), link = document.createElement("a");
    link.href = url; link.download = `plan-${(meta.name || "projet").replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40)}-${sheet.format}-1-${sheet.scale}.svg`; link.click(); URL.revokeObjectURL(url);
  };
  const downloadSurvey = () => {
    if (!trace) return;
    const csv = quantitySurvey(trace, dirty ? [] : rooms).map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" })), link = document.createElement("a");
    link.href = url; link.download = `metre-${(meta.name || "projet").replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40)}.csv`; link.click(); URL.revokeObjectURL(url);
  };
  const addLevel = (copy: boolean) => {
    if (!trace || !level) return;
    const id = fresh("niveau"), ids = new Map(level.walls.map((wall) => [wall.id, fresh("mur")]));
    const next: TraceLevel = { id, name: `${ui("Étage")} ${trace.levels.length}`, height: copy ? level.height : DEFAULT_LEVEL_HEIGHT,
      walls: copy ? level.walls.map((wall) => ({ ...wall, id: ids.get(wall.id)! })) : [], openings: [] };
    commit({ ...trace, levels: [...trace.levels, next] }); setLevelIndex(trace.levels.length); setSelection(null); setDraft(null);
  };
  const removeLevel = () => {
    if (!trace || !level || trace.levels.length < 2) return;
    if (!window.confirm(ui("Supprimer ce niveau et tout ce qui y est tracé ?"))) return;
    commit({ ...trace, levels: trace.levels.filter((item) => item.id !== level.id) }); setLevelIndex(0); setSelection(null);
  };
  const save = async () => {
    if (!trace) return;
    setBusy("saving"); setMessage("");
    const response = await fetch(`/api/projects/${projectId}/trace`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trace }) }).catch(() => null);
    const body = await response?.json().catch(() => null);
    if (!response?.ok) { setBusy(null); setMessage(ui(body?.error ?? "La maquette n’a pas pu être créée. Réessayez.")); return; }
    setDirty(false);
    router.push(`/projets/${projectId}`); router.refresh();
  };

  const selectedWall = selection?.kind === "wall" ? level?.walls.find((wall) => wall.id === selection.id) : undefined;
  const selectedOpening = selection?.kind === "opening" ? level?.openings.find((opening) => opening.id === selection.id) : undefined;
  const selectedStair = selection?.kind === "stair" ? level?.stairs?.find((stair) => stair.id === selection.id) : undefined;
  const selectedPiece = selection?.kind === "furniture" ? level?.furniture?.find((piece) => piece.id === selection.id) : undefined;
  const patchPiece = (patch: Partial<TraceFurniture>) => selectedPiece && updateLevel((item) => ({ ...item, furniture: (item.furniture ?? []).map((piece) => (piece.id === selectedPiece.id ? { ...piece, ...patch } : piece)) }));
  const unfit = useMemo(() => new Set((level?.openings ?? []).filter((opening) => level && !openingFits(opening, level)).map((opening) => opening.id)), [level]);
  const totals = useMemo(() => ({ walls: trace?.levels.reduce((sum, item) => sum + item.walls.length, 0) ?? 0, openings: trace?.levels.reduce((sum, item) => sum + item.openings.length, 0) ?? 0,
    furniture: trace?.levels.reduce((sum, item) => sum + (item.furniture?.length ?? 0), 0) ?? 0, stairs: trace?.levels.reduce((sum, item) => sum + (item.stairs?.length ?? 0), 0) ?? 0 }), [trace]);
  const needsScale = Boolean(level?.background && !level.background.calibrated);
  const px = 1 / view.scale;
  const gridStep = view.scale >= 25 ? 1 : view.scale >= 6 ? 5 : 10;
  const patchWall = (patch: Partial<TraceWall>) => selectedWall && updateLevel((item) => ({ ...item, walls: item.walls.map((wall) => (wall.id === selectedWall.id ? { ...wall, ...patch } : wall)) }));
  const patchOpening = (patch: Partial<TraceOpening>) => selectedOpening && updateLevel((item) => ({ ...item, openings: item.openings.map((opening) => (opening.id === selectedOpening.id ? { ...opening, ...patch } : opening)) }));
  // CHANGER LA LONGUEUR D'UN MUR SANS OUVRIR LE PLAN : l'angle d'arrivée se déplace, les murs d'équerre
  // qui y aboutissent se décalent avec lui, et ceux qui les prolongent s'allongent ou raccourcissent.
  // Un rectangle dont on retape un côté reste un rectangle.
  const setWallLength = (value: string) => {
    const length = parse(value);
    if (!selectedWall || !(length >= .05) || length > 500) return;
    const current = wallLength(selectedWall), ux = (selectedWall.end.x - selectedWall.start.x) / current, uy = (selectedWall.end.y - selectedWall.start.y) / current;
    const dx = ux * (length - current), dy = uy * (length - current), same = (p: Coordinate, q: Coordinate) => Math.hypot(p.x - q.x, p.y - q.y) < .002;
    const moved: Coordinate[] = [selectedWall.end];
    for (const wall of level?.walls ?? []) {
      if (wall.id === selectedWall.id) continue;
      const far = same(wall.start, selectedWall.end) ? wall.end : same(wall.end, selectedWall.end) ? wall.start : null, size = wallLength(wall);
      // D'équerre (à 15° près) : le mur voisin se décale d'un bloc, son autre extrémité part avec lui.
      if (far && size > 0 && Math.abs(((wall.end.x - wall.start.x) * ux + (wall.end.y - wall.start.y) * uy) / size) < .26 && !same(far, selectedWall.start)) moved.push(far);
    }
    const shift = (p: Coordinate) => (moved.some((q) => same(p, q)) ? { x: p.x + dx, y: p.y + dy } : p);
    updateLevel((item) => ({ ...item, walls: item.walls.map((wall) => (wall.id === selectedWall.id ? { ...wall, end: shift(wall.end) } : { ...wall, start: shift(wall.start), end: shift(wall.end) })).filter((wall) => wallLength(wall) >= .05) }));
  };

  if (busy === "loading") return <div className={styles.loading} role="status">{ui("Ouverture du tracé…")}</div>;
  if (!trace || !level) return <div className={styles.loading}><p>{message || ui("Le tracé n’a pas pu être ouvert.")}</p><Link className="button button-secondary" href={`/projets/${projectId}`}>{ui("← Retour au projet")}</Link></div>;

  const hint = needsScale && tool !== "scale" ? ui("Ce plan n’est pas encore à l’échelle : choisissez « Mettre à l’échelle » et cliquez deux points dont vous connaissez la distance.") : ui(TOOLS.find((item) => item.id === tool)!.hint);
  return <div className={styles.shell}>
    <header className={styles.top}>
      <Link className={styles.back} href={`/projets/${projectId}`} aria-label={ui("Retour au projet")}>←</Link>
      <div className={styles.title}><span>{ui("Tracer le plan")}</span><strong>{meta.name}</strong></div>
      <div className={styles.levels} role="tablist" aria-label={ui("Niveaux")}>
        {trace.levels.map((item, index) => <button key={item.id} type="button" role="tab" aria-selected={index === levelIndex} className={index === levelIndex ? styles.levelOn : styles.level} onClick={() => { setLevelIndex(index); setSelection(null); setDraft(null); setScalePoints([]); requestAnimationFrame(() => fit(item)); }}>{item.name}</button>)}
        <button type="button" className={styles.level} onClick={() => addLevel(true)} title={ui("Ajouter un étage en reprenant les murs de ce niveau")}>{ui("+ Étage")}</button>
      </div>
      <div className={styles.actions}>
        <button type="button" className={preview ? "button button-primary" : "button button-secondary"} aria-pressed={preview} onClick={() => setPreview((open) => !open)} data-action="toggle-preview">{preview ? ui("Masquer la 3D") : ui("Voir en 3D")}</button>
        <button type="button" className="button button-secondary" onClick={undo} disabled={!canUndo} title={ui("Annuler la dernière action (Ctrl+Z)")}>{ui("Annuler")}</button>
        <button type="button" className="button button-primary" onClick={save} disabled={busy === "saving" || totals.walls === 0} data-action="trace-save">{busy === "saving" ? ui("Création de la maquette…") : meta.hasBuilding ? ui("Mettre à jour la maquette 3D ↗") : ui("Créer la maquette 3D ↗")}</button>
      </div>
    </header>
    <div className={styles.body}>
      <nav className={styles.tools} aria-label={ui("Outils de tracé")}>
        {TOOLS.filter((item) => item.id !== "furniture" || furnitureEditable).map((item) => <button key={item.id} type="button" data-tool={item.id} aria-pressed={tool === item.id} className={tool === item.id ? styles.toolOn : styles.tool} onClick={() => selectTool(item.id)} disabled={(item.id === "scale" || item.id === "background") && !level.background}>{ui(item.label)}</button>)}
        <div className={styles.zoom}>
          <button type="button" className={styles.tool} onClick={() => zoomButton(1.3)} aria-label={ui("Zoom avant")}>+</button>
          <button type="button" className={styles.tool} onClick={() => zoomButton(1 / 1.3)} aria-label={ui("Zoom arrière")}>−</button>
          <button type="button" className={styles.tool} onClick={() => fit(level)}>{ui("Recentrer")}</button>
        </div>
      </nav>
      <div className={styles.stage}>
        <p className={needsScale && tool !== "scale" ? styles.hintWarn : styles.hint} role="status">{message || hint}</p>
        {/* LE PARCOURS : cinq étapes cochées au fur et à mesure ; un clic ouvre le bon outil. */}
        {preview && <div className={styles.preview} data-testid="trace-preview"><TracePreview3D trace={trace} activeLevelId={level.id} /></div>}
        <ol className={styles.steps} aria-label={ui("Étapes du tracé")}>
          {([
            { done: Boolean(level.background), label: "Plan en fond", go: () => document.querySelector<HTMLSelectElement>("[data-field=background]")?.focus(), optional: true },
            { done: !level.background || level.background.calibrated, label: "À l’échelle", go: () => level.background && selectTool("scale") },
            { done: level.walls.length >= 3, label: "Murs", go: () => selectTool("wall") },
            { done: level.openings.length > 0, label: "Portes et fenêtres", go: () => selectTool("door") },
            { done: totals.furniture > 0, label: "Meubles", go: () => furnitureEditable && selectTool("furniture"), optional: true },
          ]).map((step, index) => <li key={step.label}><button type="button" className={step.done ? styles.stepDone : styles.step} onClick={step.go}><span aria-hidden="true">{step.done ? "✓" : index + 1}</span>{ui(step.label)}</button></li>)}
        </ol>
        <svg ref={svg} className={styles.canvas} data-tool={tool} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={(event) => { touches.current.delete(event.pointerId); pinch.current = null; drag.current = null; if (touches.current.size === 0) pinched.current = false; }} onPointerLeave={() => setCursor(null)} onWheel={onWheel} onDoubleClick={() => { setDraft(null); if (tool === "stair") finishStair(); }} onContextMenu={(event) => { event.preventDefault(); setDraft(null); }}>
          <defs>
            <marker id="trace-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" className={styles.stairHead} /></marker>
            <pattern id="trace-grid" width={gridStep} height={gridStep} patternUnits="userSpaceOnUse"><path d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`} fill="none" className={styles.grid} strokeWidth={px} /></pattern>
          </defs>
          <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
            <rect x={-2000} y={-2000} width={4000} height={4000} fill="url(#trace-grid)" />
            {level.background && <image href={backgroundUrl(projectId, level.background)} x={level.background.origin?.x ?? 0} y={level.background.origin?.y ?? 0} width={level.background.width * level.background.metresPerPixel} height={level.background.height * level.background.metresPerPixel} opacity={level.background.opacity ?? .75} preserveAspectRatio="none" style={{ pointerEvents: "none" }} />}
            {!dirty && view.scale >= 9 && rooms.filter((room) => room.levelId === level.id).map((room, index) => {
              const cx = room.polygon.reduce((sum, point) => sum + point.x, 0) / room.polygon.length, cy = room.polygon.reduce((sum, point) => sum + point.y, 0) / room.polygon.length;
              return <g key={index} style={{ pointerEvents: "none" }}>
                <polygon points={room.polygon.map((point) => `${point.x},${point.y}`).join(" ")} className={styles.room} />
                <text x={cx} y={cy} fontSize={12 * px} textAnchor="middle" className={styles.roomLabel}>{room.name}</text>
                <text x={cx} y={cy + 15 * px} fontSize={11 * px} textAnchor="middle" className={styles.roomArea}>{room.area.toFixed(1).replace(".", ",")} m²</text>
              </g>;
            })}
            {level.walls.map((wall) => {
              const on = selection?.kind === "wall" && selection.id === wall.id, mid = pointOnWall(wall, .5);
              return <g key={wall.id}>
                <line data-wall={wall.id} x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} strokeWidth={Math.max(wall.thickness, 3 * px)} className={on ? styles.wallOn : styles.wall} />
                {(on || view.scale >= 14) && <text data-dim={wall.id} x={mid.x} y={mid.y - wall.thickness / 2 - 5 * px} fontSize={11 * px} textAnchor="middle" className={styles.dim}><title>{ui("Cliquez pour modifier cette longueur")}</title>{metres(wallLength(wall))}</text>}
              </g>;
            })}
            {level.openings.map((opening) => {
              const wall = level.walls.find((item) => item.id === opening.wallId);
              if (!wall) return null;
              const half = opening.width / 2 / wallLength(wall), a = pointOnWall(wall, Math.max(0, opening.t - half)), b = pointOnWall(wall, Math.min(1, opening.t + half));
              const on = selection?.kind === "opening" && selection.id === opening.id;
              const centre = pointOnWall(wall, opening.t);
              return <g key={opening.id}>
                <line data-opening={opening.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={Math.max(wall.thickness * 1.15, 5 * px)}
                className={unfit.has(opening.id) ? styles.openingBad : opening.type === "door" ? styles.door : styles.window} strokeOpacity={on ? 1 : .9} strokeDasharray={on ? `${6 * px} ${3 * px}` : undefined} />
                {(on || view.scale >= 28) && <text data-dim-opening={opening.id} x={centre.x} y={centre.y + wall.thickness / 2 + 13 * px} fontSize={10 * px} textAnchor="middle" className={styles.dimOpening}><title>{ui("Cliquez pour modifier cette largeur")}</title>{Math.round(opening.width * 100)} × {Math.round(opening.height * 100)}</text>}
              </g>;
            })}
            {(level.stairs ?? []).map((stair) => {
              const on = selection?.kind === "stair" && selection.id === stair.id, half = stair.width / 2;
              return <g key={stair.id}>
                {stair.path.slice(1).map((b, leg) => {
                  const a = stair.path[leg], length = Math.hypot(b.x - a.x, b.y - a.y);
                  if (length < 1e-6) return null;
                  const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length, count = Math.max(1, Math.round(length / .27));
                  const corner = (d: number, side: number): [number, number] => [a.x + ux * d - uy * half * side, a.y + uy * d + ux * half * side];
                  return <g key={leg}>
                    <polygon data-stair={stair.id} points={[corner(0, 1), corner(length, 1), corner(length, -1), corner(0, -1)].map((point) => point.join(",")).join(" ")} className={on ? styles.stairOn : styles.stair} strokeWidth={1.5 * px} />
                    {Array.from({ length: count - 1 }, (_, index) => { const d = ((index + 1) * length) / count, [x1, y1] = corner(d, 1), [x2, y2] = corner(d, -1); return <line key={index} x1={x1} y1={y1} x2={x2} y2={y2} className={styles.stairStep} strokeWidth={px} />; })}
                  </g>;
                })}
                <polyline points={stair.path.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" className={styles.stairArrow} strokeWidth={2 * px} markerEnd="url(#trace-arrow)" />
              </g>;
            })}
            {(level.furniture ?? []).map((piece) => {
              const asset = assetOf(piece.assetId), size = asset?.nominalDimensions ?? { width: .6, depth: .6, height: 1 }, w = size.width * piece.scale.x, d = size.depth * piece.scale.y;
              const on = selection?.kind === "furniture" && selection.id === piece.id;
              return <g key={piece.id} transform={`translate(${piece.position.x} ${piece.position.y}) rotate(${(piece.rotation * 180) / Math.PI})`}>
                <rect data-furniture={piece.id} x={-w / 2} y={-d / 2} width={w} height={d} rx={Math.min(w, d) * .12} className={on ? styles.pieceOn : styles.piece} strokeWidth={1.5 * px} />
                {view.scale >= 22 && <text x={0} y={3.5 * px} fontSize={10 * px} textAnchor="middle" className={styles.pieceLabel}>{ui(asset?.name ?? "Meuble")}</text>}
              </g>;
            })}
            {tool === "stair" && stairPath.length > 0 && <polyline points={[...stairPath, ...(cursor ? [cursor.point] : [])].map((point) => `${point.x},${point.y}`).join(" ")} fill="none" strokeWidth={DEFAULT_STAIR_WIDTH} strokeLinejoin="miter" className={styles.draft} style={{ pointerEvents: "none" }} />}
            {selectedWall && tool === "select" && (["start", "end"] as const).map((end) => <circle key={end} data-handle={end} cx={selectedWall[end].x} cy={selectedWall[end].y} r={7 * px} className={styles.handle} strokeWidth={2 * px} />)}
            {tool === "wall" && draft && cursor && <g style={{ pointerEvents: "none" }}>
              <line x1={draft.x} y1={draft.y} x2={cursor.point.x} y2={cursor.point.y} strokeWidth={thickness} className={styles.draft} />
              <text x={(draft.x + cursor.point.x) / 2} y={(draft.y + cursor.point.y) / 2 - 10 * px} fontSize={13 * px} textAnchor="middle" className={styles.dimLive}>{metres(Math.hypot(cursor.point.x - draft.x, cursor.point.y - draft.y))}</text>
            </g>}
            {cursor && tool !== "select" && <circle cx={cursor.point.x} cy={cursor.point.y} r={(cursor.kind === "free" ? 3 : 6) * px} className={cursor.kind === "free" ? styles.cursor : styles.cursorSnap} strokeWidth={1.5 * px} style={{ pointerEvents: "none" }} />}
            {scalePoints.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r={5 * px} className={styles.scalePoint} style={{ pointerEvents: "none" }} />)}
            {tool === "scale" && scalePoints.length >= 1 && (scalePoints[1] ?? cursor?.point) && <line x1={scalePoints[0].x} y1={scalePoints[0].y} x2={(scalePoints[1] ?? cursor!.point).x} y2={(scalePoints[1] ?? cursor!.point).y} className={styles.scaleLine} strokeWidth={2 * px} style={{ pointerEvents: "none" }} />}
          </g>
        </svg>
      </div>
      <aside className={styles.panel} data-open={panelOpen}>
        <button type="button" className={styles.panelToggle} aria-expanded={panelOpen} onClick={() => setPanelOpen((open) => !open)}>{panelOpen ? ui("Masquer les réglages") : ui("Afficher les réglages")}</button>
        {(selection || draft || stairPath.length > 0) && <div className={styles.row}>
          {selection && <button type="button" className="button button-secondary" onClick={() => setSelection(null)} data-action="deselect">{ui("Désélectionner")}</button>}
          {(draft || stairPath.length > 0) && <button type="button" className="button button-secondary" onClick={() => { setDraft(null); setStairPath([]); }} data-action="cancel-draft">{ui("Arrêter le tracé en cours")}</button>}
          {stairPath.length >= 2 && <button type="button" className="button button-primary" onClick={finishStair}>{ui("Terminer l’escalier")}</button>}
        </div>}
        {(tool === "door" || tool === "window") && <section>
          <h2>{tool === "door" ? ui("Type de porte") : ui("Type de fenêtre")}</h2>
          <div className={styles.chips}>
            {OPENING_PRESETS[tool].map((item, index) => <button key={item.label} type="button" aria-pressed={preset[tool] === index} className={preset[tool] === index ? styles.chipOn : styles.chip} onClick={() => setPreset((current) => ({ ...current, [tool]: index }))}>{ui(item.label)}</button>)}
          </div>
          <p>{ui("Choisissez le type, puis cliquez sur les murs. Les dimensions restent modifiables après la pose.")}</p>
        </section>}
        {tool === "scale" && <section>
          <h2>{ui("Mettre à l’échelle")}</h2>
          <p>{scalePoints.length < 2 ? ui("Cliquez deux points du plan dont vous connaissez la distance.") : ui("Indiquez la distance réelle entre ces deux points.")}</p>
          {scalePoints.length === 2 && <form onSubmit={(event) => { event.preventDefault(); applyScale(); }}>
            <label>{ui("Distance réelle (m)")}<input autoFocus inputMode="decimal" value={scaleValue} onChange={(event) => setScaleValue(event.target.value)} placeholder="3,50" data-field="scale-distance" /></label>
            <button type="submit" className="button button-primary">{ui("Valider l’échelle")}</button>
          </form>}
        </section>}
        {tool === "wall" && <section>
          <h2>{ui("Mur")}</h2>
          <div className={styles.chips}>
            {WALL_PRESETS.map((item) => <button key={item.label} type="button" aria-pressed={Math.abs(thickness - item.value) < .001} className={Math.abs(thickness - item.value) < .001 ? styles.chipOn : styles.chip} onClick={() => setThickness(item.value)}>{ui(item.label)}</button>)}
          </div>
          <label>{ui("Épaisseur (cm)")}<input inputMode="decimal" value={Math.round(thickness * 100)} onChange={(event) => { const value = parse(event.target.value) / 100; if (value >= .03 && value <= 1.5) setThickness(value); }} /></label>
          <form onSubmit={(event) => { event.preventDefault(); placeExact(); }}>
            <label>{ui("Longueur exacte (m)")}<input inputMode="decimal" value={exact} onChange={(event) => setExact(event.target.value)} placeholder={ui("Entrée pour poser")} disabled={!draft} /></label>
          </form>
          <p>{ui("Les murs s’accrochent aux angles et aux murs existants, et se mettent d’équerre.")}</p>
          <p className={styles.tip}>{ui("Pour modifier un mur déjà tracé : cliquez sa cote sur le plan, ou passez en Sélection et cliquez le mur.")}</p>
        </section>}
        {tool === "furniture" && <section>
          <h2>{ui("Meubles")}</h2>
          <p>{ui("Choisissez un meuble, puis cliquez sur le plan autant de fois que nécessaire.")}</p>
          <input type="search" value={assetQuery} onChange={(event) => setAssetQuery(event.target.value)} placeholder={ui("Rechercher un meuble")} aria-label={ui("Rechercher un meuble")} />
          <div className={styles.chips}>
            {ASSET_CATEGORIES.map((category) => <button key={category} type="button" aria-pressed={assetCategory === category && !assetQuery} className={assetCategory === category && !assetQuery ? styles.chipOn : styles.chip} onClick={() => { setAssetCategory(category); setAssetQuery(""); }}>{ui(CATEGORY_LABELS[category] ?? category)}</button>)}
          </div>
          <div className={styles.assets}>
            {FLOOR_ASSETS.filter((asset) => (assetQuery.trim() ? ui(asset.name).toLowerCase().includes(assetQuery.trim().toLowerCase()) : categoryOf(asset) === assetCategory)).map((asset) => <button key={asset.id} type="button" aria-pressed={pendingAsset === asset.id} className={pendingAsset === asset.id ? styles.assetOn : styles.asset} onClick={() => setPendingAsset(asset.id)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- vignette locale du catalogue, de taille fixe */}
              {asset.thumbnailRef && <img src={asset.thumbnailRef} alt="" width={64} height={64} loading="lazy" />}
              {ui(asset.name)}<small>{asset.nominalDimensions!.width.toFixed(2).replace(".", ",")} × {asset.nominalDimensions!.depth.toFixed(2).replace(".", ",")} m</small></button>)}
          </div>
        </section>}
        {selectedPiece && tool === "select" && <section>
          <h2>{ui(assetOf(selectedPiece.assetId)?.name ?? "Meuble")}</h2>
          <div className={styles.row}>
            <button type="button" className="button button-secondary" onClick={() => patchPiece({ rotation: selectedPiece.rotation + Math.PI / 2 })}>{ui("Tourner de 90°")}</button>
            <button type="button" className="button button-secondary" onClick={() => patchPiece({ rotation: selectedPiece.rotation + Math.PI / 12 })}>{ui("+15°")}</button>
          </div>
          {assetOf(selectedPiece.assetId)?.nominalDimensions && <>
            <label>{ui("Largeur (m)")}<input key={`${selectedPiece.id}-w`} inputMode="decimal" defaultValue={(assetOf(selectedPiece.assetId)!.nominalDimensions!.width * selectedPiece.scale.x).toFixed(2)} onBlur={(event) => { const value = parse(event.target.value) / assetOf(selectedPiece.assetId)!.nominalDimensions!.width; if (value >= .2 && value <= 6) patchPiece({ scale: { ...selectedPiece.scale, x: value } }); }} /></label>
            <label>{ui("Profondeur (m)")}<input key={`${selectedPiece.id}-d`} inputMode="decimal" defaultValue={(assetOf(selectedPiece.assetId)!.nominalDimensions!.depth * selectedPiece.scale.y).toFixed(2)} onBlur={(event) => { const value = parse(event.target.value) / assetOf(selectedPiece.assetId)!.nominalDimensions!.depth; if (value >= .2 && value <= 6) patchPiece({ scale: { ...selectedPiece.scale, y: value } }); }} /></label>
          </>}
          <p>{ui("Glissez le meuble pour le déplacer ; les flèches du clavier l’ajustent de 5 cm.")}</p>
          <button type="button" className="button button-secondary" onClick={duplicateSelection}>{ui("Dupliquer")}</button>
          <button type="button" className="button button-secondary" onClick={removeSelection}>{ui("Supprimer ce meuble")}</button>
        </section>}
        {selectedStair && tool === "select" && <section>
          <h2>{ui("Escalier")}</h2>
          <label>{ui("Largeur (m)")}<input key={`${selectedStair.id}-w`} inputMode="decimal" defaultValue={selectedStair.width.toFixed(2)} onBlur={(event) => { const value = parse(event.target.value); if (value >= .5 && value <= 5) updateLevel((item) => ({ ...item, stairs: (item.stairs ?? []).map((stair) => (stair.id === selectedStair.id ? { ...stair, width: value } : stair)) })); }} /></label>
          <p>{ui("Glissez l’escalier pour le déplacer. La flèche indique le sens de la montée ; les marches sont calculées d’après la hauteur du niveau.")}</p>
          <button type="button" className="button button-secondary" onClick={removeSelection}>{ui("Supprimer cet escalier")}</button>
        </section>}
        {selectedWall && tool === "select" && <section>
          <h2>{ui("Modifier ce mur")}</h2>
          <div className={styles.chips}>
            {WALL_PRESETS.map((item) => <button key={item.label} type="button" aria-pressed={Math.abs(selectedWall.thickness - item.value) < .001} className={Math.abs(selectedWall.thickness - item.value) < .001 ? styles.chipOn : styles.chip} onClick={() => patchWall({ thickness: item.value })}>{ui(item.label)}</button>)}
          </div>
          <label>{ui("Longueur (m)")}<input key={`${selectedWall.id}-${wallLength(selectedWall).toFixed(3)}-${focusField?.field === "length" ? focusField.token : 0}`} autoFocus={focusField?.field === "length"} onFocus={(event) => event.target.select()} data-field="wall-length" inputMode="decimal" defaultValue={wallLength(selectedWall).toFixed(2)} onBlur={(event) => setWallLength(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }} /></label>
          <label>{ui("Épaisseur (cm)")}<input key={`${selectedWall.id}-t-${selectedWall.thickness}`} inputMode="decimal" defaultValue={Math.round(selectedWall.thickness * 100)} onBlur={(event) => { const value = parse(event.target.value) / 100; if (value >= .03 && value <= 1.5) patchWall({ thickness: value }); }} /></label>
          <label>{ui("Hauteur de ce mur (m) — vide : celle du niveau")}<input key={`${selectedWall.id}-h-${selectedWall.height ?? ""}`} inputMode="decimal" defaultValue={selectedWall.height?.toFixed(2) ?? ""} placeholder={level.height.toFixed(2)} onBlur={(event) => { const text = event.target.value.trim(); if (!text) { if (selectedWall.height !== undefined) patchWall({ height: undefined }); return; } const value = parse(text); if (value >= .2 && value <= 12) patchWall({ height: value }); }} /></label>
          <p>{ui("Glissez le mur pour le déplacer, ou un de ses deux points pour déplacer l’angle.")}</p>
          <button type="button" className="button button-secondary" onClick={duplicateSelection}>{ui("Dupliquer")}</button>
          <button type="button" className="button button-secondary" onClick={removeSelection}>{ui("Supprimer ce mur")}</button>
        </section>}
        {selectedOpening && tool === "select" && <section>
          <h2>{selectedOpening.type === "door" ? ui("Modifier cette porte") : ui("Modifier cette fenêtre")}</h2>
          <div className={styles.chips}>
            {OPENING_PRESETS[selectedOpening.type].map((item) => { const active = Math.abs(selectedOpening.width - item.width) < .005 && Math.abs(selectedOpening.height - item.height) < .005; return <button key={item.label} type="button" aria-pressed={active} className={active ? styles.chipOn : styles.chip} onClick={() => patchOpening({ width: item.width, height: item.height, sill: item.sill })}>{ui(item.label)}</button>; })}
            <button type="button" className={styles.chip} onClick={() => patchOpening({ type: selectedOpening.type === "door" ? "window" : "door", ...DEFAULT_OPENING[selectedOpening.type === "door" ? "window" : "door"] })}>{selectedOpening.type === "door" ? ui("Changer en fenêtre") : ui("Changer en porte")}</button>
          </div>
          {unfit.has(selectedOpening.id) && <p className={styles.warn}>{ui("Cette ouverture ne tient pas dans son mur : elle ne sera pas créée tant qu’elle dépasse ou en chevauche une autre.")}</p>}
          <label>{ui("Largeur (m)")}<input key={`${selectedOpening.id}-w-${selectedOpening.width}-${focusField?.field === "width" ? focusField.token : 0}`} autoFocus={focusField?.field === "width"} onFocus={(event) => event.target.select()} data-field="opening-width" inputMode="decimal" defaultValue={selectedOpening.width.toFixed(2)} onBlur={(event) => { const value = parse(event.target.value); if (value >= .2 && value <= 20) patchOpening({ width: value }); }} /></label>
          <label>{ui("Hauteur (m)")}<input key={`${selectedOpening.id}-h-${selectedOpening.height}`} inputMode="decimal" defaultValue={selectedOpening.height.toFixed(2)} onBlur={(event) => { const value = parse(event.target.value); if (value >= .2 && value <= 12) patchOpening({ height: value }); }} /></label>
          <label>{ui("Allège : hauteur du bas au-dessus du sol (m)")}<input key={`${selectedOpening.id}-s-${selectedOpening.sill}`} inputMode="decimal" defaultValue={selectedOpening.sill.toFixed(2)} onBlur={(event) => { const value = parse(event.target.value); if (value >= 0 && value <= 10) patchOpening({ sill: value }); }} /></label>
          <p>{ui("Glissez l’ouverture pour la déplacer le long du mur ou vers un autre mur.")}</p>
          <label>{ui("Position le long du mur")}<input type="range" min={0} max={1} step={.005} value={selectedOpening.t} onChange={(event) => patchOpening({ t: Number(event.target.value) })} /></label>
          <button type="button" className="button button-secondary" onClick={removeSelection}>{ui("Supprimer cette ouverture")}</button>
        </section>}
        <section>
          <h2>{ui("Niveau")}</h2>
          <label>{ui("Nom")}<input key={`${level.id}-n`} defaultValue={level.name} maxLength={60} onBlur={(event) => { const name = event.target.value.trim(); if (name && name !== level.name) updateLevel((item) => ({ ...item, name })); }} /></label>
          <label>{ui("Hauteur sous plafond (m)")}<input key={`${level.id}-h`} inputMode="decimal" defaultValue={level.height.toFixed(2)} onBlur={(event) => { const value = parse(event.target.value); if (value >= 1.8 && value <= 12 && value !== level.height) updateLevel((item) => ({ ...item, height: value })); }} /></label>
          <label>{ui("Plan en fond")}
            <select value={level.background ? String(choices.findIndex((choice) => choice.documentId === level.background!.documentId && (choice.page ?? 0) === (level.background!.page ?? 0))) : ""} disabled={loadingBackground} onChange={(event) => chooseBackground(event.target.value)} data-field="background">
              <option value="">{ui("Aucun fond (grille seule)")}</option>
              {choices.map((choice, index) => <option key={`${choice.documentId}-${choice.page ?? 0}`} value={index}>{choice.label}</option>)}
            </select>
          </label>
          {level.background && <label>{ui("Opacité du fond")}<input type="range" min={.15} max={1} step={.05} value={level.background.opacity ?? .75} onChange={(event) => setTrace((current) => current && ({ ...current, levels: current.levels.map((item) => (item.id === level.id && item.background ? { ...item, background: { ...item.background, opacity: Number(event.target.value) } } : item)) }))} /></label>}
          {loadingBackground && <p role="status">{ui("Préparation du plan… un fichier DWG peut demander quelques dizaines de secondes.")}</p>}
          {level.background && <p className={level.background.calibrated ? undefined : styles.warn}>{level.background.calibrated ? (level.background.cad ? ui("Plan à l’échelle du fichier CAO. Vérifiez une cote connue ; « Mettre à l’échelle » la corrige si besoin.") : ui("Plan à l’échelle.")) : ui("Plan pas encore à l’échelle.")}</p>}
          {level.background && (level.background.cad || level.background.page) && <button type="button" className="button button-primary" onClick={readFileWalls} disabled={readingCad} data-action="read-cad-walls">{readingCad ? ui("Lecture des murs…") : ui("Reprendre les murs du fichier")}</button>}
          {choices.length === 0 && <p>{ui("Aucun plan dans ce dossier. Vous pouvez tracer sur la grille (1 carreau = 1 m), ou ajouter un plan PDF ou image au projet.")}</p>}
          <Link className="text-link" href={`/projets/${projectId}${meta.hasBuilding ? "?dossier=1" : ""}`}>{ui("Ajouter un plan au dossier")}</Link>
          <div className={styles.row}>
            <button type="button" className="button button-secondary" onClick={() => addLevel(false)}>{ui("+ Niveau vide")}</button>
            {trace.levels.length > 1 && <button type="button" className="button button-secondary" onClick={removeLevel}>{ui("Supprimer ce niveau")}</button>}
          </div>
        </section>
        <section>
          <h2>{ui("Toit")}</h2>
          <div className={styles.chips}>
            {([["none", "Sans toit"], ["flat", "Toit plat"], ["gable", "Toit à deux pans"]] as const).map(([kind, label]) => <button key={kind} type="button" aria-pressed={(trace.roof?.kind ?? "none") === kind} className={(trace.roof?.kind ?? "none") === kind ? styles.chipOn : styles.chip} onClick={() => commit({ ...trace, roof: { kind, ...(kind === "gable" ? { ridgeHeight: trace.roof?.ridgeHeight ?? 2 } : {}) } })}>{ui(label)}</button>)}
          </div>
          {trace.roof?.kind === "gable" && <label>{ui("Hauteur du faîtage au-dessus des murs (m)")}<input key={`ridge-${trace.roof.ridgeHeight}`} inputMode="decimal" defaultValue={(trace.roof.ridgeHeight ?? 2).toFixed(2)} onBlur={(event) => { const value = parse(event.target.value); if (value >= .2 && value <= 15) commit({ ...trace, roof: { kind: "gable", ridgeHeight: value } }); }} /></label>}
          <p>{ui("Le toit est posé sur les murs du dernier niveau. Sa forme se règle plus finement dans le Studio.")}</p>
        </section>
        <section>
          <h2>{ui("Planche d’architecte")}</h2>
          <p>{ui("Vos plans de niveaux à l’échelle, cotés, avec un cartouche à votre nom : à imprimer ou à enregistrer en PDF.")}</p>
          <button type="button" className="button button-primary" onClick={() => setSheetOpen(true)} disabled={totals.walls === 0} data-action="open-sheet">{ui("Exporter le plan avec cartouche")}</button>
        </section>
        <section>
          <h2>{ui("Métré")}</h2>
          <p>{rooms.length > 0 && !dirty ? ui("Surfaces des pièces, longueurs et surfaces de murs, nombre d’ouvertures.") : ui("Longueurs et surfaces de murs, nombre d’ouvertures. Les surfaces des pièces s’ajoutent après la création de la maquette.")}</p>
          <button type="button" className="button button-secondary" onClick={downloadSurvey} disabled={totals.walls === 0} data-action="trace-survey">{ui("Télécharger le métré (CSV)")}</button>
        </section>
        <p className={styles.totals}>{totals.walls} {ui("mur(s)")} · {totals.openings} {ui("ouverture(s)")} · {totals.stairs} {ui("escalier(s)")} · {totals.furniture} {ui("meuble(s)")} · {trace.levels.length} {ui("niveau(x)")}{unfit.size > 0 ? ` · ${unfit.size} ${ui("ouverture(s) à corriger")}` : ""}</p>
      </aside>
    </div>
    {sheetOpen && sheet && <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={ui("Planche d’architecte")}>
      <div className={styles.sheetForm}>
        <h2>{ui("Planche d’architecte")}</h2>
        {/* Les actions en tête : visibles sans faire défiler le formulaire. */}
        <div className={styles.row}>
          <button type="button" className="button button-primary" onClick={printSheet} data-action="sheet-print">{ui("Imprimer ou enregistrer en PDF")}</button>
          <button type="button" className="button button-secondary" onClick={downloadSheet} data-action="sheet-svg">{ui("Télécharger en SVG")}</button>
          <button type="button" className="button button-secondary" onClick={() => setSheetOpen(false)}>{ui("Fermer")}</button>
        </div>
        <div className={styles.row}>
          <label>{ui("Format")}<select value={sheet.format} onChange={(event) => setBlock({ format: event.target.value as SheetFormat })} data-field="sheet-format">{(["A4", "A3", "A2", "A1"] as const).map((item) => <option key={item} value={item}>{item} {ui("paysage")}</option>)}</select></label>
          <label>{ui("Échelle")}<select value={block.scale ?? 0} onChange={(event) => setBlock({ scale: Number(event.target.value) || undefined })} data-field="sheet-scale"><option value={0}>{ui("Automatique")} (1/{planSheet(trace, [], { ...block, scale: undefined }).scale})</option>{SHEET_SCALES.map((item) => <option key={item} value={item}>1/{item}</option>)}</select></label>
        </div>
        {!sheet.fits && <p className={styles.warn}>{ui("À cette échelle, les plans dépassent de la feuille : choisissez une échelle plus petite ou un format plus grand.")}</p>}
        <label>{ui("En-tête (pays, commune, service…)")}<textarea rows={2} value={block.header ?? ""} onChange={(event) => setBlock({ header: event.target.value })} /></label>
        <label>{ui("Projet")}<textarea rows={2} value={block.project ?? meta.name} onChange={(event) => setBlock({ project: event.target.value })} data-field="sheet-project" /></label>
        <label>{ui("Maître d’ouvrage (client)")}<textarea rows={2} value={block.client ?? ""} onChange={(event) => setBlock({ client: event.target.value })} /></label>
        <label>{ui("Maître d’œuvre (vous, votre agence)")}<input value={block.architect ?? ""} onChange={(event) => setBlock({ architect: event.target.value })} data-field="sheet-architect" /></label>
        <label>{ui("Coordonnées")}<textarea rows={2} value={block.contact ?? ""} onChange={(event) => setBlock({ contact: event.target.value })} /></label>
        <label>{ui("Référence (titre foncier, n° de dossier…)")}<input value={block.reference ?? ""} onChange={(event) => setBlock({ reference: event.target.value })} /></label>
        <div className={styles.row}>
          <label>{ui("Indice")}<input value={block.index ?? ""} placeholder="A" maxLength={6} onChange={(event) => setBlock({ index: event.target.value })} /></label>
          <label>{ui("Date")}<input value={block.date ?? ""} placeholder={new Date().toLocaleDateString("fr-FR")} maxLength={20} onChange={(event) => setBlock({ date: event.target.value })} /></label>
        </div>
        <label>{ui("Mentions (une par ligne)")}<textarea rows={3} value={block.notes ?? ""} onChange={(event) => setBlock({ notes: event.target.value })} placeholder={ui("L’entreprise est tenue de vérifier les cotes sur place avant tout travail.")} /></label>
        {dirty && <p>{ui("Les noms et surfaces des pièces apparaissent sur la planche après la mise à jour de la maquette.")}</p>}
        <p>{ui("Le cartouche est enregistré avec le projet quand vous mettez à jour la maquette.")}</p>
        <p>{ui("Dans la fenêtre d’impression, choisissez « Enregistrer au format PDF », marges « Aucune » et échelle 100 % : le plan sort alors à l’échelle indiquée.")}</p>
      </div>
      <div className={styles.sheetPreview} data-testid="sheet-preview" dangerouslySetInnerHTML={{ __html: sheet.svg }} />
    </div>}
  </div>;
}

function backgroundUrl(projectId: string, background: { documentId: string; page?: number; cad?: boolean }): string {
  return `/api/projects/${projectId}/documents/${background.documentId}${background.cad ? "?image=1" : background.page ? `?page=${background.page}` : ""}`;
}
