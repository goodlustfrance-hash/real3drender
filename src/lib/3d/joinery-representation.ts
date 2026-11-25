import { validReferences } from "../architecture/documented-presentation.ts";
import type { Opening } from '../../types/index.ts';
export interface JoineryRepresentation { generic?: boolean; width: number; height: number; profile: number; panelDepth: number; leaves: number; glazing: boolean; material: string; reference: string; }
/** Inputs width/height are the already accepted cut in metres. Profile thickness is a display
 * convention, explicitly not a measured fabrication specification. No swing/handle is inferred. */
export function joineryRepresentation(source: Opening, width: number, height: number): JoineryRepresentation|null {
 if(source.provenance?.source==='user' && !source.joinery && source.type!=='opening' && source.canonical?.physicalStatus!=='ambiguous' && source.heightStatus!=='preview-default' && width>0 && height>0 && Number.isFinite(width+height)) {
  const profile=Math.min(.045,width*.06,height*.04);
  return {width,height,profile,panelDepth:.035,leaves:source.type==='window'&&width>=1?2:1,glazing:source.type==='window',material:source.type==='window'?'Aluminium générique':'Bois générique',reference:'Menuiserie générique — conception utilisateur',generic:true};
 }
 if(!source.joinery?.documentId||(source.joinery.confidence<.8 && !(source.joinery.representationEvidence && validReferences(source.joinery.representationEvidence)))||source.type==='opening'||source.canonical?.physicalStatus==='ambiguous'||source.heightStatus==='preview-default'||!(width>0&&height>0)||!Number.isFinite(width+height))return null;
 const profile=Math.min(.04,width*.04,height*.04);
 const leaves=source.joinery.leaves;
 return {width,height,profile,panelDepth:profile*.5,leaves:leaves&&Number.isInteger(leaves)&&leaves>0&&leaves<=8?leaves:1,glazing:source.type==='window',material:source.joinery.material??'',reference:source.joinery.reference};
}

/** Neutral display frame/panel for an accepted, typed imported cut, without inventing leaf counts,
 * hardware, a joinery schedule or changing the opening. Architectural uncertainty stays intact. */
export function openingDisplayFrame(source: Opening, width: number, height: number): JoineryRepresentation | null {
 const documented=joineryRepresentation(source,width,height);
 if(documented)return documented;
 if(source.type==="opening" || source.canonical?.physicalStatus==="ambiguous" || source.heightStatus==="preview-default" || !(width>0&&height>0) || !Number.isFinite(width+height))return null;
 return {width,height,profile:Math.min(.035,width*.04,height*.04),panelDepth:source.type==="door"?.035:.008,leaves:1,glazing:source.type==="window",material:"Cadre de présentation",reference:"Cadre de présentation — détail de menuiserie non documenté"};
}
