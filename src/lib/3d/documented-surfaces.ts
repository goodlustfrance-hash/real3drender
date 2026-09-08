import type { Coordinate } from '../../types/index.ts';
/** Documentary surfaces are independent of canonical walls/openings. Elevations and thickness
 * are metres; polygon coordinates use the plan unit. Presentation material is not evidence. */
export interface DocumentedSurface {
 id: string; kind: 'roof-slab'|'roof-terrace'|'parapet'|'vegetated-zone';
 label: string; polygon: Coordinate[]; holes?: Coordinate[][];
 elevationZ: number; thickness: number; levelId?: string;
 presentationMaterialId?: string;
 evidence: { documentId: string; page: number; sourceSha256: string; method: string; notes: string[]; sourcePolygon?: Coordinate[]; registration?: { metresPerPoint: number; offsetX: number; offsetY: number }; };
}
/** A typed documentary record alone is insufficient: refuse incomplete geometry/provenance. */
export function validDocumentedSurface(s: DocumentedSurface): boolean {
 return !!s?.evidence?.documentId && /^[a-f0-9]{64}$/.test(s.evidence.sourceSha256)
  && Number.isInteger(s.evidence.page)&&s.evidence.page>0
  && Number.isFinite(s.elevationZ)&&Number.isFinite(s.thickness)&&s.thickness>0
  && [s.polygon,...(s.holes??[])].every(p=>p.length>=3&&p.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)));
}
