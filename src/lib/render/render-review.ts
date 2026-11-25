import type { RenderMetadata } from './render-store.ts';
/** Consultation/download do not certify fidelity or trigger a new generation. */
export function renderImageUrl(projectId: string, renderId: string, unverified: boolean): string {
 const url = `/api/projects/${projectId}/renders/${renderId}`;
 return unverified ? `${url}?review=1` : url;
}
export function renderDownloadUrl(projectId: string, renderId: string, unverified: boolean): string {
 const url = renderImageUrl(projectId, renderId, unverified);
 return unverified ? `${url}&download=illustration` : url;
}
export const RENDER_REVIEW_CHECKS = ['camera','proportions','openings','levels','roof','objects','materials','shadows','glazing'] as const;
export interface RenderReview { status:'pending'|'accepted'|'rejected'; decidedAt?:string; reason?:string; checks?:string[]; sourceHash?:string; }
export function renderReviewStatus(metadata:Pick<RenderMetadata,'review'|'architectureValidation'>):RenderReview['status'] {
 if(metadata.architectureValidation?.potentialVerdict==='REJECTED')return 'rejected';
 return metadata.review?.status??'pending';
}
export function usableFaithfulRender(metadata:Pick<RenderMetadata,'review'|'architectureValidation'>):boolean {
 return renderReviewStatus(metadata)==='accepted' && metadata.architectureValidation?.status!=='unavailable';
}
