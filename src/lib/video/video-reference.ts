import sharp from "sharp";
import type { VideoFormat } from "./types";

/** Image-to-video engines can derive output shape from the first frame, ignoring aspect_ratio. */
export async function prepareVideoReference(image: string, format: VideoFormat): Promise<string> {
  const match = /^data:image\/(?:png|jpeg|webp);base64,(.+)$/.exec(image);
  if (!match || image.length > 45_000_000) throw new Error("VIDEO_INVALID_INPUT");
  try {
    const source = Buffer.from(match[1], "base64");
    const metadata = await sharp(source, { limitInputPixels: 32_000_000 }).metadata();
    if (!metadata.width || !metadata.height) throw new Error("VIDEO_INVALID_INPUT");
    const width = format === "16:9" ? 1920 : format === "9:16" ? 1080 : 1440;
    const height = format === "16:9" ? 1080 : format === "9:16" ? 1920 : 1440;
    const frame = await sharp(source, { limitInputPixels: 32_000_000 }).rotate().resize(width, height, { fit: "contain", background: "#e7e4dd" }).flatten({ background: "#e7e4dd" }).png().toBuffer();
    return `data:image/png;base64,${frame.toString("base64")}`;
  } catch { throw new Error("VIDEO_INVALID_INPUT"); }
}
