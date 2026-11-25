import { getTranslations } from "@/lib/i18n/server";
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { getSession } from '@/lib/auth/session';
import { catalogProductStore } from '@/lib/catalog/catalog-product-store';
import { toPublicCatalogProduct } from '@/lib/catalog/catalog-product-types';
import { readObjectDesignGlb, TEMPLATES, WORKSHOP_TAG, type ObjectDesign } from '@/lib/object-workshop/design';
import { readWorkshopEntry } from '@/lib/object-workshop/entry-points';
import { WorkshopWorkspace } from '@/components/object-workshop/WorkshopWorkspace';

export default async function ObjectWorkshopPage({searchParams}:{searchParams:Promise<{produit?:string;atelier?:string;modele?:string}>}) {
  const ui = await getTranslations();
  const {produit,atelier,modele}=await searchParams;
  const user=await getSession();
  if(!user){const query=new URLSearchParams();if(produit)query.set('produit',produit);if(atelier)query.set('atelier',atelier);if(modele)query.set('modele',modele);redirect(`/connexion?from=${encodeURIComponent('/bibliotheque/atelier'+(query.size?'?'+query.toString():''))}`);}
  if(atelier==='mockup')redirect(`/bibliotheque/mockup${produit?`?produit=${encodeURIComponent(produit)}`:''}`);
  const initialTool=readWorkshopEntry(atelier);
  const product=produit?await catalogProductStore.getById(produit):null;
  let design:ObjectDesign|undefined;
  if(produit){
    if(!product||product.ownerId!==user.userId||!product.files.model)notFound();
    if(product.tags?.includes(WORKSHOP_TAG)) {
    const file=await catalogProductStore.readAssetFile(product.id,product.files.model.file);if(!file)notFound();
    try{design={...readObjectDesignGlb(file.bytes),name:product.name};}catch{notFound();}
    }
  }
  return <AppShell><Link className="text-link" href="/bibliotheque">{ui("← Ma bibliothèque")}</Link><WorkshopWorkspace startingTemplate={modele&&Object.hasOwn(TEMPLATES,modele)?modele as keyof typeof TEMPLATES:undefined} initialTool={initialTool} initialMode={!design&&product?'import':atelier==='import3d'?'import':atelier==='plans'?'plans':'create'} initialDesign={design} product={product?toPublicCatalogProduct(product):undefined}/></AppShell>;
}
