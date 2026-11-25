export type PortfolioCategory = "interieur" | "architecture" | "exterieur" | "mobilier" | "photo-studio" | "rendu" | "video";

export const PORTFOLIO_CATEGORIES: PortfolioCategory[] = ["interieur", "architecture", "exterieur", "mobilier", "photo-studio", "rendu", "video"];
export const PORTFOLIO_CATEGORY_LABELS: Record<PortfolioCategory, string> = {
  interieur: "Intérieur", architecture: "Architecture", exterieur: "Extérieur / Jardin",
  mobilier: "Mobilier", "photo-studio": "Photo Studio", rendu: "Rendu", video: "Vidéo",
};

/** Un média SUPPLÉMENTAIRE de la fiche, au-delà de la couverture (`mediaFile`). Le type est
 *  enregistré à l'import, jamais deviné à l'affichage : une galerie peut mêler photos et vidéos, et
 *  la lightbox doit savoir lequel elle ouvre (ticket « FINITION ADMIN & VITRINE », points 9/10). */
export interface PortfolioMedia { file: string; type: "image" | "video"; posterFile?: string }

export interface PortfolioItem {
  id: string;
  title: string;
  description?: string;
  category: PortfolioCategory;
  mediaType: "image" | "video";
  mediaFile: string;
  posterFile?: string;
  /** Médias supplémentaires, dans l'ordre voulu par l'administrateur. Absent sur toutes les fiches
   *  créées avant ce ticket : une fiche à média unique reste parfaitement valide. */
  gallery?: PortfolioMedia[];
  projectId?: string;
  /** `true` : élément de démonstration explicitement construit/licencié pour la vitrine, jamais un
   *  vrai projet client. Voir la règle "ne jamais publier automatiquement un média utilisateur
   *  privé" — un projet RÉEL ne peut apparaître ici que si `projectId` est renseigné ET que le
   *  média a été explicitement re-téléversé ici par un admin (jamais une lecture directe depuis
   *  data/projects, toujours une copie consciente). */
  isDemo: boolean;
  published: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type PublicPortfolioItem = Omit<PortfolioItem, "published">;
export function toPublicPortfolioItem(item: PortfolioItem): PublicPortfolioItem {
  const { id, title, description, category, mediaType, mediaFile, posterFile, gallery, projectId, isDemo, displayOrder, createdAt, updatedAt } = item;
  // Les anciennes fiches conservent leurs données ; seul leur libellé public est actualisé.
  const publicTitle = isDemo ? title.replace(/\s*[-–—·]\s*d[ée]mo(?:nstration)?s?\s*$/iu, "") : title;
  const publicDescription = isDemo ? description?.replace(/\bde démonstration\b/giu, "d'exemple") : description;
  return { id, title: publicTitle, description: publicDescription, category, mediaType, mediaFile, posterFile, gallery, projectId, isDemo, displayOrder, createdAt, updatedAt };
}
