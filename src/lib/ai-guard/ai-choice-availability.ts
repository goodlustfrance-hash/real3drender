import { capabilitiesFor, missingCapabilities, type AiTaskType } from "./model-capabilities.ts";

export interface AiProviderAvailability { credits: boolean; personal: boolean }

/** Éligibilité avant le clic, sans substitution de fournisseur ou de modèle. */
export function aiChoiceProblem(input: {
  loaded: boolean; error?: string; availability?: AiProviderAvailability;
  source: "credits" | "personal"; provider: string; model: string;
  models: Array<{ id: string }>; task: AiTaskType; referenceImageCount: number;
}): string | null {
  if (input.error) return input.error;
  if (!input.loaded) return "Vérification des IA disponibles…";
  if (!input.availability) return "La disponibilité de ce fournisseur n'a pas pu être confirmée. Actualisez la liste.";
  if (!input.availability[input.source]) return input.source === "personal"
    ? "Aucune clé personnelle utilisable pour ce fournisseur et cette fonction. Configurez-la dans Paramètres → IA."
    : "Ce fournisseur n'est pas configuré pour cette fonction avec les crédits Real3DRender. Choisissez un fournisseur disponible.";
  if (input.models.length === 0) return "Aucun modèle disponible n'a été confirmé pour ce fournisseur. Actualisez la liste ou vérifiez sa configuration.";
  if (!input.model) return "Choisissez une IA compatible avant de générer.";
  if (!input.models.some(model => model.id === input.model)) return "Ce modèle n'est pas dans la liste disponible de ce fournisseur. Choisissez-en un autre.";
  if (missingCapabilities(input.provider, input.model, input.task).length > 0) return "Ce modèle est incompatible avec l'action demandée. Choisissez une IA compatible ; aucun modèle ne sera substitué.";
  const limit = capabilitiesFor(input.provider, input.model).maxReferenceImages;
  if (input.referenceImageCount > limit) return `Ce parcours demande ${input.referenceImageCount} images, mais cette IA en accepte au maximum ${limit} dans Real3DRender. Choisissez une IA compatible ou retirez une référence.`;
  return null;
}
