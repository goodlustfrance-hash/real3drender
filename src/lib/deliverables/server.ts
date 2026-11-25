import { requireUser } from '../auth/session';
import { getProfile } from '../auth/users';
import { professionMode } from '../auth/profession-access';
import { cabinetStore } from '../cabinet/cabinet-store';
import { deliverableStore } from './store';
import { dataUriToBuffer, toJpeg } from '../dat/dat-assets';
import { professionalPdf } from './pdf';
import { projectVisual } from './project-data';
import type { AccountMode } from '../auth/account-mode';
import type { SavedProject } from '../projects/project-store';
import { DeliverableError, type Brand, type Deliverable } from './model';
export async function identity() { const user = await requireUser(); return { userId: user.userId, mode: professionMode(await getProfile(user)) }; }
export async function professionBrand(userId: string, mode: AccountMode): Promise<Brand> {
  const brand = await deliverableStore.brand(userId, mode);
  if (mode !== 'architecture' || await deliverableStore.hasBrand(userId, mode)) return brand;
  const cabinet = await cabinetStore.get(userId), logo = await cabinetStore.getLogo(userId);
  return { ...brand, name: cabinet.name, address: cabinet.address, email: cabinet.email, phone: cabinet.phone, website: cabinet.website, legalInfo: cabinet.legalInfo, logo: logo ? `data:${logo.mimeType};base64,${logo.bytes.toString('base64')}` : brand.logo };
}
export async function generatePdf(document: Deliverable, brand: Brand, project: SavedProject) {
  const logo = brand.logo ? dataUriToBuffer(brand.logo) : null;
  const [before, after, logoJpeg] = await Promise.all([projectVisual(project, document.before), projectVisual(project, document.after), logo ? toJpeg(logo.bytes, logo.mimeType, { maxWidth: 600 }) : null]);
  if ((document.before && !before) || (document.after && !after)) throw new DeliverableError('Un visuel est illisible. Choisissez une autre image.', 422);
  return professionalPdf(document, brand, { before, after, logo: logoJpeg });
}
