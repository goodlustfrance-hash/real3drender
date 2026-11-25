import type { ObjectFinish } from './design.ts';

export interface MaterialPreset {
  id: string;
  name: string;
  finish: ObjectFinish;
  color: string;
  roughness: number;
  pattern?: 'veins' | 'veins-gold' | 'grain' | 'burl' | 'brushed' | 'weave';
  frequency?: number;
}
/** Original procedural finishes, embedded in exports; no remote texture or paid API. */
export const MATERIAL_PRESETS: readonly MaterialPreset[] = [
  {id:'linen',name:'Lin naturel',finish:'fabric',color:'#dcd2bb',roughness:.95,pattern:'weave'},
  {id:'velvet',name:'Velours sauge',finish:'fabric',color:'#59746a',roughness:.8},
  {id:'boucle',name:'Bouclé ivoire',finish:'fabric',color:'#efe7d7',roughness:1,pattern:'weave',frequency:28},
  {id:'cognac',name:'Cuir cognac',finish:'leather',color:'#97542e',roughness:.36},
  {id:'chocolate',name:'Cuir chocolat',finish:'leather',color:'#4b3026',roughness:.4},
  {id:'ivory-leather',name:'Cuir ivoire',finish:'leather',color:'#e6ddc9',roughness:.43},
  {id:'carrara',name:'Marbre blanc · veines fines',finish:'marble',color:'#eeeae2',roughness:.16,pattern:'veins',frequency:3},
  {id:'calacatta',name:'Marbre ivoire · veines dorées',finish:'marble',color:'#f0e6d1',roughness:.13,pattern:'veins-gold',frequency:2},
  {id:'nero',name:'Marbre noir · veines claires',finish:'marble',color:'#242727',roughness:.12,pattern:'veins',frequency:4},
  {id:'verde',name:'Marbre vert profond',finish:'marble',color:'#28574a',roughness:.18,pattern:'veins',frequency:3},
  {id:'rose',name:'Marbre rose',finish:'marble',color:'#cfa598',roughness:.2,pattern:'veins',frequency:5},
  {id:'oak',name:'Chêne naturel',finish:'wood',color:'#bb8d55',roughness:.55,pattern:'grain',frequency:9},
  {id:'walnut',name:'Noyer fumé',finish:'wood',color:'#69442c',roughness:.4,pattern:'grain',frequency:14},
  {id:'ash',name:'Frêne blanchi',finish:'wood',color:'#ded3b8',roughness:.6,pattern:'grain',frequency:7},
  {id:'ebony',name:'Bois ébène',finish:'wood',color:'#302c27',roughness:.28,pattern:'grain',frequency:20},
  {id:'burl',name:'Loupe de bois',finish:'wood',color:'#a46938',roughness:.3,pattern:'burl'},
  {id:'steel',name:'Acier brossé',finish:'metal',color:'#b7c1c4',roughness:.32,pattern:'brushed'},
  {id:'chrome',name:'Chrome poli',finish:'metal',color:'#e1e8ea',roughness:.07},
  {id:'bronze',name:'Bronze patiné',finish:'metal',color:'#79543b',roughness:.42},
  {id:'black-metal',name:'Métal noir satiné',finish:'metal',color:'#282e30',roughness:.3},
  {id:'gold-polished',name:'Or poli',finish:'gold',color:'#e7bd67',roughness:.12},
  {id:'gold-brushed',name:'Or brossé',finish:'gold',color:'#d2ab60',roughness:.32,pattern:'brushed'},
  {id:'rose-gold',name:'Or rose',finish:'gold',color:'#d8a08b',roughness:.18},
  {id:'crystal-clear',name:'Cristal clair',finish:'crystal',color:'#ffffff',roughness:.04},
  {id:'crystal-smoke',name:'Cristal fumé',finish:'crystal',color:'#b8c6ca',roughness:.08},
  {id:'crystal-amber',name:'Cristal ambré',finish:'crystal',color:'#f3cb89',roughness:.07},
  {id:'diamond-clear',name:'Diamant · éclat clair',finish:'diamond',color:'#ffffff',roughness:.015},
  {id:'diamond-champagne',name:'Diamant · champagne',finish:'diamond',color:'#fff0cb',roughness:.025},
];
export function materialPreset(id: string | undefined): MaterialPreset | undefined {
  return MATERIAL_PRESETS.find(preset => preset.id === id);
}
