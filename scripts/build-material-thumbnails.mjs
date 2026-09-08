// Vignettes des matières du parcours Designer (ticket « PARCOURS DESIGNER »).
//
// Pourquoi un fichier généré plutôt que la texture d'origine : chaque carte `color.jpg` du
// catalogue pèse ~1 Mo en 1024 × 1024. Onze d'entre elles passées à l'optimiseur d'images au
// premier affichage du tableau de bord, c'est onze conversions simultanées — observé en production,
// plusieurs vignettes restaient vides. Ce script produit UNE fois des vignettes de 96 px servies
// telles quelles.
//
// Ce sont les VRAIES textures du catalogue, seulement réduites : aucune image inventée, aucun aplat
// décoratif. À relancer si une texture change :
//
//   node scripts/build-material-thumbnails.mjs
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SIZE = 96;
const OUT = join(process.cwd(), "public", "media", "materials");
// (identifiant de vignette, dossier de texture) — le même appariement que DESIGNER_MATERIALS.
const SOURCES = [
  ["bois", "wood-095"],
  ["parquet", "parquet-051"],
  ["marbre", "marble-012"],
  ["zellige", "zellige-101"],
  ["travertin", "travertin-008"],
  ["carrelage", "tiles-141"],
  ["beton", "concrete-034"],
  ["terrazzo", "terrazzo-018"],
  ["onyx", "onyx-004"],
  ["metal", "metal-063"],
  ["tissu", "tissu-079"],
];

mkdirSync(OUT, { recursive: true });
for (const [id, folder] of SOURCES) {
  const image = await loadImage(join(process.cwd(), "public", "assets", "textures", folder, "color.jpg"));
  const canvas = createCanvas(SIZE, SIZE);
  const context = canvas.getContext("2d");
  // Recadrage carré CENTRÉ : la texture garde ses proportions, jamais d'étirement.
  const side = Math.min(image.width, image.height);
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  const bytes = canvas.toBuffer("image/webp");
  writeFileSync(join(OUT, `${id}.webp`), bytes);
  console.log(`${id}.webp — ${Math.round(bytes.length / 1024)} Ko (source ${folder})`);
}
