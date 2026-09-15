import type { RenderMetadata } from './render-store.ts';
export const RENDER_REVIEW_CHECKS = ['camera','proportions','openings','levels','roof','objects','materials','shadows','glazing'] as const;
export interface RenderReview { status:'pending'|'accepted'|'rejected'; decidedAt?:string; reason?:string; checks?:string[]; sourceHash?:string; }
export function renderReviewStatus(metadata:Pick<RenderMetadata,'review'|'architectureValidation'>):RenderReview['status'] {
 if(metadata.architectureValidation?.potentialVerdict==='REJECTED')return 'rejected';
 return metadata.review?.status??'pending';
}
export function usableFaithfulRender(metadata:Pick<RenderMetadata,'review'|'architectureValidation'>):boolean {
 return renderReviewStatus(metadata)==='accepted' && metadata.architectureValidation?.status!=='unavailable';
}
