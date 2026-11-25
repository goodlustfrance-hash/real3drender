import { materialPreset } from './material-library.ts';
import { validatePlanReferences, type PlanReference, type PlanView } from './plan-references.ts';
import { validateGraphics, validateTexture, validateDecals, type GraphicAsset, type GraphicTexture, type GraphicDecal } from "./graphics.ts";
import { organicProblem } from "./organic.ts";
import { readColorReference, type ColorReference } from '../color/palettes.ts';
import type { CatalogProductCategory } from '../catalog/catalog-product-types.ts';

export type ObjectShape = 'box' | 'rounded' | 'cylinder' | 'sphere' | 'contour' | 'spline' | 'lathe' | 'gem';
export type ObjectFinish = 'fabric' | 'wood' | 'metal' | 'plastic' | 'stone' | 'mirror' | 'leather' | 'marble' | 'gold' | 'crystal' | 'diamond';
export type Point2 = { x: number; y: number };
export interface ObjectPart {
  id: string; name: string; shape: ObjectShape;
  x: number; y: number; z: number; width: number; height: number; depth: number;
  upholstery?: 'tufted'|'stitched';
  upholsterySurface?: 'front'|'top'|'all'; upholsterySize?: number;
  materialPreset?: string;
  profileView?: PlanView; color: string; finish: ObjectFinish; colorReference?: ColorReference; points?: Point2[]; texture?: GraphicTexture; decals?: GraphicDecal[];
}
export interface ObjectDesign { version: 1; name: string; category: CatalogProductCategory; parts: ObjectPart[]; references?: PlanReference[]; graphics?: Record<string, GraphicAsset> }
export const WORKSHOP_TAG = 'object-workshop-v1';
export const MAX_OBJECT_PARTS = 32;
export const FINISHES = { fabric: 'Tissu', leather: 'Cuir', wood: 'Bois', metal: 'Métal', plastic: 'Laque mate', stone: 'Pierre', mirror: 'Miroir', marble: 'Marbre', gold: 'Or', crystal: 'Cristal', diamond: 'Diamant' } as const;
export const SHAPES = { box: 'Bloc', rounded: 'Bloc arrondi', cylinder: 'Cylindre', sphere: 'Forme ovale', contour: 'Contour du croquis', spline: 'Contour courbe extrudé', lathe: 'Profil tourné', gem: 'Pierre facettée' } as const;
const CATEGORIES = ['canape','fauteuil','table','chaise','luminaire','rangement','tapis','decoration','autre'];

export function contourProblem(points: Point2[]): string | null {
  if (!Array.isArray(points) || points.length < 3 || points.length > 64) return 'Placez entre 3 et 64 points pour fermer votre contour.';
  if (points.some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) return 'Gardez le tracé à l’intérieur du croquis.';
  const cross = (a: Point2, b: Point2, c: Point2) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  let area = 0;
  for (let i=0;i<points.length;i++) {
    const a=points[i], b=points[(i+1)%points.length]; area+=a.x*b.y-b.x*a.y;
    if (Math.hypot(a.x-b.x,a.y-b.y)<.002) return 'Deux points sont trop proches. Retirez le dernier point.';
    for(let j=i+1;j<points.length;j++) {
      if(j===i+1||(i===0&&j===points.length-1))continue;
      const c=points[j],d=points[(j+1)%points.length];
      // Bounding boxes include collinear/touching edges: those also make an ambiguous solid.
      if(Math.max(a.x,b.x)>=Math.min(c.x,d.x)&&Math.max(c.x,d.x)>=Math.min(a.x,b.x)&&Math.max(a.y,b.y)>=Math.min(c.y,d.y)&&Math.max(c.y,d.y)>=Math.min(a.y,b.y)&&cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0) return 'Le contour se croise. Revenez au point précédent pour le corriger.';
    }
  }
  return Math.abs(area)<.002 ? 'Le contour doit couvrir une surface, pas seulement une ligne.' : null;
}
export function designBounds(design: ObjectDesign) {
  const min={x:Math.min(...design.parts.map(p=>p.x)),y:Math.min(...design.parts.map(p=>p.y)),z:Math.min(...design.parts.map(p=>p.z))};
  const max={x:Math.max(...design.parts.map(p=>p.x+p.width)),y:Math.max(...design.parts.map(p=>p.y+p.height)),z:Math.max(...design.parts.map(p=>p.z+p.depth))};
  return { min, width:max.x-min.x,height:max.y-min.y,depth:max.z-min.z };
}
export function validateObjectDesign(value: unknown): ObjectDesign {
  if(!value||typeof value!=='object')throw Error('Création illisible.');
  const d=value as ObjectDesign;
  if(d.version!==1||typeof d.name!=='string'||!d.name.trim()||d.name.length>120||!CATEGORIES.includes(d.category))throw Error('Donnez un nom et une catégorie à votre création.');
  if(!Array.isArray(d.parts)||!d.parts.length||d.parts.length>MAX_OBJECT_PARTS)throw Error(`Assemblez entre 1 et ${MAX_OBJECT_PARTS} éléments.`);
  const graphics = validateGraphics(d.graphics);
  const references = validatePlanReferences(d.references);
  if(references.reduce((n,r)=>n+r.dataUrl.length,0)+Object.values(graphics).reduce((n,g)=>n+g.dataUrl.length,0)>10_000_000)throw Error('Plans et visuels dépassent 10 Mo. Retirez une référence ou un motif pour conserver un fichier réouvrable.');
  const ids=new Set<string>();
  const parts=d.parts.map(p=>{
    if(!p||typeof p.id!=='string'||!p.id||p.id.length>100||ids.has(p.id)||typeof p.name!=='string'||!p.name.trim()||p.name.length>80)throw Error('Chaque élément doit avoir un nom et un identifiant distinct.');
    ids.add(p.id);
    if(!Object.hasOwn(SHAPES,p.shape)||!Object.hasOwn(FINISHES,p.finish)||!/^#[0-9a-f]{6}$/i.test(p.color))throw Error('Forme, matière ou couleur invalide.');
    for(const key of ['width','height','depth'] as const)if(!Number.isFinite(p[key])||p[key]<.1||p[key]>2000)throw Error('Les dimensions doivent être comprises entre 0,1 et 2 000 cm.');
    for(const key of ['x','y','z'] as const)if(!Number.isFinite(p[key])||Math.abs(p[key])>2000)throw Error('Position hors des limites de l’atelier.');
    if(p.shape==='spline'||p.shape==='lathe'){const problem=organicProblem(p.points,p.shape==='lathe');if(problem)throw Error(problem);}
    if(p.upholstery && !['tufted','stitched'].includes(p.upholstery))throw Error('Détail de sellerie invalide.');
    if(p.upholstery==='stitched'&&!['box','rounded'].includes(p.shape))throw Error('Les surpiqûres s’appliquent à un bloc ou un bloc arrondi.');
    if(p.upholsterySurface!==undefined&&!['front','top','all'].includes(p.upholsterySurface))throw Error('Surface de capitonnage invalide.');
    if(p.upholsterySize!==undefined&&(!Number.isFinite(p.upholsterySize)||p.upholsterySize<4||p.upholsterySize>50))throw Error('Le motif doit mesurer entre 4 et 50 cm.');
    if(p.materialPreset!==undefined&&materialPreset(p.materialPreset)?.finish!==p.finish)throw Error('Cette finition ne correspond pas à la matière.');
    const texture=validateTexture(p.texture,graphics),decals=validateDecals(p.decals,graphics);
    const colorReference=p.colorReference ? readColorReference(p.colorReference) : undefined;
    if(p.shape==='contour'){const problem=contourProblem(p.points!);if(problem)throw Error(problem);}
    return {...(p.materialPreset?{materialPreset:p.materialPreset}:{}),...(p.upholsterySurface?{upholsterySurface:p.upholsterySurface}:{}),...(p.upholsterySize!==undefined?{upholsterySize:p.upholsterySize}:{}),...(p.upholstery?{upholstery:p.upholstery}:{}),...(p.profileView&&['front','top','side'].includes(p.profileView)?{profileView:p.profileView}:{}),id:p.id,name:p.name.trim(),shape:p.shape,x:p.x,y:p.y,z:p.z,width:p.width,height:p.height,depth:p.depth,color:p.color,finish:p.finish,...(colorReference?.hex===p.color.toLowerCase()?{colorReference}:{}),...(texture?{texture}:{}),...(decals?{decals}:{}),...(['contour','spline','lathe'].includes(p.shape)?{points:p.points!.map(({x,y})=>({x,y}))}:{})};
  });
  const clean={version:1 as const,name:d.name.trim(),category:d.category,parts,...(references.length?{references}:{}),...(Object.keys(graphics).length?{graphics}:{})};const b=designBounds(clean);
  if(Math.max(b.width,b.height,b.depth)>2000)throw Error('L’objet complet doit tenir dans 2 000 cm par direction.');
  return clean;
}
export function resizeObject(design: ObjectDesign, dimensions: {width:number;height:number;depth:number}): ObjectDesign {
  const b=designBounds(design), sx=dimensions.width/b.width, sy=dimensions.height/b.height, sz=dimensions.depth/b.depth;
  return {...design,parts:design.parts.map(p=>({...p,x:(p.x-b.min.x)*sx,y:(p.y-b.min.y)*sy,z:(p.z-b.min.z)*sz,width:p.width*sx,height:p.height*sy,depth:p.depth*sz}))};
}
export const TEMPLATES = { sofa:'Canapé', chesterfield:'Chesterfield', stitched:'Canapé surpiqué', club:'Fauteuil club', ottoman:'Pouf surpiqué', armchair:'Fauteuil', table:'Table', cabinet:'Meuble de rangement', lamp:'Lampe à poser', floorlamp:'Lampadaire', chandelier:'Lustre', rug:'Tapis', mirror:'Miroir', vase:'Vase sculptural', custom:'Objet libre / croquis' } as const;
export function newObjectDesign(template: keyof typeof TEMPLATES): ObjectDesign {
  const parts:ObjectPart[]=[];
  const part=(name:string,shape:ObjectShape,x:number,y:number,z:number,width:number,height:number,depth:number,finish:ObjectFinish='wood',color='#a47a4e')=>parts.push({id:`part-${parts.length+1}`,name,shape,x,y,z,width,height,depth,finish,color});
  if(['sofa','armchair','chesterfield','stitched','club'].includes(template)) {
    const w=['sofa','chesterfield','stitched'].includes(template)?220:90;
    for(const x of [8,w-15])for(const z of [8,77])part('Pied','cylinder',x,0,z,7,14,7,'wood','#473529');
    part('Structure','rounded',0,12,0,w,26,95,'fabric','#d6c7ad');
    part('Dossier','rounded',0,37,0,w,48,18,'fabric','#d6c7ad');
    part('Accoudoir gauche','rounded',0,30,12,17,33,83,'fabric','#cbb998');
    part('Accoudoir droit','rounded',w-17,30,12,17,33,83,'fabric','#cbb998');
    const seats=w>100?3:1;
    for(let i=0;i<seats;i++)part(`Coussin ${i+1}`,'rounded',17+i*(w-34)/seats,38,18,(w-34)/seats,12,76,'fabric','#dfd1b8');
    if(template==='chesterfield'||template==='club') {
      for(const p of parts)if(p.finish==='fabric') {p.finish='leather';p.color=p.name.startsWith('Coussin')?'#825439':'#69432d';}
      const back=parts.find(p=>p.name==='Dossier')!;back.upholstery='tufted';back.height=42;
      for(const arm of parts.filter(p=>p.name.startsWith('Accoudoir'))) {arm.height=29;arm.width=25;arm.y=30;if(arm.name.endsWith('droit'))arm.x=w-25;}
      part('Accoudoir roulé gauche','sphere',0,50,12,27,29,83,'leather','#69432d');
      part('Accoudoir roulé droit','sphere',w-27,50,12,27,29,83,'leather','#69432d');
      for(const cushion of parts.filter(p=>p.name.startsWith('Coussin'))) {cushion.x=25+(cushion.x-17)*(w-50)/(w-34);cushion.width=(w-50)/seats;cushion.upholstery='stitched';}
    }
    if(template==='stitched')for(const p of parts)if(p.finish==='fabric'){p.color='#58706a';if(p.name.startsWith('Coussin'))p.upholstery='stitched';}
  } else if(template==='ottoman') {
    for(const x of [8,71])for(const z of [8,51])part('Pied','cylinder',x,0,z,6,12,6,'wood','#413027');
    part('Socle tapissé','rounded',0,10,0,85,25,65,'leather','#805138');
    part('Assise surpiquée','rounded',0,34,0,85,14,65,'leather','#936347');parts.at(-1)!.upholstery='stitched';
  } else if(template==='table') {
    part('Plateau','rounded',0,72,0,160,5,90);
    for(const x of [10,140])for(const z of [10,70])part('Pied','box',x,0,z,10,72,10,'metal','#303637');
  } else if(template==='cabinet') {
    part('Fond','box',0,0,0,120,80,3);
    part('Bas','box',0,0,0,120,4,45);part('Dessus','box',0,76,0,120,4,45);
    part('Côté gauche','box',0,0,0,4,80,45);part('Côté droit','box',116,0,0,4,80,45);
    part('Étagère','box',4,38,0,112,3,44);
    part('Porte gauche','box',4,4,43,55,72,2,'plastic','#e6e0d3');part('Porte droite','box',61,4,43,55,72,2,'plastic','#e6e0d3');
  } else if(template==='lamp'||template==='floorlamp') {
    const tall=template==='floorlamp',h=tall?160:58,w=tall?48:34;
    part('Socle','cylinder',w*.2,0,w*.2,w*.6,tall?4:3,w*.6,'stone','#b8b1a0');
    part('Tige','cylinder',w/2-1.4,3,w/2-1.4,2.8,h*.65,2.8,'metal','#ad8d58');
    part('Abat-jour','lathe',0,h*.65,0,w,h*.35,w,'fabric','#eee2c9');
    parts.at(-1)!.points=[{x:.55,y:0},{x:.72,y:.5},{x:1,y:1}];
  } else if(template==='chandelier') {
    part('Fixation plafond','cylinder',37,95,37,16,5,16,'metal','#ad8d58');
    part('Suspension centrale','cylinder',43,42,43,4,55,4,'metal','#ad8d58');
    part('Traverse horizontale','box',0,40,42,90,3,6,'metal','#ad8d58');
    part('Traverse profonde','box',42,40,0,6,3,90,'metal','#ad8d58');
    for(const [x,z] of [[0,38],[76,38],[38,0],[38,76]]) {
      part('Support de globe','cylinder',x+5,15,z+5,4,28,4,'metal','#ad8d58');
      part('Globe opalin','sphere',x,0,z,14,18,14,'plastic','#f2ead7');
    }
  } else if(template==='rug') {
    part('Bordure du tapis','rounded',0,0,0,200,1.2,300,'fabric','#a39176');
    part('Centre du tapis','rounded',7,1.1,7,186,.4,286,'fabric','#d3c6ad');
  } else if(template==='mirror') {
    part('Cadre du miroir','rounded',0,0,0,70,110,4,'metal','#af9063');
    part('Surface du miroir','rounded',3,3,3.9,64,104,.3,'mirror','#ffffff');
  } else if(template==='vase') {
    part('Corps du vase','lathe',0,0,0,30,45,30,'stone','#cebfaa');
    parts.at(-1)!.points=[{x:.4,y:0},{x:.35,y:.2},{x:.9,y:.55},{x:.78,y:.85},{x:.5,y:1}];
  } else part('Mon volume','box',0,0,0,60,60,60,'plastic','#c4cbb8');
  return {version:1,name:TEMPLATES[template],category:['sofa','chesterfield','stitched'].includes(template)?'canape':['armchair','club','ottoman'].includes(template)?'fauteuil':template==='table'?'table':template==='cabinet'?'rangement':['lamp','floorlamp','chandelier'].includes(template)?'luminaire':template==='rug'?'tapis':'decoration',parts};
}

/** Recipes travel with their GLB; reopening never guesses dimensions from a picture. */
export function readObjectDesignGlb(bytes: Uint8Array): ObjectDesign {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(bytes.length<20||view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.length||view.getUint32(16,true)!==0x4e4f534a)throw Error('Ce fichier ne contient pas de création cotée modifiable.');
  const length=view.getUint32(12,true);if(length>12_000_000||20+length>bytes.length)throw Error('Création illisible.');
  const json=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+length)));
  const recipe=json.nodes?.find((n:{extras?:{real3dObjectDesign?:unknown}})=>n.extras?.real3dObjectDesign)?.extras?.real3dObjectDesign;
  return validateObjectDesign(recipe);
}
