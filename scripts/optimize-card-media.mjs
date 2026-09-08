// Recadrage + optimisation d'un visuel de carte (ticket « CARTES DE DÉMARRAGE PREMIUM »).
//
//   node scripts/optimize-card-media.mjs <fichier-source> <nom-de-destination>
//   ex. node scripts/optimize-card-media.mjs ~/Downloads/depositphotos_43903739.jpg salon-contemporain
//
// Produit public/media/tools/<nom>.webp au format des cartes (1600 × 1067, ratio 3:2).
// `fit: "cover"` RECADRE, il n'étire jamais : une image d'un autre ratio perd des bords, elle n'est
// pas déformée. `position: "attention"` laisse sharp choisir la zone la plus saillante plutôt que
// le centre géométrique — c'est ce qui évite de couper le sujet d'une photo d'intérieur.
//
// Les déclinaisons responsive (et l'AVIF) ne sont PAS produites ici : c'est l'optimiseur de
// next/image qui s'en charge à la demande, à partir de ce master unique (voir next.config.ts).
import sharp from "sharp";
import { existsSync } from "node:fs";
import { join } from "node:path";

const CARD_WIDTH = 1600;
const CARD_HEIGHT = 1067;

const [source, name] = process.argv.slice(2);
if (!source || !name) {
  console.error("Usage : node scripts/optimize-card-media.mjs <fichier-source> <nom-de-destination>");
  process.exit(1);
}
if (!existsSync(source)) {
  console.error(`Fichier introuvable : ${source}`);
  process.exit(1);
}
if (!/^[a-z0-9-]+$/.test(name)) {
  console.error("Le nom de destination doit être en minuscules, chiffres et tirets (ex. salon-contemporain).");
  process.exit(1);
}

const target = join(process.cwd(), "public", "media", "tools", `${name}.webp`);
const meta = await sharp(source).metadata();
if ((meta.width ?? 0) < CARD_WIDTH) {
  console.warn(`Attention : la source ne fait que ${meta.width} px de large (${CARD_WIDTH} attendus) — l'image sera agrandie et perdra en netteté.`);
}
const info = await sharp(source)
  .resize(CARD_WIDTH, CARD_HEIGHT, { fit: "cover", position: "attention" })
  .webp({ quality: 82 })
  .toFile(target);

console.log(`${target}\n  source ${meta.width}×${meta.height} → ${info.width}×${info.height}, ${(info.size / 1024).toFixed(0)} Ko`);
