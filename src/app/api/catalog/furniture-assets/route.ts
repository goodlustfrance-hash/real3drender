import { getDynamicCatalogSnapshot } from "@/lib/catalog/catalog-product-bridge";
import { getSession } from "@/lib/auth/session";

// Reste PUBLIC (aucune authentification EXIGÉE) : un visiteur anonyme reçoit exactement ce qu'il
// recevait avant — la collection commune publiée et les produits vendeur `published`, ce que
// /catalogue montre déjà à tout le monde.
//
// Ticket « ASSETS IMPORTÉS → STUDIO » : quand une session existe, ses PROPRES produits sont ajoutés,
// publiés ou non. C'est ce qui rend un objet importé dans « Mes produits » réellement plaçable dans
// sa scène sans avoir à le publier. La liste est calculée à partir de l'identifiant de SESSION,
// jamais d'un paramètre de requête : personne ne peut demander le catalogue privé d'autrui.
export async function GET() {
  const user = await getSession().catch(() => null);
  const snapshot = await getDynamicCatalogSnapshot(user?.userId);
  return Response.json(snapshot);
}
