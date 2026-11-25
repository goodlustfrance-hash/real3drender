import sharp from "sharp";
import type { ImageRenderInput } from "./types.ts";
import { isSelectionMask } from "./selection-mask-types.ts";

const bytes = (url: string) => {
  if (
    !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url) ||
    url.length > 28_000_000
  )
    throw Error("Image de retouche invalide.");
  return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
};

export async function validateSelectionMask(
  input: Pick<ImageRenderInput, "referenceImage" | "selectionMask">,
): Promise<void> {
  const mask = input.selectionMask;
  if (!mask) return;
  if (!isSelectionMask(mask)) throw Error("Masque invalide.");
  const [source, decoded] = await Promise.all([
    sharp(bytes(input.referenceImage), {
      limitInputPixels: 16_777_216,
    }).metadata(),
    sharp(bytes(mask.image), { limitInputPixels: 16_777_216 })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
  ]);
  if (
    source.width !== mask.width ||
    source.height !== mask.height ||
    decoded.info.width !== mask.width ||
    decoded.info.height !== mask.height ||
    decoded.info.channels !== 4
  )
    throw Error("Le masque doit correspondre exactement à la capture.");
  let selected = 0;
  for (let i = 0; i < decoded.data.length; i += 4) {
    const n = decoded.data[i];
    if (
      (n !== 0 && n !== 255) ||
      decoded.data[i + 1] !== n ||
      decoded.data[i + 2] !== n ||
      decoded.data[i + 3] !== 255
    )
      throw Error("Le masque doit être binaire et opaque.");
    if (n) selected++;
  }
  if (!selected) throw Error("Le masque ne contient aucune zone à retoucher.");
}

/** The mask is a second reference image, not an undocumented native OpenRouter `mask` parameter. */
export function selectionImageMessages(
  input: ImageRenderInput,
  prompt: string,
) {
  const content: Array<
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string } }
  > = [
    {
      type: "text",
      text:
        prompt +
        `\nImage 1 is the Studio source. Output ${input.width} x ${input.height}, preserving its framing.`,
    },
    { type: "image_url", image_url: { url: input.referenceImage } },
  ];
  if (input.selectionMask)
    content.push(
      {
        type: "text",
        text: "Image 2 is an edit mask aligned pixel-for-pixel with image 1, not a style reference. Edit ONLY the WHITE visible surface according to the user's design request. BLACK pixels, camera, surrounding geometry and objects must stay unchanged. Return the full edited image, never the mask.",
      },
      { type: "image_url", image_url: { url: input.selectionMask.image } },
    );
  return content;
}

/** Guarantees that the provider cannot change any pixel outside the user's selection. */
export async function compositeSelection(
  input: ImageRenderInput,
  generated: string,
): Promise<string> {
  if (!input.selectionMask) return generated;
  const { width, height, image } = input.selectionMask;
  const [base, edited, mask] = await Promise.all([
    sharp(bytes(input.referenceImage)).ensureAlpha().raw().toBuffer(),
    sharp(bytes(generated), { limitInputPixels: 25_000_000 })
      .resize(width, height, { fit: "fill" })
      .ensureAlpha()
      .raw()
      .toBuffer(),
    sharp(bytes(image)).ensureAlpha().raw().toBuffer(),
  ]);
  for (let i = 0; i < base.length; i += 4)
    if (mask[i] === 255) {
      base[i] = edited[i];
      base[i + 1] = edited[i + 1];
      base[i + 2] = edited[i + 2];
    }
  const png = await sharp(base, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}
