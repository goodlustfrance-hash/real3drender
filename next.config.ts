import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // tesseract.js ajouté (ticket « CLASSIFICATION LOCALE DES PAGES RASTER ») : le moteur OCR charge
  // son WASM et ses données de langue depuis node_modules et démarre un worker Node — le bundler ne
  // doit pas y toucher, exactement comme pour canvas et pdfjs.
  serverExternalPackages: ["@napi-rs/canvas", "pdfjs-dist", "tesseract.js"],
  // Ticket « UPLOAD VILLA OASIS » : le middleware matche /api/projects/:path* — et dès qu'un
  // middleware matche, Next.js CLONE le corps de la requête (next-server.ts → getCloneableBody).
  // Ce clone est plafonné, par défaut, à 10 Mo ; au-delà, Next ferme À LA FOIS le flux du
  // middleware ET le flux tamponné qui REMPLACE le corps original. Le handler de route recevait
  // donc un multipart tronqué à 10 Mo, sans son boundary de fin : « The destination stream closed
  // early » puis 500. Le middleware ne lit pourtant jamais le corps — le clonage est inconditionnel.
  // 30 Mo (et non 25) parce que la limite produit de 25 Mo porte sur le FICHIER, alors que cette
  // limite-ci porte sur le corps multipart complet : entêtes de parties, boundaries et champs
  // annexes s'ajoutent au fichier. Même valeur que `client_max_body_size 30m` côté nginx, pour
  // qu'aucune couche ne soit plus stricte que celle qui la précède.
  experimental: { proxyClientMaxBodySize: "30mb", ...(process.env.R3D_LIMIT_BUILD_MEMORY === "1" ? { webpackMemoryOptimizations: true, cpus: 1, parallelServerCompiles: false, parallelServerBuildTraces: false } : {}) },
  // AVIF avant WebP (ticket « CARTES DE DÉMARRAGE PREMIUM ») : l'optimiseur d'images de Next sert
  // désormais de l'AVIF aux navigateurs qui l'annoncent, et retombe sur WebP sinon. Un seul réglage
  // couvre TOUTES les images passant par next/image — préférable à des fichiers .avif encodés à la
  // main, qu'il faudrait maintenir en double à chaque remplacement de visuel.
  // Only portfolio media slots accept a version query, so replacement uploads invalidate image caches.
  images: { localPatterns: [{ pathname: "/**", search: "" }, { pathname: "/api/portfolio/*/media" }, { pathname: "/api/portfolio/*/poster" }, { pathname: "/api/portfolio/*/g*" }], qualities: [75, 92], formats: ["image/avif", "image/webp"], remotePatterns: [{ protocol: "https", hostname: "images.unsplash.com", pathname: "/photo-*" }] },
  // Build ISOLÉ (règle de déploiement : "build isolé ; bascule atomique") : `NEXT_DIST_DIR`
  // permet de compiler ailleurs que dans `.next` pour vérifier une version au navigateur pendant
  // que PM2 continue de servir la précédente. Sans cette variable, rien ne change — la production
  // compile et sert `.next` exactement comme avant.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
};

export default nextConfig;
