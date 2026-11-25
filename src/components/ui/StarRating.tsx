"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
/** Note en étoiles (ticket « FINITION ADMIN & VITRINE », point 11).
 *
 *  `rating` absent = AUCUNE étoile affichée. Le composant ne retombe jamais sur 5, ni sur une
 *  moyenne, ni sur un « par défaut » : un témoignage sans note n'en a pas, et la vitrine le montre
 *  tel quel (« Ne pas inventer une note absente »). */
export function StarRating({ rating, className }: { rating?: number; className?: string }) {
  const ui = useTranslations();

  if (!rating || rating < 1) return null;
  const filled = Math.min(5, Math.round(rating));
  return (
    <p className={`star-rating${className ? ` ${className}` : ""}`} data-rating={filled} aria-label={ui("{0} étoile{1} sur 5", filled, filled > 1 ? "s" : "")}>
      <span aria-hidden="true">{ui("★".repeat(filled))}<span className="star-rating-empty">{ui("★".repeat(5 - filled))}</span></span>
    </p>
  );
}

/** Sélecteur 1→5 pour l'administration. Un bouton « Aucune note » permet de RETIRER une note :
 *  sans lui, une note saisie par erreur serait définitive. */
export function StarPicker({ value, onChange, id }: { value?: number; onChange: (rating: number | undefined) => void; id: string }) {
  const ui = useTranslations();

  return (
    <div className="star-picker" role="group" aria-label={ui("Note du témoignage")}>
      {[1, 2, 3, 4, 5].map((star) => (
        <button type="button" key={star} id={`${id}-${star}`} className={value && star <= value ? "is-on" : ""} aria-pressed={Boolean(value && star <= value)} aria-label={ui("{0} étoile{1}", star, star > 1 ? "s" : "")} onClick={() => onChange(star)}>★</button>
      ))}
      <button type="button" className="star-picker-clear" onClick={() => onChange(undefined)}>{ui("Aucune note")}</button>
    </div>
  );
}
