import { isValidPhotoZone, describePhotoZonePosition, PHOTO_ZONE_ACTION_LABELS, type PhotoZone, type PhotoZoneAction } from './photo-zone.ts';
import { photoImageSlots, type PhotoProductReference } from './types.ts';
import type { AiTaskType } from '../ai-guard/model-capabilities.ts';

export const MAX_PHOTO_EDITS = 12;
export const EDIT_ACTIONS: Record<PhotoZoneAction, string> = { change: 'Remplacer', remove: 'Supprimer', add: 'Ajouter', material: 'Changer la matière / couleur' };
export interface PhotoEdit { id: string; action: PhotoZoneAction; zone: PhotoZone; instruction: string; referenceIndex?: number }
export interface PhotoEditDraft { id: string; action: PhotoZoneAction; zone: PhotoZone | null; instruction: string; referenceKey?: string }
export interface EditReference { key: string; zone?: PhotoZone | null }

/** No truncation or implicit remapping: every selected product is assigned exactly once. */
export function parsePhotoEdits(raw: unknown, productCount: number): PhotoEdit[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PHOTO_EDITS) throw new Error(`Préparez entre 1 et ${MAX_PHOTO_EDITS} retouches par image.`);
  const ids = new Set<string>(), used = new Set<number>();
  const edits = raw.map((value, i): PhotoEdit => {
    const fail = (message: string): never => { throw new Error(`Retouche ${i + 1} : ${message}`); };
    if (!value || typeof value !== 'object') return fail('sélection invalide.');
    const e = value as Record<string, unknown>;
    if (typeof e.id !== 'string' || !e.id || e.id.length > 180 || ids.has(e.id)) return fail('identifiant invalide ou dupliqué.');
    ids.add(e.id);
    if (typeof e.action !== 'string' || !Object.hasOwn(PHOTO_ZONE_ACTION_LABELS, e.action)) return fail('choisissez une action.');
    if (!isValidPhotoZone(e.zone)) return fail('entourez l’objet ou son emplacement sur la photo.');
    if (typeof e.instruction !== 'string' || e.instruction.length > 300) return fail('la précision doit contenir au maximum 300 caractères.');
    const instruction = e.instruction.trim(), action = e.action as PhotoZoneAction;
    if (e.referenceIndex !== undefined) {
      if (!Number.isInteger(e.referenceIndex) || (e.referenceIndex as number) < 0 || (e.referenceIndex as number) >= productCount || used.has(e.referenceIndex as number)) return fail('choisissez un produit distinct de votre sélection.');
      if (action !== 'change' && action !== 'add') return fail('un produit s’utilise avec Ajouter ou Remplacer.');
      used.add(e.referenceIndex as number);
    } else if (action !== 'remove' && !instruction) return fail('choisissez un produit ou décrivez le résultat souhaité.');
    return { id: e.id, action, zone: { ...e.zone }, instruction, ...(e.referenceIndex !== undefined ? { referenceIndex: e.referenceIndex as number } : {}) };
  });
  if (used.size !== productCount) throw new Error('Affectez chaque produit à une retouche ou retirez-le de la sélection.');
  return edits;
}

/** New catalogue selections become visible editable cards; removed references cannot leave ghost cards. */
export function effectiveDraftEdits(drafts: PhotoEditDraft[], references: EditReference[]): PhotoEditDraft[] {
  const available = new Set(references.map(r => r.key));
  const kept = drafts.filter(e => !e.referenceKey || available.has(e.referenceKey));
  return [...kept, ...references.filter(r => !kept.some(e => e.referenceKey === r.key)).map(r => ({ id: `product:${r.key}`, action: 'add' as const, zone: r.zone ?? null, instruction: '', referenceKey: r.key }))];
}
export function serializePhotoEdits(drafts: PhotoEditDraft[], references: EditReference[]): PhotoEdit[] {
  return parsePhotoEdits(drafts.map(e => ({ id: e.id, action: e.action, zone: e.zone, instruction: e.instruction, ...(e.referenceKey ? { referenceIndex: references.findIndex(r => r.key === e.referenceKey) } : {}) })), references.length);
}
export function editsProblem(drafts: PhotoEditDraft[], references: EditReference[]): string | null {
  if (!drafts.length) return null;
  try { serializePhotoEdits(drafts, references); return null; } catch (e) { return e instanceof Error ? e.message : 'Vérifiez vos retouches.'; }
}
export const erasesPhotoEdit = (edit: { action: PhotoZoneAction }) => edit.action === 'change' || edit.action === 'remove';
export function photoEditsTask(edits: Array<{ action: PhotoZoneAction }>, productCount: number): AiTaskType {
  if (edits.some(erasesPhotoEdit)) return productCount ? 'photo-replace' : 'photo-remove';
  if (edits.every(e => e.action === 'remove')) return 'photo-remove';
  if (edits.every(e => e.action === 'material')) return 'photo-material';
  return productCount || edits.some(e => e.action === 'add') ? 'photo-add' : 'photo-edit';
}
export function buildPhotoEditsInstruction(edits: PhotoEdit[], products: PhotoProductReference[], prompt: string, mask: boolean): string {
  const slots = photoImageSlots({ photo: '', mask: mask ? 'guide' : null, products });
  const rows = edits.map((edit, i) => {
    const z = edit.zone;
    const position = `rectangle x=${(z.x * 100).toFixed(1)} %, y=${(z.y * 100).toFixed(1)} %, largeur=${(z.width * 100).toFixed(1)} %, hauteur=${(z.height * 100).toFixed(1)} %, ${describePhotoZonePosition(z)}`;
    const product = edit.referenceIndex === undefined ? null : products[edit.referenceIndex];
    const reference = product ? `Produit EXACT de l’image ${slots.findIndex(s => s.role === 'product' && s.product === product) + 1} : ${product.name || 'produit fourni'}.${product.glb ? ' La référence suivante est sa silhouette, pas un autre objet.' : ''} ${product.dimensions ? `Dimensions catalogue : ${JSON.stringify(product.dimensions)}.` : ''} Préserve sa forme, ses proportions, ses finitions et sa couleur ; adapte uniquement sa perspective, son échelle et sa lumière à la pièce.` : '';
    const action = { change: 'Retire entièrement l’ancien objet et son ombre, reconstruis le fond puis place son remplaçant. Aucun ancien fragment ne doit subsister.', remove: 'Retire uniquement l’objet désigné et son ombre. Reconstruis le sol ou le fond. Aucun nouvel objet dans cette sélection.', add: 'Ajoute le produit ou l’objet demandé dans cet espace libre, en conservant le mobilier existant.', material: 'Modifie uniquement la matière ou la couleur demandée ; conserve la forme, le volume et la position de l’objet.' }[edit.action];
    return `RETOUCHE ${i + 1} — ${EDIT_ACTIONS[edit.action]} — ${position}. ${action} ${reference}${edit.instruction ? ` Précision locale : ${edit.instruction}` : ''}`;
  });
  return [
    'MODIFIE UNE SEULE PHOTO. L’image 1 est la pièce source. Exécute TOUTES les retouches ci-dessous ENSEMBLE et renvoie UNE SEULE image finale, sans montage avant/après ni collage de références. Chaque action appartient uniquement à sa sélection : ne généralise jamais Supprimer ou Remplacer aux autres objets.',
    mask ? 'L’image 2 marque en MAGENTA uniquement les zones de suppression ou de remplacement des ANCIENS objets. Le magenta ne concerne pas les zones Ajouter ou Modifier. Ne reproduis jamais cette couleur dans le résultat.' : '',
    ...rows,
    'Retire les anciens objets demandés avant d’intégrer les produits. Chaque produit apparaît une seule fois, dans la zone qui lui est attribuée. Respecte perspective, échelle et occlusions entre objets. Les pieds des meubles doivent toucher le sol, jamais une table ou un autre meuble ; ajoute des ombres de contact réalistes. Ne change ni caméra, ni cadrage, ni architecture. Conserve tous les pixels en dehors de l’union des sélections.',
    prompt.trim() ? `Précisions générales, sans annuler les actions locales : ${prompt.trim()}` : '',
  ].filter(Boolean).join('\n\n');
}
