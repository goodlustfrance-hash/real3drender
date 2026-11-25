import { findSeasonPreset } from "../3d/season-catalog.ts";
import { findMaterialDefinition } from "../3d/material-catalog.ts";
import { lockSystemFor } from "./geometry-lock.ts";
import type { RenderSnapshot } from "../3d/types";
import { findStagingPreset } from "./staging-catalog.ts";

// Contrainte ARCHITECTURE LOCKED (étape "FINITION RENDU + CLÉS API UTILISATEURS", point 3) : cette
// phrase EXACTE, en anglais, est exigée telle quelle dans l'instruction fournisseur. Elle est
// placée en TOUT PREMIER (avant même le préambule français) et répétée dans le rappel final : les
// modèles image suivent d'autant mieux une contrainte qu'elle ouvre et ferme le prompt, et l'anglais
// est la langue d'entraînement dominante de ces modèles — le préambule français détaillé qui suit
// reste utile, il précise CE QUI compose l'architecture de cette scène précise.
export const PHOTOGRAPHIC_FINISH = "Conserve tous les bords et les marges de l’image de référence : aucun zoom ni recadrage, ni terrain ou feuillage coupé supplémentaire. Finition de photographie d’architecture : lumière naturelle cohérente, exposition équilibrée, contacts au sol nets, microtextures à l’échelle réelle, feuillage détaillé et reflets d’eau plausibles. Évite les surfaces plastiques, le HDR excessif, la sursaturation et les détails inventés. Respecte les couleurs et matériaux choisis.";

export const ARCHITECTURE_LOCK = "PRESERVE EXACT ARCHITECTURAL GEOMETRY. DO NOT ALTER WALLS, OPENINGS, ROOF, POOL, TERRACE OR BUILDING PROPORTIONS.";

// Instruction système du rendu photoréaliste (étape "ImageRenderProvider", point 4) : demande
// EXPLICITEMENT de conserver l'architecture, jamais de « redesigner » librement la pièce. Un futur
// mode séparé (« Redécorer avec l'IA ») pourra un jour autoriser des changements de disposition —
// PAS celui-ci. Cette contrainte est répétée en tête ET en fin d'instruction (redondance
// volontaire : c'est la règle la plus importante de ce prompt, celle qu'un modèle a le plus de
// chances de relâcher sur une image complexe).
const FIDELITY_PREAMBLE = `Tu reçois une image de référence rendue en 3D d'une scène architecturale réelle (intérieur, façade ou extérieur aménagé), vue depuis une caméra précise. Ta tâche est d'en produire une version PHOTORÉALISTE, en conservant EXACTEMENT :
- les murs, leur position et leurs proportions ;
- les ouvertures (portes, fenêtres) : nombre, position, taille ;
- la toiture : forme, pente, débord ;
- les aménagements extérieurs : terrain, terrasse, piscine, végétation, mobilier de jardin — position, dimensions et nombre ;
- la perspective et le cadrage de la caméra, à l'identique ;
- la disposition du mobilier visible (position, taille, orientation).

N'ajoute, ne supprime et ne déplace AUCUN mur, AUCUNE ouverture, AUCUN meuble, AUCUN élément de toiture ni d'aménagement extérieur. Ne modifie pas la géométrie de la scène. Ce n'est PAS une tâche de redécoration ou de réagencement : uniquement une amélioration du réalisme visuel de la scène telle qu'elle est déjà composée.

Améliore UNIQUEMENT :
- le réalisme des matériaux et de leurs textures ;
- la qualité et la cohérence de la lumière ;
- les ombres portées ;
- les détails de surface (finitions, reflets, grain) ;
- la qualité photographique générale (netteté, exposition, absence d'artefacts de rendu 3D).`;

// Variante MISE EN SITUATION : le bâtiment reste intégralement verrouillé, mais l'ENVIRONNEMENT
// devient l'objet de la demande. Sans cette variante, le préambule ci-dessus interdisait tout
// « élément d'aménagement extérieur » dans la même requête qui demandait un jardin méditerranéen :
// les deux phrases se contredisaient et c'est le modèle qui tranchait, en général vers le refus.
const FIDELITY_PREAMBLE_STAGED = `Tu reçois une image de référence rendue en 3D d'une scène architecturale réelle, vue depuis une caméra précise. Ta tâche est d'en produire une version PHOTORÉALISTE et de la METTRE EN SITUATION dans le décor décrit plus bas, en conservant EXACTEMENT :
- les murs, leur position et leurs proportions ;
- les ouvertures (portes, fenêtres) : nombre, position, taille ;
- la toiture : forme, pente, débord ;
- les volumes du bâtiment, ses niveaux et sa silhouette ;
- la piscine, les terrasses et la clôture déjà visibles : forme, position, dimensions ;
- la perspective et le cadrage de la caméra, à l'identique ;
- la disposition du mobilier visible (position, taille, orientation).

N'ajoute, ne supprime et ne déplace AUCUN mur, AUCUNE ouverture, AUCUN meuble, AUCUN élément de toiture. Ne modifie ni les volumes, ni la piscine, ni les terrasses existantes, ni le cadrage.

Tu DOIS en revanche composer l'ENVIRONNEMENT autour du bâtiment, tel qu'il est décrit dans la mise en situation ci-dessous : sol et revêtements du terrain, plantations, arbres et arbustes, ciel et météo, qualité de la lumière. Ce décor s'installe AUTOUR du bâti et ne le recouvre jamais : aucune plantation ne doit masquer une façade, traverser une ouverture, empiéter sur la piscine ou sur une terrasse. Améliore par ailleurs le réalisme des matériaux, de la lumière, des ombres portées, des reflets et la qualité photographique générale.`;

function materialsSummary(snapshot: RenderSnapshot): string {
  const entries = Object.entries(snapshot.materials);
  if (entries.length === 0) return "Aucun matériau de mur spécifique n'a été assigné : conserve l'aspect neutre des murs visibles.";
  return `Matériaux de murs assignés (mur -> matériau) : ${entries.map(([wallId, materialId]) => `${wallId} -> ${materialId}`).join(", ")}.`;
}

// Distinct de materialsSummary (murs) : ajouté à l'étape "Asset & Material Foundation" (Phase 4)
// pour que le futur provider sache aussi ce qui a été assigné au sol d'une pièce.
function floorMaterialsSummary(snapshot: RenderSnapshot): string {
  const entries = Object.entries(snapshot.roomMaterials);
  if (entries.length === 0) return "Aucun matériau de sol spécifique n'a été assigné : conserve l'aspect neutre des sols visibles.";
  return `Matériaux de sol assignés (pièce -> matériau) : ${entries.map(([roomId, materialId]) => `${roomId} -> ${materialId}`).join(", ")}.`;
}

export function finishesSummary(snapshot: RenderSnapshot): string {
  const entries = [
    ...Object.entries(snapshot.surfaceMaterials ?? {}).map(([id,materialId])=>`${id} : ${findMaterialDefinition(materialId)?.name ?? materialId}`),
    ...Object.entries(snapshot.materialOverrides ?? {}).map(([id,finish])=>`${id} : ${describeFinish(finish)}`),
    ...Object.entries(snapshot.furnitureFinishes ?? {}).map(([id,finish])=>`${id} (meuble entier) : ${describeFinish(finish)}`),
  ];
  return entries.length ? `Finitions choisies dans la scène 3D : ${entries.join(" ; ")}. Respecte ces couleurs, matières, reliefs et brillances tels qu’ils apparaissent dans l’image de référence. Conserve les finitions différentes des éléments d’un meuble lorsqu’aucun remplacement global n’est demandé. Ne remplace pas ces choix par une palette de style.` : "";
}
function describeFinish(finish: import("../3d/types").FurnitureFinish): string {
  const material=finish.materialId?findMaterialDefinition(finish.materialId):undefined;
  return [material?.name,finish.color?`couleur sRGB ${finish.color}`:null,finish.roughness!==undefined?`rugosité ${finish.roughness} (0 brillant, 1 mat)`:null,finish.scale!==undefined?`motif ×${finish.scale}`:null,finish.rotationDegrees!==undefined?`motif orienté à ${finish.rotationDegrees}°`:null].filter(Boolean).join(", ") || "matières d’origine";
}

function furnitureSummary(snapshot: RenderSnapshot): string {
  if (snapshot.furnitureAssets.length === 0) return "Aucun mobilier n'est placé dans cette vue.";
  return `Mobilier visible (identifiant -> référence) : ${snapshot.furnitureAssets.map((item) => `${item.entityId} -> ${item.assetId}${item.variantId ? ` (variante ${item.variantId})` : ""}`).join(", ")}.`;
}

// Toiture et extérieur (étape "PASSE CIBLÉE STUDIO 3D", point 7). Ces deux volets voyageaient déjà
// dans le RenderSnapshot (étape "AUTHORING 3D") mais n'étaient JAMAIS décrits dans l'instruction :
// le fournisseur recevait donc une image de référence montrant un toit, une piscine et des arbres
// sans qu'aucun texte ne lui dise ce qu'ils sont — le préambule de fidélité, qui n'énumère que
// murs/ouvertures/mobilier, l'autorisait implicitement à les réinterpréter. C'était un vrai trou
// dans le pipeline, comblé ici.
// Niveaux (ticket « NIVEAUX + TOITURE/TERRASSE ») : sans cette phrase, un bâtiment à étages part au
// fournisseur avec une image de référence et aucune indication du nombre de niveaux — il rend alors
// très régulièrement un plain-pied. `levels` ne liste que les niveaux RÉELLEMENT visibles (les
// niveaux masqués en sont déjà retirés par buildRenderSnapshot).
function levelsSummary(snapshot: RenderSnapshot): string {
  // `?? []` : un snapshot produit avant ce ticket (ou par un appelant qui ne décrit pas les
  // niveaux) n'a pas ce champ — il ne doit rien changer à l'instruction, jamais planter le rendu.
  const levels = snapshot.levels ?? [];
  if (levels.length <= 1) return "";
  const described = levels.map((level) => `${level.name} (élévation ${level.elevationZ.toFixed(2)} m, hauteur ${level.height.toFixed(2)} m${level.kind === "roof-terrace" ? ", terrasse à ciel ouvert sur le toit" : ""})`).join(" ; ");
  return `Bâtiment à ${levels.length} niveaux, du plus bas au plus haut : ${described}. Respecte ce nombre de niveaux et ces hauteurs : ne rends jamais un plain-pied à la place d'un bâtiment à étages, et n'ajoute aucun étage supplémentaire.`;
}

function roofSummary(snapshot: RenderSnapshot): string {
  const roof = snapshot.roof;
  if (!roof) return "Aucune toiture ajoutée manuellement n'est décrite ici. La capture RGB reste prioritaire : conserve toute couverture visible et n'en invente aucune.";
  const shape = roof.kind === "gable" ? `toiture à deux pans (faîtage parallèle à l'axe ${roof.ridgeAxis.toUpperCase()}, hauteur de faîtage ${roof.ridgeHeight.toFixed(2)} m)` : "toiture plate";
  const material = roof.materialId ? `, matériau assigné : ${roof.materialId}` : "";
  return `Toiture présente dans la scène : ${shape}, débord de ${roof.overhang.toFixed(2)} m, épaisseur ${roof.thickness.toFixed(2)} m${material}. Conserve exactement sa forme, sa pente et son débord.`;
}

function exteriorSummary(snapshot: RenderSnapshot): string {
  if (snapshot.exterior.length === 0) return "La liste des objets ajoutés manuellement est vide ; elle ne décrit pas le site reconstruit. Conserve tous les éléments extérieurs visibles dans la capture RGB.";
  const byKind = new Map<string, number>();
  for (const object of snapshot.exterior) byKind.set(object.kind, (byKind.get(object.kind) ?? 0) + 1);
  const inventory = Array.from(byKind.entries()).map(([kind, count]) => `${count} × ${kind}`).join(", ");
  const materials = Array.from(new Set(snapshot.exterior.map((object) => object.materialId).filter((value): value is string => typeof value === "string")));
  const surfaces = materials.length > 0 ? ` Revêtements extérieurs assignés : ${materials.join(", ")}.` : "";
  return `Aménagement extérieur visible (nature -> nombre) : ${inventory}.${surfaces} Rends ces éléments de façon photoréaliste — une piscine doit contenir une eau crédible, la végétation doit avoir un feuillage réel — SANS jamais changer leur position, leurs dimensions ni leur nombre.`;
}

export function seasonSummary(snapshot: RenderSnapshot): string {
  const season = snapshot.season && findSeasonPreset(snapshot.season.id);
  if (!season) return "";
  return `SAISON ACTUELLE — ${season.name}. ${season.description} Applique visiblement cette saison au gazon et aux végétaux caducs existants. Les palmiers, conifères et plantes persistantes conservent leur feuillage vert et leur silhouette ; aucune neige automatique ni transformation en arbres caducs. Ne déplace aucune plantation. Cette saison remplace toute saison antérieure du texte et prime sur la palette générique du décor choisi. L’éclairage explicitement choisi dans la scène reste prioritaire : ${snapshot.lighting?.name ?? "éclairage saisonnier"}. La saison ne change ni les matériaux du bâtiment, ni les murs, les ouvertures, le toit, la piscine ou la caméra.`;
}

export const CAMERA_PRESERVATION = "CAMERA LOCK: keep exactly the source camera elevation, azimuth, projection and framing. If the source is an elevated or axonometric view, keep it elevated or axonometric; never replace it with an eye-level facade photograph. Keep the same amount of visible roof and the same foreground boundaries.";

function ambianceSummary(snapshot: RenderSnapshot): string {
  const environment = snapshot.environment ? `Ambiance générale : ${snapshot.environment.name}.` : "Aucune ambiance générale spécifique n'a été choisie : garde un éclairage neutre et crédible.";
  const lighting = snapshot.lighting ? ` Éclairage : ${snapshot.lighting.name}${snapshot.lighting.temperature ? `, température de couleur d'environ ${snapshot.lighting.temperature}K` : ""}.` : "";
  return `${environment}${lighting}`;
}

// Mise en situation (point 4) : un preset décrit UNIQUEMENT le contexte — environnement,
// végétation, ciel, lumière, ambiance. Chaque `instruction` du catalogue porte déjà sa propre
// clause de non-modification de l'architecture (voir staging-catalog.ts, ARCHITECTURE_GUARD), et
// elle est ici encadrée par ARCHITECTURE_LOCK en tête et par le rappel final en queue.
function stagingSummary(stagingId?: string): string {
  const staging = findStagingPreset(stagingId);
  if (!staging) return "";
  // L'instruction RÉELLE du preset, et non un résumé de son nom : c'est elle qui décrit le décor
  // (essences, sol, ciel, lumière) et c'est la seule raison d'être du catalogue. Elle porte déjà
  // sa propre clause de non-modification de l'architecture (ARCHITECTURE_GUARD, staging-catalog.ts)
  // et elle est encadrée par ARCHITECTURE_LOCK en tête et par le rappel final en queue.
  return `Mise en situation demandée — ${staging.name}. ${staging.instruction}`;
}

/** Construit l'instruction envoyée au provider pour un RenderSnapshot donné — fonction pure,
 *  aucun appel réseau. `userInstruction` (facultative, Mode Simple : un champ court, jamais un
 *  formulaire technique) ne peut qu'AJOUTER une nuance d'ambiance, jamais lever la contrainte de
 *  fidélité architecturale ci-dessus (voir le rappel final). `stagingId` désigne une mise en
 *  situation du catalogue (staging-catalog.ts) : elle habille le CONTEXTE, jamais le bâtiment. */
export function buildRenderInstruction(snapshot: RenderSnapshot, userInstruction?: string, stagingId?: string, finalPrompt?: string): string {
  const wholeFrame = snapshot.camera.name === 'Projet entier avec marge' ? "WHOLE PROJECT: the reference already includes the complete visible property with a safe margin. Keep every visible building, roof, pool, terrace, boundary and tree inside the frame. Preserve the margins. Never zoom in, crop the foreground or cut the project to make the building larger." : '';
  if (finalPrompt !== undefined) return [finalPrompt, PHOTOGRAPHIC_FINISH, finishesSummary(snapshot), userInstruction?.trim() ? `Modification demandée : ${userInstruction.trim()}` : "", stagingSummary(stagingId), seasonSummary(snapshot), wholeFrame, CAMERA_PRESERVATION, ARCHITECTURE_LOCK].filter(Boolean).join("\n\n");
  // Une mise en situation n'existe que si le catalogue la connaît : un identifiant inconnu ne
  // change RIEN à l'instruction (c'est ce que garantit le test « n'ajoute rien et ne casse rien »).
  const staged = findStagingPreset(stagingId) !== null;
  const sections = [
    ARCHITECTURE_LOCK,
    PHOTOGRAPHIC_FINISH,
    lockSystemFor(stagingId),
    staged ? FIDELITY_PREAMBLE_STAGED : FIDELITY_PREAMBLE,
    `Murs visibles dans le cadrage : ${snapshot.visibleWalls.length > 0 ? snapshot.visibleWalls.join(", ") : "aucun identifiant disponible, fie-toi à l'image de référence."}`,
    materialsSummary(snapshot),
    floorMaterialsSummary(snapshot),
    furnitureSummary(snapshot),
    finishesSummary(snapshot),
    levelsSummary(snapshot),
    roofSummary(snapshot),
    exteriorSummary(snapshot),
    ambianceSummary(snapshot),
    stagingSummary(stagingId),
    wholeFrame,
    `Point de vue utilisé : ${snapshot.camera.name} (champ de vision ${Math.round(snapshot.camera.fov)}°). Ce cadrage a été choisi explicitement — reproduis-le à l'identique.`,
  ].filter((section) => section.length > 0);
  if (userInstruction && userInstruction.trim().length > 0) sections.push(`Nuance demandée par l'utilisateur (ambiance/style uniquement, ne justifie jamais un changement d'architecture ou de disposition) : ${userInstruction.trim()}`);
  sections.push(seasonSummary(snapshot), CAMERA_PRESERVATION);
  sections.push(staged
    ? `Rappel final : le décor demandé s'installe AUTOUR du bâtiment, jamais à sa place. Conserve l'architecture, la toiture, les ouvertures, les volumes, la piscine, les terrasses, les proportions, la perspective et la disposition du mobilier à l'identique ; compose l'environnement décrit ci-dessus et améliore le rendu photographique. ${ARCHITECTURE_LOCK}`
    : `Rappel final : ne redessine jamais la scène. Conserve l'architecture, la toiture, les ouvertures, les aménagements extérieurs, les proportions, la perspective et la disposition du mobilier à l'identique ; améliore uniquement le rendu photographique. ${ARCHITECTURE_LOCK}`);
  return sections.join("\n\n");
}
