import type { ArchitectureValidation } from './shadow-validation.ts';
export const LANDSCAPES = ['Conforme au projet', 'Méditerranéen premium', 'Luxuriant', 'Minimal'] as const;
export const GROUNDS = ['Gazon', 'Gravier premium', 'Pierre/pavage', 'Conforme à la scène'] as const;
export const FACADES = ['Enduit blanc premium', 'Pierre claire', 'Béton peint', 'Conserver matériau Studio'] as const;
export interface ProfessionalPreset { id: string; name: string; positive: string; negative: string; ambiance: string; materials: string; landscape: string; ground: string; facade: string; fidelity: string; }
export const PROFESSIONAL_PRESETS: ProfessionalPreset[] = [
 ['day','Extérieur premium — Jour','Lumière naturelle de jour, exposition équilibrée'],
 ['golden','Extérieur premium — Golden hour','Lumière dorée rasante, ombres douces'],
 ['pool','Vue piscine','Reflets réalistes et eau limpide de la piscine visible, sans recadrage'],
 ['entry','Façade / entrée','Lecture soignée des finitions de la façade et de l’entrée visibles'],
 ['garden','Jardin premium','Feuillages soignés et pelouse entretenue aux emplacements existants'],
 ['night','Nuit élégante','Nuit bleue, éclairage architectural chaud sans ajouter de luminaire'],
].map(([id,name,ambiance])=>({id,name,ambiance,positive:'Photographie immobilière professionnelle d’une villa premium achevée.',negative:'Aucun aspect chantier, béton brut ou terrain désertique. Aucun ajout architectural.',materials:'Finitions haut de gamme, textures fines et joints réalistes.',landscape:LANDSCAPES[0],ground:GROUNDS[0],facade:FACADES[0],fidelity:'Stricte : conserver toute la géométrie et la caméra de la source.'}));
export function presetPrompt(p: ProfessionalPreset): string {
 return `${p.positive}\nContraintes négatives : ${p.negative}\nAmbiance : ${p.ambiance}\nMatériaux : ${p.materials}\nPaysage : ${p.landscape}. Améliorer uniquement le feuillage aux positions existantes, sans ajout ni déplacement.\nSol : ${p.ground}. Appliquer seulement aux surfaces de terrain existantes ; préserver piscine, terrasses et pavages distincts.\nFaçade : ${p.facade}. Changer uniquement le revêtement, jamais les volumes ni les baies.\nFidélité : ${p.fidelity}`;
}
export function duplicatePreset(p: ProfessionalPreset, id: string): ProfessionalPreset { return {...p,id,name:p.name+' — copie'}; }
export function resetPreset(p: ProfessionalPreset): ProfessionalPreset { return {...(PROFESSIONAL_PRESETS.find(x=>x.id===p.id)||PROFESSIONAL_PRESETS[0]),id:p.id,name:p.name}; }
export function parsePresets(raw: string | null): ProfessionalPreset[] {
 try { const p:unknown=JSON.parse(raw||'null'); if(Array.isArray(p)&&p.length>0&&p.length<=100&&p.every(x=>x&&Object.keys(PROFESSIONAL_PRESETS[0]).every(k=>typeof x[k]==='string'&&x[k].length<=12000))&&new Set(p.map(x=>x.id)).size===p.length)return p; } catch {}
 return PROFESSIONAL_PRESETS.map(p=>({...p}));
}
export function fidelityLabel(v?: Pick<ArchitectureValidation,'potentialVerdict'|'calibrated'> | null): 'Conforme'|'À vérifier'|'Architecture dérivée' {
 if(v?.potentialVerdict==='REJECTED')return 'Architecture dérivée';
 // Shadow acceptance is uncalibrated and must never be advertised as certified conformity.
 return 'À vérifier';
}
