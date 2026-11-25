import { getTranslations } from "@/lib/i18n/server";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { SampleStudio } from "@/components/demo/SampleStudio";
import { buildSampleEdits, buildSamplePlan, getSampleProject } from "@/lib/demo/sample-projects";

// Ouverture d'un projet DÉMO (ticket « MES PROJETS ≠ PROJETS DÉMO »). Le modèle est reconstruit à
// chaque visite depuis le code (sample-projects.ts) : il n'existe dans aucun store, n'appartient à
// personne, n'est compté dans aucune statistique et ne peut pas être modifié — seule la copie
// (« Dupliquer dans mes projets ») crée un projet réel, personnel et modifiable.
export default async function SampleProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const ui = await getTranslations();

  const { slug } = await params;
  const sample = getSampleProject(slug);
  if (!sample) notFound();

  const user = await getSession();
  if (!user) redirect(`/connexion?from=/decouvrir/${slug}`);

  return <SampleStudio slug={sample.slug} title={ui(sample.title)} plan={buildSamplePlan(sample)} edits={buildSampleEdits(sample)} />;
}
