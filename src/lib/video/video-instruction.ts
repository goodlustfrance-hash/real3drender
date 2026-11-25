// Instruction du provider vidéo (étape "VIDEO STUDIO V1") — même principe que
// buildPhotoRedesignInstruction (photo-redesign-instruction.ts)/buildRenderInstruction
// (render-instruction.ts) : demande EXPLICITEMENT de rester fidèle à l'image de référence (une
// pièce, un rendu ou un produit déjà intégré dans une pièce), jamais de réinventer ce qu'elle
// montre — seuls le mouvement de caméra, le rythme et l'ambiance relèvent de la génération vidéo.
import type { VideoMode, VideoStyle } from "./types";
import { findVideoMotionPreset } from "./motion-catalog.ts";

const FIDELITY_PREAMBLE = `Tu reçois une image de référence RÉELLE (une pièce photographiée, un rendu photoréaliste, ou un produit déjà intégré dans une pièce). Anime cette image fidèlement pour produire une courte vidéo de présentation professionnelle : ne change ni la géométrie de l'espace visible, ni les objets ou le produit qu'elle montre. Seuls le mouvement de caméra, le rythme du montage et l'ambiance lumineuse relèvent de cette génération.`;

// "visite"/"materiau"/"publicite" restent définis (voir video/types.ts) mais ne sont pas encore
// proposés dans l'interface V1 (voir V1_ALLOWED_MODES, video-handler.ts : priorité donnée à
// "produit" et "avant-apres") — l'instruction reste correcte pour ces modes si un provider est
// interrogé directement avec l'un d'eux (pas de code mort côté texte, seulement côté validation V1).
const MODE_GUIDANCE: Record<VideoMode, string> = {
  produit: "Mets en valeur le produit visible sur l'image de référence : un mouvement de caméra qui souligne sa forme, sa matière et ses finitions, sans jamais changer son apparence.",
  "avant-apres": "Présente une transition progressive et lisible entre l'état d'origine et sa transformation, ancrée sur l'image de référence fournie.",
  materiau: "Filme le matériau visible sur l'image de référence avec des mouvements de caméra rapprochés qui révèlent sa texture.",
  publicite: "Produis une vidéo courte et percutante adaptée à une diffusion publicitaire, centrée sur l'image de référence fournie.",
  visite: "Parcours l'espace visible sur l'image de référence avec un mouvement de caméra cinématique fluide, sans jamais en modifier l'agencement.",
};

const STYLE_GUIDANCE: Record<VideoStyle, string> = {
  cinematique: "Ton cinématique : mouvements de caméra lents et fluides, éclairage soigné.",
  immobilier: "Ton immobilier professionnel : cadrages larges et stables, mise en valeur de l'espace.",
  produit: "Ton packshot produit : mise au point nette, arrière-plan discret, gros plan final sur le produit.",
  "reseaux-sociaux": "Ton dynamique adapté aux réseaux sociaux : rythme rapide, montage court et percutant.",
};

/** Construit l'instruction envoyée au provider vidéo pour une VideoGenerationRequest donnée —
 *  fonction pure, aucun appel réseau. `prompt` (l'instruction complémentaire facultative de
 *  l'utilisateur) est ajoutée si non vide, jamais obligatoire (contrairement au redesign photo) :
 *  mode + style suffisent déjà à orienter la génération. */
export function buildVideoInstruction(mode: VideoMode, style: VideoStyle, prompt: string, options: { motionId?: string; viewName?: string; hasEndImage?: boolean } = {}): string {
  const trimmedPrompt = prompt.trim();
  // Le mouvement (étape "PASSE CIBLÉE STUDIO 3D", point 5) est placé APRÈS le style et AVANT
  // l'instruction libre : il précise le style plutôt que de le remplacer, et l'utilisateur garde le
  // dernier mot avec son propre texte.
  const motion = options.motionId ? findVideoMotionPreset(options.motionId) : undefined;
  return [
    FIDELITY_PREAMBLE,
    options.hasEndImage ? "Deux images sont fournies : commence exactement par la première et termine sur la dernière. Relie ces deux cadrages par un mouvement continu plausible, sans téléportation, sans traverser les murs, en conservant les formes et les matières. Les zones non visibles ne sont pas connues : privilégie une transition courte et cohérente." : "",
    MODE_GUIDANCE[mode],
    STYLE_GUIDANCE[style],
    motion ? motion.instruction : "",
    !options.hasEndImage && options.viewName ? `L'image de référence a été cadrée depuis un point de vue explicitement choisi par l'utilisateur : « ${options.viewName} ». Reste sur ce point de vue, ne bascule jamais vers un autre angle du bâtiment.` : "",
    trimmedPrompt.length > 0 ? `Instruction complémentaire de l'utilisateur : ${trimmedPrompt}` : "",
    "Rappel final : reste fidèle à l'image de référence fournie — n'invente pas un autre espace, un autre produit ou une autre pièce.",
  ].filter((part) => part.length > 0).join("\n\n");
}
