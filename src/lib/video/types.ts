// Types du "Video Studio" (étape "EXTENSION — VIDEO STUDIO" puis "VIDEO STUDIO V1") — même
// principe de couche que design/types.ts (Imagine) et render/types.ts (rendu photoréaliste) : le
// reste de l'application ne dépend jamais directement d'un fournisseur particulier, uniquement de
// VideoGenerationProvider ci-dessous (voir video-generation-provider.ts pour la résolution réelle,
// et video-store.ts pour la persistance — jamais dans SavedProject, voir plus bas).
//
// Sources déjà réellement disponibles dans le produit, réutilisées telles quelles (jamais un second
// format de scène/photo inventé pour la vidéo) :
// - une scène 3D d'un projet "plan-analysis" : RenderSnapshot (3d/types.ts) porte déjà caméra,
//   environnement, éclairage, matériaux et mobilier sous forme d'identifiants stables — exactement
//   ce qu'un provider vidéo devrait recevoir pour une "Visite" ;
// - une photo transformée d'un projet "photo" : PhotoRedesignProposal (projects/project-types.ts),
//   référencée par son id (jamais l'image dupliquée dans ce type) ;
// - un rendu photoréaliste déjà généré : une entrée de render-store.ts, référencée par son id
//   (jamais l'image dupliquée non plus) ;
// - un produit du catalogue mobilier, HORS de tout projet (cas "vendeur" : un fabricant présente
//   un meuble/matériau en situation) : AssetDefinition (3d/types.ts) porte déjà brandId/productId/
//   manufacturer/sku — réutilisés ici tels quels pour qu'une vidéo reste rattachée à sa fiche
//   commerciale, jamais un second identifiant produit inventé.
import type { VideoTechnicalCheck } from "./video-validation";
import type { RenderSnapshot } from "../3d/types";

/** Une scène 3D déjà configurée d'un projet "plan-analysis" (voir RenderSnapshot) : caméra,
 *  environnement, éclairage, matériaux et mobilier déjà résolus en identifiants stables — jamais un
 *  objet Three.js, même principe que ImageRenderInput.snapshot (render/types.ts). */
export interface VideoSceneSource { kind: "scene"; projectId: string; snapshot: RenderSnapshot; }

/** Une photo transformée d'un projet "photo" (voir PhotoRedesignProposal, projects/project-types.ts)
 *  : `versionId` référence UNE proposition déjà générée pour ce projet, `null` pour la photo
 *  ORIGINALE elle-même — jamais une image dupliquée dans ce type, uniquement des identifiants
 *  stables, résolus au moment de la génération réelle (même principe que VideoSceneSource). */
export interface VideoPhotoSource { kind: "photo"; projectId: string; versionId: string | null; }

/** Un rendu photoréaliste déjà généré pour un projet (voir render-store.ts) : référencé par son id,
 *  jamais l'image dupliquée ici. */
export interface VideoRenderSource { kind: "render"; projectId: string; renderId: string; }

/** Un produit du catalogue mobilier présenté HORS de tout projet existant (cas "vendeur" : mettre
 *  en situation un meuble/matériau catalogue) — brandId/productId/manufacturer/sku réutilisent
 *  exactement les champs déjà prévus sur AssetDefinition (3d/types.ts, "Asset & Material
 *  Foundation") : une vidéo produit reste ainsi rattachée à sa fiche commerciale sans second
 *  identifiant inventé pour la vidéo. */
export interface VideoCatalogProductSource { kind: "catalog-product"; assetId: string; variantId?: string; brandId?: string; productId?: string; sku?: string; }

export type VideoSource = { kind: "upload"; projectId: string; name: string } | VideoSceneSource | VideoPhotoSource | VideoRenderSource | VideoCatalogProductSource;

// Modes vidéo prévus par l'étape — "Visite"/"Produit"/"Matériau"/"Avant / Après"/"Publicité".
export type VideoMode = "visite" | "produit" | "materiau" | "avant-apres" | "publicite";
export type VideoStyle = "cinematique" | "immobilier" | "produit" | "reseaux-sociaux";
export type VideoDuration = number;
export type VideoFormat = "16:9" | "9:16" | "1:1";

/** Un plan/segment de la vidéo demandée — structuré (jamais un contrôle caméra libre exposé à
 *  l'utilisateur, même principe que CameraPreset) : `cameraMovement` reste une description textuelle
 *  courte ("travelling lent", "gros plan final sur le tissu"), jamais des coordonnées 3D — la
 *  traduction en mouvement de caméra réel appartient entièrement au futur provider. */
export interface VideoShot { id: string; description: string; cameraMovement?: string; }

/** Tout ce qu'un provider vidéo reçoit pour UNE génération — mêmes principes que ImageRenderInput
 *  (render/types.ts) et DesignSuggestionInput (design/types.ts) : une source RÉELLE et déjà
 *  existante (jamais une scène/photo/produit inventés pour l'occasion), une intention libre de
 *  l'utilisateur, et des contraintes structurées (mode/style/durée/format) plutôt qu'un simple texte
 *  libre à interpréter entièrement. `referenceImage` (FACULTATIF, ajout additif étape "VIDEO STUDIO
 *  V1") : l'image RÉSOLUE à partir de `source` (voir video-handler.ts, resolveVideoSource) — `source`
 *  reste la référence stable persistée/journalisée, jamais l'image elle-même (voir les commentaires
 *  de VideoPhotoSource/VideoRenderSource) ; c'est cette image résolue, pas `source`, que le provider
 *  envoie réellement au fournisseur. Absente pour un futur mode "visite" fondé sur `source.snapshot`
 *  plutôt que sur une image unique. */
// `generateAudio` (FACULTATIF, additif étape "Validation Video Studio réelle") : transmis tel quel
// au fournisseur comme `generate_audio` quand défini — absent, l'API réelle applique son propre
// défaut (`true` pour un modèle qui supporte l'audio, voir video-generation-provider.ts). Aucun
// contrôle utilisateur exposé pour l'instant (VideoCreatePanel.tsx) : réservé aux appels construits
// côté serveur/scripts de validation.
// `motionId` (FACULTATIF, additif étape "PASSE CIBLÉE STUDIO 3D", point 5) : identifiant d'un
// preset de mouvement de caméra réel (voir video/motion-catalog.ts). Absent = aucun mouvement
// imposé, le style seul oriente la génération — exactement le comportement d'avant cette étape.
// `viewName` (FACULTATIF) : nom LISIBLE de la vue depuis laquelle l'image de référence a été
// produite ("Façade avant", "Vue piscine / terrasse"…), transmis au provider pour qu'il sache
// qu'il regarde un point de vue choisi et non un cadrage arbitraire — jamais des coordonnées.
export interface VideoGenerationRequest { source: VideoSource; referenceImage?: string; endImage?: string; mode: VideoMode; style: VideoStyle; duration: VideoDuration; format: VideoFormat; prompt: string; shots?: VideoShot[]; generateAudio?: boolean; motionId?: string; viewName?: string; }

// costUsd (facultatif) : coût réel renvoyé par le fournisseur pour CET appel — jamais un tarif
// catalogue estimé, même principe que ImageRenderResult/PhotoRedesignResult.
export interface VideoGenerationResult { video: string; providerName?: string; model?: string; providerJobId?: string; costUsd?: number; durationSeconds?: number; technicalCheck?: VideoTechnicalCheck; }

export type VideoGenerationErrorCode = "VIDEO_INVALID_INPUT" | "VIDEO_PROVIDER_NOT_CONFIGURED" | "VIDEO_PROVIDER_FAILED" | "VIDEO_PROVIDER_TIMEOUT" | "VIDEO_INVALID_RESULT";

/** Interface stable : le reste de l'application ne dépend jamais directement d'un fournisseur vidéo
 *  particulier — seulement de ceci (voir video-generation-provider.ts pour la résolution réelle,
 *  OpenRouter/Seedance 1.5 Pro, activée UNIQUEMENT via VIDEO_GENERATION_PROVIDER, jamais héritée
 *  d'une autre capacité, jamais activée dans le .env réel sans autorisation explicite — voir le
 *  rapport d'étape "VIDEO STUDIO V1"). Un futur second provider implémente cette même interface,
 *  interchangeable sans jamais changer cette forme. */
export interface VideoGenerationProvider { generate(input: VideoGenerationRequest): Promise<VideoGenerationResult>; readonly providerName?: string; readonly model?: string; }
