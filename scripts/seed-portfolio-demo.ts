// Seed ponctuel du portfolio de démonstration (étape "PASSE FINALE PRODUIT") : passe par le VRAI
// portfolioStore (create -> saveMediaFile -> update published) exactement comme /admin/portfolio,
// jamais des fichiers JSON écrits à la main. Chaque média est un fichier RÉELLEMENT déjà présent
// dans public/media/home/ (licence Pexels, voir MEDIA-SOURCES.md) — isDemo:true sur chaque entrée,
// jamais présenté comme un vrai client (voir CLAUDE.md).
// Usage : node --experimental-strip-types scripts/seed-portfolio-demo.ts
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { portfolioStore } from "../src/lib/portfolio/portfolio-store.ts";
import type { PortfolioCategory } from "../src/lib/portfolio/portfolio-types.ts";

const ITEMS: Array<{ title: string; description: string; category: PortfolioCategory; file: string; mimeType: string }> = [
  { title: "Appartement contemporain — Démo", description: "Aménagement complet, projet de démonstration Real3DRender.", category: "interieur", file: "showcase-living.webp", mimeType: "image/webp" },
  { title: "Villa & architecture — Démo", description: "Façade et volumes, projet de démonstration Real3DRender.", category: "architecture", file: "professional-interior.webp", mimeType: "image/webp" },
  { title: "Extérieur & jardin — Démo", description: "Transformation extérieure, projet de démonstration Real3DRender.", category: "exterieur", file: "demo-scene-3d.webp", mimeType: "image/webp" },
  { title: "Sélection mobilier — Démo", description: "Mise en scène produit, projet de démonstration Real3DRender.", category: "mobilier", file: "seller-interior.webp", mimeType: "image/webp" },
  { title: "Redesign Photo Studio — Démo", description: "Avant/après Photo Studio, projet de démonstration Real3DRender.", category: "photo-studio", file: "showcase-materials.webp", mimeType: "image/webp" },
  { title: "Rendu photoréaliste — Démo", description: "Rendu final, projet de démonstration Real3DRender.", category: "rendu", file: "showcase-render.webp", mimeType: "image/webp" },
  // Pas d'item vidéo ici : PortfolioGallery.tsx affiche la tuile grille via <Image> quand aucun
  // posterFile n'est fourni (voir mediaUrl(item, "poster") sinon mediaUrl(item)) — un item vidéo
  // sans poster casserait la tuile. Un vrai poster nécessiterait un décodage de frame vidéo
  // (ffmpeg absent de cet environnement) : mieux vaut ne pas seeder un item vidéo cette passe que
  // publier une vignette cassée.
];

const MEDIA_DIR = join(process.cwd(), "public", "media", "home");

for (const spec of ITEMS) {
  const bytes = new Uint8Array(await readFile(join(MEDIA_DIR, spec.file)));
  const created = await portfolioStore.create({ title: spec.title, description: spec.description, category: spec.category, isDemo: true });
  await portfolioStore.saveMediaFile(created.id, "media", { mimeType: spec.mimeType, bytes });
  await portfolioStore.update(created.id, { published: true });
  console.log("seeded:", spec.title);
}
