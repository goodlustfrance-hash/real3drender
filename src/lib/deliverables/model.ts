import type { AccountMode } from '../auth/account-mode.ts';
export const TEMPLATES: Record<AccountMode, { title: string; subtitle: string; section: string; hint: string; color: string }> = {
  individual: { title: 'Mon projet d’intérieur', subtitle: 'Un lieu à mon image', section: 'Mes envies & mes choix', hint: 'Décrivez vos envies, vos couleurs et ce que vous souhaitez conserver.', color: '#3d665b' },
  architecture: { title: 'Présentation architecturale', subtitle: 'Une vision, un lieu, un projet', section: 'Parti pris architectural', hint: 'Présentez les intentions, les usages et les prochaines étapes. Les documents techniques restent disponibles dans le cabinet.', color: '#263f48' },
  design: { title: 'Proposition d’aménagement', subtitle: 'Des matières, des couleurs, une atmosphère', section: 'Le concept & les matières', hint: 'Décrivez l’ambiance, les matières, la palette et les prestations proposées.', color: '#745044' },
  real_estate: { title: 'Présentation immobilière', subtitle: 'Révéler le potentiel d’un bien', section: 'Les atouts du bien', hint: 'Renseignez l’adresse, les surfaces vérifiées, les atouts et les modalités de visite.', color: '#354e65' },
  seller: { title: 'Devis mobilier', subtitle: 'Vos meubles, chez votre client', section: 'Votre proposition', hint: 'Présentez les meubles mis en situation, leurs finitions, les dimensions et les conditions de livraison.', color: '#354d40' },
};
export const CURRENCIES: Record<string, string> = { EUR: 'Euro (EUR)', USD: 'Dollar américain (USD)', MAD: 'Dirham marocain (MAD)', AED: 'Dirham des Émirats arabes unis (AED)', GBP: 'Livre sterling (GBP)', CHF: 'Franc suisse (CHF)', CAD: 'Dollar canadien (CAD)' };
export interface Brand { slogan: string; defaultCurrency: string; bankHolder: string; bankName: string; bankIban: string; bankAccount: string; bankBic: string; showBankDetails: boolean; name: string; address: string; email: string; phone: string; website: string; legalInfo: string; primary: string; accent: string; logo: string | null }
export interface QuoteLine { id: string; name: string; detail: string; quantity: number; unitPrice: number | null; productId?: string }
export interface Deliverable {
  revision: number; mode: AccountMode; title: string; subtitle: string; reference: string; date: string; validUntil: string;
  client: string; clientEmail: string; clientPhone: string; clientAddress: string;
  overview: string; terms: string; before: string; after: string; currency: string;
  priceBasis: 'HT' | 'TTC' | 'unspecified'; taxRate: number | null; discount: number; lines: QuoteLine[];
}
export interface ProductOption { id: string; name: string; detail: string; price: number | null; currency: string; linkedTo: string[] }
export interface VisualOption { id: string; label: string }
export interface WorkspaceData { document: Deliverable; brand: Brand; products: ProductOption[]; visuals: VisualOption[]; shares: { token: string; revision: number; expiresAt: string }[] }
export class DeliverableError extends Error { status: number; constructor(message: string, status = 400) { super(message); this.status = status; } }
export function emptyBrand(mode: AccountMode): Brand { return { slogan: TEMPLATES[mode].subtitle, defaultCurrency: 'EUR', bankHolder: '', bankName: '', bankIban: '', bankAccount: '', bankBic: '', showBankDetails: true, name: '', address: '', email: '', phone: '', website: '', legalInfo: '', primary: TEMPLATES[mode].color, accent: '#d5b587', logo: null }; }
export function newDocument(mode: AccountMode, projectName: string, visuals: VisualOption[] = [], currency = 'EUR'): Deliverable {
  return { revision: 0, mode, title: TEMPLATES[mode].title, subtitle: projectName, reference: '', date: new Date().toISOString().slice(0, 10), validUntil: '', client: '', clientEmail: '', clientPhone: '', clientAddress: '', overview: '', terms: '', before: visuals.find(v => v.id === 'original')?.id ?? '', after: visuals.filter(v => v.id !== 'original').at(-1)?.id ?? '', currency, priceBasis: 'unspecified', taxRate: null, discount: 0, lines: [] };
}
const str = (value: unknown, max: number) => { if (typeof value !== 'string' || value.length > max) throw new DeliverableError('Un texte est absent ou trop long.'); return value.trim().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''); };
const number = (value: unknown, min: number, max: number) => { if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || Math.abs(value * 100 - Math.round(value * 100)) > 1e-5) throw new DeliverableError('Montant ou quantité invalide (deux décimales maximum).'); return value; };
export function readBrand(input: unknown, logo: string | null, previous?: Brand): Brand {
  if (!input || typeof input !== 'object') throw new DeliverableError('Identité invalide.');
  const v = input as Record<string, unknown>;
  const primary = str(v.primary, 7), accent = str(v.accent, 7);
  if (![primary, accent].every(c => /^#[\da-f]{6}$/i.test(c))) throw new DeliverableError('Couleur invalide.');
  const defaultCurrency = str(v.defaultCurrency ?? previous?.defaultCurrency ?? 'EUR', 3);
  if (!/^[A-Z]{3}$/.test(defaultCurrency)) throw new DeliverableError('Devise invalide.');
  const showBankDetails = v.showBankDetails ?? previous?.showBankDetails ?? true;
  if (typeof showBankDetails !== 'boolean') throw new DeliverableError('Affichage des coordonnées bancaires invalide.');
  return { slogan: str(v.slogan ?? previous?.slogan ?? '', 160), defaultCurrency, showBankDetails,
    bankHolder: str(v.bankHolder ?? previous?.bankHolder ?? '', 120), bankName: str(v.bankName ?? previous?.bankName ?? '', 120),
    bankIban: str(v.bankIban ?? previous?.bankIban ?? '', 70), bankAccount: str(v.bankAccount ?? previous?.bankAccount ?? '', 70), bankBic: str(v.bankBic ?? previous?.bankBic ?? '', 30),
    name: str(v.name, 90), address: str(v.address, 240), email: str(v.email, 160), phone: str(v.phone, 60), website: str(v.website, 160), legalInfo: str(v.legalInfo, 1000), primary, accent, logo };
}
export function readDocument(input: unknown, mode: AccountMode): Deliverable {
  if (!input || typeof input !== 'object') throw new DeliverableError('Document invalide.');
  const v = input as Record<string, unknown>;
  if (!Array.isArray(v.lines) || v.lines.length > 80) throw new DeliverableError('80 lignes maximum par document.');
  const d: Deliverable = { revision: number(v.revision, 0, 1000000), mode,
    title: str(v.title, 100), subtitle: str(v.subtitle, 160), reference: str(v.reference, 60), date: str(v.date, 10), validUntil: str(v.validUntil, 10),
    client: str(v.client, 120), clientEmail: str(v.clientEmail, 160), clientPhone: str(v.clientPhone, 60), clientAddress: str(v.clientAddress, 240),
    overview: str(v.overview, 4000), terms: str(v.terms, 4000), before: str(v.before, 100), after: str(v.after, 100), currency: str(v.currency, 3),
    priceBasis: v.priceBasis === 'HT' || v.priceBasis === 'TTC' ? v.priceBasis : 'unspecified', taxRate: v.taxRate === null ? null : number(v.taxRate, 0, 100), discount: number(v.discount, 0, 100),
    lines: v.lines.map((item: unknown) => { if (!item || typeof item !== 'object') throw new DeliverableError('Ligne invalide.'); const l = item as Record<string, unknown>; return { id: str(l.id, 80), name: str(l.name, 160), detail: str(l.detail, 500), quantity: number(l.quantity, 0.01, 10000), unitPrice: l.unitPrice === null ? null : number(l.unitPrice, 0, 10000000), ...(typeof l.productId === 'string' ? { productId: str(l.productId, 100) } : {}) }; }),
  };
  if (!Number.isInteger(d.revision) || !d.title || !/^[A-Z]{3}$/.test(d.currency)) throw new DeliverableError('Titre ou devise invalide.');
  for (const date of [d.date, d.validUntil].filter(Boolean)) if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) throw new DeliverableError('Date invalide.');
  if (new Set(d.lines.map(l => l.id)).size !== d.lines.length) throw new DeliverableError('Identifiants de lignes dupliqués.');
  return d;
}
export function totals(d: Deliverable) {
  const complete = d.lines.every(l => l.unitPrice !== null && l.name.length > 0);
  const subtotal = d.lines.reduce((sum, l) => sum + Math.round(Math.round((l.unitPrice ?? 0) * 100) * l.quantity), 0);
  const discount = Math.round(subtotal * d.discount / 100), net = subtotal - discount;
  const tax = d.priceBasis === 'HT' && d.taxRate !== null ? Math.round(net * d.taxRate / 100) : null;
  return { complete, subtotal, discount, net, tax, total: net + (tax ?? 0) };
}
export const money = (cents: number, currency: string) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100).replace(/\u202f/g, ' ');
export function issues(d: Deliverable, brand: Brand): string[] {
  const out: string[] = [];
  if (!brand.name) out.push('Ajoutez votre nom ou celui de votre entreprise.');
  if (!d.client) out.push('Renseignez le destinataire.');
  if (!d.date) out.push('Renseignez la date.');
  if (d.mode === 'seller') {
    if (!d.reference) out.push('Ajoutez un numéro de devis.');
    if (!d.before || !d.after || d.before === d.after) out.push('Choisissez deux visuels distincts pour l’avant/après.');
    if (!d.lines.length) out.push('Ajoutez les meubles au devis.');
  }
  if (!totals(d).complete) out.push('Complétez les noms et les prix de toutes les lignes.');
  if (d.lines.length && d.priceBasis === 'unspecified') out.push('Indiquez si les prix sont HT ou TTC.');
  if (d.lines.length && d.priceBasis === 'HT' && d.taxRate === null) out.push('Renseignez le taux de TVA, y compris 0 si applicable.');
  return out;
}
