// Règles PURES de l'affichage de progression des opérations longues (ticket « PROGRESSION RÉELLE »).
//
// Elles vivent hors du composant pour être testées sans navigateur, et surtout parce qu'elles
// portent la contrainte du ticket : « NE JAMAIS inventer de pourcentage ». Un pourcentage n'est
// affiché que lorsque l'appelant en a un RÉEL (des fichiers réellement envoyés, un job dont le
// statut vient du serveur) ; sinon l'interface montre une barre indéterminée, un chronomètre et les
// étapes du pipeline, sans jamais prétendre qu'une étape est terminée.

/** Un pourcentage AFFICHABLE, ou `null` s'il n'y en a pas de réel. Toute valeur non finie, négative
 *  ou supérieure à 100 est refusée plutôt que corrigée en silence. */
export function displayablePercent(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < 0 || value > 100) return null;
  return Math.round(value);
}

/** Chronomètre « m:ss » (ou « h:mm:ss » au-delà d'une heure) — le temps RÉELLEMENT écoulé, jamais
 *  une estimation de temps restant, que rien ici ne permet de connaître. */
export function formatElapsed(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

export type StepState = "done" | "current" | "upcoming" | "unknown";

/** État de chaque étape. `activeIndex === null` = l'opération est un seul appel opaque : aucune
 *  étape n'est déclarée faite ni en cours ("unknown"), la liste dit seulement ce que le traitement
 *  comporte. C'est exactement ce que le ticket demande à la place d'un faux avancement. */
export function stepStates(count: number, activeIndex: number | null): StepState[] {
  return Array.from({ length: count }, (_, index) => {
    if (activeIndex === null) return "unknown";
    if (index < activeIndex) return "done";
    if (index === activeIndex) return "current";
    return "upcoming";
  });
}

export const STEP_STATE_LABELS: Record<StepState, string> = { done: "Fait", current: "En cours…", upcoming: "À venir", unknown: "" };

/** Étapes RÉELLES de chaque pipeline : ce que le serveur exécute vraiment pour l'opération
 *  concernée, jamais une liste décorative. */
export const PIPELINE_STEPS = {
  planAnalysis: ["Envoi des documents", "Lecture des plans de niveau", "Analyse croisée coupes et façades", "Assemblage du bâtiment", "Enregistrement du projet"],
  photoRedesign: ["Préparation de la photo", "Traitement des références", "Génération de la nouvelle version", "Finalisation"],
  imageRender: ["Capture de la scène", "Préparation de l'instruction", "Génération du rendu", "Finalisation"],
  video: ["En file d'attente", "Traitement", "Terminé"],
  dat: ["Lecture du projet", "Composition des planches", "Écriture du PDF"],
} as const;

/** Phrase affichée quand le traitement se poursuit RÉELLEMENT côté serveur, même page fermée
 *  (vidéo : le job persiste sur disque, voir video-job-store.ts). Les opérations qui, elles,
 *  dépendent de la requête en cours ne l'affichent pas — ce serait une promesse fausse. */
export const KEEP_OPEN_NOTE = "Vous pouvez laisser cette page ouverte, le traitement continue.";
export const SERVER_SIDE_NOTE = "Le traitement continue même si vous quittez cette page : la vidéo apparaîtra dans l'historique du projet.";
