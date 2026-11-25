import sharp from 'sharp';

// Verified against OpenRouter's image model capabilities, 2026-10-09.
export const NATIVE_PHOTO_MODELS = new Set(['google/gemini-3.1-flash-image', 'google/gemini-3-pro-image-preview']);
const RATIOS = ['1:1','2:3','3:2','3:4','4:3','4:5','5:4','9:16','16:9','21:9'];
export const PHOTOGRAPHIC_BRIEF = 'Produce a finished architectural photograph, not a shaded CAD screenshot. Use believable indirect daylight, contact shadows, physically plausible glazing reflections and subtle real material detail. Preserve the selected material colours and lighting mood. Remove raster jaggies and texture repetition artifacts without changing any silhouette, opening, roof pitch or camera. Avoid plastic surfaces, exaggerated HDR, oversaturation, artificial outlines and added architectural details.';

/** Letterbox a reference, never stretch/crop the architecture to a provider's supported ratio. */
export async function preparePhotoReference(reference: string, ratios = RATIOS) {
  const match = /^data:image\/(?:png|jpeg);base64,(.+)$/.exec(reference);
  if (!match) throw new Error('RENDER_INVALID_INPUT');
  const source = Buffer.from(match[1], 'base64');
  const meta = await sharp(source, {limitInputPixels:32_000_000}).metadata();
  if (!meta.width || !meta.height) throw new Error('RENDER_INVALID_INPUT');
  const ratio = meta.width / meta.height;
  const aspect = (ratios.length ? ratios : RATIOS).reduce((best, candidate) => {
    const number = (r:string) => { const [w,h]=r.split(':').map(Number);return w/h; };
    return Math.abs(Math.log(number(candidate)/ratio)) < Math.abs(Math.log(number(best)/ratio)) ? candidate : best;
  });
  const [w,h] = aspect.split(':').map(Number), targetRatio = w/h;
  const width = Math.max(meta.width, Math.round(meta.height*targetRatio));
  const height = Math.max(meta.height, Math.round(meta.width/targetRatio));
  const left=Math.floor((width-meta.width)/2), top=Math.floor((height-meta.height)/2);
  const padded = await sharp(source).extend({left,top,right:width-meta.width-left,bottom:height-meta.height-top,background:'#e5e5e5'}).png().toBuffer();
  return { image:`data:image/png;base64,${padded.toString('base64')}`, aspect, width, height, content:{left,top,width:meta.width,height:meta.height} };
}

/** Inspect the actual output, then remove only our padding. Never upscale a low-resolution result. */
export async function finishPhotoOutput(base64: string, reference: Awaited<ReturnType<typeof preparePhotoReference>>, minimumEdge = 1900) {
  const bytes=Buffer.from(base64,'base64');
  if (!bytes.length || bytes.length>32_000_000) throw new Error('RENDER_INVALID_RESULT');
  const meta=await sharp(bytes,{limitInputPixels:32_000_000}).metadata();
  if (!meta.width || !meta.height || Math.max(meta.width,meta.height)<minimumEdge || Math.abs((meta.width/meta.height)/(reference.width/reference.height)-1)>.02) throw new Error('RENDER_INVALID_RESULT');
  const left=Math.round(reference.content.left/reference.width*meta.width), top=Math.round(reference.content.top/reference.height*meta.height);
  const width=Math.min(meta.width-left,Math.round(reference.content.width/reference.width*meta.width));
  const height=Math.min(meta.height-top,Math.round(reference.content.height/reference.height*meta.height));
  const image=await sharp(bytes).extract({left,top,width,height}).png().toBuffer();
  return `data:image/png;base64,${image.toString('base64')}`;
}
