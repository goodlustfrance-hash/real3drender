// Ticket « SPLASH / LOGO + PHRASES PLUS LONGUES » — 3 tests ciblés.
//
// Ces tests ne comparent PAS des chaînes de caractères : ils reconstruisent la chronologie réelle
// à partir des animations déclarées (délai, durée, étapes des keyframes) et vérifient des DURÉES.
// C'est la seule façon de vérifier ce que le ticket demande vraiment — « assez de temps pour voir
// le logo et lire les phrases » — plutôt que la présence d'un chiffre dans le fichier.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = "/var/www/real3drender";
const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
const block = css.slice(css.indexOf(".brand-intro {"), css.indexOf("/* ---- Bandeaux visuels du parcours Designer"));
const REDUCED_AT = block.indexOf("@media (prefers-reduced-motion: reduce)");
const NORMAL = block.slice(0, REDUCED_AT);
const REDUCED = block.slice(REDUCED_AT);

/** Retire les commentaires : ils décrivent la chronologie, ils ne la définissent pas. */
function code(source: string): string { return source.replace(/\/\*[\s\S]*?\*\//g, ""); }

/** Lit la propriété `animation` d'un sélecteur : nom, durée et délai (0 si aucun n'est déclaré —
 *  le logo, par exemple, démarre immédiatement). Les fonctions d'accélération sont retirées avant
 *  la lecture des durées, sinon leurs nombres seraient confondus avec elles. */
function animation(scope: string, selector: string): { name: string; duration: number; delay: number } | null {
  // Le même sélecteur apparaît plusieurs fois (`html[data-intro="seen"] .brand-intro { display:
  // none }` précède la vraie règle) : on retient la première qui porte réellement une animation.
  const rules = [...code(scope).matchAll(new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`, "g"))];
  const value = rules.map((rule) => /animation:\s*([^;]+);/.exec(rule[1])?.[1]).find(Boolean);
  if (!value) return null;
  const flat = value.replace(/[a-z-]+\([^)]*\)/g, " ");
  const name = /^\s*([a-z][a-z0-9-]*)/.exec(value)?.[1];
  const times = [...flat.matchAll(/([\d.]+)s/g)].map((match) => Number(match[1]));
  return name && times.length > 0 ? { name, duration: times[0], delay: times[1] ?? 0 } : null;
}

/** Corps d'un @keyframes, extrait par équilibrage des accolades — les blocs tiennent parfois sur
 *  une seule ligne (bloc « mouvement réduit »), parfois sur plusieurs. */
function keyframes(name: string): string {
  const start = code(css).indexOf(`@keyframes ${name} {`);
  assert.ok(start >= 0, `@keyframes ${name} introuvable`);
  const source = code(css);
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") { depth -= 1; if (depth === 0) return source.slice(start, index + 1); }
  }
  throw new Error(`@keyframes ${name} non refermé`);
}

/** Fenêtre d'opacité pleine d'une animation : [début, fin] en secondes absolues. `null` en fin de
 *  fenêtre = l'élément reste opaque jusqu'au retrait de l'écran (animation-fill-mode: both). */
function fullOpacityWindow(name: string, delay: number, duration: number): { from: number; to: number | null } {
  const body = keyframes(name);
  const steps = [...body.matchAll(/(from|to|[\d.]+%)\s*\{([^}]*)\}/g)]
    .map((match) => ({
      at: match[1] === "from" ? 0 : match[1] === "to" ? 1 : Number(match[1].slice(0, -1)) / 100,
      opacity: Number(/opacity:\s*([\d.]+)/.exec(match[2])?.[1] ?? "1"),
    }))
    .sort((a, b) => a.at - b.at);
  const opaque = steps.filter((step) => step.opacity === 1);
  assert.ok(opaque.length > 0, `${name} n'atteint jamais l'opacité pleine`);
  const last = steps[steps.length - 1];
  return {
    from: delay + opaque[0].at * duration,
    to: last.opacity === 1 ? null : delay + opaque[opaque.length - 1].at * duration,
  };
}

/** Instant où l'écran a totalement disparu. */
function totalDuration(scope: string): number {
  const out = animation(scope, ".brand-intro");
  assert.ok(out && out.name === "brand-intro-out", "l'écran doit se retirer par brand-intro-out");
  return out.delay + out.duration;
}

// --- 1 ---------------------------------------------------------------------------------------
test("séquence complète : ~4,5 s, et chaque étape du ticket tombe où elle doit", () => {
  const total = totalDuration(NORMAL);
  assert.ok(total >= 4.3 && total <= 4.7, `durée totale ${total}s, attendue ~4,5 s`);

  // 0,0 → 0,6 s : apparition douce du logo, avec un zoom DISCRET.
  const logo = animation(NORMAL, ".brand-intro-logo");
  assert.ok(logo, "le logo doit être animé");
  const logoFrames = keyframes("brand-intro-in");
  const appears = Number(/([\d.]+)%\s*\{\s*opacity: 1/.exec(logoFrames)![1]) / 100 * logo!.duration;
  assert.ok(appears >= 0.5 && appears <= 0.75, `logo pleinement visible à ${appears.toFixed(2)}s, attendu ~0,6 s`);
  const scales = [...logoFrames.matchAll(/scale\(([\d.]+)\)/g)].map((match) => Number(match[1]));
  assert.ok(Math.max(...scales) <= 1.06, `zoom trop marqué : ${Math.max(...scales)}`);
  assert.ok(Math.min(...scales) >= 0.9, `apparition trop brutale : départ à ${Math.min(...scales)}`);
  assert.ok(logo!.duration >= total - 0.1, "le logo reste animé jusqu'au retrait, sans figer avant la fin");

  // 0,6 → 2,2 s : la première phrase, réellement lisible.
  const first = animation(NORMAL, ".brand-intro-line-first")!;
  const firstWindow = fullOpacityWindow(first.name, first.delay, first.duration);
  assert.ok(first.delay >= 0.55 && first.delay <= 0.7, `la 1re phrase démarre à ${first.delay}s, attendu ~0,6 s`);
  assert.ok(firstWindow.to !== null && firstWindow.to - firstWindow.from >= 0.8, `1re phrase à pleine opacité ${(firstWindow.to! - firstWindow.from).toFixed(2)}s seulement`);
  const firstGone = first.delay + first.duration;
  assert.ok(firstGone >= 2.1 && firstGone <= 2.5, `1re phrase effacée à ${firstGone}s, attendu ~2,2–2,35 s`);

  // 2,2 → 3,8 s : la seconde prend sa place et RESTE jusqu'au fondu final.
  const second = animation(NORMAL, ".brand-intro-line-second")!;
  const secondWindow = fullOpacityWindow(second.name, second.delay, second.duration);
  assert.ok(second.delay >= 2.15 && second.delay <= 2.45, `la 2de phrase démarre à ${second.delay}s, attendu ~2,2–2,3 s`);
  assert.equal(secondWindow.to, null, "la 2de phrase doit rester affichée jusqu'au retrait de l'écran");
  const secondReadable = totalDuration(NORMAL) - secondWindow.from;
  assert.ok(secondReadable >= 1.4, `2de phrase lisible ${secondReadable.toFixed(2)}s seulement`);
  assert.ok(secondWindow.from <= 3.1, `2de phrase pleinement lisible seulement à ${secondWindow.from.toFixed(2)}s`);
});

// --- 2 ---------------------------------------------------------------------------------------
test("mouvement réduit : 3,5–4 s, un simple fondu, aucun mouvement, et les deux phrases lisibles", () => {
  const total = totalDuration(REDUCED);
  assert.ok(total >= 3.5 && total <= 4, `durée en mouvement réduit ${total}s, attendue 3,5–4 s`);

  // Aucun mouvement : ni transform, ni zoom, ni balayage.
  assert.ok(!/transform|scale\(|translate/.test(code(REDUCED)), "aucun mouvement ne doit subsister");
  assert.ok(code(REDUCED).includes(".brand-intro-sheen { display: none; }"), "le balayage lumineux doit être retiré");
  const logo = animation(REDUCED, ".brand-intro-logo")!;
  const logoFrames = keyframes("brand-intro-fade");
  assert.equal(logo.name, "brand-intro-fade");
  assert.ok(!/scale|translate/.test(logoFrames), "le logo doit apparaître par simple fondu");

  // Les deux phrases restent affichées, et chacune a le temps d'être lue.
  const first = animation(REDUCED, ".brand-intro-line-first")!;
  const second = animation(REDUCED, ".brand-intro-line-second")!;
  assert.ok(!code(REDUCED).includes(".brand-intro-line-first { display: none; }"), "la 1re phrase ne doit plus être supprimée");
  const firstWindow = fullOpacityWindow(first.name, first.delay, first.duration);
  assert.ok(firstWindow.to !== null && firstWindow.to - firstWindow.from >= 0.7, `1re phrase lisible ${((firstWindow.to ?? 0) - firstWindow.from).toFixed(2)}s`);
  const secondWindow = fullOpacityWindow(second.name, second.delay, second.duration);
  assert.equal(secondWindow.to, null, "la 2de phrase reste jusqu'au retrait");
  assert.ok(total - secondWindow.from >= 1, `2de phrase lisible ${(total - secondWindow.from).toFixed(2)}s seulement`);
});

// --- 3 ---------------------------------------------------------------------------------------
test("aucun clignotement : les phrases ne se superposent jamais, et l'intro ne rejoue pas", () => {
  const first = animation(NORMAL, ".brand-intro-line-first")!;
  const second = animation(NORMAL, ".brand-intro-line-second")!;
  // Les deux phrases occupent la MÊME cellule de grille : si leurs fenêtres visibles se
  // chevauchaient, deux textes se liraient l'un sur l'autre.
  assert.match(code(NORMAL), /\.brand-intro-line \{[^}]*grid-area: 2 \/ 1/);
  const firstVisibleUntil = fullOpacityWindow(first.name, first.delay, first.duration).to!;
  const secondVisibleFrom = fullOpacityWindow(second.name, second.delay, second.duration).from;
  assert.ok(secondVisibleFrom > firstVisibleUntil, `chevauchement : 2de visible à ${secondVisibleFrom}s alors que la 1re l'est encore à ${firstVisibleUntil}s`);
  // Et aucune ne disparaît d'un coup : chacune a une transition de sortie ou d'entrée réelle.
  assert.ok(first.duration >= 1, `1re phrase trop expéditive : ${first.duration}s`);
  assert.ok(second.duration >= 0.5, `2de phrase trop expéditive : ${second.duration}s`);

  // Rien ne clignote : aucune animation de l'intro ne se répète.
  assert.ok(!/animation:[^;]*infinite/.test(code(block)), "aucune animation de l'intro ne doit boucler");

  // L'intro reste réservée à la PREMIÈRE arrivée : la marque est posée sur la racine du document,
  // hors de l'arbre React, donc elle survit aux navigations internes.
  const intro = readFileSync(join(ROOT, "src/components/marketing/BrandIntro.tsx"), "utf8");
  assert.ok(intro.includes("sessionStorage") && intro.includes('d.setAttribute("data-intro","seen")'));
  assert.ok(css.includes('html[data-intro="seen"] .brand-intro { display: none; }'));

  // La marque doit AUSSI être posée à la fin de la toute première lecture : sans cela, revenir à
  // l'accueil par un lien interne remonte le composant et rejoue l'intro (défaut constaté en
  // production). Le minuteur ne doit jamais se déclencher AVANT la fin de la séquence.
  const total = totalDuration(NORMAL);
  const declared = Number(/INTRO_TOTAL_MS = (\d+)/.exec(intro)?.[1]);
  assert.equal(declared, total * 1000, `INTRO_TOTAL_MS (${declared}) diverge de la durée CSS (${total * 1000})`);
  // Le délai est interpolé à la compilation (`${INTRO_TOTAL_MS + n}`) : on lit la marge déclarée.
  const margin = Number(/setTimeout\([\s\S]*?INTRO_TOTAL_MS \+ (\d+)\}\)/.exec(intro)?.[1]);
  assert.ok(Number.isFinite(margin), "aucun minuteur ne pose la marque après la première lecture");
  assert.ok(margin >= 0, `la marque tombe ${margin} ms avant la fin de la séquence`);
});
