// Liste des capacités IA — extraite de provider-config-store.ts (ticket « SUPER ADMIN CONFIGURATION
// ÉDITABLE ») pour qu'un module de réglages purs puisse la lire SANS importer le store, qui lui
// importe désormais ces réglages. Un cycle d'import entre les deux laisserait, à l'initialisation,
// l'une des deux constantes `undefined` selon l'ordre d'évaluation des modules. Le store
// ré-exporte ces deux symboles : aucun import existant n'a besoin de changer.
export type ProviderCapability = "plan-analysis" | "image-render" | "photo-redesign" | "design-suggestion" | "video-generation" | "email";
export const PROVIDER_CAPABILITIES: ProviderCapability[] = ["plan-analysis", "image-render", "photo-redesign", "design-suggestion", "video-generation", "email"];
