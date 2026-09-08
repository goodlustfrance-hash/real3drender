// ENRICHISSEMENT DE LA GÉOMÉTRIE VALIDÉE (ticket « MENUISERIES + FAÇADES + COUPES + HSP »,
// points 2, 6, 7 et 8).
//
// L'ORDRE DES CHOSES
//
// Le XY est acquis : les murs et les trous sont MESURÉS sur les traits du PDF (ticket précédent).
// Ce module ne les refait pas. Il ajoute ce qu'un plan ne peut pas porter — la troisième dimension
// et la nature des ouvertures — puis vérifie, AVANT extrusion, que l'ensemble tient debout.
//
// TROIS SÉPARATIONS QUE CE MODULE NE LAISSE JAMAIS SE MÉLANGER :
//
//  1. LARGEUR MESURÉE ≠ LARGEUR DU TABLEAU. Le trou dans la maçonnerie est une mesure du plan ; la
//     menuiserie qu'on y pose est une fiche. Le tableau ENRICHIT l'ouverture (hauteur, allège,
//     nature, matériau) — il ne réécrit pas sa largeur ni sa position, qui sont des mesures. Quand
//     les deux largeurs divergent, l'écart devient une incohérence VISIBLE, jamais un arbitrage
//     silencieux entre deux sources.
//  2. HAUTEUR STRUCTURELLE ≠ HAUTEUR SOUS PLAFOND. La structure va de dalle à dalle ; le faux
//     plafond est accroché dessous. Remplacer l'une par l'autre écraserait le bâtiment de 60 cm par
//     niveau. La HSP devient donc une zone LOCALE, à côté de la hauteur du niveau, jamais à sa
//     place.
//  3. COTE LUE ≠ COTE APPLIQUÉE. Une altitude de garde-corps est une altitude d'élément : elle ne
//     doit rien contraindre du bâtiment.
import type { CeilingZone, Door, FacadeSpan, Level, Opening, ProjectPlan, Window } from "../../types";
import type { CeilingHeightMark } from "./document-marks.ts";
import type { JoineryItem } from "./menuiserie-schedule.ts";
import { openingEvidenceFromSchedule } from "./opening-reconciliation.ts";
import type { JoineryMatch } from "./joinery-matching.ts";

export interface LevelEnrichment {
  levelId: string;
  /** Fiches du repérage retenues pour CE niveau et CET ouvrage. */
  items: JoineryItem[];
  matches: JoineryMatch[];
  /** Hauteurs sous plafond lues sur le plan de faux plafond, positions déjà en MÈTRES. */
  ceilings: CeilingHeightMark[];
  /** Un vide est-il annoncé en toutes lettres sur le plan (« Vide sur RDC ») ? */
  voidDeclared: boolean;
  /** Document d'où vient la page de plan : sert de provenance aux travées de façade, qui n'ont pas
   *  de rapprochement d'ouverture pour la porter. */
  documentId?: string;
}

const JOINERY_PROVENANCE: Opening["provenance"] = { source: "imported", provider: "menuiserie-schedule" };

/** Applique les fiches aux ouvertures MESURÉES. Une ouverture non rapprochée reste générique — elle
 *  n'est ni supprimée ni complétée par une valeur moyenne. */
/** Écart admis entre la largeur mesurée d'une travée et celle de sa fiche — même règle que pour une
 *  ouverture : le dormant est un peu plus étroit que le passage libre. */
export const SPAN_WIDTH_TOLERANCE_M = 0.25;

/** LA CINQUIÈME PREUVE D'UNE TRAVÉE DE FAÇADE : SA FICHE.
 *
 *  La lecture des traits a repéré des paires de nus de menuiserie, avec leur repère imprimé et leur
 *  cote. Elle ne peut pas savoir si ce repère désigne vraiment une baie de façade : c'est le
 *  repérage menuiserie qui le dit, et lui seul porte la hauteur, l'allège et le linteau — un plan
 *  est une coupe horizontale, il ne les contient pas.
 *
 *  Trois refus, et ils sont tous nécessaires :
 *   - AUCUNE FICHE à ce repère : rien n'atteste la baie, la travée n'existe pas ;
 *   - LARGEUR DISCORDANTE : le repère est imprimé à côté d'autre chose que sa baie ;
 *   - REPÈRE DÉJÀ SERVI par une ouverture percée dans un mur : une fiche désigne UNE menuiserie.
 *     Sans cette règle, chaque fenêtre correctement percée serait doublée d'une travée fantôme
 *     posée par-dessus.
 *
 *  Une travée refusée disparaît sans hauteur : elle ne peut donc rien dessiner. C'est l'invariant
 *  qui garantit qu'aucun vitrage n'apparaît sans sa fiche. */
export function confirmFacadeSpans(spans: FacadeSpan[], enrichments: LevelEnrichment[]): FacadeSpan[] {
  const confirmed: FacadeSpan[] = [];
  for (const enrichment of enrichments) {
    const taken = new Set(enrichment.matches.map((match) => match.reference));
    const items = new Map(enrichment.items.map((item) => [item.reference, item] as const));
    for (const span of spans) {
      if (span.levelId !== undefined && span.levelId !== enrichment.levelId) continue;
      if (taken.has(span.reference)) continue;
      const item = items.get(span.reference);
      if (!item) continue;
      const width = Math.hypot(span.end.x - span.start.x, span.end.y - span.start.y);
      if (Math.abs(width - item.width) > SPAN_WIDTH_TOLERANCE_M) continue;
      confirmed.push({
        ...span,
        levelId: enrichment.levelId,
        height: item.height,
        ...(item.sill !== null ? { sillHeight: item.sill } : {}),
        joinery: {
          reference: item.reference,
          kind: item.kind,
          ...(item.material ? { material: item.material } : {}),
          ...(item.operation ? { operation: item.operation } : {}),
          ...(item.leaves !== null ? { leaves: item.leaves } : {}),
          ...(item.lintel !== null ? { lintel: item.lintel } : {}),
          method: "reference-mark",
          confidence: 0.95,
          documentId: enrichment.documentId ?? "",
          page: item.page,
          ...(item.issues.length > 0 ? { warnings: item.issues } : {}),
        },
        confidence: 0.95,
        provenance: JOINERY_PROVENANCE,
      });
    }
  }
  return confirmed;
}

export function applyJoinery(plan: ProjectPlan, enrichments: LevelEnrichment[]): ProjectPlan {
  const byOpening = new Map<string, { match: JoineryMatch; item: JoineryItem }>();
  for (const enrichment of enrichments) {
    const items = new Map(enrichment.items.map((item) => [item.reference, item] as const));
    for (const match of enrichment.matches) {
      const item = items.get(match.reference);
      if (item) byOpening.set(match.openingId, { match, item });
    }
  }

  const doors: Door[] = [...plan.doors];
  const windows: Window[] = [...plan.windows];
  const openings: Opening[] = [];

  for (const opening of plan.openings) {
    const found = byOpening.get(opening.id);
    if (!found) { openings.push(opening); continue; }
    const { match, item } = found;
    const base: Opening = {
      ...opening,
      ...(match.method === 'reference-mark' ? { documentaryOpening: openingEvidenceFromSchedule(opening,item,{documentId:match.documentId,page:match.page,documentType:'plan',label:match.reference,confidence:match.confidence},plan.unit) } : {}),
      // La LARGEUR et la POSITION restent celles du plan : ce sont des mesures. Voir l'en-tête.
      height: item.height,
      heightStatus: "known",
      ...(item.sill !== null ? { elevationZ: item.sill } : {}),
      joinery: {
        reference: item.reference,
        kind: item.kind,
        ...(item.material ? { material: item.material } : {}),
        ...(item.operation ? { operation: item.operation } : {}),
        ...(item.leaves !== null ? { leaves: item.leaves } : {}),
        ...(item.lintel !== null ? { lintel: item.lintel } : {}),
        method: match.method,
        confidence: match.confidence,
        documentId: match.documentId,
        page: match.page,
        ...(match.warnings.length > 0 || item.issues.length > 0 ? { warnings: [...match.warnings, ...item.issues] } : {}),
      },
      confidence: Math.min(opening.confidence, match.confidence),
      provenance: JOINERY_PROVENANCE,
    };
    if (item.kind === "porte") doors.push({ ...base, type: "door" });
    // Une baie et une fenêtre sont toutes deux vitrées : leur allège devient `sillHeight`, que la
    // scène et le panneau de propriétés savent déjà lire.
    else windows.push({ ...base, type: "window", ...(item.sill !== null ? { sillHeight: item.sill } : {}) });
  }
  return { ...plan, doors, windows, openings, ...(plan.facadeSpans ? { facadeSpans: confirmFacadeSpans(plan.facadeSpans, enrichments) } : {}) };
}

/** Marge admise avant de dire qu'une hauteur sous plafond dépasse la hauteur libre du niveau : 5 cm,
 *  l'épaisseur d'une ossature de faux plafond. */
export const CEILING_MARGIN_M = 0.05;

/** Traduit les HSP lues en zones de plafond LOCALES. Une HSP qui dépasse la hauteur du niveau n'est
 *  pas rejetée d'office : si elle tient dans ce niveau PLUS celui du dessus, c'est une double
 *  hauteur — un vide sur le rez-de-chaussée, que le dossier réel annonce d'ailleurs en toutes
 *  lettres. Au-delà, elle est écartée et dite. */
export function buildCeilingZones(levels: Level[], enrichments: LevelEnrichment[]): { zones: CeilingZone[]; rejected: Array<{ levelId: string; height: number; reason: string }> } {
  const zones: CeilingZone[] = [];
  const rejected: Array<{ levelId: string; height: number; reason: string }> = [];
  for (const enrichment of enrichments) {
    const index = levels.findIndex((level) => level.id === enrichment.levelId);
    const level = levels[index];
    if (!level) continue;
    const above = levels[index + 1];
    const throughAbove = above ? above.elevationZ + above.height - level.elevationZ : level.height;
    // Hauteur disponible en comptant DEPUIS LE BAS du bâtiment : un vide sur le rez-de-chaussée est
    // coté depuis le plancher du bas, et cette même cote est reportée sur le plan de l'étage qui
    // l'entoure. Vue de l'étage, elle dépasse largement le niveau — sans pour autant être une
    // lecture ratée.
    const fromGround = level.elevationZ + level.height - levels[0].elevationZ;
    enrichment.ceilings.forEach((mark, position) => {
      const kind = mark.height <= level.height + CEILING_MARGIN_M ? "false-ceiling" : "double-height";
      if (kind === "double-height" && mark.height > throughAbove + CEILING_MARGIN_M) {
        rejected.push({
          levelId: level.id,
          height: mark.height,
          reason: mark.height <= fromGround + CEILING_MARGIN_M
            ? `Hauteur sous plafond de ${mark.height.toFixed(2)} m cotée depuis un niveau inférieur — c'est le vide qui traverse ce niveau, pas sa hauteur sous plafond. Non appliquée ici.`
            : `Hauteur sous plafond de ${mark.height.toFixed(2)} m supérieure au niveau (${level.height.toFixed(2)} m) et au volume qui le surmonte (${throughAbove.toFixed(2)} m).`,
        });
        return;
      }
      zones.push({
        id: `${level.id}:hsp-${position}`,
        levelId: level.id,
        position: { x: mark.x, y: mark.y },
        height: mark.height,
        kind,
        provenance: { source: "imported", provider: "faux-plafond" },
      });
    });
  }
  return { zones, rejected };
}

// --- CONTRÔLE CROISÉ AVANT EXTRUSION (point 7) --------------------------------------------------

export interface ExtrusionIssue {
  code: "NO_WALLS" | "NO_OPENING" | "HEIGHT_UNKNOWN" | "OPENING_UNQUALIFIED" | "SLAB_INCONSISTENT" | "CEILING_ABOVE_STRUCTURE" | "JOINERY_WIDTH_CONFLICT" | "SCHEDULE_UNMATCHED";
  severity: "blocking" | "warning";
  levelId: string | null;
  message: string;
  /** LES DEUX SOURCES du conflit, telles qu'elles ont été lues. Le ticket l'exige : « afficher
   *  "Incohérence détectée" avec les deux sources. Ne pas résoudre silencieusement. » */
  sources: Array<{ label: string; value: string }>;
}

export interface LevelGate {
  levelId: string;
  levelName: string;
  walls: number;
  openings: number;
  qualifiedOpenings: number;
  height: number;
  heightKnown: boolean;
  slabThickness: number | null;
  ceilingZones: number;
  doubleHeights: number;
  /** Le plan écrit-il « Vide sur RDC » ? Une double hauteur mesurée que le dessin nomme est une
   *  double hauteur CONFIRMÉE ; sans cette mention, elle reste une déduction sur les seules cotes. */
  voidDeclared: boolean;
}

export interface ExtrusionReport {
  levels: LevelGate[];
  issues: ExtrusionIssue[];
  /** `false` dès qu'un constat bloquant subsiste : la scène ne doit alors pas être présentée comme
   *  une reconstruction fidèle du dossier. */
  ready: boolean;
}

/** Vérifie, niveau par niveau, tout ce que le point 7 énumère. `habitable` liste les niveaux qui
 *  abritent réellement des pièces : une terrasse de toiture n'a ni porte ni fenêtre et n'est cotée
 *  par aucune coupe — le lui reprocher bloquerait l'extrusion d'un bâtiment parfaitement lisible.
 *  Absent, tous les niveaux sont considérés comme habitables (comportement d'avant). */
export function checkBeforeExtrusion(plan: ProjectPlan, options: { unmatched?: Array<{ levelId: string; reference: string; reason: string }>; voids?: Array<{ levelId: string; declared: boolean }>; habitable?: string[] } = {}): ExtrusionReport {
  const issues: ExtrusionIssue[] = [];
  const zones = plan.ceilingZones ?? [];
  const allOpenings = [...plan.doors, ...plan.windows, ...plan.openings];

  const levels: LevelGate[] = plan.levels.map((level, index) => {
    const walls = plan.walls.filter((wall) => wall.levelId === level.id);
    const openings = allOpenings.filter((opening) => opening.levelId === level.id);
    const qualified = openings.filter((opening) => opening.joinery !== undefined);
    const levelZones = zones.filter((zone) => zone.levelId === level.id);

    const habitable = options.habitable === undefined || options.habitable.includes(level.id);
    if (walls.length === 0) issues.push({ code: "NO_WALLS", severity: "blocking", levelId: level.id, message: `${level.name} : aucun mur en plan. Rien à extruder.`, sources: [] });
    // Une terrasse de toiture n'a ni porte ni fenêtre : ce n'est pas un défaut du dossier.
    if (openings.length === 0 && habitable) issues.push({ code: "NO_OPENING", severity: "blocking", levelId: level.id, message: `${level.name} : aucune ouverture. Un niveau habitable sans porte ni fenêtre n'existe pas.`, sources: [] });
    if (level.heightStatus !== "known") {
      issues.push({ code: "HEIGHT_UNKNOWN", severity: habitable ? "blocking" : "warning", levelId: level.id, message: `${level.name} : hauteur non établie par le dossier — ni coupe, ni façade cotée.`, sources: [{ label: "Hauteur appliquée", value: `${level.height.toFixed(2)} m (valeur de prévisualisation)` }] });
    }
    if (openings.length > 0 && qualified.length < openings.length) {
      issues.push({
        code: "OPENING_UNQUALIFIED",
        severity: "warning",
        levelId: level.id,
        message: `${level.name} : ${openings.length - qualified.length} ouverture(s) sur ${openings.length} sans fiche menuiserie — hauteur et allège inconnues.`,
        sources: [{ label: "Ouvertures mesurées", value: String(openings.length) }, { label: "Qualifiées par le repérage", value: String(qualified.length) }],
      });
    }
    // COHÉRENCE DE LA DALLE : l'altitude du niveau suivant doit valoir celle-ci plus la hauteur
    // libre plus l'épaisseur du plancher. Un écart signifie que deux documents ne racontent pas le
    // même bâtiment.
    const above = plan.levels[index + 1];
    const slab = level.slabThickness ?? null;
    if (above && slab !== null) {
      const expected = level.elevationZ + level.height + slab;
      if (Math.abs(above.elevationZ - expected) > 0.02) {
        issues.push({
          code: "SLAB_INCONSISTENT",
          severity: "warning",
          levelId: level.id,
          message: `Incohérence détectée — ${level.name} : l'empilement ne retombe pas sur l'altitude du niveau suivant.`,
          sources: [{ label: `${level.name} + hauteur + dalle`, value: `${expected.toFixed(2)} m` }, { label: `Altitude lue de ${above.name}`, value: `${above.elevationZ.toFixed(2)} m` }],
        });
      }
    }
    for (const zone of levelZones) {
      if (zone.kind === "double-height") continue;
      if (zone.height > level.height + CEILING_MARGIN_M) {
        issues.push({
          code: "CEILING_ABOVE_STRUCTURE",
          severity: "warning",
          levelId: level.id,
          message: `Incohérence détectée — ${level.name} : une hauteur sous plafond dépasse la hauteur structurelle.`,
          sources: [{ label: "Plan de faux plafond", value: `${zone.height.toFixed(2)} m` }, { label: "Hauteur libre du niveau", value: `${level.height.toFixed(2)} m` }],
        });
      }
    }
    return {
      levelId: level.id,
      levelName: level.name,
      walls: walls.length,
      openings: openings.length,
      qualifiedOpenings: qualified.length,
      height: level.height,
      heightKnown: level.heightStatus === "known",
      slabThickness: slab,
      ceilingZones: levelZones.length,
      doubleHeights: levelZones.filter((zone) => zone.kind === "double-height").length,
      voidDeclared: options.voids?.some((entry) => entry.levelId === level.id && entry.declared) ?? false,
    };
  });

  // Une DOUBLE HAUTEUR déduite des seules cotes, qu'aucun plan ne nomme, mérite d'être dite : c'est
  // la seule différence entre « le dossier annonce un vide » et « une cote dépasse son niveau ».
  for (const gate of levels) {
    if (gate.doubleHeights === 0 || gate.voidDeclared) continue;
    issues.push({
      code: "CEILING_ABOVE_STRUCTURE",
      severity: "warning",
      levelId: gate.levelId,
      message: `${gate.levelName} : ${gate.doubleHeights} hauteur(s) sous plafond traversent le niveau, mais aucun plan n'écrit « vide sur… ». Double hauteur déduite des cotes seules.`,
      sources: [{ label: "Plan de faux plafond", value: `${gate.doubleHeights} zone(s) au-delà de ${gate.height.toFixed(2)} m` }, { label: "Mention sur le plan", value: "aucune" }],
    });
  }

  // Les écarts de largeur relevés au rapprochement remontent ici : c'est le seul endroit qui les
  // présente comme ce qu'ils sont — deux sources qui ne disent pas la même chose.
  for (const opening of allOpenings) {
    const warnings = opening.joinery?.warnings ?? [];
    for (const warning of warnings) {
      issues.push({
        code: "JOINERY_WIDTH_CONFLICT",
        severity: "warning",
        levelId: opening.levelId ?? null,
        message: `Incohérence détectée — menuiserie ${opening.joinery?.reference ?? opening.id} : ${warning}`,
        sources: [{ label: "Plan (mesuré)", value: `${(opening.width ?? 0).toFixed(2)} m` }, { label: "Repérage menuiserie", value: opening.joinery?.reference ?? "—" }],
      });
    }
  }
  for (const entry of options.unmatched ?? []) {
    issues.push({ code: "SCHEDULE_UNMATCHED", severity: "warning", levelId: entry.levelId, message: `Menuiserie ${entry.reference} non rapprochée : ${entry.reason}`, sources: [{ label: "Repérage menuiserie", value: entry.reference }] });
  }

  return { levels, issues, ready: issues.every((issue) => issue.severity !== "blocking") };
}
