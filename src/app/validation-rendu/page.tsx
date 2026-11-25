import { getTranslations } from "@/lib/i18n/server";
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {AppShell} from '@/components/layout/AppShell';
import {getSession} from '@/lib/auth/session';
import {projectStore} from '@/lib/projects/project-store';
export default async function RenderValidationPage() {
  const ui = await getTranslations();

 if(process.env.NEXT_PUBLIC_PATH_TRACING_PREVIEW!=='1')notFound();
 const user=await getSession();const projects=user?await projectStore.list(user.userId):[];
 return <AppShell><section className="card form-card"><h1>{ui("Validation de l’export haute qualité")}</h1><p>{ui("Preview uniquement. Le calcul utilise le GPU de votre navigateur et votre projet sauvegardé.")}</p>
 <ol><li>{ui("Ouvrez votre projet ci-dessous, sélectionnez sa pièce puis sa vue intérieure.")}</li><li>{ui("Ouvrez « Calculer l’image haute qualité », puis « Vérifier les objets et textures ».")}</li><li>{ui("Choisissez 800 px / 32 échantillons pour un premier essai, puis lancez le calcul. La vérification initiale et la progression sont affichées.")}</li><li>{ui("Annulez et reprenez l’édition. Relancez volontairement ; téléchargez les deux images et les mesures à la fin.")}</li><li>{ui("« Modifier l’aménagement » revient au même projet. Vérifiez l’état « Enregistré », puis rouvrez-le.")}</li></ol>
 <p>{ui("La comparaison côte à côte est produite depuis la même caméra, avec tous les niveaux du bâtiment. Aucun résultat partiel n’est présenté comme terminé. Un GPU logiciel, une texture incomplète ou une perte du contexte entraîne une explication et le repli explicite vers l’export actuel.")}</p>
 <p>{ui("Les réserves architecturales restent valables. Le photoréalisme et les performances doivent être examinés sur votre matériel.")}</p>
 <h2>{ui("Mes projets")}</h2><ul>{projects.filter(p=>p.plan).map(p=><li key={p.id}><Link href={`/projets/${p.id}?outil=render`}>{p.name}</Link></li>)}</ul>
 {!user&&<Link href="/connexion">{ui("Se connecter pour retrouver mes projets")}</Link>}
 <Link href="/revue-livraison/atelier-pathtracing.html">{ui("Galerie, contrôles locaux et limites")}</Link>
 </section></AppShell>;
}
