import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { execSync } from "node:child_process";

const ROOT = "/var/www/real3drender";

// --- 1. inventaire des fichiers ------------------------------------------------------------
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (!entry.endsWith(".md")) out.push("/" + relative(join(ROOT, "public"), full));
  }
  return out;
}
const files = walk(join(ROOT, "public", "media")).sort();

// --- 2. usages RÉELS, lus dans le code ------------------------------------------------------
const USAGE_LABELS = {
  "src/app/page.tsx": "Homepage",
  "src/app/dashboard/page.tsx": "Tableau de bord",
  "src/components/marketing/HeroVideo.tsx": "Homepage — hero",
  "src/components/marketing/PlanToRenderDemo.tsx": "Homepage — démonstration Plan → Rendu",
  "src/components/projects/NewProjectForm.tsx": "Nouveau projet",
  "src/lib/auth/account-mode.ts": "Cartes de démarrage",
  "src/lib/workspace/tool-catalog.ts": "Catalogue des outils",
  "src/lib/workspace/architect-journey.ts": "Parcours Architecte",
  "src/lib/workspace/designer-journey.ts": "Parcours Designer",
  "src/lib/workspace/seller-journey.ts": "Parcours Vendeur",
  "src/lib/workspace/promoter-journey.ts": "Parcours Promoteur",
  "src/lib/workspace/individual-journey.ts": "Parcours Particulier",
  "src/lib/workspace/inspirations.ts": "Inspirations",
  "src/lib/marketing/demo-projects.ts": "Projets de démonstration",
  "src/lib/demo/sample-projects.ts": "Projets exemple",
  "src/app/globals.css": "Feuille de style",
};
function usagesFor(path) {
  let out = "";
  try { out = execSync(`grep -rl '"${path}"' src 2>/dev/null || true`, { cwd: ROOT, encoding: "utf8" }); } catch { out = ""; }
  const labels = new Set();
  for (const file of out.split("\n").filter(Boolean)) labels.add(USAGE_LABELS[file] ?? file);
  // Décors de mise en scène : chemin CONSTRUIT (`/media/paysages/${id}.webp`, staging-catalog.ts),
  // donc invisible à une recherche littérale — déclaré ici plutôt qu'omis à tort.
  if (path.startsWith("/media/paysages/")) labels.add("Décors de mise en scène (rendu)");
  return [...labels].sort();
}

// --- 3. provenance, relue dans MEDIA-SOURCES.md ---------------------------------------------
const doc = readFileSync(join(ROOT, "MEDIA-SOURCES.md"), "utf8").split("\n");
function stripMd(cell) {
  return cell.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)").replace(/\*\*/g, "").replace(/\\\|/g, "|").replace(/`/g, "").trim();
}
function provenanceFor(path) {
  const name = path.split("/").pop();
  let section = "";
  for (const line of doc) {
    if (line.startsWith("#")) { section = line.replace(/^#+\s*/, "").trim(); continue; }
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1);
    if (!cells.length || !cells[0].includes(name)) continue;
    const rest = cells.slice(1).map(stripMd).filter(Boolean);
    if (!rest.length) continue;
    const url = (line.match(/https?:\/\/[^)\s]+/) ?? [])[0] ?? null;
    const license = /Licence Pexels/i.test(line) ? "Licence Pexels" : /CC0/i.test(line) ? "CC0 1.0" : null;
    return { note: rest.join(" · ").slice(0, 400), url, license, section: section.slice(0, 120) };
  }
  return null;
}

const GROUPS = {
  home: "Homepage & vitrine", tools: "Outils", inspirations: "Inspirations",
  materials: "Matériaux", paysages: "Décors de rendu", videos: "Aperçus vidéo",
};

const entries = files.map((path) => {
  const group = path.split("/")[2];
  const prov = provenanceFor(path);
  return {
    key: path.replace(/^\//, ""),
    path,
    group,
    groupLabel: GROUPS[group] ?? group,
    kind: /\.(mp4|webm)$/.test(path) ? "video" : "image",
    usages: usagesFor(path),
    ...(prov ? { provenance: prov } : {}),
  };
});

const header = `// GÉNÉRÉ — ne pas éditer à la main. Source : scripts/generate-media-registry.mjs, relancé
// quand un média éditorial est ajouté au dépôt (npm run media:registry).
//
// Ce fichier est l'INVENTAIRE des médias ÉDITORIAUX de la plateforme (public/media/**) : ceux qui
// illustrent la vitrine, les cartes, les outils, les inspirations et les décors. Il ne contient
// volontairement AUCUN asset technique du moteur (public/assets/textures, public/models,
// public/brand) : ceux-là restent protégés, hors de portée de la médiathèque — voir le ticket
// « FINITION ADMIN & VITRINE », point 7 (« Ne transforme pas arbitrairement tous les assets
// techniques du code en CMS »).
//
// \`usages\` est LU dans le code (grep du chemin littéral au moment de la génération), jamais
// deviné : un média sans usage listé n'est réellement référencé nulle part, et la médiathèque le
// dit. \`provenance\` reprend telle quelle la ligne de MEDIA-SOURCES.md qui décrit le fichier —
// jamais une licence supposée.

export interface MediaProvenance { note: string; url: string | null; license: string | null; section: string }

export interface RegistryMedia {
  /** Chemin public SANS slash initial : « media/home/hero-poster.webp ». Sert d'identifiant stable. */
  key: string;
  path: string;
  group: string;
  groupLabel: string;
  kind: "image" | "video";
  /** Emplacements RÉELS où le média est référencé dans le code. Vide = référencé nulle part. */
  usages: string[];
  provenance?: MediaProvenance;
}

export const MEDIA_REGISTRY: RegistryMedia[] = ${JSON.stringify(entries, null, 2)};

export const MEDIA_GROUP_ORDER: string[] = ${JSON.stringify(Object.keys(GROUPS))};

export function registryMedia(key: string): RegistryMedia | null {
  return MEDIA_REGISTRY.find((entry) => entry.key === key) ?? null;
}
`;
writeFileSync(join(ROOT, "src/lib/media/media-registry.ts"), header);
console.log(`${entries.length} médias, ${entries.filter((e) => e.usages.length).length} réellement utilisés, ${entries.filter((e) => e.provenance).length} avec provenance documentée`);
