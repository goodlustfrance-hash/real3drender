// Collection générique originale, modélisée pour ce projet à partir de volumes simples.
// Mètres ; l'objet est centré en X/Z, posé au sol (y = 0), sa face avant vers +Z.
const WOOD = '#b08a5e', DARK = '#3d4347', WHITE = '#f1efe9', FABRIC = '#cfc6b5', STEEL = '#b9bec2', CERAMIC = '#f6f5f1', GLASS = '#cfe3ea', MATTRESS = '#ece8df';
export const modules = [
  { key: 'bed-140', name: 'Lit double 140', category: 'couchage', kind: 'bed', w: 1.5, d: 2.05, h: .95 },
  { key: 'bed-160', name: 'Lit double 160', category: 'couchage', kind: 'bed', w: 1.7, d: 2.1, h: .95 },
  { key: 'bed-180', name: 'Lit king size 180', category: 'couchage', kind: 'bed', w: 1.9, d: 2.1, h: 1 },
  { key: 'bed-90', name: 'Lit simple 90', category: 'couchage', kind: 'bed', w: 1, d: 2, h: .85 },
  { key: 'bunk-bed', name: 'Lits superposés', category: 'couchage', kind: 'bunk', w: 1, d: 2, h: 1.6 },
  { key: 'nightstand', name: 'Table de chevet', category: 'rangement', kind: 'cabinet', w: .45, d: .4, h: .5, doors: 1 },
  { key: 'wardrobe-2', name: 'Armoire 2 portes', category: 'rangement', kind: 'cabinet', w: 1, d: .6, h: 2.1, doors: 2 },
  { key: 'wardrobe-3', name: 'Armoire 3 portes', category: 'rangement', kind: 'cabinet', w: 1.5, d: .6, h: 2.1, doors: 3 },
  { key: 'dressing-250', name: 'Dressing 250', category: 'rangement', kind: 'cabinet', w: 2.5, d: .6, h: 2.4, doors: 5 },
  { key: 'dresser', name: 'Commode 3 tiroirs', category: 'rangement', kind: 'drawers', w: 1, d: .45, h: .85, rows: 3 },
  { key: 'sideboard-180', name: 'Buffet 180', category: 'rangement', kind: 'cabinet', w: 1.8, d: .45, h: .8, doors: 4, legs: .12 },
  { key: 'tv-unit-160', name: 'Meuble TV 160 avec écran', category: 'rangement', kind: 'tv', w: 1.6, d: .4, h: 1.25 },
  { key: 'bookcase-90', name: 'Bibliothèque 90', category: 'rangement', kind: 'shelves', w: .9, d: .32, h: 2, rows: 5 },
  { key: 'console', name: 'Console d’entrée', category: 'table', kind: 'table', w: 1.2, d: .35, h: .8 },
  { key: 'dining-160', name: 'Table à manger 160 (6 pers.)', category: 'table', kind: 'table', w: 1.6, d: .9, h: .75 },
  { key: 'dining-220', name: 'Table à manger 220 (8 pers.)', category: 'table', kind: 'table', w: 2.2, d: 1, h: .75 },
  { key: 'table-80', name: 'Table carrée 80 (2-4 pers.)', category: 'table', kind: 'table', w: .8, d: .8, h: .75 },
  { key: 'table-bistro-70', name: 'Table bistro 70', category: 'table', kind: 'pedestal', w: .7, d: .7, h: .75 },
  { key: 'high-table', name: 'Table haute mange-debout', category: 'table', kind: 'pedestal', w: .7, d: .7, h: 1.1 },
  { key: 'desk-140', name: 'Bureau 140', category: 'bureau', kind: 'desk', w: 1.4, d: .7, h: .75 },
  { key: 'desk-l', name: 'Bureau d’angle', category: 'bureau', kind: 'desk-l', w: 1.6, d: 1.4, h: .75 },
  { key: 'office-chair', name: 'Fauteuil de bureau', category: 'assise', kind: 'office-chair', w: .6, d: .6, h: 1.05 },
  { key: 'sofa-3', name: 'Canapé 3 places', category: 'assise', kind: 'sofa', w: 2.2, d: .95, h: .82 },
  { key: 'sofa-corner', name: 'Canapé d’angle', category: 'assise', kind: 'sofa-corner', w: 2.7, d: 1.8, h: .82 },
  { key: 'bench-seat-150', name: 'Banquette 150', category: 'assise', kind: 'banquette', w: 1.5, d: .6, h: .95 },
  { key: 'bench-120', name: 'Banc 120', category: 'assise', kind: 'table', w: 1.2, d: .38, h: .45 },
  { key: 'bar-counter-240', name: 'Comptoir de bar 240', category: 'cuisine', kind: 'counter', w: 2.4, d: .7, h: 1.1 },
  { key: 'reception-180', name: 'Banque d’accueil 180', category: 'bureau', kind: 'counter', w: 1.8, d: .7, h: 1.1 },
  { key: 'kitchen-island-200', name: 'Îlot central 200', category: 'cuisine', kind: 'island', w: 2, d: 1, h: .9 },
  { key: 'fridge', name: 'Réfrigérateur', category: 'cuisine', kind: 'appliance', w: .6, d: .65, h: 1.85, split: .62 },
  { key: 'fridge-american', name: 'Réfrigérateur américain', category: 'cuisine', kind: 'appliance', w: .92, d: .72, h: 1.8, vertical: true },
  { key: 'washing-machine', name: 'Lave-linge', category: 'cuisine', kind: 'washer', w: .6, d: .6, h: .85 },
  { key: 'dishwasher', name: 'Lave-vaisselle', category: 'cuisine', kind: 'appliance', w: .6, d: .6, h: .85, split: .82 },
  { key: 'toilet', name: 'WC', category: 'salle de bain', kind: 'toilet', w: .38, d: .7, h: .8 },
  { key: 'toilet-wall', name: 'WC suspendu', category: 'salle de bain', kind: 'toilet-wall', w: .38, d: .56, h: 1.15 },
  { key: 'vanity-80', name: 'Meuble vasque 80', category: 'salle de bain', kind: 'vanity', w: .8, d: .48, h: .86, basins: 1 },
  { key: 'vanity-140', name: 'Meuble double vasque 140', category: 'salle de bain', kind: 'vanity', w: 1.4, d: .5, h: .86, basins: 2 },
  { key: 'bathtub-170', name: 'Baignoire 170', category: 'salle de bain', kind: 'bathtub', w: 1.7, d: .75, h: .58 },
  { key: 'shower-90', name: 'Douche 90 × 90', category: 'salle de bain', kind: 'shower', w: .9, d: .9, h: 2 },
  { key: 'shower-120', name: 'Douche à l’italienne 120 × 90', category: 'salle de bain', kind: 'shower', w: 1.2, d: .9, h: 2 },
  { key: 'towel-radiator', name: 'Sèche-serviettes', category: 'salle de bain', kind: 'radiator', w: .5, d: .1, h: 1.2 },
];

export function parts(m) {
  const p = [];
  const box = (name, x, y, z, w, h, d, color = WOOD, metal = 0) => p.push({ name, position: [x, y, z], size: [w, h, d], color, metal });
  const legs = (w, d, h, inset = .04, t = .05, color = DARK) => { for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('Pied', sx * (w / 2 - inset - t / 2), h / 2, sz * (d / 2 - inset - t / 2), t, h, t, color); };
  const { w, d, h } = m;
  if (m.kind === 'bed') {
    box('Sommier', 0, .2, .02, w, .22, d - .06); box('Matelas', 0, .42, .04, w - .08, .22, d - .16, MATTRESS);
    box('Tête de lit', 0, h / 2, -d / 2 + .04, w, h, .08, FABRIC);
    const pw = w > 1.2 ? (w - .3) / 2 : w - .3; for (const sx of w > 1.2 ? [-1, 1] : [0]) box('Oreiller', sx * (pw / 2 + .04), .58, -d / 2 + .38, pw, .12, .4, WHITE);
    box('Couette', 0, .545, .28, w - .04, .04, d - .9, '#8f9aa3');
  } else if (m.kind === 'bunk') {
    for (const y of [.3, 1.25]) { box('Sommier', 0, y, 0, w, .1, d); box('Matelas', 0, y + .12, 0, w - .08, .14, d - .1, MATTRESS); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('Montant', sx * (w / 2 - .03), h / 2, sz * (d / 2 - .03), .06, h, .06);
    box('Barrière', w / 2 - .02, 1.48, 0, .03, .1, d - .1); for (let i = 0; i < 4; i += 1) box('Barreau d’échelle', w / 2 + .01, .5 + i * .25, d / 2 - .3, .03, .03, .4);
  } else if (m.kind === 'cabinet') {
    const base = m.legs ?? .06, body = h - base; box('Caisson', 0, base + body / 2, -.01, w, body, d - .02, WHITE);
    if (m.legs) legs(w, d, m.legs); else box('Socle', 0, base / 2, -.02, w - .04, base, d - .08, DARK);
    const dw = w / m.doors; for (let i = 0; i < m.doors; i += 1) { const x = -w / 2 + dw * (i + .5); box('Porte', x, base + body / 2, d / 2 - .009, dw - .008, body - .01, .018, WOOD); box('Poignée', x + (i % 2 ? -1 : 1) * (dw / 2 - .05), base + body * .5, d / 2 + .01, .016, Math.min(.3, body * .3), .02, DARK, .8); }
  } else if (m.kind === 'drawers') {
    box('Caisson', 0, .06 + (h - .06) / 2, -.01, w, h - .06, d - .02, WHITE); box('Socle', 0, .03, -.02, w - .04, .06, d - .08, DARK);
    const rh = (h - .08) / m.rows; for (let i = 0; i < m.rows; i += 1) { const y = .07 + rh * (i + .5); box('Tiroir', 0, y, d / 2 - .009, w - .01, rh - .012, .018); box('Poignée', 0, y, d / 2 + .01, .22, .016, .02, DARK, .8); }
  } else if (m.kind === 'tv') {
    box('Meuble bas', 0, .29, 0, w, .38, d, WOOD); legs(w, d, .1); for (const sx of [-1, 1]) box('Façade', sx * w / 4, .29, d / 2 - .009, w / 2 - .01, .36, .018, WHITE);
    box('Pied d’écran', 0, .5, 0, .3, .04, .2, DARK, .6); box('Écran', 0, .9, 0, 1.25, .72, .04, '#111417', .4);
  } else if (m.kind === 'shelves') {
    for (const sx of [-1, 1]) box('Montant', sx * (w / 2 - .01), h / 2, 0, .02, h, d); box('Fond', 0, h / 2, -d / 2 + .006, w, h, .012, WHITE);
    for (let i = 0; i <= m.rows; i += 1) box('Tablette', 0, .04 + (h - .06) * i / m.rows, 0, w - .04, .022, d - .01);
  } else if (m.kind === 'table') {
    box('Plateau', 0, h - .02, 0, w, .04, d); legs(w, d, h - .04, .03, Math.min(.07, d * .16));
  } else if (m.kind === 'pedestal') {
    box('Plateau', 0, h - .015, 0, w, .03, d); box('Fût', 0, h / 2, 0, .08, h - .05, .08, DARK, .7); box('Embase', 0, .015, 0, .45, .03, .45, DARK, .7);
  } else if (m.kind === 'desk') {
    box('Plateau', 0, h - .015, 0, w, .03, d); for (const sx of [-1, 1]) box('Piètement', sx * (w / 2 - .03), (h - .03) / 2, 0, .04, h - .03, d - .1, DARK, .6);
    box('Caisson à tiroirs', w / 2 - .28, .36, 0, .4, .58, d - .12, WHITE); box('Voile de fond', 0, h - .25, -d / 2 + .05, w - .12, .3, .018);
  } else if (m.kind === 'desk-l') {
    box('Plateau principal', 0, h - .015, -d / 2 + .35, w, .03, .7); box('Retour', -w / 2 + .35, h - .015, .35, .7, .03, d - .7);
    for (const [x, z] of [[w / 2 - .04, -d / 2 + .06], [w / 2 - .04, -d / 2 + .64], [-w / 2 + .04, -d / 2 + .06], [-w / 2 + .04, d / 2 - .06], [-w / 2 + .66, d / 2 - .06]]) box('Pied', x, (h - .03) / 2, z, .05, h - .03, .05, DARK, .6);
  } else if (m.kind === 'office-chair') {
    box('Embase', 0, .04, 0, .58, .04, .08, DARK, .6); box('Embase', 0, .04, 0, .08, .04, .58, DARK, .6); box('Vérin', 0, .26, 0, .05, .4, .05, STEEL, .8);
    box('Assise', 0, .5, .02, .5, .08, .48, '#2f3438'); box('Dossier', 0, .82, -.22, .46, .5, .06, '#2f3438'); for (const sx of [-1, 1]) box('Accoudoir', sx * .27, .68, .02, .04, .04, .3, DARK);
  } else if (m.kind === 'sofa') {
    box('Base', 0, .22, .02, w, .26, d - .04, FABRIC); box('Dossier', 0, .55, -d / 2 + .11, w, .55, .22, FABRIC); for (const sx of [-1, 1]) box('Accoudoir', sx * (w / 2 - .09), .42, .04, .18, .4, d - .08, FABRIC);
    const n = 3, cw = (w - .4) / n; for (let i = 0; i < n; i += 1) { const x = -w / 2 + .2 + cw * (i + .5); box('Coussin d’assise', x, .41, .1, cw - .02, .14, d - .36, '#ddd6c8'); box('Coussin de dossier', x, .62, -d / 2 + .27, cw - .03, .3, .12, '#ddd6c8'); }
    legs(w, d, .09, .06, .05);
  } else if (m.kind === 'sofa-corner') {
    const sd = .95; box('Base', 0, .22, -d / 2 + sd / 2, w, .26, sd, FABRIC); box('Méridienne', -w / 2 + sd / 2, .22, sd / 2, sd, .26, d - sd, FABRIC);
    box('Dossier', 0, .55, -d / 2 + .11, w, .55, .22, FABRIC); box('Dossier de retour', -w / 2 + .11, .55, .11, .22, .55, d - .22, FABRIC); box('Accoudoir', w / 2 - .09, .42, -d / 2 + sd / 2 + .04, .18, .4, sd - .08, FABRIC);
    for (let i = 0; i < 3; i += 1) box('Coussin d’assise', -w / 2 + .3 + (w - .5) * (i + .5) / 3, .41, -d / 2 + .55, (w - .5) / 3 - .02, .14, sd - .36, '#ddd6c8');
    box('Coussin de méridienne', -w / 2 + .55, .41, sd / 2 + .02, sd - .36, .14, d - sd - .06, '#ddd6c8');
  } else if (m.kind === 'banquette') {
    box('Socle', 0, .2, .02, w, .4, d - .06, DARK); box('Assise', 0, .45, .04, w, .1, d - .1, '#7a3b34'); box('Dossier', 0, .7, -d / 2 + .06, w, .5, .12, '#7a3b34');
  } else if (m.kind === 'counter') {
    box('Corps', 0, (h - .05) / 2, -.04, w, h - .05, d - .25, DARK); box('Plateau', 0, h - .025, 0, w + .04, .05, d, WOOD); box('Habillage avant', 0, (h - .05) / 2, d / 2 - .17, w, h - .2, .02, WOOD); box('Repose-pieds', 0, .2, d / 2 - .12, w - .1, .03, .04, STEEL, .9);
  } else if (m.kind === 'island') {
    box('Caisson', 0, .49, 0, w - .06, .78, d - .2, WHITE); box('Socle', 0, .05, 0, w - .14, .1, d - .28, DARK); box('Plan de travail', 0, h - .02, 0, w, .04, d, '#d9d6cf'); box('Plaque de cuisson', w / 4, h + .003, 0, .58, .006, .5, '#15181a', .5);
  } else if (m.kind === 'appliance') {
    box('Corps', 0, h / 2, -.01, w, h, d - .02, STEEL, .7);
    if (m.vertical) for (const sx of [-1, 1]) { box('Porte', sx * w / 4, h / 2, d / 2 - .01, w / 2 - .008, h - .02, .02, '#d3d7da', .7); box('Poignée', sx * .04, h * .55, d / 2 + .015, .02, h * .4, .025, DARK, .8); }
    else { const s = m.split * h; box('Porte basse', 0, s / 2, d / 2 - .01, w - .008, s - .01, .02, '#d3d7da', .7); box('Porte haute', 0, s + (h - s) / 2, d / 2 - .01, w - .008, h - s - .01, .02, '#d3d7da', .7); box('Poignée', w / 2 - .06, s - .12, d / 2 + .015, .02, .2, .025, DARK, .8); }
  } else if (m.kind === 'washer') {
    box('Corps', 0, h / 2, -.01, w, h, d - .02, WHITE); box('Bandeau', 0, h - .07, d / 2 - .005, w - .02, .1, .012, '#dfe3e6'); box('Hublot', 0, h * .45, d / 2, .36, .36, .03, '#2a3238', .5); box('Verre de hublot', 0, h * .45, d / 2 + .012, .26, .26, .012, GLASS, .2);
  } else if (m.kind === 'toilet') {
    box('Pied de cuvette', 0, .18, .08, .24, .36, .4, CERAMIC); box('Cuvette', 0, .38, .1, w, .1, .5, CERAMIC); box('Abattant', 0, .44, .1, w - .02, .025, .46, WHITE); box('Réservoir', 0, .6, -d / 2 + .1, w, .4, .18, CERAMIC); box('Bouton de chasse', 0, .805, -d / 2 + .1, .08, .012, .05, STEEL, .9);
  } else if (m.kind === 'toilet-wall') {
    box('Bâti-support', 0, h / 2, -d / 2 + .08, .5, h, .16, WHITE); box('Plaque de commande', 0, 1, -d / 2 + .165, .24, .16, .012, STEEL, .9); box('Cuvette suspendue', 0, .36, .06, w, .2, d - .18, CERAMIC); box('Abattant', 0, .47, .06, w - .02, .025, d - .22, WHITE);
  } else if (m.kind === 'vanity') {
    box('Meuble', 0, .5, -.01, w, .5, d - .02, WOOD); box('Plan vasque', 0, .775, 0, w + .01, .05, d, CERAMIC);
    const bw = w / m.basins; for (let i = 0; i < m.basins; i += 1) { const x = -w / 2 + bw * (i + .5); box('Vasque', x, .82, .02, Math.min(.5, bw - .16), .06, d - .16, CERAMIC); box('Mitigeur', x, .88, -d / 2 + .07, .03, .14, .03, STEEL, .9); box('Bec', x, .94, -d / 2 + .12, .025, .025, .12, STEEL, .9); box('Tiroir', x, .5, d / 2 - .009, bw - .012, .46, .018, '#a07c52'); }
  } else if (m.kind === 'bathtub') {
    box('Tablier', 0, h / 2, 0, w, h, d, CERAMIC); box('Eau', 0, h + .002, 0, w - .16, .004, d - .16, GLASS, .1); box('Mitigeur', -w / 2 + .1, h + .07, 0, .04, .14, .04, STEEL, .9); box('Bec', -w / 2 + .17, h + .12, 0, .14, .03, .03, STEEL, .9);
  } else if (m.kind === 'shower') {
    box('Receveur', 0, .025, 0, w, .05, d, CERAMIC); box('Paroi vitrée', w / 2 - .005, 1.02, 0, .01, 1.94, d, GLASS, .1); box('Paroi vitrée de face', -w * .2, 1.02, d / 2 - .005, w * .6, 1.94, .01, GLASS, .1);
    box('Colonne de douche', -w / 2 + .05, 1.15, -d / 2 + .05, .03, 1.5, .03, STEEL, .9); box('Pomme de douche', -w / 2 + .18, 1.9, -d / 2 + .18, .24, .02, .24, STEEL, .9);
  } else if (m.kind === 'radiator') {
    for (const sx of [-1, 1]) box('Montant', sx * (w / 2 - .02), h / 2 + .1, 0, .04, h, .04, WHITE, .3); for (let i = 0; i < 12; i += 1) box('Barreau', 0, .18 + i * (h - .1) / 12, 0, w - .06, .025, .025, WHITE, .3);
  }
  return p;
}
