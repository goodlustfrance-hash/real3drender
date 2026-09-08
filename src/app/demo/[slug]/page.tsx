import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { Reveal } from "@/components/marketing/Reveal";
import { DEMO_PROJECTS, getDemoProject } from "@/lib/marketing/demo-projects";

export function generateStaticParams() {
  return DEMO_PROJECTS.map((project) => ({ slug: project.slug }));
}

// Page détail read-only d'un Projet Démo (étape "PRIORITÉ ABSOLUE — REFONTE VISUELLE VISIBLE",
// point 6) : fixture fictive explicitement autorisée, jamais un vrai projet client — voir
// demo-projects.ts. Aucune action réelle possible ici (pas d'édition, pas de scène 3D interactive
// fabriquée) : uniquement une vitrine du parcours, avec un seul CTA vers un vrai projet.
export default async function DemoProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const project = getDemoProject(slug);
  if (!project) notFound();

  return (
    <div className="shell">
      <Header />

      <section className="demo-detail-hero">
        <Image src={project.cover} alt="" fill className="demo-detail-hero-image" priority sizes="100vw" />
        <div className="demo-detail-hero-overlay" aria-hidden="true" />
        <div className="container demo-detail-hero-inner">
          <Reveal><span className="badge badge-warm demo-cinematic-badge" style={{ position: "static" }}>Projet Démo Real3DRender</span></Reveal>
          <Reveal delay={80}><h1 className="hero-display" style={{ fontSize: "clamp(34px, 5.5vw, 64px)", margin: "18px 0 10px" }}>{project.title}</h1></Reveal>
          <Reveal delay={140}><p className="eyebrow" style={{ color: "var(--r3d-silver)" }}>{project.workflow}</p></Reveal>
        </div>
      </section>

      <div className="container" style={{ paddingTop: 60, paddingBottom: 90 }}>
        <Reveal>
          <div className="demo-detail-stages">
            {project.stages.map((stage, index) => (
              <div className="demo-detail-stage" key={stage}>
                <span className="text-numeric">{String(index + 1).padStart(2, "0")}</span>
                <strong>{stage}</strong>
              </div>
            ))}
          </div>
        </Reveal>

        <Reveal delay={80}><p className="page-description" style={{ maxWidth: 640, margin: "28px 0 46px" }}>{project.summary}</p></Reveal>

        <div className="portfolio-masonry" style={{ marginBottom: 40 }}>
          {project.gallery.map((src, index) => (
            <Reveal key={src} delay={index * 70} className={index === 0 ? "portfolio-tile" : "portfolio-tile"} style={{ position: "relative", gridColumn: index === 0 ? "span 2" : undefined }}>
              <Image src={src} alt="" fill className="portfolio-tile-image" style={{ position: "absolute", inset: 0 }} sizes="(max-width: 900px) 100vw, 50vw" />
            </Reveal>
          ))}
          {project.video && (
            <Reveal delay={project.gallery.length * 70} className="portfolio-tile" style={{ position: "relative" }}>
              <video src={project.video} autoPlay muted loop playsInline style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
            </Reveal>
          )}
        </div>

        <div className="demo-detail-disclaimer">
          <p>Démonstration illustrée avec des visuels d&apos;exemple sous licence — aucun client réel n&apos;est représenté. Le même parcours s&apos;applique à votre propre plan ou à vos propres photos.</p>
          <Link href="/projets/nouveau" className="button button-primary button-lg">Créer mon projet ↗</Link>
        </div>

        <div className="demo-detail-more">
          <p className="eyebrow">Autres projets démo</p>
          <div className="format-strip">
            {DEMO_PROJECTS.filter((item) => item.slug !== project.slug).map((item) => (
              <Link key={item.slug} href={`/demo/${item.slug}`} className="format-chip">{item.title}</Link>
            ))}
          </div>
        </div>
      </div>

      <Footer />
    </div>
  );
}
