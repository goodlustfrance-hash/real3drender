// PROJETS DÉMO OUVRABLES (ticket « MES PROJETS ≠ PROJETS DÉMO »).
//
// À ne pas confondre avec src/lib/marketing/demo-projects.ts, qui est une VITRINE d'images pour le
// site public. Ici, un projet démo est un vrai modèle : une géométrie complète (murs, pièces,
// portes, fenêtres, et pour le jardin des objets extérieurs) que l'on peut ouvrir dans le Studio
// réel, et copier dans ses propres projets d'un clic.
//
// Deux règles portées par ce module :
//   1. un projet démo n'appartient à PERSONNE — il ne vit dans aucun store utilisateur, il n'est
//      donc jamais compté dans les statistiques d'un compte, jamais listé dans « Mes projets », et
//      aucune modification faite en le visitant n'est enregistrée (aucun projectId n'existe) ;
//   2. la seule façon de travailler dessus est de le DUPLIQUER, ce qui crée un projet personnel
//      ordinaire, identique à un projet importé — modifiable, supprimable, compté comme les autres.
//
// La géométrie ci-dessous est AUTEURE par Real3DRender (des modèles d'exemple), pas le résultat
// d'une analyse : elle est donc marquée `provenance.source: "imported"` avec une confiance modérée
// comme n'importe quelle conversion déterministe, et jamais présentée comme un plan client analysé.
import type { Coordinate, Opening, ProjectPlan, Room } from "../../types";
import type { ExteriorObject, SceneEdits } from "../3d/types.ts";
import { createSceneEdits } from "../3d/scene-edits.ts";
import { buildImportedPlan, segmentsToWalls, type LineSegment2D } from "../plan-import/geometry-to-plan.ts";

export type SampleSlug = "villa-architecture" | "renovation-interieure" | "jardin-piscine";

/** Rectangle nommé du modèle : sert à donner aux pièces déduites des murs leur nom d'usage. Un
 *  plan IMPORTÉ ne nomme jamais ses pièces (voir rooms-from-walls.ts, « Pièce 1, 2, 3… ») — ici le
 *  modèle est écrit par nous, le nom est donc une donnée du modèle, pas une reconnaissance. */
interface NamedRoom { name: string; x0: number; y0: number; x1: number; y1: number }

/** Ouverture décrite par le MUR qu'elle perce (ses deux extrémités) plutôt que par un index : la
 *  liste des segments peut évoluer sans faire glisser silencieusement les fenêtres ailleurs. */
interface OpeningSpec {
  kind: "door" | "window";
  wall: [number, number, number, number];
  /** Position le long du mur, de 0 (début) à 1 (fin) — la convention du moteur. */
  at: number;
  width: number;
  height: number;
  sill?: number;
}

interface SampleGeometry {
  segments: Array<[number, number, number, number]>;
  rooms: NamedRoom[];
  openings: OpeningSpec[];
}

export interface SampleProject {
  slug: SampleSlug;
  title: string;
  /** Ce que ce modèle sert à découvrir, en une ligne. */
  copy: string;
  workflow: string;
  cover: string;
  /** Trois choses concrètes à essayer dessus — jamais une promesse, uniquement des capacités
   *  réellement disponibles dans le Studio. */
  highlights: string[];
  geometry: SampleGeometry;
  exterior?: ExteriorObject[];
}

/** Nomme les pièces déduites du graphe de murs en les rattachant au rectangle du modèle qui a la
 *  MÊME emprise — `position` étant le coin bas-gauche de la pièce détectée (voir
 *  rooms-from-walls.ts), l'appariement se fait sur ce coin ET sur la surface, jamais sur l'ordre de
 *  détection. Une pièce sans correspondance garde son nom générique plutôt qu'un nom approché. */
function nameRooms(rooms: Room[], named: NamedRoom[]): Room[] {
  return rooms.map((room) => {
    const match = named.find((candidate) => {
      const area = (candidate.x1 - candidate.x0) * (candidate.y1 - candidate.y0);
      return Math.abs(room.position.x - candidate.x0) < 0.05
        && Math.abs(room.position.y - candidate.y0) < 0.05
        && Math.abs((room.estimatedArea ?? 0) - area) < area * 0.05;
    });
    return match ? { ...room, name: match.name } : room;
  });
}

function openingsFor(plan: ProjectPlan, specs: OpeningSpec[]): { doors: ProjectPlan["doors"]; windows: ProjectPlan["windows"] } {
  const doors: ProjectPlan["doors"] = [];
  const windows: ProjectPlan["windows"] = [];
  specs.forEach((spec, index) => {
    const [x0, y0, x1, y1] = spec.wall;
    const host = plan.walls.find((wall) => Math.abs(wall.start.x - x0) < 1e-6 && Math.abs(wall.start.y - y0) < 1e-6 && Math.abs(wall.end.x - x1) < 1e-6 && Math.abs(wall.end.y - y1) < 1e-6);
    // Un mur absent ne produit JAMAIS une ouverture flottante : elle est simplement omise.
    if (!host) return;
    const position: Coordinate = { x: host.start.x + (host.end.x - host.start.x) * spec.at, y: host.start.y + (host.end.y - host.start.y) * spec.at, space: "plan" };
    const opening: Opening = {
      id: `${spec.kind}-sample-${index}`,
      type: spec.kind,
      hostWallId: host.id,
      levelId: host.levelId,
      position,
      positionOnWall: spec.at,
      width: spec.width,
      height: spec.height,
      elevationZ: spec.sill ?? 0,
      confidence: 0.5,
      provenance: { source: "imported" },
    };
    if (spec.kind === "door") doors.push({ ...opening, type: "door", swing: "unknown" });
    else windows.push({ ...opening, type: "window", sillHeight: spec.sill ?? 0 });
  });
  return { doors, windows };
}

/** Construit le ProjectPlan RÉEL d'un projet démo — le même type d'objet qu'un plan importé, passé
 *  par la même normalisation, donc utilisable tel quel par le Studio, les rendus, la visite ou le
 *  DAT une fois dupliqué. */
export function buildSamplePlan(sample: SampleProject): ProjectPlan {
  const segments: LineSegment2D[] = sample.geometry.segments.map(([x0, y0, x1, y1]) => ({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 } }));
  const base = buildImportedPlan(segmentsToWalls(segments, 1), { filename: `${sample.slug}.r3d-demo`, mimeType: "application/vnd.real3drender.demo" });
  const { doors, windows } = openingsFor(base, sample.geometry.openings);
  return { ...base, rooms: nameRooms(base.rooms, sample.geometry.rooms), doors, windows };
}

/** Éditions livrées avec le modèle (aujourd'hui : le jardin et la piscine). Renvoie `null` quand le
 *  modèle n'en a pas — jamais un document d'éditions vide écrit pour rien. */
export function buildSampleEdits(sample: SampleProject): SceneEdits | null {
  if (!sample.exterior) return null;
  return { ...createSceneEdits(), exterior: sample.exterior };
}

const exteriorObject = (entityId: string, kind: ExteriorObject["kind"], name: string, x: number, y: number, dimensions: ExteriorObject["dimensions"], materialId: string | null = null): ExteriorObject =>
  ({ entityId, kind, name, position: { x, y, space: "plan" }, elevationZ: 0, rotationZ: 0, dimensions, materialId });

export const SAMPLE_PROJECTS: SampleProject[] = [
  {
    slug: "villa-architecture",
    title: "Villa architecture",
    copy: "Une villa de plain-pied entièrement modélisée : murs, ouvertures, huit pièces nommées.",
    workflow: "Projet immobilier",
    cover: "/media/tools/plan-2d.webp",
    highlights: ["Ouvrir le bâtiment en 3D", "Déplacer un mur, poser une fenêtre", "Lancer un rendu photoréaliste"],
    geometry: {
      segments: [
        [0, 0, 9.6, 0], [9.6, 0, 16, 0],
        [9.6, 4.2, 13.2, 4.2], [13.2, 4.2, 16, 4.2],
        [0, 6.4, 9.6, 6.4], [9.6, 6.4, 13.2, 6.4], [13.2, 6.4, 16, 6.4],
        [0, 7.6, 5.4, 7.6], [5.4, 7.6, 10.8, 7.6], [10.8, 7.6, 16, 7.6],
        [0, 10, 5.4, 10], [5.4, 10, 10.8, 10], [10.8, 10, 16, 10],
        [0, 0, 0, 6.4], [0, 6.4, 0, 7.6], [0, 7.6, 0, 10],
        [5.4, 7.6, 5.4, 10],
        [9.6, 0, 9.6, 4.2], [9.6, 4.2, 9.6, 6.4],
        [10.8, 7.6, 10.8, 10],
        [13.2, 4.2, 13.2, 6.4],
        [16, 0, 16, 4.2], [16, 4.2, 16, 6.4], [16, 6.4, 16, 7.6], [16, 7.6, 16, 10],
      ],
      rooms: [
        { name: "Séjour & cuisine", x0: 0, y0: 0, x1: 9.6, y1: 6.4 },
        { name: "Chambre 1", x0: 9.6, y0: 0, x1: 16, y1: 4.2 },
        { name: "Salle de bains", x0: 9.6, y0: 4.2, x1: 13.2, y1: 6.4 },
        { name: "Rangement", x0: 13.2, y0: 4.2, x1: 16, y1: 6.4 },
        { name: "Dégagement", x0: 0, y0: 6.4, x1: 16, y1: 7.6 },
        { name: "Chambre 2", x0: 0, y0: 7.6, x1: 5.4, y1: 10 },
        { name: "Chambre 3", x0: 5.4, y0: 7.6, x1: 10.8, y1: 10 },
        { name: "Bureau", x0: 10.8, y0: 7.6, x1: 16, y1: 10 },
      ],
      openings: [
        { kind: "window", wall: [0, 0, 9.6, 0], at: 0.4, width: 4.4, height: 2.2, sill: 0.2 },
        { kind: "window", wall: [9.6, 0, 16, 0], at: 0.5, width: 2.2, height: 1.4, sill: 0.9 },
        { kind: "window", wall: [16, 0, 16, 4.2], at: 0.5, width: 1.8, height: 1.4, sill: 0.9 },
        { kind: "window", wall: [0, 10, 5.4, 10], at: 0.5, width: 2.4, height: 1.4, sill: 0.9 },
        { kind: "window", wall: [5.4, 10, 10.8, 10], at: 0.5, width: 2.4, height: 1.4, sill: 0.9 },
        { kind: "window", wall: [10.8, 10, 16, 10], at: 0.5, width: 2.4, height: 1.4, sill: 0.9 },
        { kind: "door", wall: [0, 0, 0, 6.4], at: 0.75, width: 1.1, height: 2.1 },
        { kind: "door", wall: [0, 6.4, 9.6, 6.4], at: 0.5, width: 1.1, height: 2.1 },
        { kind: "door", wall: [9.6, 0, 9.6, 4.2], at: 0.5, width: 0.9, height: 2.1 },
        { kind: "door", wall: [9.6, 4.2, 9.6, 6.4], at: 0.5, width: 0.9, height: 2.1 },
        { kind: "door", wall: [13.2, 4.2, 13.2, 6.4], at: 0.5, width: 0.9, height: 2.1 },
        { kind: "door", wall: [0, 7.6, 5.4, 7.6], at: 0.5, width: 0.9, height: 2.1 },
        { kind: "door", wall: [5.4, 7.6, 10.8, 7.6], at: 0.5, width: 0.9, height: 2.1 },
        { kind: "door", wall: [10.8, 7.6, 16, 7.6], at: 0.5, width: 0.9, height: 2.1 },
      ],
    },
  },
  {
    slug: "renovation-interieure",
    title: "Rénovation intérieure",
    copy: "Un appartement de trois chambres, prêt pour changer les matériaux, la lumière et le mobilier.",
    workflow: "Design intérieur",
    cover: "/media/tools/interieur-loft.webp",
    highlights: ["Changer sol et murs pièce par pièce", "Ajouter du mobilier du catalogue", "Comparer deux ambiances lumineuses"],
    geometry: {
      segments: [
        [0, 0, 6.4, 0], [6.4, 0, 11, 0],
        [0, 4.6, 3.6, 4.6], [3.6, 4.6, 6.4, 4.6], [6.4, 4.6, 7.4, 4.6], [7.4, 4.6, 11, 4.6],
        [0, 7.4, 3.6, 7.4], [3.6, 7.4, 7.4, 7.4], [7.4, 7.4, 11, 7.4],
        [0, 0, 0, 4.6], [0, 4.6, 0, 7.4],
        [3.6, 4.6, 3.6, 7.4],
        [6.4, 0, 6.4, 4.6],
        [7.4, 4.6, 7.4, 7.4],
        [11, 0, 11, 4.6], [11, 4.6, 11, 7.4],
      ],
      rooms: [
        { name: "Séjour", x0: 0, y0: 0, x1: 6.4, y1: 4.6 },
        { name: "Cuisine", x0: 6.4, y0: 0, x1: 11, y1: 4.6 },
        { name: "Chambre 1", x0: 0, y0: 4.6, x1: 3.6, y1: 7.4 },
        { name: "Chambre 2", x0: 3.6, y0: 4.6, x1: 7.4, y1: 7.4 },
        { name: "Salle de bains", x0: 7.4, y0: 4.6, x1: 11, y1: 7.4 },
      ],
      openings: [
        { kind: "window", wall: [0, 0, 6.4, 0], at: 0.45, width: 3.2, height: 2.2, sill: 0.2 },
        { kind: "window", wall: [6.4, 0, 11, 0], at: 0.5, width: 1.8, height: 1.4, sill: 0.9 },
        { kind: "window", wall: [0, 7.4, 3.6, 7.4], at: 0.5, width: 1.6, height: 1.4, sill: 0.9 },
        { kind: "window", wall: [3.6, 7.4, 7.4, 7.4], at: 0.5, width: 1.6, height: 1.4, sill: 0.9 },
        { kind: "door", wall: [0, 0, 0, 4.6], at: 0.7, width: 1, height: 2.1 },
        { kind: "door", wall: [6.4, 0, 6.4, 4.6], at: 0.6, width: 1.1, height: 2.1 },
        { kind: "door", wall: [0, 4.6, 3.6, 4.6], at: 0.5, width: 0.9, height: 2.1 },
        { kind: "door", wall: [3.6, 4.6, 6.4, 4.6], at: 0.5, width: 0.9, height: 2.1 },
        { kind: "door", wall: [7.4, 4.6, 11, 4.6], at: 0.5, width: 0.9, height: 2.1 },
      ],
    },
  },
  {
    slug: "jardin-piscine",
    title: "Jardin & piscine",
    copy: "Une maison posée sur son terrain, avec terrasse, piscine et végétation déjà en place.",
    workflow: "Extérieur",
    cover: "/media/tools/piscine.webp",
    highlights: ["Déplacer la piscine et la terrasse", "Changer la végétation et la saison", "Sortir une vue extérieure en rendu"],
    geometry: {
      segments: [
        [0, 0, 7, 0], [7, 0, 12, 0],
        [0, 5, 6, 5], [6, 5, 7, 5], [7, 5, 12, 5],
        [0, 8, 6, 8], [6, 8, 12, 8],
        [0, 0, 0, 5], [0, 5, 0, 8],
        [6, 5, 6, 8],
        [7, 0, 7, 5],
        [12, 0, 12, 5], [12, 5, 12, 8],
      ],
      rooms: [
        { name: "Séjour", x0: 0, y0: 0, x1: 7, y1: 5 },
        { name: "Cuisine", x0: 7, y0: 0, x1: 12, y1: 5 },
        { name: "Chambre", x0: 0, y0: 5, x1: 6, y1: 8 },
        { name: "Suite", x0: 6, y0: 5, x1: 12, y1: 8 },
      ],
      openings: [
        { kind: "window", wall: [0, 0, 7, 0], at: 0.5, width: 4, height: 2.3, sill: 0.1 },
        { kind: "window", wall: [7, 0, 12, 0], at: 0.5, width: 2, height: 1.4, sill: 0.9 },
        { kind: "window", wall: [0, 8, 6, 8], at: 0.5, width: 2, height: 1.4, sill: 0.9 },
        { kind: "window", wall: [6, 8, 12, 8], at: 0.5, width: 2, height: 1.4, sill: 0.9 },
        { kind: "door", wall: [0, 0, 0, 5], at: 0.6, width: 1.1, height: 2.1 },
        { kind: "door", wall: [0, 5, 6, 5], at: 0.5, width: 0.9, height: 2.1 },
        { kind: "door", wall: [6, 5, 6, 8], at: 0.5, width: 0.9, height: 2.1 },
        { kind: "door", wall: [7, 0, 7, 5], at: 0.5, width: 1.1, height: 2.1 },
      ],
    },
    exterior: [
      exteriorObject("sample-ground", "ground", "Terrain", 6, 2, { width: 34, depth: 30, height: 0.1 }, "outdoor-grass-natural"),
      exteriorObject("sample-terrace", "terrace", "Terrasse", 6, -2.4, { width: 10, depth: 4, height: 0.15 }, "outdoor-deck-wood"),
      exteriorObject("sample-pool", "pool", "Piscine", 6, -8, { width: 9, depth: 4, height: 1.5 }, "tile-ceramic-grey"),
      exteriorObject("sample-tree-west", "tree", "Arbre", -5, -4, { width: 4, depth: 4, height: 6 }),
      exteriorObject("sample-tree-east", "tree", "Arbre", 17, -3, { width: 4, depth: 4, height: 6 }),
      exteriorObject("sample-hedge", "hedge", "Haie", 6, -12.5, { width: 16, depth: 0.8, height: 1.4 }),
      exteriorObject("sample-lounge", "outdoor-furniture", "Bain de soleil", 11, -8, { width: 1.9, depth: 0.8, height: 0.6 }, "outdoor-deck-wood"),
    ],
  },
];

export function getSampleProject(slug: string): SampleProject | undefined {
  return SAMPLE_PROJECTS.find((sample) => sample.slug === slug);
}
