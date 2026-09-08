// Dessin du PLAN 2D du projet de démonstration « Villa Aurore » (passe « PATCH MÉDIAS PREMIUM »).
//
// Pourquoi un dessin et pas une photo : une vue 3D aérienne présentée sous le nom « Plan 2D » est
// un mensonge visuel — c'est exactement ce que le point 4 du brief reproche. Un plan est un dessin
// ORTHOGRAPHIQUE : murs en coupe (poché), portes avec leur débattement, fenêtres en trait fin,
// noms de pièces, surfaces, cotations et échelle. C'est ce que produit ce script.
//
// La géométrie ci-dessous EST celle de la villa de démonstration montrée aux étapes suivantes de la
// séquence marketing (Scène 3D, Aménagement, Rendu) : même emprise 16,00 × 10,00 m, même niveau
// unique. La séquence raconte donc bien un seul et même projet.
//
//   node scripts/render-demo-plan.mjs
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";

// La machine de build n'a aucune police système : sans enregistrement explicite, tout le texte du
// plan (noms de pièces, cotations, cartouche) serait silencieusement absent du fichier produit.
// Liberation Sans est déjà présente dans l'arbre de dépendances (pdfjs-dist) et couvre les
// accents français.
GlobalFonts.registerFromPath("node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf", "PlanSans");
GlobalFonts.registerFromPath("node_modules/pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf", "PlanSansBold");

// --- Le projet -------------------------------------------------------------------------------
const ENVELOPE = { width: 16, height: 10 };          // mètres, intérieur nu
const EXTERIOR_WALL = 0.3;
const INTERIOR_WALL = 0.1;

const ROOMS = [
  { name: "Séjour & cuisine", x: 0, y: 0, w: 9.4, h: 6.2 },
  { name: "Chambre 1", x: 9.6, y: 0, w: 6.4, h: 4 },
  { name: "Salle de bains", x: 9.6, y: 4.2, w: 3.4, h: 2 },
  { name: "Rangement", x: 13.2, y: 4.2, w: 2.8, h: 2 },
  { name: "Dégagement", x: 0, y: 6.4, w: 16, h: 1.2 },
  { name: "Chambre 2", x: 0, y: 7.8, w: 5.2, h: 2.2 },
  { name: "Chambre 3", x: 5.4, y: 7.8, w: 5.2, h: 2.2 },
  { name: "Bureau", x: 10.8, y: 7.8, w: 5.2, h: 2.2 },
];

// Ouvertures : `side` porte le mur concerné, `at` la position le long de ce mur.
const WINDOWS = [
  { side: "top", at: 2, length: 4.4 },      // baie vitrée du séjour, vers la terrasse
  { side: "top", at: 11, length: 2.2 },     // chambre 1
  { side: "right", at: 1, length: 1.8 },
  { side: "bottom", at: 1.4, length: 2.4 }, // chambre 2
  { side: "bottom", at: 6.8, length: 2.4 }, // chambre 3
  { side: "bottom", at: 12.2, length: 2.4 },// bureau
  { side: "left", at: 1.6, length: 1.6 },
];

// Portes intérieures : point de gond + direction d'ouverture.
const DOORS = [
  { x: 9.5, y: 5.2, width: 0.9, axis: "v", swing: 1 },   // salle de bains
  { x: 13.1, y: 5.2, width: 0.9, axis: "v", swing: -1 }, // rangement
  { x: 9.5, y: 2, width: 0.9, axis: "v", swing: -1 },    // chambre 1
  { x: 2.6, y: 7.7, width: 0.9, axis: "h", swing: 1 },   // chambre 2
  { x: 8, y: 7.7, width: 0.9, axis: "h", swing: 1 },     // chambre 3
  { x: 13.4, y: 7.7, width: 0.9, axis: "h", swing: 1 },  // bureau
  { x: 4.7, y: 6.3, width: 1.1, axis: "h", swing: -1 },  // séjour vers dégagement
];
const ENTRY_DOOR = { at: 6.6, length: 1.1 };             // porte d'entrée, façade ouest

// --- Mise en page ----------------------------------------------------------------------------
const WIDTH = 1600;
const HEIGHT = 1067;
const MARGIN = 132;
const scale = Math.min((WIDTH - MARGIN * 2) / ENVELOPE.width, (HEIGHT - MARGIN * 2 - 40) / ENVELOPE.height);
const originX = (WIDTH - ENVELOPE.width * scale) / 2;
const originY = (HEIGHT - 40 - ENVELOPE.height * scale) / 2;
const px = (metres) => originX + metres * scale;
const py = (metres) => originY + metres * scale;

const INK = "#1d2430";
const PAPER = "#f6f3ec";
const HAIR = "#8d97a5";
const ACCENT = "#b4643a";

const canvas = createCanvas(WIDTH, HEIGHT);
const c = canvas.getContext("2d");
c.fillStyle = PAPER;
c.fillRect(0, 0, WIDTH, HEIGHT);

// Fond quadrillé : repère métrique discret, comme sur un fond de plan.
c.strokeStyle = "#e3ded3";
c.lineWidth = 1;
for (let metre = 0; metre <= ENVELOPE.width; metre += 1) { c.beginPath(); c.moveTo(px(metre), py(0)); c.lineTo(px(metre), py(ENVELOPE.height)); c.stroke(); }
for (let metre = 0; metre <= ENVELOPE.height; metre += 1) { c.beginPath(); c.moveTo(px(0), py(metre)); c.lineTo(px(ENVELOPE.width), py(metre)); c.stroke(); }

// Sol des pièces + libellés.
c.textBaseline = "alphabetic";
for (const room of ROOMS) {
  c.fillStyle = "#ffffff";
  c.fillRect(px(room.x), py(room.y), room.w * scale, room.h * scale);
  c.strokeStyle = "#dcd6ca";
  c.lineWidth = 1;
  c.strokeRect(px(room.x), py(room.y), room.w * scale, room.h * scale);
}

// Murs en coupe (poché) : enveloppe épaisse, refends fins.
function wall(x, y, w, h) {
  c.fillStyle = INK;
  c.fillRect(px(x), py(y), w * scale, h * scale);
}
const E = EXTERIOR_WALL;
wall(-E, -E, ENVELOPE.width + E * 2, E);                      // nord
wall(-E, ENVELOPE.height, ENVELOPE.width + E * 2, E);         // sud
wall(-E, 0, E, ENVELOPE.height);                              // ouest
wall(ENVELOPE.width, 0, E, ENVELOPE.height);                  // est
// Refends
wall(9.4, 0, INTERIOR_WALL, 6.4);
wall(9.4, 4.0, 6.6, INTERIOR_WALL);
wall(13.0, 4.2, INTERIOR_WALL, 2.0);
wall(0, 6.2, 16, INTERIOR_WALL);
wall(0, 7.6, 16, INTERIOR_WALL);
wall(5.2, 7.7, INTERIOR_WALL, 2.3);
wall(10.6, 7.7, INTERIOR_WALL, 2.3);

// Fenêtres : on efface le mur puis on trace le double trait du vitrage.
function opening(side, at, length, kind) {
  const t = EXTERIOR_WALL;
  const horizontal = side === "top" || side === "bottom";
  const x = horizontal ? at : side === "left" ? -t : ENVELOPE.width;
  const y = horizontal ? (side === "top" ? -t : ENVELOPE.height) : at;
  const w = horizontal ? length : t;
  const h = horizontal ? t : length;
  c.fillStyle = PAPER;
  c.fillRect(px(x), py(y), w * scale, h * scale);
  c.strokeStyle = kind === "door" ? ACCENT : "#2f6f8f";
  c.lineWidth = kind === "door" ? 3 : 2;
  if (kind === "door") {
    c.beginPath(); c.moveTo(px(x), py(y)); c.lineTo(px(x + w), py(y + h)); c.stroke();
  } else {
    // Double trait = vitrage, dans l'épaisseur du mur.
    for (const ratio of [0.35, 0.65]) {
      c.beginPath();
      if (horizontal) { c.moveTo(px(x), py(y + t * ratio)); c.lineTo(px(x + w), py(y + t * ratio)); }
      else { c.moveTo(px(x + t * ratio), py(y)); c.lineTo(px(x + t * ratio), py(y + h)); }
      c.stroke();
    }
  }
  // Tableau : les deux jambages restent marqués.
  c.strokeStyle = INK; c.lineWidth = 2;
  c.beginPath();
  if (horizontal) { c.moveTo(px(x), py(y)); c.lineTo(px(x), py(y + t)); c.moveTo(px(x + w), py(y)); c.lineTo(px(x + w), py(y + t)); }
  else { c.moveTo(px(x), py(y)); c.lineTo(px(x + t), py(y)); c.moveTo(px(x), py(y + h)); c.lineTo(px(x + t), py(y + h)); }
  c.stroke();
}
for (const w of WINDOWS) opening(w.side, w.at, w.length, "window");
opening("left", ENTRY_DOOR.at, ENTRY_DOOR.length, "door");

// Portes intérieures : vantail + arc de débattement.
c.strokeStyle = ACCENT;
for (const door of DOORS) {
  const vertical = door.axis === "v";
  // Percement du refend.
  c.fillStyle = PAPER;
  if (vertical) c.fillRect(px(door.x), py(door.y - door.width / 2), INTERIOR_WALL * scale, door.width * scale);
  else c.fillRect(px(door.x - door.width / 2), py(door.y), door.width * scale, INTERIOR_WALL * scale);
  const hingeX = vertical ? door.x : door.x - door.width / 2;
  const hingeY = vertical ? door.y - door.width / 2 : door.y;
  c.lineWidth = 2.5;
  c.beginPath();
  if (vertical) { c.moveTo(px(hingeX), py(hingeY)); c.lineTo(px(hingeX + door.swing * door.width), py(hingeY)); }
  else { c.moveTo(px(hingeX), py(hingeY)); c.lineTo(px(hingeX), py(hingeY + door.swing * door.width)); }
  c.stroke();
  c.lineWidth = 1.4;
  c.beginPath();
  const start = vertical ? (door.swing > 0 ? 0 : Math.PI) : (door.swing > 0 ? Math.PI / 2 : -Math.PI / 2);
  c.arc(px(hingeX), py(hingeY), door.width * scale, start, start + Math.PI / 2 * (vertical ? 1 : door.swing > 0 ? -1 : 1), vertical ? false : door.swing > 0);
  c.stroke();
}

// Libellés de pièce : nom + surface réelle.
for (const room of ROOMS) {
  const cx = px(room.x + room.w / 2);
  const cy = py(room.y + room.h / 2);
  c.fillStyle = INK;
  c.textAlign = "center";
  c.font = "21px PlanSansBold";
  c.fillText(room.name.toUpperCase(), cx, cy - 4);
  c.fillStyle = HAIR;
  c.font = "18px PlanSans";
  c.fillText(`${(room.w * room.h).toFixed(1).replace(".", ",")} m²`, cx, cy + 22);
}

// Cotations : chaîne haute (largeur) et chaîne gauche (hauteur).
function dimension(x1, y1, x2, y2, label) {
  c.strokeStyle = HAIR; c.lineWidth = 1.2;
  c.beginPath(); c.moveTo(px(x1), py(y1)); c.lineTo(px(x2), py(y2)); c.stroke();
  const tick = 7;
  for (const [tx, ty] of [[x1, y1], [x2, y2]]) {
    c.beginPath();
    c.moveTo(px(tx) - tick, py(ty) - tick);
    c.lineTo(px(tx) + tick, py(ty) + tick);
    c.stroke();
  }
  c.fillStyle = INK; c.font = "20px PlanSansBold"; c.textAlign = "center";
  const horizontal = y1 === y2;
  c.fillText(label, px((x1 + x2) / 2), py((y1 + y2) / 2) + (horizontal ? -12 : 0));
}
dimension(0, -1.15, ENVELOPE.width, -1.15, "16,00 m");
dimension(0, ENVELOPE.height + 1.15, 9.4, ENVELOPE.height + 1.15, "9,40 m");
dimension(9.6, ENVELOPE.height + 1.15, ENVELOPE.width, ENVELOPE.height + 1.15, "6,40 m");
drawVerticalDimension(-1.15, 0, ENVELOPE.height, "10,00 m");

function drawVerticalDimension(x, y1, y2, label) {
  c.strokeStyle = HAIR; c.lineWidth = 1.2;
  c.beginPath(); c.moveTo(px(x), py(y1)); c.lineTo(px(x), py(y2)); c.stroke();
  for (const y of [y1, y2]) {
    c.beginPath(); c.moveTo(px(x) - 7, py(y) - 7); c.lineTo(px(x) + 7, py(y) + 7); c.stroke();
  }
  c.save();
  c.translate(px(x) - 12, py((y1 + y2) / 2));
  c.rotate(-Math.PI / 2);
  c.fillStyle = INK; c.font = "20px PlanSansBold"; c.textAlign = "center";
  c.fillText(label, 0, 0);
  c.restore();
}

// Cartouche : le plan se lit sans légende extérieure.
c.textAlign = "left";
c.fillStyle = INK;
c.font = "30px PlanSansBold";
c.fillText("VILLA AURORE — NIVEAU 0", 56, 62);
c.fillStyle = HAIR;
c.font = "19px PlanSans";
c.fillText("Projet de démonstration Real3DRender · plan lu et redessiné à l'échelle · 160 m² · échelle 1:100", 56, 92);

// Échelle graphique.
const barY = HEIGHT - 44;
c.strokeStyle = INK; c.lineWidth = 2;
for (let i = 0; i < 5; i += 1) {
  c.fillStyle = i % 2 === 0 ? INK : PAPER;
  c.fillRect(56 + i * scale, barY - 12, scale, 12);
  c.strokeRect(56 + i * scale, barY - 12, scale, 12);
}
c.fillStyle = HAIR; c.font = "17px PlanSans";
c.fillText("0", 52, barY + 16); c.fillText("5 m", 56 + 5 * scale - 12, barY + 16);

// Flèche du nord.
c.save();
c.translate(WIDTH - 96, HEIGHT - 104);
c.fillStyle = INK;
c.beginPath(); c.moveTo(0, -34); c.lineTo(11, 14); c.lineTo(0, 6); c.lineTo(-11, 14); c.closePath(); c.fill();
c.font = "19px PlanSansBold"; c.textAlign = "center";
c.fillText("N", 0, 38);
c.restore();

writeFileSync("public/media/tools/plan-2d.webp", canvas.toBuffer("image/webp", 92));
console.log("public/media/tools/plan-2d.webp écrit");
