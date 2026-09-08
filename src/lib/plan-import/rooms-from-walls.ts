import type { Coordinate, Room, Wall } from "../../types";
import { hasSelfIntersection } from "../plan-analysis.ts";

// Détection des pièces à partir des murs importés (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO").
// Avant cette étape, tout plan importé (DXF/SVG) produisait `rooms: []` : aucune surface de sol
// n'existait, et il était donc structurellement IMPOSSIBLE d'appliquer un matériau de sol sur un
// plan importé — la capacité existait dans le moteur (room-material) mais n'avait aucune pièce à
// laquelle s'appliquer.
//
// Méthode : parcours des FACES du graphe planaire formé par les murs (« left/right-most turn »),
// l'algorithme standard pour extraire des pièces d'un réseau de murs. Chaque face fermée devient
// une pièce ; la face extérieure (celle qui longe le contour par l'extérieur) est identifiée par
// son orientation opposée et écartée. Aucune heuristique de nommage inventée : les pièces sont
// nommées « Pièce 1, 2, 3… » et leur `type` reste "unknown" — un plan importé ne dit RIEN de
// l'usage réel des pièces, et prétendre reconnaître un « salon » serait une invention.

/** Tolérance de raccordement de deux extrémités de mur, en unités du plan. Deux extrémités plus
 *  proches que cela sont considérées comme le même point : un plan CAO réel comporte presque
 *  toujours de micro-écarts entre segments censés se toucher. */
const SNAP_TOLERANCE = 0.02;
/** Aire minimale d'une face pour être retenue comme pièce (m²) : en dessous, il s'agit d'un
 *  artefact de découpe (deux murs qui se croisent), jamais d'une pièce réelle. */
const MIN_ROOM_AREA = 0.5;

interface Node { key: string; point: Coordinate }
interface HalfEdge { from: number; to: number; angle: number; id: string }

const snapKey = (point: Coordinate): string => `${Math.round(point.x / SNAP_TOLERANCE)}:${Math.round(point.y / SNAP_TOLERANCE)}`;

function signedArea(points: Coordinate[]): number {
  let total = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    total += a.x * b.y - b.x * a.y;
  }
  return total / 2;
}

/** Pièces déduites des murs par parcours des faces du graphe planaire. Renvoie un tableau vide
 *  quand aucune boucle fermée n'existe — jamais une pièce inventée pour « avoir quelque chose ». */
export function roomsFromWalls(walls: Wall[], levelId?: string): Room[] {
  const nodes: Node[] = [];
  const indexByKey = new Map<string, number>();
  const nodeIndex = (point: Coordinate): number => {
    const key = snapKey(point);
    const existing = indexByKey.get(key);
    if (existing !== undefined) return existing;
    const index = nodes.length;
    nodes.push({ key, point: { x: point.x, y: point.y } });
    indexByKey.set(key, index);
    return index;
  };

  const outgoing = new Map<number, HalfEdge[]>();
  const addHalfEdge = (from: number, to: number) => {
    if (from === to) return;
    const angle = Math.atan2(nodes[to].point.y - nodes[from].point.y, nodes[to].point.x - nodes[from].point.x);
    const list = outgoing.get(from) ?? [];
    list.push({ from, to, angle, id: `${from}>${to}` });
    outgoing.set(from, list);
  };

  const usable = walls.filter((wall) => Number.isFinite(wall.start.x) && Number.isFinite(wall.start.y) && Number.isFinite(wall.end.x) && Number.isFinite(wall.end.y));
  // Toutes les extrémités deviennent des nœuds AVANT de poser la moindre arête : une cloison qui
  // vient buter au MILIEU d'un mur (jonction en T, cas courant d'un plan réel) doit couper ce mur
  // en deux arêtes, sinon la pièce qu'elle délimite n'existe pas dans le graphe et reste indétectée.
  for (const wall of usable) { nodeIndex(wall.start); nodeIndex(wall.end); }
  if (nodes.length < 3) return [];

  /** Nœuds situés SUR le segment (strictement entre ses extrémités), triés le long du segment. */
  function interiorNodes(start: Coordinate, end: Coordinate): number[] {
    const dx = end.x - start.x, dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return [];
    const hits: Array<{ index: number; t: number }> = [];
    for (let index = 0; index < nodes.length; index += 1) {
      const point = nodes[index].point;
      const t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
      if (t <= 1e-9 || t >= 1 - 1e-9) continue;
      const distance = Math.hypot(start.x + dx * t - point.x, start.y + dy * t - point.y);
      if (distance <= SNAP_TOLERANCE) hits.push({ index, t });
    }
    return hits.sort((first, second) => first.t - second.t).map((hit) => hit.index);
  }

  for (const wall of usable) {
    const chain = [nodeIndex(wall.start), ...interiorNodes(wall.start, wall.end), nodeIndex(wall.end)];
    for (let i = 0; i + 1 < chain.length; i += 1) {
      addHalfEdge(chain[i], chain[i + 1]);
      addHalfEdge(chain[i + 1], chain[i]);
    }
  }

  for (const list of outgoing.values()) list.sort((first, second) => first.angle - second.angle);

  /** Arête suivante d'une face : depuis `to`, on repart par l'arête immédiatement AVANT l'arête
   *  retour dans l'ordre angulaire croissant (virage le plus serré à droite). Répété, ce choix
   *  parcourt exactement une face du graphe planaire. */
  function nextHalfEdge(edge: HalfEdge): HalfEdge | null {
    const list = outgoing.get(edge.to);
    if (!list || list.length === 0) return null;
    const backAngle = Math.atan2(nodes[edge.from].point.y - nodes[edge.to].point.y, nodes[edge.from].point.x - nodes[edge.to].point.x);
    const position = list.findIndex((candidate) => candidate.to === edge.from);
    if (position >= 0) return list[(position - 1 + list.length) % list.length];
    // L'arête retour devrait toujours exister (chaque mur pose ses deux demi-arêtes) ; ce repli ne
    // sert que si un mur dégénéré a été écarté à la construction.
    let best = list[0];
    for (const candidate of list) if (candidate.angle < backAngle && candidate.angle > best.angle) best = candidate;
    return best;
  }

  const visited = new Set<string>();
  const faces: Coordinate[][] = [];
  for (const list of outgoing.values()) {
    for (const start of list) {
      if (visited.has(start.id)) continue;
      const cycle: HalfEdge[] = [];
      let current: HalfEdge | null = start;
      // Borne dure : une face ne peut pas contenir plus de demi-arêtes que le graphe n'en compte.
      const limit = [...outgoing.values()].reduce((total, item) => total + item.length, 0) + 1;
      while (current && !visited.has(current.id) && cycle.length <= limit) {
        visited.add(current.id);
        cycle.push(current);
        current = nextHalfEdge(current);
        if (current && current.id === start.id) break;
      }
      if (cycle.length >= 3) faces.push(cycle.map((edge) => nodes[edge.from].point));
    }
  }

  // Orientation : avec le virage choisi par nextHalfEdge, toute face BORNÉE (une pièce réelle) est
  // parcourue dans le sens trigonométrique, donc d'aire signée POSITIVE ; la face non bornée — le
  // tour du bâtiment vu de l'extérieur — est la seule parcourue en sens inverse, donc négative.
  // Ce critère d'orientation distingue les pièces du contour extérieur sans jamais avoir à comparer
  // des aires entre elles : une comparaison échouerait sur un bâtiment d'UNE SEULE pièce, où le
  // contour extérieur et la pièce ont exactement la même aire au signe près.
  const inner = faces
    .map((points) => ({ points, area: signedArea(points) }))
    // Une face AUTO-INTERSECTANTE n'est pas une pièce : sur un vrai plan d'architecte (traits de
    // cotation, hachures, blocs qui recoupent les murs), le parcours des faces en produit
    // quelques-unes. Elles étaient renvoyées telles quelles, et le ProjectPlan ENTIER était alors
    // refusé par la validation — un plan réel devenait un import impossible. On applique donc ici
    // la règle exacte du validateur : ces faces sont écartées, jamais « réparées » en inventant un
    // contour qui n'existe pas dans le fichier.
    .filter((face) => face.area > 0 && face.area >= MIN_ROOM_AREA && !hasSelfIntersection(face.points))
    .sort((first, second) => Math.abs(second.area) - Math.abs(first.area));

  return inner.map((face, index) => {
    const xs = face.points.map((point) => point.x);
    const ys = face.points.map((point) => point.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    return {
      id: `room-imported-${index + 1}`,
      name: `Pièce ${index + 1}`,
      // "unknown" et non "living"/"bedroom" : un plan importé ne dit rien de l'usage des pièces.
      type: "unknown",
      estimatedArea: Math.round(Math.abs(face.area) * 100) / 100,
      position: { x: minX, y: minY },
      dimensions: { width: maxX - minX, height: maxY - minY },
      polygon: face.points.map((point) => ({ x: point.x, y: point.y })),
      levelId,
      // 0.5 : même confiance que le plan importé lui-même (voir buildImportedPlan) — une pièce
      // déduite d'une boucle de murs n'est jamais plus sûre que les murs dont elle vient.
      confidence: 0.5,
      provenance: { source: "computed" as const },
    };
  });
}
