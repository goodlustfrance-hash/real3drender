import type { Coordinate, Opening, ProjectPlan } from '../../types/index.ts';

export interface DocumentaryReference { documentId: string; page: number; label: string; sha256: string }
export interface OpeningRepresentation {
  openingId: string;
  /** Only a documented component, never an automatic clamp to the host wall. */
  component: { width: number; height: number; sill: number; lintel: number; leaves?: number };
  sources: DocumentaryReference[];
  reason: string;
}
export interface FacadeElement {
  id: string;
  kind: 'guardrail' | 'cladding' | 'screen' | 'parapet';
  start: Coordinate; end: Coordinate;
  bottomZ: number; topZ: number;
  levelId?: string;
  /** Metres. A display thickness must not be represented as a fabrication dimension. */
  thickness: number;
  thicknessStatus: 'documented' | 'presentation';
  mount?: { wallId: string; side: 'left' | 'right' };
  sources: DocumentaryReference[];
}
export function resolvedFacadeElements(plan: ProjectPlan): FacadeElement[] {
  return (plan.facadeElements ?? []).flatMap(element => {
    if (!element.mount) return [element];
    const wall = plan.walls.find(w => w.id === element.mount!.wallId);
    if (!wall || !wall.thickness) return [];
    const dx=wall.end.x-wall.start.x, dy=wall.end.y-wall.start.y, length=Math.hypot(dx,dy);
    if (!length) return [];
    const sign=element.mount.side === 'left' ? 1 : -1;
    const nx=-dy/length*sign, ny=dx/length*sign;
    const metresPerUnit=plan.unit === 'm' ? 1 : plan.unit === 'cm' ? .01 : .001;
    const distance=wall.thickness/2+(element.thickness/2+.001)/metresPerUnit;
    const mount=(p:Coordinate)=>{const signed=(p.x-wall.start.x)*nx+(p.y-wall.start.y)*ny;return {x:p.x+(distance-signed)*nx,y:p.y+(distance-signed)*ny};};
    return [{...element,start:mount(element.start),end:mount(element.end)}];
  });
}
export interface SurfaceFinish {
  id: string;
  type: 'wood' | 'stone' | 'documented-colour';
  targetSurface: { kind: 'wall' | 'facade-element'; id: string };
  sourceLabel: string;
  sources: DocumentaryReference[];
  confidence: number;
  /** Studio swatch, not a paint manufacturer/RAL specification. */
  presentationColour: string;
}
export const validReferences = (sources: DocumentaryReference[] | undefined) => Array.isArray(sources) && sources.length > 0 && sources.every(s => s?.documentId && Number.isInteger(s.page) && s.page > 0 && /^[a-f0-9]{64}$/.test(s.sha256) && s.label);
export function documentedOpeningRepresentation(opening: Opening, plan: ProjectPlan): Opening {
  const resolution = plan.openingRepresentations?.find(r => r.openingId === opening.id);
  if (!resolution || !validReferences(resolution.sources) || new Set(resolution.sources.map(s => `${s.documentId}:${s.page}`)).size < 2) return opening;
  const c = resolution.component;
  if (!c) return opening;
  const host = plan.walls.find(w => w.id === opening.hostWallId);
  if (!host || ![c.width,c.height,c.sill,c.lintel].every(Number.isFinite) || c.width <= 0 || c.height <= 0 || c.sill < 0 || Math.abs(c.sill+c.height-c.lintel) > .001 || c.lintel > host.height || !opening.joinery) return opening;
  // Width remains the canonical plan cut; a facade resolution cannot move the opening/jambs.
  if (opening.width === undefined || Math.abs(c.width-opening.width) > .001) return opening;
  return { ...opening, height: c.height, elevationZ: c.sill, heightStatus: 'known',
    joinery: { ...opening.joinery, leaves: c.leaves ?? opening.joinery.leaves,
      representationEvidence: resolution.sources, lintel: c.lintel } };
}
export function validFacadeElement(element: FacadeElement) {
  return !!element?.start && !!element?.end && validReferences(element.sources) && [element.start.x,element.start.y,element.end.x,element.end.y,element.bottomZ,element.topZ,element.thickness].every(Number.isFinite)
    && element.topZ > element.bottomZ && element.thickness > 0 && Math.hypot(element.end.x-element.start.x,element.end.y-element.start.y) > 0;
}
