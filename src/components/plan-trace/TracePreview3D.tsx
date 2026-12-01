"use client";
import { useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { demoFurnitureCatalog } from "@/lib/3d/furniture-catalog";
import { stepsAlongPath } from "@/lib/projects/dossier-stairs";
import { openingFits, wallLength, type TraceDocument } from "@/lib/plan-trace/trace-model";
import { JOINERY, resolveEnvelope, ROOF_MATERIALS, WALL_MATERIALS } from "@/lib/plan-trace/facade-materials";

// L'APERÇU 3D DU TRACÉ, EN DIRECT (demande d'usage : « vue 3D intégrée pour la création de plans »).
// Chaque mur tracé monte tout de suite à sa hauteur, ses ouvertures sont évidées, les niveaux
// s'empilent : on voit ce que l'on dessine sans quitter l'éditeur. C'est un aperçu volontairement
// simple — volumes aux teintes des matériaux de façade choisis (enduit, brique, bardage, couverture,
// menuiseries), sans textures ni modèles de meubles : la maquette complète reste celle du Studio.
/** Une teinte hexadécimale assombrie de 15 % (three.js ne lit pas color-mix). */
const darker = (hex: string) => `#${[1, 3, 5].map((at) => Math.round(parseInt(hex.slice(at, at + 2), 16) * .85).toString(16).padStart(2, "0")).join("")}`;
interface Box { key: string; position: [number, number, number]; size: [number, number, number]; rotation: number; color: string; opacity?: number }

export function TracePreview3D({ trace, activeLevelId }: { trace: TraceDocument; activeLevelId: string }) {
  const { boxes, centre, span } = useMemo(() => {
    const boxes: Box[] = [], xs: number[] = [], zs: number[] = [];
    let base = 0, top = 0;
    const envelope = resolveEnvelope(trace.envelope, trace.roof?.kind);
    for (const level of trace.levels) {
      const dim = level.id === activeLevelId ? 1 : .82;
      const shade = (hex: string) => hex;
      for (const wall of level.walls) {
        const length = wallLength(wall), height = wall.height ?? level.height;
        if (length < .05) continue;
        xs.push(wall.start.x, wall.end.x); zs.push(wall.start.y, wall.end.y);
        const ux = (wall.end.x - wall.start.x) / length, uy = (wall.end.y - wall.start.y) / length, rotation = -Math.atan2(uy, ux);
        const piece = (key: string, from: number, to: number, y0: number, y1: number, color: string, opacity?: number, thickness = wall.thickness) => {
          if (to - from < .005 || y1 - y0 < .005) return;
          const mid = (from + to) / 2;
          boxes.push({ key, position: [wall.start.x + ux * mid, base + (y0 + y1) / 2, wall.start.y + uy * mid], size: [to - from, y1 - y0, thickness], rotation, color: shade(color), opacity });
        };
        const cuts = level.openings.filter((opening) => opening.wallId === wall.id && openingFits(opening, level)).map((opening) => ({ opening, from: Math.max(0, opening.t * length - opening.width / 2), to: Math.min(length, opening.t * length + opening.width / 2) })).sort((a, b) => a.from - b.from);
        let cursor = 0;
        // La teinte du revêtement de façade du mur, un peu assombrie sur les niveaux qu'on ne modifie pas.
        const wallColor = dim === 1 ? WALL_MATERIALS[wall.finish ?? envelope.walls].fill : darker(WALL_MATERIALS[wall.finish ?? envelope.walls].fill);
        for (const cut of cuts) {
          piece(`${wall.id}:${cut.opening.id}:a`, cursor, cut.from, 0, height, wallColor);
          piece(`${wall.id}:${cut.opening.id}:s`, cut.from, cut.to, 0, cut.opening.sill, wallColor);
          piece(`${wall.id}:${cut.opening.id}:l`, cut.from, cut.to, Math.min(height, cut.opening.sill + cut.opening.height), height, wallColor);
          piece(`${wall.id}:${cut.opening.id}:g`, cut.from, cut.to, cut.opening.sill, Math.min(height, cut.opening.sill + cut.opening.height), cut.opening.type === "door" ? JOINERY[envelope.joinery].leaf : "#8cc4e6", cut.opening.type === "door" ? .9 : .45, .04);
          cursor = cut.to;
        }
        piece(`${wall.id}:z`, cursor, length, 0, height, wallColor);
        top = Math.max(top, base + height);
      }
      for (const stair of level.stairs ?? []) {
        const built = stepsAlongPath(stair.path, stair.width, level.height);
        for (const step of built?.steps ?? []) {
          const cx = step.polygon.reduce((sum, p) => sum + p.x, 0) / 4, cy = step.polygon.reduce((sum, p) => sum + p.y, 0) / 4;
          const a = step.polygon[0], b = step.polygon[1], c = step.polygon[2];
          boxes.push({ key: `${stair.id}:${step.index}`, position: [cx, base + step.treadElevationZ / 2, cy], size: [Math.hypot(b.x - a.x, b.y - a.y), step.treadElevationZ, Math.hypot(c.x - b.x, c.y - b.y)], rotation: -Math.atan2(b.y - a.y, b.x - a.x), color: "#aab2ba" });
        }
      }
      for (const item of level.furniture ?? []) {
        const size = demoFurnitureCatalog.find((asset) => asset.id === item.assetId)?.nominalDimensions ?? { width: .6, depth: .6, height: .8 };
        boxes.push({ key: item.id, position: [item.position.x, base + size.height / 2, item.position.y], size: [size.width * item.scale.x, size.height, size.depth * item.scale.y], rotation: -item.rotation, color: "#7fa9c9" });
      }
      base += level.height;
    }
    if (trace.roof && trace.roof.kind !== "none" && xs.length) {
      const minX = Math.min(...xs) - .3, maxX = Math.max(...xs) + .3, minZ = Math.min(...zs) - .3, maxZ = Math.max(...zs) + .3;
      if (trace.roof.kind === "flat") boxes.push({ key: "roof", position: [(minX + maxX) / 2, top + .1, (minZ + maxZ) / 2], size: [maxX - minX, .2, maxZ - minZ], rotation: 0, color: ROOF_MATERIALS[envelope.roof].fill, opacity: .92 });
      else {
        // Deux pans autour d'un faîtage parallèle au grand côté.
        const alongX = maxX - minX >= maxZ - minZ, half = (alongX ? maxZ - minZ : maxX - minX) / 2, ridge = trace.roof.ridgeHeight ?? Math.max(1, half * .6), slope = Math.hypot(half, ridge), angle = Math.atan2(ridge, half);
        for (const side of [-1, 1]) boxes.push({ key: `roof${side}`, position: alongX ? [(minX + maxX) / 2, top + ridge / 2, (minZ + maxZ) / 2 + side * half / 2] : [(minX + maxX) / 2 + side * half / 2, top + ridge / 2, (minZ + maxZ) / 2],
          size: alongX ? [maxX - minX, .12, slope] : [slope, .12, maxZ - minZ], rotation: alongX ? side * angle + 1000 : -side * angle + 2000, color: ROOF_MATERIALS[envelope.roof].fill, opacity: .95 });
      }
    }
    const centre: [number, number, number] = xs.length ? [(Math.min(...xs) + Math.max(...xs)) / 2, base / 2, (Math.min(...zs) + Math.max(...zs)) / 2] : [5, 1, 5];
    const span = xs.length ? Math.max(6, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) : 12;
    return { boxes, centre, span };
  }, [trace, activeLevelId]);

  return <Canvas key={`${Math.round(span)}`} shadows={false} dpr={[1, 1.5]} camera={{ position: [centre[0] + span * 1.3, centre[1] + span * 1.1, centre[2] + span * 1.3], fov: 40, near: .1, far: span * 20 }} style={{ background: "#dfe3e0" }}>
    <ambientLight intensity={.9} />
    <directionalLight position={[centre[0] + span, span * 2, centre[2] - span]} intensity={1.1} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[centre[0], -.01, centre[2]]}><planeGeometry args={[span * 4, span * 4]} /><meshStandardMaterial color="#cfd5cf" /></mesh>
    {boxes.map((box) => {
      // Les pans de toit portent leur inclinaison dans `rotation` (codée au-delà de 500) : autour de X ou de Z.
      const roofX = box.rotation > 500 && box.rotation < 1500, roofZ = box.rotation >= 1500;
      const rotation: [number, number, number] = roofX ? [box.rotation - 1000, 0, 0] : roofZ ? [0, 0, box.rotation - 2000] : [0, box.rotation, 0];
      return <mesh key={box.key} position={box.position} rotation={rotation}><boxGeometry args={box.size} /><meshStandardMaterial color={box.color} transparent={box.opacity !== undefined} opacity={box.opacity ?? 1} /></mesh>;
    })}
    <OrbitControls target={centre} makeDefault enableDamping={false} maxPolarAngle={Math.PI / 2.05} />
  </Canvas>;
}
