// Directions de STYLE (étape "CONSOLIDATION PRODUIT", point 35) — données pures. Ce ne sont pas
// des vignettes décoratives : ce sont des raccourcis RÉELS vers Photo Studio avec le style déjà coché (voir
// /projets/nouveau?type=photo&style=…, puis usePhotoRedesign initialInspiration). Chaque `label`
// doit donc correspondre EXACTEMENT à une entrée de PHOTO_INSPIRATIONS, sinon le style arriverait
// dans l'interface sans que la case correspondante s'allume — d'où le test de cohérence dédié.
// Passe « PATCH MÉDIAS PREMIUM » : les aplats de couleur qui tenaient lieu de visuel ne montraient
// RIEN — on ne reconnaissait ni le Japandi ni le Méditerranéen avant d'avoir lu l'étiquette. Chaque
// direction porte désormais une photographie d'intérieur premium sous licence commerciale libre
// (Pexels, créditée dans MEDIA-SOURCES.md). Ce sont des photos d'INSPIRATION, pas des sorties
// Real3DRender : elles illustrent le style que l'utilisateur va demander, jamais un résultat que le
// produit prétendrait avoir généré.
export interface InspirationStyle { id: string; label: string; description: string; image: string }

export const INSPIRATION_STYLES: InspirationStyle[] = [
  { id: "contemporain", label: "Contemporain", description: "Lignes nettes, matières franches, palette sobre.", image: "/media/inspirations/contemporain.webp" },
  { id: "japandi", label: "Japandi", description: "Bois clair, vide assumé, artisanat discret.", image: "/media/inspirations/japandi.webp" },
  { id: "minimaliste", label: "Minimaliste", description: "Peu d'objets, beaucoup d'espace, lumière rasante.", image: "/media/inspirations/minimaliste.webp" },
  { id: "mediterraneen", label: "Méditerranéen", description: "Chaux, terre cuite, ombres franches, végétation sèche.", image: "/media/inspirations/mediterraneen.webp" },
  { id: "scandinave", label: "Scandinave", description: "Bois blond, textiles épais, lumière douce.", image: "/media/inspirations/scandinave.webp" },
  { id: "luxe", label: "Luxe", description: "Marbre, laiton, velours, éclairage travaillé.", image: "/media/inspirations/luxe.webp" },
  { id: "moderne-chaleureux", label: "Moderne chaleureux", description: "Lignes contemporaines, bois et textiles épais, lumière basse.", image: "/media/tools/interieur-loft.webp" },
  { id: "exterieur-paysage", label: "Extérieur paysagé", description: "Terrasse, végétation dessinée, minéral et vert.", image: "/media/tools/paysagisme-premium.webp" },
];

/** Catégories d'INSPIRATION par pièce/espace (point 35) : elles servent de repères de navigation et
 *  pointent vers l'outil réellement adapté — jamais vers une galerie vide. */
export const INSPIRATION_SPACES: Array<{ id: string; label: string; href: string }> = [
  { id: "architecture", label: "Architecture", href: "/projets/nouveau?type=plan" },
  { id: "salon", label: "Salon", href: "/projets/nouveau?type=photo" },
  { id: "cuisine", label: "Cuisine", href: "/projets/nouveau?type=photo" },
  { id: "chambre", label: "Chambre", href: "/projets/nouveau?type=photo" },
  { id: "exterieur", label: "Extérieur", href: "/projets/nouveau?type=plan" },
  { id: "jardin", label: "Jardin", href: "/projets/nouveau?type=plan" },
  { id: "piscine", label: "Piscine", href: "/projets/nouveau?type=plan" },
];
