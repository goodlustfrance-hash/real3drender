// Logo v3 partout + écran d'intro (tickets « REMPLACER LE LOGO PARTOUT » et « LOGO PREMIUM +
// ÉCRAN D'INTRO »).
//
// Cinq tests ciblés : le fichier réellement servi, l'absence de déformation et de doublon de nom,
// la présence du logo à TOUS les emplacements listés, le repli du DAT qui ne prend jamais le pas
// sur le logo d'un cabinet, et un écran d'intro borné, non répété et respectueux du mouvement
// réduit.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const read = (...parts: string[]): string => readFileSync(join(root, ...parts), "utf8");

// Les composants sont du JSX : `node --experimental-strip-types` ne sait pas les charger. Les
// constantes de marque sont donc LUES dans leur source — c'est bien la valeur servie qui est
// vérifiée, jamais une copie recopiée dans le test.
const constant = (source: string, name: string): string => new RegExp(`${name} = "([^"]+)"`).exec(source)?.[1] ?? "";
const numeric = (source: string, name: string): number => Number(new RegExp(`${name} = (\\d+)`).exec(source)?.[1]);
const brandSource = read("src", "components", "ui", "Brand.tsx");
const introSource = read("src", "components", "marketing", "BrandIntro.tsx");
const BRAND_LOGO_SRC = constant(brandSource, "BRAND_LOGO_SRC");
const BRAND_LOGO_WIDTH = numeric(brandSource, "BRAND_LOGO_WIDTH");
const BRAND_LOGO_HEIGHT = numeric(brandSource, "BRAND_LOGO_HEIGHT");
const INTRO_SESSION_KEY = constant(introSource, "INTRO_SESSION_KEY");

test("le logo servi est le fichier v3 TRANSPARENT, aux dimensions réelles du fichier", () => {
  assert.equal(BRAND_LOGO_SRC, "/brand/real3drender-logo-v3-transparent.png");
  // Dimensions LUES dans l'en-tête PNG du fichier livré : le composant ne peut pas mentir sur le
  // ratio, puisque toutes les tailles en découlent.
  const png = readFileSync(join(root, "public", "brand", "real3drender-logo-v3-transparent.png"));
  // Transparence RÉELLE, lue dans le fichier : PNG couleur+alpha (type 6). Sans canal alpha, tout
  // le reste de ce ticket serait faux.
  assert.equal(png[25], 6, "le fichier servi doit avoir un canal alpha");
  assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
  assert.equal(png.readUInt32BE(16), BRAND_LOGO_WIDTH);
  assert.equal(png.readUInt32BE(20), BRAND_LOGO_HEIGHT);
  assert.equal(BRAND_LOGO_WIDTH, BRAND_LOGO_HEIGHT, "l'emblème v3 est carré : chaque emplacement doit être dimensionné pour un carré");
});

test("le logo ne peut pas être déformé, ni doublé d'un texte « Real3DRender »", () => {
  const brand = brandSource;
  // La hauteur est TOUJOURS déduite de la largeur par le ratio du fichier.
  assert.ok(brand.includes("height={Math.round(width / RATIO)}"));
  const css = read("src", "app", "globals.css");
  // `height: auto` : aucune règle de mise en page ne peut écraser l'image verticalement.
  assert.ok(/\.brand-lockup \{[^}]*height: auto/.test(css));
  // Rien n'est posé derrière l'emblème détouré : ni fond, ni arrondi, ni ombre de boîte — chacun
  // dessinerait un rectangle fantôme autour d'une image transparente.
  assert.ok(!/\.brand-lockup \{[^}]*background:/i.test(css));
  assert.ok(!/\.brand-lockup \{[^}]*border-radius:/i.test(css));
  assert.ok(!/\.brand-auth \.brand-lockup \{[^}]*box-shadow:/i.test(css));
  // Et nulle part le nom écrit à côté de l'emblème, qui le contient déjà.
  for (const file of [["src", "components", "layout", "AppShellClient.tsx"], ["src", "components", "layout", "AdminShell.tsx"], ["src", "components", "layout", "HeaderClient.tsx"]]) {
    const source = read(...file).split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
    assert.ok(!/>\s*Real3DRender\s*</.test(source), `nom écrit à côté du logo dans ${file.join("/")}`);
  }
});

test("le logo est présent à TOUS les emplacements du ticket, à une taille lisible", () => {
  const places: Array<[string[], RegExp]> = [
    [["src", "components", "layout", "AppShellClient.tsx"], /BrandTile size=\{4[0-9]\}/],       // sidebar utilisateur (dashboard, Studio, bibliothèque…)
    [["src", "components", "layout", "AdminShell.tsx"], /BrandTile size=\{4[0-9]\}/],           // Super Admin
    [["src", "components", "layout", "Navbar.jsx"], /BrandLockup width=\{\d{2,3}\}/],          // homepage
    [["src", "components", "layout", "Footer.tsx"], /BrandLockup width=\{1\d\d\}/],                  // footer
    [["src", "app", "connexion", "page.tsx"], /BrandLockup width=\{1[5-9]\d\}/],                     // connexion
    [["src", "app", "inscription", "page.tsx"], /BrandLockup width=\{1[5-9]\d\}/],                   // inscription
    [["src", "components", "3d", "Real3DScene.tsx"], /BrandTile size=\{3\d\}/],                      // Studio (Plan/Photo/Produit → Pièce)
  ];
  for (const [file, pattern] of places) assert.match(read(...file), pattern, `logo absent ou trop petit : ${file.join("/")}`);
  // Mobile : la vignette du monogramme, pas l'emblème réduit à un timbre illisible.
  assert.match(read("src", "components", "layout", "AppShellClient.tsx"), /BrandTile size=\{3\d\}/);
  assert.match(read("src", "components", "layout", "AdminShell.tsx"), /BrandTile size=\{3\d\}/);
  // Emails : URL absolue vers le fichier v3, largeur seule (hauteur auto).
  const email = read("src", "lib", "email", "email-sender.ts");
  assert.ok(email.includes("https://real3drender.com/brand/real3drender-logo-v3-transparent.png"));
  // Plus aucune référence ACTIVE à l'ancien logo dans le code servi.
  for (const file of [["src", "components", "ui", "Brand.tsx"], ["src", "lib", "email", "email-sender.ts"], ["src", "app", "globals.css"]]) {
    assert.ok(!read(...file).includes("real3drender-logo-v2"), `ancien logo encore référencé : ${file.join("/")}`);
  }
});

test("DAT : le logo du cabinet reste prioritaire, l'emblème n'est qu'un repli", () => {
  const handler = read("src", "lib", "dat", "dat-handler.ts");
  // Le logo du cabinet est lu en premier, et l'emblème n'intervient QUE s'il est absent.
  assert.ok(handler.includes("const logo = cabinetLogo ?? (await readBrandLogoJpeg());"));
  assert.ok(handler.includes("real3drender-logo-v3-transparent.png"));
  // Un échec de lecture du fichier ne fait jamais échouer un DAT.
  assert.match(handler, /catch \{\s*brandLogoJpeg = null;/);
});

test("l'intro : détourée, bornée à ~1 s, jamais répétée, et sans mouvement en mouvement réduit", () => {
  const intro = introSource;
  // Correction du ticket « FINITION PRODUIT » : c'est l'emblème DÉTOURÉ qui est affiché — la
  // version à fond noir dessinait un carré visible sur le dégradé du fond, et n'existe plus.
  assert.ok(intro.includes("BRAND_LOGO_SRC") && !intro.includes("BRAND_LOGO_SPLASH_SRC"));
  assert.ok(!brandSource.includes("BRAND_LOGO_SPLASH_SRC"));
  // La signature, écrite une seule fois dans la source.
  assert.ok(intro.includes("De vos idées à l'espace réel."));
  // La refonte Onyx révèle directement le hero : l'ancien rideau d'introduction
  // reste compatible pour les anciennes pages, mais n'intercepte plus l'accueil.
  const home = read("src", "app", "page.tsx");
  assert.ok(home.includes("<CinematicHero />"));
  assert.ok(!home.includes("<BrandIntro />"));
  assert.ok(intro.includes(INTRO_SESSION_KEY) && intro.includes("sessionStorage"));
  // La marque est posée sur la RACINE du document, hors de l'arbre React : retirer le nœud ne
  // suffisait pas — React le recréait depuis sa charge utile et l'intro revenait sur l'accueil.
  assert.ok(intro.includes('d.setAttribute("data-intro","seen")') && intro.includes("document.documentElement"));
  assert.ok(read("src", "app", "globals.css").includes('html[data-intro="seen"] .brand-intro { display: none; }'));
  // Aucun spinner, aucune barre de chargement, aucun texte technique.
  // (`loading="eager"` est l'attribut HTML de l'image, pas un indicateur de chargement.)
  assert.ok(!/spinner|loading|chargement|%/i.test(intro.replace(/\/\/[^\n]*/g, "").replace('loading="eager"', "")));

  const css = read("src", "app", "globals.css");
  const block = css.slice(css.indexOf(".brand-intro {"), css.indexOf("/* ---- Bandeaux visuels du parcours Designer"));
  // Durée totale bornée : apparition + retrait tiennent dans la fenêtre demandée (0,8–1,2 s depuis
  // le ticket « PERFORMANCE MOBILE DE LA HOMEPAGE » — le détail de la séquence est vérifié par
  // tests/brand-intro-timing.test.ts).
  const delay = Number(/animation: brand-intro-out [\d.]+s [^;]*?([\d.]+)s forwards/.exec(block)?.[1]);
  const duration = Number(/animation: brand-intro-out ([\d.]+)s/.exec(block)?.[1]);
  assert.ok(delay + duration >= 0.8 && delay + duration <= 1.2, `durée hors cible : ${delay + duration}s`);
  // Aucun fond opaque posé DERRIÈRE le logo détouré : c'était exactement le carré signalé.
  assert.ok(!/\.brand-intro-logo \{[^}]*background/.test(block));
  assert.ok(!/\.brand-intro-logo \{[^}]*border-radius/.test(block));
  // Le reflet ne peut pas redevenir une bande traversant l'écran : il est masqué par l'emblème.
  assert.ok(/\.brand-intro-sheen \{ display: none; \}/.test(block), "le reflet doit être absent sans support du masquage");
  assert.ok(block.includes("mask-image: url(\"/brand/real3drender-logo-v3-mask.webp\")"));
  // Aucun flash blanc : le fond sombre est une COULEUR, peinte dès la première image.
  assert.ok(/\.brand-intro \{[^}]*background-color: #06070a/.test(block));
  // Elle se retire vraiment : ni clic capturé, ni écran resté au-dessus de la page.
  assert.ok(/@keyframes brand-intro-out \{ to \{[^}]*visibility: hidden/.test(block));
  // Mouvement réduit : un fondu simple, sans zoom, sans balayage.
  const reduced = block.slice(block.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.ok(reduced.includes(".brand-intro-sheen { display: none; }"));
  // La signature reste affichée sous mouvement réduit. Ce qui disparaît, c'est le mouvement —
  // vérifié ci-dessous : aucun `transform` dans ce bloc.
  // Commentaires retirés : le bloc EXPLIQUE qu'il n'utilise aucun transform, on ne veut pas
  // que cette explication fasse échouer la vérification.
  assert.ok(!/transform/.test(reduced.replace(/\/\*[\s\S]*?\*\//g, "")), "aucun mouvement ne doit subsister sous prefers-reduced-motion");
  assert.ok(/\.brand-intro-logo \{ animation: brand-intro-fade/.test(reduced));
});
