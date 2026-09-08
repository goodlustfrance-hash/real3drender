import type { Coordinate, Stair } from '../../types/index.ts';
import { validReferences, type DocumentaryReference } from './documented-presentation.ts';

/** Inputs are corresponding nosings from plan and elevation, ordered bottom to top.
 * No missing nosing, tread pitch, or railing is generated. Coordinates and Z use plan metres. */
export function stairFromCorrespondingViews(input: {
  id: string; levelId: string; arrivalLevelId: string;
  edges: Array<{ start: Coordinate; end: Coordinate }>;
  elevations: number[];
  departure: number; arrival: number;
  sources: DocumentaryReference[];
}): Stair | null {
  const { edges, elevations, departure, arrival, sources } = input;
  if (sources.length < 2 || !validReferences(sources) || edges.length < 3 || edges.length !== elevations.length || !Number.isFinite(departure+arrival) || arrival <= departure || Math.abs(elevations.at(-1)!-arrival) > .001) return null;
  if (elevations.some((z,i) => !Number.isFinite(z) || z <= (i ? elevations[i-1] : departure))) return null;
  const width = Math.hypot(edges[0].end.x-edges[0].start.x,edges[0].end.y-edges[0].start.y);
  if (!Number.isFinite(width) || width <= 0 || edges.some(e => ![e.start.x,e.start.y,e.end.x,e.end.y].every(Number.isFinite) || Math.abs(Math.hypot(e.end.x-e.start.x,e.end.y-e.start.y)-width) > .01)) return null;
  const depths = edges.slice(1).map((e,i) => Math.hypot(e.start.x-edges[i].start.x,e.start.y-edges[i].start.y));
  if (depths.some(d => d <= 0)) return null;
  const middle = (edge: typeof edges[number]) => ({ x:(edge.start.x+edge.end.x)/2, y:(edge.start.y+edge.end.y)/2 });
  const from = middle(edges[0]), to = middle(edges.at(-1)!);
  return {
    id:input.id, name:'Escalier extérieur documenté', location:'exterior', levelId:input.levelId, connectsToLevelId:input.arrivalLevelId,
    position:{x:(from.x+to.x)/2,y:(from.y+to.y)/2},
    footprint:[edges[0].start,edges[0].end,edges.at(-1)!.end,edges.at(-1)!.start],
    width, widthStatus:'measured', tread:[...depths].sort((a,b)=>a-b)[Math.floor(depths.length/2)], treadStatus:'measured',
    steps:edges.slice(0,-1).map((edge,i)=>({index:i+1,kind:'straight',polygon:[edge.start,edge.end,edges[i+1].end,edges[i+1].start],treadElevationZ:elevations[i]-departure,riserHeight:elevations[i]-(i?elevations[i-1]:departure)})),
    stepCount:edges.length-1,riserCount:edges.length,totalRise:arrival-departure,totalRiseStatus:'measured',
    riserHeight:(arrival-departure)/edges.length,riserHeightStatus:'derived',ascent:{from,to},
    landings:[], incomplete:false, confidence:.9, documentarySources:sources,
    provenance:{source:'imported',provider:'cross-document-vector-review'},
    warnings:['Marches issues des traits correspondants plan/façade. L’intervalle élargi reste sa surface dessinée, sans marches interpolées ni qualification de palier non écrite. Matériau et garde-corps non documentés : aucun ajouté.'],
  };
}
