export interface Testimonial {
  id: string;
  quote: string;
  authorName: string;
  role?: string;
  company?: string;
  imageFile?: string;
  /** Note donnée par l'auteur du témoignage, de 1 à 5 (ticket « FINITION ADMIN & VITRINE »,
   *  point 11). FACULTATIVE et jamais inventée : un témoignage sans note s'affiche sans étoiles
   *  plutôt qu'avec cinq étoiles supposées. */
  rating?: number;
  /** `false` par défaut (voir testimonial-store.ts#create) : jamais visible sur la homepage tant
   *  qu'un admin ne l'a pas explicitement approuvé (étape "PASSE PRODUCT CREDIBILITY / PRO",
   *  point 4 — "la homepage affiche uniquement approved === true"). */
  approved: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type PublicTestimonial = Omit<Testimonial, "approved">;
export function toPublicTestimonial(testimonial: Testimonial): PublicTestimonial {
  const { id, quote, authorName, role, company, imageFile, rating, displayOrder, createdAt, updatedAt } = testimonial;
  return { id, quote, authorName, role, company, imageFile, rating, displayOrder, createdAt, updatedAt };
}

/** Une note n'est retenue que si elle est un entier de 1 à 5. Toute autre valeur (0, 4.5, « bien »,
 *  null) est écartée : la vitrine n'affichera alors aucune étoile, ce qui est honnête, plutôt
 *  qu'une note arrondie ou par défaut. */
export function sanitizeRating(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5 ? value : undefined;
}
