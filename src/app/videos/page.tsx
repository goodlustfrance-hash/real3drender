import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { getSession } from "@/lib/auth/session";
import { projectStore, toProjectSummary } from "@/lib/projects/project-store";
import { listUserVideos } from "@/lib/workspace/recent-media";

const MODE_LABEL: Record<string, string> = { "avant-apres": "Avant / après", produit: "Produit", presentation: "Présentation" };

function formatDate(iso: string): string { return new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }); }

// Galerie AGRÉGÉE des vidéos réellement générées (étape "CONSOLIDATION PRODUIT", points 5/29/30) —
// même principe que /rendus : aucune donnée nouvelle, seulement la lecture de ce que videoStore a
// déjà écrit. La balise <video> lit directement la route qui sert les octets, sans conversion.
export default async function VideosPage() {
  const user = await getSession();
  if (!user) redirect("/connexion?from=/videos");
  const projects = (await projectStore.list(user.userId)).map(toProjectSummary);
  const videos = await listUserVideos(user.userId, projects);

  return <AppShell>
    <PageHeader eyebrow="Mes créations" title="Vidéos" description={videos.length > 0 ? `${videos.length} vidéo${videos.length > 1 ? "s" : ""} générée${videos.length > 1 ? "s" : ""}, tous projets confondus.` : "Vos vidéos générées apparaîtront ici."} action={<Link href="/projets" className="button button-primary">Ouvrir un projet ↗</Link>} />
    {videos.length === 0
      ? <EmptyState title="Aucune vidéo pour l'instant" description="Depuis un projet, choisissez une vue de départ et un mouvement de caméra, puis lancez une vidéo : elle apparaîtra ici." />
      : <div className="media-grid">
        {videos.map((video) => (
          <article className="media-card" key={video.id}>
            <div className="media-card-visual">
              <video src={video.url} controls playsInline preload="metadata" />
            </div>
            <div className="media-card-body">
              <strong>{video.projectName}</strong>
              <small>{MODE_LABEL[video.mode] ?? video.mode} · {formatDate(video.createdAt)}</small>
              <div className="media-card-actions">
                <a className="button button-secondary button-quiet" href={video.url} download={`video-real3drender-${video.id}.mp4`}>⬇ Télécharger</a>
                <Link className="button button-secondary button-quiet" href={`/projets/${video.projectId}`}>Ouvrir le projet ↗</Link>
              </div>
            </div>
          </article>
        ))}
      </div>}
  </AppShell>;
}
