// LES ÉTAPES QUE LA RECONSTRUCTION FRANCHIT RÉELLEMENT (ticket « CRÉER MON BÂTIMENT 3D NE FAIT
// RIEN », point 2 : aucun silence autorisé). Rien de décoratif : chacune correspond à un endroit
// précis du traitement, et n'est annoncée qu'une fois atteinte — jamais un pourcentage inventé,
// jamais une étape annoncée d'avance.
//
// Ce fichier ne dépend de RIEN, et c'est sa raison d'être : le panneau du navigateur affiche ces
// libellés, le serveur les émet. Les garder dans le module du pipeline faisait entrer toute la
// chaîne de lecture PDF — @napi-rs/canvas compris — dans le bundle client, et la compilation
// échouait sur le module natif.
export type RebuildStep = "documents" | "levels" | "joinery" | "vertical" | "assembly" | "saving";

export const REBUILD_STEP_LABELS: Record<RebuildStep, string> = {
  documents: "Préparation du dossier",
  levels: "Lecture des plans de niveau",
  joinery: "Lecture du repérage menuiserie",
  vertical: "Coupes et façades : hauteurs",
  assembly: "Assemblage du bâtiment",
  saving: "Enregistrement du projet",
};

export const REBUILD_STEPS: RebuildStep[] = ["documents", "levels", "joinery", "vertical", "assembly", "saving"];
