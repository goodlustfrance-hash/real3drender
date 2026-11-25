// Types et libellés purs, sans aucune dépendance serveur (pas de node:fs, pas de ProjectPlan ni de
// SceneEditsDocument) : ce module est importable depuis un composant client (voir
// RealProjectCard.tsx) sans jamais embarquer project-store.ts (qui lit/écrit sur disque) dans le
// bundle navigateur.

// Origine du contenu d'un projet. Volontairement plus large que la seule capacité actuelle
// (plan-analysis) : la vision produit prévoit d'accepter plus tard un import gltf/ifc/sketchup/
// revit/3ds-max sans changer la forme d'un SavedProject existant — un futur import n'ajoute qu'un
// nouveau littéral à cette union, jamais implémenté ici.
//
// "photo" (étape "Photo → Imagine") : un parcours ENTIÈREMENT DISTINCT de "plan-analysis", pas
// une variante — un projet "photo" n'a et n'aura jamais de ProjectPlan (aucune géométrie, mur,
// dimension ni ouverture n'est fabriquée à partir d'une simple photographie, faute de pipeline
// réellement prévu pour cela, voir le rapport d'étape) ; il transforme visuellement une photo
// réelle (voir photo-redesign/types.ts), jamais via plan-analysis. Un projet déjà sauvegardé avant
// l'introduction de "photo" garde exactement son sourceType actuel ("plan-analysis" ou un import) :
// aucune migration, aucune régression.
// "gltf" ET "obj" (étape "PRO ARCHITECTURE IMPORTS ONLY") : un projet bâtiment 3D importé (voir
// SavedProject.model dans project-store.ts) — visualisation seule (caméra orbitale, pas de
// ProjectPlan fabriqué à partir d'un maillage, voir la règle "ne prétends pas reconstruire un
// ProjectPlan si la géométrie ne permet pas de le faire proprement").
export type ProjectSourceType = "room" | "plan-analysis" | "photo" | "gltf" | "obj" | "ifc" | "sketchup" | "revit" | "3ds-max";

const SOURCE_TYPE_LABELS: Record<ProjectSourceType, string> = { room: "Pièce créée par ses cotes", "plan-analysis": "Plan analysé", photo: "Photo importée", gltf: "Modèle 3D (glTF/GLB)", obj: "Modèle 3D (OBJ)", ifc: "Import IFC", sketchup: "Import SketchUp", revit: "Import Revit", "3ds-max": "Import 3ds Max" };

// Libellé produit d'un sourceType, partagé par la carte de la liste des projets et l'en-tête du
// détail d'un projet — un seul endroit à faire évoluer si un futur import change de nom d'affichage.
export function sourceTypeLabel(sourceType: ProjectSourceType): string { return SOURCE_TYPE_LABELS[sourceType] ?? sourceType; }

import type { PhotoZone, PhotoZoneAction } from "../photo-redesign/photo-zone.ts";

// Une proposition de redesign visuel générée pour un projet "photo" (voir photo-redesign/types.ts
// pour l'abstraction fournisseur qui la produit) — une "version" au sens du Photo Studio (étape
// "Photo Studio V1" : historique "Original → Version 1 → Version 2..."). `image` peut dériver soit
// de la photo ORIGINALE du projet, soit d'une version précédente déjà générée (édition
// progressive/non destructive, voir `basedOn` et usePhotoRedesign.activeImageFor côté client) :
// `photo` (SavedProject.photo) reste dans tous les cas la seule référence FIXE affichée dans le
// volet "Original" du comparateur. Sérialisable, sans dépendance Three.js ni ProjectPlan.
// `basedOn` : id de la version à partir de laquelle CETTE version a été générée, ou `null` si
// générée directement depuis l'originale — pure métadonnée d'affichage (lignage de l'historique),
// jamais utilisée pour une décision de sécurité ni de persistance ; absente sur les propositions
// écrites avant l'introduction de ce champ (traitée alors comme `null`, voir project-store.ts).
// `zone`/`zoneAction` (étape "édition ciblée par zone") : FACULTATIFS, présents uniquement si CETTE
// version a été générée à partir d'une sélection de zone — pure métadonnée d'affichage (badge
// d'historique), jamais un masque pixel réel appliqué (voir photo-redesign-instruction.ts).
// `product` (étape "Produit → Pièce") : FACULTATIF, présent (même vide, `{}`) uniquement si CETTE
// version a été générée à partir d'une image produit fournie par l'utilisateur — pure métadonnée
// d'affichage (badge d'historique) ; brandId/productId/variantId/sku préparent le futur
// rattachement au vrai catalogue d'un vendeur. L'image du produit lui-même n'est JAMAIS persistée
// ici (seule l'image générée, `image`, l'est) — voir photo-redesign-handler.ts.
/** `products` (étape "CONSOLIDATION PRODUIT", point 15) : les produits CATALOGUE réellement
 *  utilisés pour cette version — leur identifiant, leur origine (collection commune ou produit du
 *  vendeur), leur nom et leur catégorie au moment de la génération. Jamais leur IMAGE : celle-ci
 *  n'est lue qu'à l'instant de l'appel fournisseur, jamais recopiée dans l'historique (une photo
 *  produit peut peser plusieurs mégaoctets, et le catalogue reste sa seule source de vérité).
 *  `product` (singulier) reste le badge historique du parcours "Produit → Pièce" à image importée. */
export interface PhotoRedesignProposal {
  edits?: import("../photo-redesign/photo-edits.ts").PhotoEdit[];
  designBrief?: import("../photo-redesign/photo-design-brief.ts").PhotoDesignBrief;
  resolution?: string; referenceImageCount?: number;
  /** Le fournisseur a rendu un cadrage autre que celui de la photo : ce qui en a été coupé n'y est
   *  plus (voir PhotoFramingChange). Présent uniquement dans ce cas. */
  framingChanged?: import("../photo-redesign/types.ts").PhotoFramingChange;
  requestId?: string; productIntegration?: import("../photo-redesign/product-glb-integration.ts").ProductIntegrationProof[]; costUsd?: number; durationMs?: number; taskType?: string; id: string; prompt: string; image: string; createdAt: string; providerName?: string; model?: string; basedOn?: string | null; zone?: PhotoZone; zoneAction?: PhotoZoneAction; product?: { brandId?: string; productId?: string; variantId?: string; sku?: string }; products?: Array<{ id: string; source: "common" | "user" | "upload"; name: string; category?: string; zone?: PhotoZone }>; }

// Résumé minimal exposé à une liste de projets (voir /projets) : jamais userId, jamais le
// ProjectPlan ni les SceneEdits complets — une carte n'a besoin que de ça pour s'afficher.
export interface ProjectSummary {
  id: string;
  name: string;
  sourceType: ProjectSourceType;
  updatedAt: string;
  hasScene: boolean;
}
