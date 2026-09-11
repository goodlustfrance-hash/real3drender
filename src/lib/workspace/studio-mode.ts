// MODE SIMPLE / MODE PRO (ticket « SIMPLIFIER REAL3DRENDER », points 15 et 16).
//
// Ce que le mode change, et ce qu'il ne change PAS. Il ne change pas la barre d'outils : le ticket
// est explicite, « Mode Pro ≠ multiplier les outils principaux ». Les mêmes cinq outils sont donc
// visibles dans les deux modes, et un utilisateur Pro n'a pas à réapprendre où se trouvent les
// choses. Ce que le mode change, c'est le niveau de DÉTAIL affiché à l'intérieur d'un outil :
// fournisseur IA, modèle, coût, masque, verrous, dimensions produit, prompt avancé.
//
// Conséquence directe, et voulue : en mode Simple, l'IA reste « Recommandée automatiquement » et
// l'utilisateur n'a jamais à savoir ce qu'est un provider. En mode Pro, il choisit — et ce qu'il
// choisit est réellement appelé (voir resolvePhotoRedesignCredentials / resolveImageRenderCredentials).
export type StudioMode = "simple" | "pro";

export const STUDIO_MODE_LABELS: Record<StudioMode, string> = { simple: "Simple", pro: "Pro" };
export const STUDIO_MODE_HINTS: Record<StudioMode, string> = {
  simple: "L'essentiel : une demande, un bouton. L'IA la mieux adaptée est choisie pour vous.",
  pro: "Ajoute le choix du fournisseur et du modèle, le coût, les références envoyées et les réglages avancés.",
};

const STORAGE_KEY = "real3drender.studio-mode";

/** Lecture du mode mémorisé. Le stockage local peut être indisponible (navigation privée, cookies
 *  bloqués, rendu serveur) : on retombe alors sur "simple", jamais sur une exception. */
export function readStudioMode(): StudioMode {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === "pro" ? "pro" : "simple";
  } catch {
    return "simple";
  }
}

const listeners = new Set<() => void>();

export function writeStudioMode(mode: StudioMode): void {
  try { globalThis.localStorage?.setItem(STORAGE_KEY, mode); } catch { /* préférence non mémorisée : sans conséquence sur la session en cours */ }
  for (const listener of listeners) listener();
}

/** Abonnement pour useSyncExternalStore. Le stockage local est une source EXTERNE à React : la lire
 *  dans un effet puis appeler setState provoquerait un rendu en cascade à chaque montage du Studio
 *  (et une divergence d'hydratation si on la lisait à l'initialisation). `storage` couvre le cas
 *  d'un second onglet ouvert sur le même compte. */
export function subscribeStudioMode(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY) listener(); };
  globalThis.addEventListener?.("storage", onStorage);
  return () => { listeners.delete(listener); globalThis.removeEventListener?.("storage", onStorage); };
}

/** Instantané côté SERVEUR. Toujours "simple" : le serveur ne peut pas connaître la préférence du
 *  navigateur, et prétendre le contraire ferait diverger le HTML rendu de celui hydraté. */
export function serverStudioMode(): StudioMode { return "simple"; }
