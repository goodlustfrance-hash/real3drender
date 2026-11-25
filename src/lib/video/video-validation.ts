import { createFile, type Movie, type MP4BoxBuffer } from "mp4box";
import type { VideoFormat } from "./types";

export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export type VideoDeliveryWarning = "duration" | "format";
export type VideoValidationReason = "container" | "video-track" | "dimensions" | "timing" | "samples" | "codec";

/** Safe diagnostic: never carries a URL, credential or media content. */
export class VideoValidationError extends Error {
  readonly reason: VideoValidationReason;
  constructor(reason: VideoValidationReason) {
    super("VIDEO_INVALID_RESULT");
    this.name = "VideoValidationError";
    this.reason = reason;
  }
}

export interface VideoTechnicalCheck {
  version: 1;
  width: number;
  height: number;
  durationSeconds: number;
  frameCount: number;
  framesPerSecond: number;
  codec: string;
  bytes: number;
  /** Playable output that differs from the order remains downloadable, clearly labelled. */
  warnings?: VideoDeliveryWarning[];
}

/** Container/sample validation, not an architectural or visual approval. No paid calls. */
export function inspectVideo(bytes: Buffer, expected?: { duration: number; format: VideoFormat }): VideoTechnicalCheck {
  const invalid = (reason: VideoValidationReason = "container"): never => { throw new VideoValidationError(reason); };
  if (bytes.length < 32 || bytes.length > MAX_VIDEO_BYTES) return invalid();
  const file = createFile();
  let info: Movie | undefined;
  let failed = false;
  file.onReady = (movie) => { info = movie; };
  file.onError = () => { failed = true; };
  try {
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as MP4BoxBuffer;
    buffer.fileStart = 0;
    file.appendBuffer(buffer);
    file.flush();
    if (failed || !info) return invalid();
    if (info.videoTracks.length !== 1) return invalid("video-track");
    const track = info.videoTracks[0];
    const samples = file.getTrackSamplesInfo(track.id);
    const width = track.video?.width ?? 0, height = track.video?.height ?? 0;
    // Sample times also cover fragmented MP4s whose header duration can be zero.
    // B-frame presentation timestamps may start above zero. Measure the span, not
    // the absolute final timestamp, or a valid short clip can appear too long.
    const start = samples.reduce((value, sample) => Math.min(value, sample.cts / sample.timescale), Infinity);
    const end = samples.reduce((value, sample) => Math.max(value, (sample.cts + sample.duration) / sample.timescale), -Infinity);
    const durationSeconds = end - start;
    const framesPerSecond = samples.length / durationSeconds;
    if (width < 256 || height < 256 || width > 8192 || height > 8192) return invalid("dimensions");
    if (!Number.isFinite(durationSeconds) || durationSeconds < 1 || durationSeconds > 60 || framesPerSecond < 12 || framesPerSecond > 120) return invalid("timing");
    if (!samples.some(sample => sample.is_sync)) return invalid("samples");
    // Verify every track's declared sample bytes exist: a truncated mdat is not a usable film.
    for (const item of info.tracks) {
      const trackSamples = file.getTrackSamplesInfo(item.id);
      if (!trackSamples.length || trackSamples.some(sample => !Number.isSafeInteger(sample.offset) || sample.offset < 0 || sample.size <= 0 || sample.offset + sample.size > bytes.length)) return invalid("samples");
    }
    if (!/^(avc[13]|hvc1|hev1|av01|vp09)\./.test(track.codec)) return invalid("codec");
    const warnings: VideoDeliveryWarning[] = [];
    if (expected) {
      const [w, h] = expected.format.split(":").map(Number);
      if (Math.abs(durationSeconds - expected.duration) > Math.max(.5, expected.duration * .1)) warnings.push("duration");
      if (Math.abs((width / height) / (w / h) - 1) > .03) warnings.push("format");
    }
    return { version: 1, width, height, durationSeconds, frameCount: samples.length, framesPerSecond, codec: track.codec, bytes: bytes.length, ...(warnings.length ? { warnings } : {}) };
  } catch (error) {
    if (error instanceof VideoValidationError) throw error;
    return invalid();
  }
}

export function decodeVideo(dataUrl: string): Buffer {
  if (typeof dataUrl !== "string" || dataUrl.length > MAX_VIDEO_BYTES * 4 / 3 + 64) throw new Error("VIDEO_INVALID_RESULT");
  const match = /^data:video\/mp4;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new Error("VIDEO_INVALID_RESULT");
  return Buffer.from(match[1], "base64");
}
