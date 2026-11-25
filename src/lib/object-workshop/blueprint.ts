import { EdgesGeometry, Mesh, Vector3 } from "three";
import { buildObjectDesign, disposeObjectDesign } from "./geometry.ts";
import {
  designBounds,
  FINISHES,
  validateObjectDesign,
  type ObjectDesign,
} from "./design.ts";
import {
  PdfDocument,
  type PdfPage,
  type RGB,
  truncateToWidth,
} from "../dat/pdf-writer.ts";
export type BlueprintView = "top" | "front" | "side";
export interface VectorSegment {
  a: [number, number];
  b: [number, number];
}
const INK: RGB = [0.13, 0.23, 0.18],
  GOLD: RGB = [0.7, 0.52, 0.3],
  PALE: RGB = [0.96, 0.96, 0.93];
/** Physical coordinates in cm. Edges remain vector paths throughout PDF generation. */
export function objectOutlines(
  design: ObjectDesign,
): Record<BlueprintView, VectorSegment[]> {
  const model = buildObjectDesign(design),
    result: Record<BlueprintView, VectorSegment[]> = {
      top: [],
      front: [],
      side: [],
    };
  const seen = {
    top: new Set<string>(),
    front: new Set<string>(),
    side: new Set<string>(),
  };
  const project = (v: Vector3, view: BlueprintView): [number, number] =>
    view === "top"
      ? [v.x * 100, v.z * 100]
      : view === "front"
        ? [v.x * 100, -v.y * 100]
        : [v.z * 100, -v.y * 100];
  try {
    model.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      // Sharp edges alone omit the silhouettes of smooth spheres, lathes and bevels.
      // Add triangle-adjacency silhouettes for each orthographic direction.
      const positions = node.geometry.attributes.position,
        index = node.geometry.index;
      const adjacency = new Map<
        string,
        { a: Vector3; b: Vector3; normals: Vector3[] }
      >();
      const vertex = (i: number) =>
        new Vector3()
          .fromBufferAttribute(positions, index ? index.getX(i) : i)
          .applyMatrix4(node.matrixWorld);
      const count = index ? index.count : positions.count;
      for (let i = 0; i < count; i += 3) {
        const vertices = [vertex(i), vertex(i + 1), vertex(i + 2)],
          normal = vertices[1]
            .clone()
            .sub(vertices[0])
            .cross(vertices[2].clone().sub(vertices[0]))
            .normalize();
        for (let j = 0; j < 3; j++) {
          const a = vertices[j],
            b = vertices[(j + 1) % 3],
            key = [
              a
                .toArray()
                .map((n) => n.toFixed(6))
                .join(","),
              b
                .toArray()
                .map((n) => n.toFixed(6))
                .join(","),
            ]
              .sort()
              .join(":");
          const edge = adjacency.get(key);
          if (edge) edge.normals.push(normal);
          else adjacency.set(key, { a, b, normals: [normal] });
        }
      }
      const append = (a3: Vector3, b3: Vector3, view: BlueprintView) => {
        const a = project(a3, view),
          b = project(b3, view);
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.001) return;
        const key = [
          a.map((n) => n.toFixed(3)).join(","),
          b.map((n) => n.toFixed(3)).join(","),
        ]
          .sort()
          .join(":");
        if (seen[view].has(key)) return;
        seen[view].add(key);
        result[view].push({ a, b });
      };
      for (const edge of adjacency.values())
        for (const view of ["top", "front", "side"] as const) {
          const axis = view === "top" ? "y" : view === "front" ? "z" : "x";
          if (
            edge.normals.length === 1 ||
            (edge.normals.some((n) => n[axis] > 1e-6) &&
              edge.normals.some((n) => n[axis] <= 1e-6))
          )
            append(edge.a, edge.b, view);
        }
      const edges = new EdgesGeometry(node.geometry, 20);
      try {
        const attr = edges.attributes.position;
        for (let i = 0; i < attr.count; i += 2) {
          const a3 = new Vector3()
              .fromBufferAttribute(attr, i)
              .applyMatrix4(node.matrixWorld),
            b3 = new Vector3()
              .fromBufferAttribute(attr, i + 1)
              .applyMatrix4(node.matrixWorld);
          for (const view of ["top", "front", "side"] as const)
            append(a3, b3, view);
        }
      } finally {
        edges.dispose();
      }
    });
    return result;
  } finally {
    disposeObjectDesign(model);
  }
}
function header(
  page: PdfPage,
  title: string,
  name: string,
  pageNumber: number,
) {
  page.rect(0, 0, page.width, 9, { fill: GOLD });
  page.text(38, 45, "REAL3D · ATELIER DE CRÉATION", {
    size: 10,
    color: INK,
    weight: "bold",
  });
  page.text(38, 79, title, { size: 25, color: INK, weight: "bold" });
  page.text(38, 105, truncateToWidth(name, page.width - 76, 12), {
    size: 12,
    color: INK,
  });
  page.line(38, page.height - 40, page.width - 38, page.height - 40, {
    color: GOLD,
  });
  page.text(
    38,
    page.height - 24,
    "Création cotée · dimensions en centimètres",
    { size: 8, color: INK },
  );
  page.text(page.width - 38, page.height - 24, String(pageNumber), {
    size: 8,
    align: "right",
    color: INK,
  });
}
function drawing(
  page: PdfPage,
  segments: VectorSegment[],
  title: string,
  box: { x: number; y: number; width: number; height: number },
) {
  page.text(box.x, box.y, title, { size: 16, color: INK, weight: "bold" });
  if (!segments.length) return;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const segment of segments)
    for (const [x, y] of [segment.a, segment.b]) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  const w = maxX - minX,
    h = maxY - minY,
    scale = Math.min(
      (box.width - 55) / Math.max(w, 0.1),
      (box.height - 65) / Math.max(h, 0.1),
    );
  const x0 = box.x + 25 + (box.width - 55 - w * scale) / 2,
    y0 = box.y + 30 + (box.height - 65 - h * scale) / 2;
  const position = ([x, y]: [number, number]) => [
    x0 + (x - minX) * scale,
    y0 + (y - minY) * scale,
  ];
  page.clipped(box.x, box.y + 15, box.width, box.height - 10, () => {
    for (const segment of segments) {
      const a = position(segment.a),
        b = position(segment.b);
      page.line(a[0], a[1], b[0], b[1], { color: INK, width: 0.45 });
    }
  });
  const y = y0 + h * scale + 15;
  page.line(x0, y, x0 + w * scale, y, { color: GOLD, width: 0.6 });
  page.line(x0, y - 4, x0, y + 4, { color: GOLD });
  page.line(x0 + w * scale, y - 4, x0 + w * scale, y + 4, { color: GOLD });
  page.text(x0 + (w * scale) / 2, y + 13, `${Number(w.toFixed(2))} cm`, {
    size: 9,
    color: INK,
    align: "center",
  });
  page.text(box.x + box.width, box.y, `H. ${Number(h.toFixed(2))} cm`, {
    size: 9,
    color: INK,
    align: "right",
  });
}
export function objectBlueprint(input: ObjectDesign): Buffer {
  const design = validateObjectDesign(input),
    bounds = designBounds(design),
    views = objectOutlines(design),
    pdf = new PdfDocument({
      title: `${design.name} · Dossier de création`,
      author: "Real3DRender",
    });
  let page = pdf.addPage();
  header(page, "Dossier de création", design.name, pdf.pageCount());
  page.rect(38, 130, 519, 69, { fill: PALE });
  page.text(54, 155, "DIMENSIONS HORS TOUT", {
    size: 10,
    weight: "bold",
    color: INK,
  });
  page.text(
    54,
    182,
    `${Number(bounds.width.toFixed(2))} × ${Number(bounds.depth.toFixed(2))} × ${Number(bounds.height.toFixed(2))} cm · largeur × profondeur × hauteur`,
    { size: 12, color: INK },
  );
  drawing(page, views.front, "Vue de face", {
    x: 38,
    y: 239,
    width: 519,
    height: 290,
  });
  let y = 570;
  page.text(38, y, "Couleurs & matières", {
    size: 18,
    color: INK,
    weight: "bold",
  });
  y += 30;
  for (const part of design.parts) {
    if (y > page.height - 110) {
      page = pdf.addPage();
      header(page, "Couleurs & matières", design.name, pdf.pageCount());
      y = 145;
    }
    const hex = part.color.slice(1),
      rgb = [0, 2, 4].map(
        (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
      ) as RGB;
    page.rect(38, y - 14, 30, 30, {
      fill: rgb,
      stroke: { color: [0.8, 0.8, 0.8], width: 0.3 },
    });
    page.text(82, y, truncateToWidth(part.name, 465, 11, "bold"), {
      size: 11,
      weight: "bold",
      color: INK,
    });
    const ref = part.colorReference
      ? `${part.colorReference.system} ${part.colorReference.code} · `
      : "";
    page.text(
      82,
      y + 17,
      truncateToWidth(
        `${FINISHES[part.finish]} · ${ref}${part.color.toUpperCase()}`,
        465,
        9,
      ),
      { size: 9, color: INK },
    );
    y += 51;
  }
  page = pdf.addPage("A3", "landscape");
  header(page, "Plans orthographiques", design.name, pdf.pageCount());
  drawing(page, views.top, "01 · Dessus", {
    x: 38,
    y: 155,
    width: 530,
    height: 275,
  });
  drawing(page, views.front, "02 · Face", {
    x: 38,
    y: 465,
    width: 530,
    height: 275,
  });
  drawing(page, views.side, "03 · Côté droit", {
    x: 620,
    y: 155,
    width: 530,
    height: 585,
  });
  page.text(
    620,
    770,
    "Arêtes projetées, y compris les éléments situés derrière. Se reporter aux cotes.",
    { size: 9, color: INK },
  );
  page = pdf.addPage();
  header(page, "Nomenclature des éléments", design.name, pdf.pageCount());
  y = 145;
  for (const [index, part] of design.parts.entries()) {
    if (y > page.height - 105) {
      page = pdf.addPage();
      header(page, "Nomenclature · suite", design.name, pdf.pageCount());
      y = 145;
    }
    page.text(
      38,
      y,
      `${String(index + 1).padStart(2, "0")} · ${truncateToWidth(part.name, 430, 12, "bold")}`,
      { size: 12, color: INK, weight: "bold" },
    );
    page.text(
      38,
      y + 20,
      `L. ${part.width} · P. ${part.depth} · H. ${part.height} cm`,
      { size: 10, color: INK },
    );
    page.text(
      38,
      y + 36,
      `Position : X ${part.x} · Y ${part.y} · Z ${part.z} cm`,
      { size: 9, color: INK },
    );
    page.line(38, y + 48, 557, y + 48, {
      color: [0.86, 0.88, 0.84],
      width: 0.5,
    });
    y += 70;
  }
  return pdf.toBuffer();
}
