// Complément au seed portfolio initial (seed-portfolio-demo.ts, 6 items) : étape "PRIORITÉ
// ABSOLUE — REFONTE VISUELLE VISIBLE", point 7 — l'utilisateur demande 10 à 12 tuiles minimum et
// au moins une vidéo. Passe par le VRAI portfolioStore, comme le premier seed — jamais des
// fichiers JSON écrits à la main. Réutilise les médias déjà licenciés présents dans
// public/media/home/ (voir MEDIA-SOURCES.md), avec des titres/descriptions distincts de ceux déjà
// seedés, toujours isDemo:true, jamais présenté comme un vrai client.
// Usage : node --experimental-strip-types scripts/seed-portfolio-demo-2.ts
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { portfolioStore } from "../src/lib/portfolio/portfolio-store.ts";
import type { PortfolioCategory } from "../src/lib/portfolio/portfolio-types.ts";

const ITEMS: Array<{ title: string; description: string; category: PortfolioCategory; file: string; mimeType: string; mediaType?: "video"; poster?: string }> = [
  { title: "Façade nocturne — Démo", description: "Architecture urbaine, projet de démonstration Real3DRender.", category: "architecture", file: "professional-interior.webp", mimeType: "image/webp" },
  { title: "Plan à scène 3D — Démo", description: "Étape intermédiaire du parcours plan → scène, projet de démonstration Real3DRender.", category: "rendu", file: "demo-scene-3d.webp", mimeType: "image/webp" },
  { title: "Showroom mobilier — Démo", description: "Mise en scène produit en showroom, projet de démonstration Real3DRender.", category: "mobilier", file: "seller-interior.webp", mimeType: "image/webp" },
  { title: "Salon lumineux — Démo", description: "Ambiance intérieure, projet de démonstration Real3DRender.", category: "interieur", file: "showcase-living.webp", mimeType: "image/webp" },
  { title: "Présentation vidéo — Démo", description: "Boucle vidéo courte pour un catalogue en ligne, projet de démonstration Real3DRender.", category: "video", file: "kitchen-interior.mp4", mimeType: "video/mp4", mediaType: "video", poster: "showcase-materials.webp" },
];

const MEDIA_DIR = join(process.cwd(), "public", "media", "home");

for (const spec of ITEMS) {
  const bytes = new Uint8Array(await readFile(join(MEDIA_DIR, spec.file)));
  const created = await portfolioStore.create({ title: spec.title, description: spec.description, category: spec.category, isDemo: true });
  await portfolioStore.saveMediaFile(created.id, "media", { mimeType: spec.mimeType, bytes });
  if (spec.poster) {
    const posterBytes = new Uint8Array(await readFile(join(MEDIA_DIR, spec.poster)));
    await portfolioStore.saveMediaFile(created.id, "poster", { mimeType: "image/webp", bytes: posterBytes });
  }
  await portfolioStore.update(created.id, { published: true });
  console.log("seeded:", spec.title);
}
