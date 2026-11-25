export type PlanView='front'|'top'|'side';
export interface PlanReference { id:string;name:string;dataUrl:string;width:number;height:number;view:PlanView }
export const PLAN_VIEWS:Record<PlanView,string>={front:'Vue de face',top:'Vue de dessus',side:'Vue de côté'};
export const MAX_PLAN_REFERENCES=12;
export function validatePlanReferences(value:unknown):PlanReference[] {
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>MAX_PLAN_REFERENCES)throw Error('Importez au maximum 12 vues de référence.');
  let bytes=0;const ids=new Set<string>();
  return value.map((r:PlanReference)=>{
    if(!r||typeof r.id!=='string'||!r.id||r.id.length>100||ids.has(r.id)||typeof r.name!=='string'||!r.name.trim()||r.name.length>160||!Object.hasOwn(PLAN_VIEWS,r.view))throw Error('Vue de référence invalide.');
    if(typeof r.dataUrl!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(r.dataUrl))throw Error('Format de référence invalide.');
    bytes+=r.dataUrl.length;if(bytes>6_000_000)throw Error('Les aperçus des plans dépassent 6 Mo. Retirez une vue.');
    if(![r.width,r.height].every(n=>Number.isInteger(n)&&n>0&&n<=1800))throw Error('Dimensions de référence invalides.');
    ids.add(r.id);return {id:r.id,name:r.name.trim(),dataUrl:r.dataUrl,width:r.width,height:r.height,view:r.view};
  });
}
