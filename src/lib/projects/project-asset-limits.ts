// LIMITES D'IMPORT DEPUIS L'APPAREIL, SANS AUCUNE DÉPENDANCE.
//
// Même raison d'être que document-limits.ts : l'interface, la route et le magasin doivent lire les
// MÊMES nombres, et l'interface ne peut pas importer un module qui tire `node:fs` dans le bundle du
// navigateur. Un écart entre « ce que l'écran annonce » et « ce que le serveur accepte » produit
// exactement l'erreur la plus frustrante qui soit : un fichier refusé après l'attente de l'envoi.

/** Une photo de référence. Généreux : un téléphone récent produit couramment 8 à 12 Mo en HEIC
 *  converti, et refuser la photo qu'on vient de prendre en magasin serait absurde. */
export const MAX_ASSET_IMAGE_BYTES = 20 * 1024 * 1024;

/** Un modèle 3D. Plus large que l'image : un GLB avec ses textures intégrées les dépasse vite.
 *  Au-delà, ce n'est plus un meuble mais une scène — et le navigateur du client ne la chargera pas. */
export const MAX_ASSET_MODEL_BYTES = 40 * 1024 * 1024;

/** Bornes de plausibilité d'un encombrement saisi ou détecté, en MÈTRES. Elles n'existent pas pour
 *  faire joli : une dimension aberrante part telle quelle au fournisseur d'image et lui fait poser
 *  un canapé de la taille d'une maison. 1 mm à 50 m couvre du bouton de porte au grand arbre. */
export const MIN_ASSET_DIMENSION_M = 0.001;
export const MAX_ASSET_DIMENSION_M = 50;

/** Nombre d'imports conservés par projet. Un garde-fou de stockage, pas une limite d'usage :
 *  « Utiliser une fois » ne consomme rien de durable au-delà de ce que le projet référence. */
export const MAX_ASSETS_PER_PROJECT = 60;

export const ACCEPTED_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"] as const;
export const ACCEPTED_MODEL_EXTENSIONS = [".glb", ".gltf"] as const;

/** L'attribut `accept` du sélecteur natif. Les types MIME ET les extensions : sur Android, certains
 *  navigateurs de fichiers ne renseignent aucun type pour un .glb et masqueraient le fichier si on
 *  ne listait que les MIME. */
export const ASSET_ACCEPT_IMAGES = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
export const ASSET_ACCEPT_MODELS = "model/gltf-binary,model/gltf+json,.glb,.gltf";
export const ASSET_ACCEPT_ANY = `${ASSET_ACCEPT_IMAGES},${ASSET_ACCEPT_MODELS}`;
