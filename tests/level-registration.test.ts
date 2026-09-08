import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  registerAxis, registerLevel, stairRegistrationResidual, wallAxes,
  type RegistrationAxis,
} from "../src/lib/projects/level-registration.ts";
import { assembleMultiLevelPlan } from "../src/lib/projects/multi-level-plan.ts";
import type { ProjectPlan, Wall } from "../src/types/index.ts";

// Ticket « RECALAGE RDC / ÉTAGE EXACT — VILLA MIMOUN ».
//
// LA MATIÈRE EST LE DOSSIER RÉEL. `mimoun-niveaux.json` porte les deux lectures vectorielles du
// dossier Villa Mimoun telles que le pipeline les produit : 164 murs au rez-de-chaussée (la planche
// porte le groupement, 32,8 m de large), 42 à l'étage (une seule villa, 16,4 m), chacun dans les
// coordonnées de SA planche — donc non recalés.
//
// C'est cette différence d'emprise qui cassait l'ancien recalage : superposer les CENTRES des deux
// emprises revient à faire coïncider deux points qui ne désignent pas le même endroit du bâtiment.
// Mesuré ici : les axes porteurs de l'étage tombaient à 56 cm en moyenne (89 cm au pire) des murs du
// rez-de-chaussée, et le même escalier, dessiné sur les deux planches, se retrouvait à 3,35 m de
// lui-même.

const fixture = JSON.parse(readFileSync(new URL("./fixtures/mimoun-niveaux.json", import.meta.url), "utf8")) as { rdc: ProjectPlan; etage: ProjectPlan };
const OLD_OFFSET = { x: 3.5425, y: 2.844 };

/** Écart pondéré entre les axes porteurs de l'étage et le mur du RDC le plus proche, pour une
 *  translation donnée. C'est la mesure du ticket : le résidu, avant et après. */
function axisResidual(direction: "x" | "y", offset: { x: number; y: number }): { mean: number; max: number } {
  const reference = wallAxes(fixture.rdc.walls, direction);
  const moving = wallAxes(fixture.etage.walls, direction).filter((axis) => axis.weight >= 1);
  let weighted = 0;
  let total = 0;
  let max = 0;
  for (const axis of moving) {
    const gap = Math.min(...reference.map((target) => Math.abs(target.at - (axis.at + offset[direction]))));
    weighted += gap * axis.weight;
    total += axis.weight;
    max = Math.max(max, gap);
  }
  return { mean: weighted / total, max };
}

test("la cause est mesurée : le recalage par centres d'emprise laisse les murs communs à un demi-mètre, celui par axes les remet à quelques centimètres", () => {
  // AVANT. Les deux niveaux n'ont pas la même emprise — c'est le fait qui invalide la méthode.
  const rdcSpan = Math.max(...fixture.rdc.walls.flatMap((wall) => [wall.start.x, wall.end.x])) - Math.min(...fixture.rdc.walls.flatMap((wall) => [wall.start.x, wall.end.x]));
  const etageSpan = Math.max(...fixture.etage.walls.flatMap((wall) => [wall.start.x, wall.end.x])) - Math.min(...fixture.etage.walls.flatMap((wall) => [wall.start.x, wall.end.x]));
  assert.ok(rdcSpan - etageSpan > 15, `emprises volontairement différentes : ${rdcSpan.toFixed(1)} m contre ${etageSpan.toFixed(1)} m`);
  const beforeX = axisResidual("x", OLD_OFFSET);
  assert.ok(beforeX.mean > 0.4, `avant : ${(beforeX.mean * 100).toFixed(0)} cm d'écart moyen sur les axes porteurs`);

  // APRÈS. Le recalage est calculé SANS l'escalier — uniquement sur les murs communs.
  const registration = registerLevel(fixture.rdc.walls, fixture.etage.walls);
  assert.equal(registration.method, "axes", registration.reason);
  const afterX = axisResidual("x", registration.offset);
  const afterY = axisResidual("y", registration.offset);
  assert.ok(afterX.mean < 0.06, `après : ${(afterX.mean * 100).toFixed(1)} cm en x`);
  assert.ok(afterY.mean < 0.15, `après : ${(afterY.mean * 100).toFixed(1)} cm en y`);
  assert.ok(afterX.mean < beforeX.mean / 5, "l'écart doit s'effondrer, pas s'améliorer un peu");

  // Les FAÇADES, c'est-à-dire les murs les plus longs de l'étage, doivent tomber sur un mur du
  // rez-de-chaussée : ce sont elles qui portent le bâtiment, et elles se superposent.
  for (const direction of ["x", "y"] as const) {
    const reference = wallAxes(fixture.rdc.walls, direction);
    const facade = wallAxes(fixture.etage.walls, direction).sort((first, second) => second.weight - first.weight)[0];
    const gap = Math.min(...reference.map((target) => Math.abs(target.at - (facade.at + registration.offset[direction]))));
    assert.ok(gap <= 0.06, `façade ${direction} de ${facade.weight.toFixed(1)} m à ${(gap * 100).toFixed(1)} cm d'un mur du RDC`);
  }

  // LA TRANSLATION RETENUE EST LE CONSENSUS DES ANCRAGES, pas la position d'un seul mur. Une
  // translation candidate est une différence d'axes : elle colle donc EXACTEMENT à une paire de
  // murs et laisse toute l'erreur sur les autres. Trois murs décalés de 0, 2 et 4 cm doivent donner
  // 2 cm — la moyenne —, jamais 0 ni 4.
  const consensus = registerAxis(
    [{ at: 0, weight: 10 }, { at: 10, weight: 10 }, { at: 20, weight: 10 }],
    [{ at: 0, weight: 10 }, { at: 10.02, weight: 10 }, { at: 20.04, weight: 10 }],
  );
  assert.ok(consensus);
  assert.equal(consensus.offset, -0.02);
  assert.equal(consensus.residualMax, 0.02);

  // LE CONTRÔLE INDÉPENDANT : le même escalier, lu sur les deux planches, doit se superposer à
  // lui-même. Il n'a servi à AUCUNE étape du calcul.
  const before = stairRegistrationResidual(fixture.rdc.stairs, fixture.etage.stairs, OLD_OFFSET);
  const after = stairRegistrationResidual(fixture.rdc.stairs, fixture.etage.stairs, registration.offset);
  assert.ok((before as number) > 3, `avant : ${before} m`);
  assert.ok((after as number) < 0.06, `après : ${after} m`);
});

test("le recalage ne doit rien à l'escalier : le déplacer, le dupliquer ou le supprimer ne change pas la transformation", () => {
  const reference = registerLevel(fixture.rdc.walls, fixture.etage.walls);
  // Un escalier déplacé de 5 m, ou absent des deux niveaux : la translation trouvée est la même au
  // millimètre près. Si elle bougeait, c'est que le recalage aurait été choisi pour lui.
  const moved: ProjectPlan = { ...fixture.etage, stairs: fixture.etage.stairs.map((stair) => ({ ...stair, position: { x: stair.position.x + 5, y: stair.position.y - 5 } })) };
  assert.deepEqual(registerLevel(fixture.rdc.walls, moved.walls).offset, reference.offset);
  assert.deepEqual(registerLevel({ ...fixture.rdc, stairs: [] }.walls, { ...fixture.etage, stairs: [] }.walls).offset, reference.offset);

  // Et les deux directions sont établies par des ancrages INDÉPENDANTS : un mur vertical ne dit rien
  // sur y. Les deux axes portent donc leur propre preuve, avec leur propre nombre d'ancrages.
  assert.ok(reference.x && reference.y);
  assert.ok(reference.x.matches.length >= 2, `${reference.x.matches.length} ancrages en x`);
  assert.ok(reference.y.matches.length >= 2, `${reference.y.matches.length} ancrages en y`);

  // UN AXE EST POSÉ PAR SES MURS LES PLUS LONGS. Deux tronçons du même axe, un de 13,7 m et un
  // bout de 40 cm à 4 cm de là, donnent l'axe du grand : laisser le dernier lu l'emporter
  // déplacerait l'ancrage de 4 cm — l'ordre de grandeur même du résidu qu'on cherche à mesurer.
  const merged = wallAxes([
    { id: "a", start: { x: 10, y: 0 }, end: { x: 10, y: 13.7 }, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 1 },
    { id: "b", start: { x: 10.04, y: 20 }, end: { x: 10.04, y: 20.4 }, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 1 },
  ], "x");
  assert.equal(merged.length, 1);
  assert.ok(Math.abs(merged[0].at - 10) < 0.002, `axe fusionné à ${merged[0].at}`);
  assert.ok(Math.abs(merged[0].weight - 14.1) < 0.01);
  // Chaque ancrage est un mur réellement superposé, pas un mur voisin attrapé de justesse.
  for (const axis of [reference.x, reference.y]) {
    assert.ok(axis.residualMax <= 0.06, `résidu max ${axis.residualMax} m`);
    assert.ok(axis.spread >= 0.3, `ancrages étalés sur ${Math.round(axis.spread * 100)} % du niveau`);
    assert.ok(axis.coverage >= 0.25, `ancrages portant ${Math.round(axis.coverage * 100)} % des murs`);
  }
  // Un mur ne peut être superposé qu'à UN mur : aucun axe du rez-de-chaussée n'est utilisé deux fois.
  for (const axis of [reference.x, reference.y]) {
    const used = axis.matches.map((match) => match.reference);
    assert.equal(new Set(used).size, used.length);
  }
});

test("sans preuve, le recalage se replie et le dit — jamais une translation inventée", () => {
  const axes = (positions: Array<[number, number]>): RegistrationAxis[] => positions.map(([at, weight]) => ({ at, weight }));

  // TROP PEU DE MATIÈRE : un seul mur de 2 m tombe en face, sur un niveau qui en porte 42. Deux
  // murs qui coïncident sont un hasard courant sur un plan ; ce n'est pas un recalage.
  const thin = registerAxis(axes([[0, 2]]), axes([[0, 2], [12, 20], [25, 20]]));
  assert.ok(thin);
  assert.ok(thin.coverage < 0.25, `couverture ${thin.coverage}`);

  // ANCRAGES GROUPÉS : trois murs voisins tombent en face, mais ils tiennent 4 % du niveau — le
  // reste du bâtiment est libre de dériver. La translation existe, elle n'est pas retenue.
  const clustered = registerAxis(axes([[0, 5], [0.5, 5], [1, 5]]), axes([[0, 5], [0.5, 5], [1, 5], [40, 30]]));
  assert.ok(clustered);
  assert.ok(clustered.spread < 0.3, `écartement ${clustered.spread}`);

  // AMBIGUÏTÉ : un bâtiment parfaitement périodique — trois travées identiques — admet plusieurs
  // positions aussi bonnes les unes que les autres. On ne choisit pas au hasard.
  const periodic = registerAxis(axes([[0, 6], [5, 6], [10, 6], [15, 6]]), axes([[0, 6], [5, 6], [10, 6]]));
  assert.ok(periodic);
  assert.ok(periodic.margin < 1.15, `marge ${periodic.margin}`);

  // ET CES REFUS SONT CEUX DE registerLevel, pas seulement de la mesure : un niveau dont les
  // ancrages sont groupés retombe sur les centres d'emprise — l'ancien comportement — avec sa raison
  // écrite, plutôt que d'être posé sur une preuve qui n'en est pas une.
  const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall =>
    ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 1 });
  const band = (prefix: string, extra: Wall[] = []): Wall[] => [
    wall(`${prefix}h1`, 0, 0, 20, 0), wall(`${prefix}h2`, 0, 10, 20, 10),
    wall(`${prefix}v1`, 0, 0, 0, 5), wall(`${prefix}v2`, 0.5, 0, 0.5, 5), wall(`${prefix}v3`, 1, 0, 1, 5),
    ...extra,
  ];
  const grouped = registerLevel(band("a"), band("b", [wall("bv4", 40, 0, 40, 30)]));
  assert.equal(grouped.method, "bounds");
  assert.match(grouped.reason ?? "", /group/i);

  // UN BÂTIMENT PÉRIODIQUE — quatre travées identiques de 5 m au rez-de-chaussée, trois à l'étage —
  // se recale aussi bien décalé d'une travée que de zéro. Deux positions expliquent les murs
  // exactement de la même façon : on refuse, plutôt que de choisir la première trouvée.
  const bays = (prefix: string, count: number): Wall[] => [
    wall(`${prefix}h1`, 0, 0, 15, 0), wall(`${prefix}h2`, 0, 6, 15, 6),
    ...Array.from({ length: count }, (_, index) => wall(`${prefix}v${index}`, index * 5, 0, index * 5, 6)),
  ];
  const ambiguous = registerLevel(bays("a", 4), bays("b", 3));
  assert.equal(ambiguous.method, "bounds");
  assert.match(ambiguous.reason ?? "", /ambig/i);

  // TROP PEU DE MATIÈRE, au niveau de registerLevel : deux murs de 2 m tombent bien en face, aux
  // deux bouts du bâtiment — mais ils ne portent que 9 % de ses murs. Le reste du niveau est libre
  // de dériver, et deux murs qui coïncident sont un hasard courant sur un plan.
  const sparse = registerLevel(
    [wall("ra", 0, 0, 30, 0), wall("rb", 0, 12, 30, 12), wall("rv1", 0, 0, 0, 2), wall("rv2", 30, 0, 30, 2)],
    [wall("ma", 0, 0, 30, 0), wall("mb", 0, 12, 30, 12), wall("mv1", 0, 0, 0, 2), wall("mv2", 30, 0, 30, 2), wall("mv3", 15, 0, 15, 40)],
  );
  assert.equal(sparse.method, "bounds");
  assert.match(sparse.reason ?? "", /couvrant/i);

  // DES BOUTS DE CLOISON NE SONT PAS DES ANCRAGES. Un mur de 10 m tombe en face, et deux retours de
  // 30 cm aussi — cela suffirait à couvrir 26 % du niveau et à s'étaler sur toute sa longueur. Mais
  // un retour de cloison de 30 cm, il y en a partout sur un plan, et il tombe en face de n'importe
  // quoi : seuls les murs d'au moins un mètre comptent, et il n'en reste alors qu'un.
  const retours = (prefix: string) => [5, 10, 15, 20, 25, 30, 35, 40].map((at, index) => wall(`${prefix}s${index}`, at, 0, at, 0.3));
  const stubs = registerLevel(
    [wall("sa", 0, 0, 45, 0), wall("sb", 0, 12, 45, 12), wall("sv", 0, 0, 0, 12), ...retours("s")],
    [wall("ta", 0, 0, 45, 0), wall("tb", 0, 12, 45, 12), wall("tv", 0, 0, 0, 12), ...retours("t"), wall("tv2", 45, 0, 45, 14)],
  );
  assert.equal(stubs.method, "bounds");

  // Le repli complet : un niveau sans aucun mur commun.
  const fallback = registerLevel([wall("a", 0, 0, 10, 0), wall("b", 0, 0, 0, 8)], [wall("c", 100, 100, 103, 100)]);
  assert.equal(fallback.method, "bounds");
  assert.ok(fallback.reason && fallback.reason.length > 0, "le repli dit pourquoi");
});

test("transformation rigide et rien d'autre : l'étage se déplace d'un seul vecteur, le RDC ne bouge pas, la géométrie locale est intacte", () => {
  const assembled = assembleMultiLevelPlan([
    { level: 0, name: "RDC", plan: fixture.rdc },
    { level: 1, name: "Étage 1", plan: fixture.etage },
  ]);
  assert.equal(assembled.alignment[0].alignedOn, "none");
  assert.equal(assembled.alignment[1].alignedOn, "axes");
  assert.ok((assembled.alignment[1].stairControl as number) < 0.06, `contrôle escalier ${assembled.alignment[1].stairControl} m`);

  // Les comptes ne bougent pas : aucun mur ajouté ou supprimé pour faire passer le recalage.
  assert.equal(assembled.plan.walls.length, fixture.rdc.walls.length + fixture.etage.walls.length);
  assert.equal(assembled.plan.openings.length + assembled.plan.doors.length + assembled.plan.windows.length,
    fixture.rdc.openings.length + fixture.etage.openings.length);
  assert.equal((assembled.plan.facadeSpans ?? []).length, (fixture.rdc.facadeSpans ?? []).length + (fixture.etage.facadeSpans ?? []).length);

  // UN SEUL VECTEUR pour tout l'étage, et le vecteur nul pour le rez-de-chaussée. C'est la
  // définition d'une transformation rigide : aucun mur n'a été déplacé individuellement.
  const vectors = (levelId: string, source: ProjectPlan) => {
    const found = new Set<string>();
    for (const wall of source.walls) {
      const placed = assembled.plan.walls.find((candidate) => candidate.id === `${levelId}:${wall.id}`);
      assert.ok(placed, `mur ${wall.id} absent après assemblage`);
      found.add(`${(placed.start.x - wall.start.x).toFixed(6)},${(placed.start.y - wall.start.y).toFixed(6)}`);
      found.add(`${(placed.end.x - wall.end.x).toFixed(6)},${(placed.end.y - wall.end.y).toFixed(6)}`);
      // Longueur et épaisseur strictement conservées : ni étirement, ni mise à l'échelle.
      assert.equal(Math.hypot(placed.end.x - placed.start.x, placed.end.y - placed.start.y).toFixed(9),
        Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y).toFixed(9));
      assert.equal(placed.thickness, wall.thickness);
    }
    return [...found];
  };
  assert.deepEqual(vectors("level-0", fixture.rdc), ["0.000000,0.000000"]);
  const upper = vectors("level-1", fixture.etage);
  assert.equal(upper.length, 1, `l'étage doit se déplacer d'un seul vecteur, reçu ${upper.join(" / ")}`);
  assert.notEqual(upper[0], "0.000000,0.000000");

  // UN TROISIÈME NIVEAU SE RECALE SUR CELUI D'EN DESSOUS, pas sur le rez-de-chaussée : deux
  // planchers consécutifs partagent leur structure porteuse, un niveau lointain beaucoup moins. Ici
  // le niveau 2 n'a AUCUN axe vertical commun avec le niveau 0 (5 et 20 contre 0 et 20 : un seul
  // ancrage, donc rien de prouvé) mais deux avec le niveau 1. Recalé sur le niveau 0, il retomberait
  // sur les centres d'emprise ; recalé sur son voisin, il est posé sur des murs réels.
  const box = (prefix: string, verticals: number[], shift: number): ProjectPlan => ({
    ...fixture.etage, stairs: [], openings: [], doors: [], windows: [], facadeSpans: [],
    walls: [
      { id: `${prefix}h1`, start: { x: shift, y: 0 }, end: { x: shift + 25, y: 0 }, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 1 },
      { id: `${prefix}h2`, start: { x: shift, y: 12 }, end: { x: shift + 25, y: 12 }, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 1 },
      ...verticals.map((at, index) => ({ id: `${prefix}v${index}`, start: { x: shift + at, y: 0 }, end: { x: shift + at, y: 12 }, thicknessStatus: "known" as const, height: 2.5, baseElevationZ: 0, confidence: 1 })),
    ],
  });
  const stacked = assembleMultiLevelPlan([
    { level: 0, name: "RDC", plan: box("a", [0, 20], 0) },
    { level: 1, name: "Étage 1", plan: box("b", [0, 5, 20], 100) },
    { level: 2, name: "Étage 2", plan: box("c", [5, 20], 250) },
  ]);
  assert.deepEqual(stacked.alignment.map((entry) => entry.alignedOn), ["none", "axes", "axes"]);
  assert.equal(stacked.alignment[1].offset.x, -100);
  assert.equal(stacked.alignment[2].offset.x, -250);

  // Les ouvertures gardent leur largeur et leur position SUR LEUR MUR : le recalage déplace le
  // niveau, il ne repositionne rien à l'intérieur.
  for (const opening of fixture.etage.openings) {
    const placed = assembled.plan.openings.find((candidate) => candidate.id === `level-1:${opening.id}`);
    assert.ok(placed);
    assert.equal(placed.width, opening.width);
    assert.equal(placed.positionOnWall, opening.positionOnWall);
    assert.equal(placed.hostWallId, `level-1:${opening.hostWallId}`);
  }
});
