import type { GraphicAsset } from "./graphics.ts";

const SVG_ELEMENTS = new Set([
  "svg",
  "g",
  "defs",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "mask",
  "pattern",
  "symbol",
  "use",
  "title",
  "desc",
]);
const SVG_ATTRIBUTES = new Set([
  "xmlns",
  "viewBox",
  "width",
  "height",
  "x",
  "y",
  "x1",
  "x2",
  "y1",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "d",
  "points",
  "transform",
  "fill",
  "fill-rule",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-opacity",
  "opacity",
  "id",
  "clip-path",
  "clip-rule",
  "mask",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientUnits",
  "gradientTransform",
  "spreadMethod",
  "patternUnits",
  "patternContentUnits",
  "patternTransform",
  "preserveAspectRatio",
  "font-size",
  "font-family",
  "font-weight",
  "text-anchor",
  "dx",
  "dy",
  "href",
  "xlink:href",
]);

/** Only inert, self-contained SVG drawing primitives; no remote resources, scripts or foreign HTML. */
export function sanitizeVector(source: string): string {
  if (source.length > 750_000 || /<!DOCTYPE|<!ENTITY/i.test(source))
    throw Error(
      "SVG trop lourd ou contenant des ressources non prises en charge.",
    );
  const doc = new DOMParser().parseFromString(source, "image/svg+xml");
  if (
    doc.querySelector("parsererror") ||
    doc.documentElement.localName !== "svg"
  )
    throw Error("Le fichier SVG est invalide.");
  for (const element of [...doc.querySelectorAll("*")]) {
    if (!SVG_ELEMENTS.has(element.localName.toLowerCase())) {
      element.remove();
      continue;
    }
    // Convert common Illustrator presentation styles into safe SVG attributes.
    const style = element.getAttribute("style");
    if (style)
      for (const rule of style.split(";")) {
        const colon = rule.indexOf(":");
        if (colon < 0) continue;
        const name = rule.slice(0, colon).trim(),
          value = rule.slice(colon + 1).trim();
        if (SVG_ATTRIBUTES.has(name)) element.setAttribute(name, value);
      }
    for (const attr of [...element.attributes]) {
      if (
        !SVG_ATTRIBUTES.has(attr.name) ||
        /(?:javascript:|data:|https?:|\/\/|@import|expression\()/i.test(
          attr.value,
        ) ||
        (/url\(/i.test(attr.value) &&
          !/^url\(\s*['"]?#[\w:-]+['"]?\s*\)$/.test(attr.value)) ||
        (attr.name.endsWith("href") && !/^#[\w:-]+$/.test(attr.value))
      )
        element.removeAttributeNode(attr);
    }
  }
  const svg = doc.documentElement;
  const box = svg
    .getAttribute("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (box && (box.length !== 4 || box.some((n) => !Number.isFinite(n))))
    throw Error("Le viewBox du SVG est invalide.");
  const width =
      box?.[2] ?? Number.parseFloat(svg.getAttribute("width") ?? "1024"),
    height =
      box?.[3] ?? Number.parseFloat(svg.getAttribute("height") ?? "1024");
  if (
    ![width, height].every((n) => Number.isFinite(n) && n > 0 && n < 1_000_000)
  )
    throw Error("Dimensions du SVG invalides.");
  if (!box) svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute(
    "width",
    String(Math.max(1, Math.round((2048 * width) / Math.max(width, height)))),
  );
  svg.setAttribute(
    "height",
    String(Math.max(1, Math.round((2048 * height) / Math.max(width, height)))),
  );
  return new XMLSerializer().serializeToString(doc);
}
function base64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text))
    binary += String.fromCharCode(byte);
  return btoa(binary);
}
function loadImage(
  source: string,
  signal?: AbortSignal,
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const clean = () => {
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener("abort", cancel);
    };
    const cancel = () => {
      clean();
      image.src = "";
      reject(new DOMException("Chargement annulé", "AbortError"));
    };
    if (signal?.aborted) {
      cancel();
      return;
    }
    signal?.addEventListener("abort", cancel, { once: true });
    image.onload = () => {
      clean();
      resolve(image);
    };
    image.onerror = () => {
      clean();
      reject(Error("Le visuel n’a pas pu être décodé."));
    };
    image.src = source;
  });
}
export async function graphicCanvas(
  asset: GraphicAsset,
  signal?: AbortSignal,
): Promise<HTMLCanvasElement> {
  let source = asset.dataUrl;
  if (source.startsWith("data:image/svg+xml;base64,")) {
    const raw = new TextDecoder().decode(
      Uint8Array.from(atob(source.split(",")[1]), (c) => c.charCodeAt(0)),
    );
    source = `data:image/svg+xml;base64,${base64(sanitizeVector(raw))}`;
  }
  const image = await loadImage(source, signal);
  if (image.naturalWidth > 8192 || image.naturalHeight > 8192)
    throw Error("Visuel trop grand : 8 192 px maximum.");
  const scale = Math.min(
    1,
    2048 / Math.max(image.naturalWidth, image.naturalHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw Error("Le moteur de texture est indisponible.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
export async function importGraphic(file: File): Promise<GraphicAsset> {
  if (file.size > 2_000_000)
    throw Error("Choisissez un motif ou logo de moins de 2 Mo.");
  let dataUrl: string;
  if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name))
    dataUrl = `data:image/svg+xml;base64,${base64(sanitizeVector(await file.text()))}`;
  else {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
      throw Error("Formats acceptés : SVG, PNG, JPG ou WebP.");
    dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(Error("Lecture impossible."));
      reader.readAsDataURL(file);
    });
  }
  const image = await loadImage(dataUrl);
  if (
    !image.naturalWidth ||
    !image.naturalHeight ||
    image.naturalWidth > 8192 ||
    image.naturalHeight > 8192
  )
    throw Error("Dimensions du visuel non prises en charge.");
  return {
    id: crypto.randomUUID(),
    name: file.name.slice(0, 120),
    dataUrl,
    width: image.naturalWidth,
    height: image.naturalHeight,
  };
}
