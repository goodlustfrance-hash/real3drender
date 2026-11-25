import { getTranslations } from "@/lib/i18n/server";
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader } from '@/components/ui/PageHeader';
import { MockupStudio } from '@/components/mockup/MockupStudio';
import { getSession } from '@/lib/auth/session';
import { catalogProductStore } from '@/lib/catalog/catalog-product-store';
import { commonCatalogStore } from '@/lib/catalog/common-catalog-store';
import { publicCommonCatalog } from '@/lib/catalog/common-catalog-resolve';
import { mockupSources } from '@/lib/mockup/sources';

export default async function MockupPage({searchParams}: {searchParams: Promise<{produit?: string}>}) {
  const ui = await getTranslations();
  const user = await getSession();
  if (!user) redirect('/connexion?from=/bibliotheque/mockup');
  const [{produit}, mine, published, common] = await Promise.all([
    searchParams, catalogProductStore.listByOwner(user.userId), catalogProductStore.listPublished(), commonCatalogStore.read(),
  ]);
  const sources = mockupSources(user.userId, [...mine, ...published], publicCommonCatalog(common));
  const initialId = produit ? `product:${produit}` : undefined;
  if (initialId && !sources.some(source => source.id === initialId)) notFound();
  return <AppShell>
    <Link href="/bibliotheque" className="text-link">{ui("← Ma bibliothèque")}</Link>
    <PageHeader eyebrow={ui("STUDIO MOCKUP · SANS CRÉDIT IA")} title={ui("Votre produit, prêt à présenter.")}
      description={ui("Choisissez votre meuble, ajoutez votre logo ou un motif, puis présentez-le sur fond transparent ou dans la photo d’une pièce. Trois parcours guidés, sans crédit IA.")}/>
    <MockupStudio sources={sources} initialId={initialId}/>
  </AppShell>;
}
