import sharp from 'sharp';
import { identity, professionBrand } from '@/lib/deliverables/server';
import { deliverableStore } from '@/lib/deliverables/store';
import { readBrand, DeliverableError } from '@/lib/deliverables/model';
import { body, failure, json } from '@/lib/deliverables/handler';
export const runtime = 'nodejs';
async function handler(request: Request) {
  try {
    const { userId, mode } = await identity();
    if (request.method === 'GET') return json({ brand: await professionBrand(userId, mode) });
    const initial = await professionBrand(userId, mode);
    const hadProfile = await deliverableStore.hasBrand(userId, mode);
    if (request.method === 'PUT') { const input = await body(request); const brand = await deliverableStore.saveBrand(userId, mode, previous => readBrand(input, hadProfile ? previous.logo : initial.logo, hadProfile ? previous : initial)); return json({ brand }); }
    if (request.method === 'DELETE') { const brand = await deliverableStore.saveBrand(userId, mode, previous => ({ ...(hadProfile ? previous : initial), logo: null })); return json({ brand }); }
    if (Number(request.headers.get('content-length')) > 5 * 1024 * 1024) throw new DeliverableError('Logo trop volumineux (4 Mo maximum).', 413);
    const form = await request.formData(), file = form.get('logo');
    if (!(file instanceof File) || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size === 0 || file.size > 4 * 1024 * 1024) throw new DeliverableError('Choisissez un logo PNG, JPG ou WebP de moins de 4 Mo.');
    let bytes: Buffer;
    try { bytes = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 20000000 }).rotate().resize({ width: 600, height: 600, fit: 'inside', withoutEnlargement: true }).png().toBuffer(); } catch { throw new DeliverableError('Ce logo ne peut pas être lu. Essayez une autre image.'); }
    const brand = await deliverableStore.saveBrand(userId, mode, previous => ({ ...(hadProfile ? previous : initial), logo: `data:image/png;base64,${bytes.toString('base64')}` }));
    return json({ brand });
  } catch (error) { return failure(error); }
}
export const GET = handler;
export const PUT = handler;
export const POST = handler;
export const DELETE = handler;
