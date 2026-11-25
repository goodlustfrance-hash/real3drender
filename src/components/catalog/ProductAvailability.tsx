"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";


// OÙ un produit est RÉELLEMENT utilisable (ticket « SIMPLIFIER REAL3DRENDER », point 19).
//
// Le défaut qu'il corrige : un produit sans modèle 3D est parfaitement utilisable dans « Modifier ma
// photo » (son image réelle part au fournisseur), mais il est INVISIBLE dans le Studio 3D — il n'y a
// rien à poser dans la scène. Jusqu'ici rien ne le disait : la bibliothèque affichait « modèle 3D »
// quand il y en avait un, et strictement rien quand il n'y en avait pas. L'absence d'un badge n'est
// pas une explication.
//
// Le composant dit donc les deux cas en toutes lettres, à l'endroit où l'utilisateur choisit.
export function ProductAvailability({ hasModel, hasPhoto = true, compact = false }: { hasModel: boolean; hasPhoto?: boolean; compact?: boolean }) {
  const ui = useTranslations();

  if (hasModel) {
    return <span className={`product-availability${compact ? " is-compact" : ""}`} data-availability="both">
      <span className={hasPhoto ? "product-availability-ok" : "product-availability-warn"}>{ui(hasPhoto ? "✓ Photo" : "△ Photo indisponible sans image")}</span>
      <span className="product-availability-ok">{ui("✓ Studio 3D")}</span>
    </span>;
  }
  return <span className={`product-availability${compact ? " is-compact" : ""}`} data-availability="photo-only">
    <span className={hasPhoto ? "product-availability-ok" : "product-availability-warn"}>{ui(hasPhoto ? "✓ Photo" : "△ Photo indisponible sans image")}</span>
    <span className="product-availability-warn" title={ui("Ce produit n'a que des images : il n'y a pas de modèle 3D à poser dans la scène.")}>{ui("△ Studio 3D indisponible")}</span>
  </span>;
}
