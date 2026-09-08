import Image from "next/image";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { PORTFOLIO_CATEGORY_LABELS, toPublicPortfolioItem } from "@/lib/portfolio/portfolio-types";
import { DEMO_PROJECTS } from "@/lib/marketing/demo-projects";
import { INSPIRATION_STYLES } from "@/lib/workspace/inspirations";

// "Besoin d'inspiration ?" (étape "CONSOLIDATION PRODUIT", point 35) : construite ENTIÈREMENT à
// partir de contenus qui existent déjà — le portfolio réellement publié depuis /admin/portfolio et
// les projets démo — plus des directions de STYLE qui, elles, ne sont pas des images mais des
// raccourcis réels : "Créer dans ce style" ouvre Photo Studio avec ce style déjà coché (voir
// /projets/nouveau?type=photo&style=…). Aucune galerie fabriquée, aucun média inventé.
export default async function InspirationsPage() {
  const portfolio = (await portfolioStore.listPublished()).map(toPublicPortfolioItem);

  return <AppShell>
    <PageHeader eyebrow="Explorer" title="Besoin d'inspiration ?" description="Des directions de style prêtes à l'emploi, les projets de démonstration et le portfolio Real3DRender — chaque carte ouvre un vrai point de départ." />

    <section>
      <div className="library-section"><div><h2>Directions de style</h2></div><span className="library-section-count">{INSPIRATION_STYLES.length} styles</span></div>
      <div className="inspiration-grid">
        {INSPIRATION_STYLES.map((style) => (
          <Link key={style.id} href={`/projets/nouveau?type=photo&style=${encodeURIComponent(style.label)}`} className="inspiration-card">
            <span className="inspiration-card-visual">
              <Image src={style.image} alt="" fill sizes="(max-width: 900px) 50vw, 25vw" style={{ objectFit: "cover" }} />
            </span>
            <span className="inspiration-card-body">
              <strong>{style.label}</strong>
              <small>{style.description}</small>
              <span className="inspiration-card-cta">Créer dans ce style →</span>
            </span>
          </Link>
        ))}
      </div>
    </section>

    <section>
      <div className="library-section"><div><h2>Projets de démonstration</h2></div><span className="library-section-count">{DEMO_PROJECTS.length} parcours</span></div>
      <div className="inspiration-grid">
        {DEMO_PROJECTS.map((demo) => (
          <Link key={demo.slug} href={`/demo/${demo.slug}`} className="inspiration-card">
            <span className="inspiration-card-visual">
              <Image src={demo.cover} alt="" fill sizes="(max-width: 900px) 50vw, 25vw" style={{ objectFit: "cover" }} />
            </span>
            <span className="inspiration-card-body">
              <strong>{demo.title}</strong>
              <small>{demo.stages.join(" → ")}</small>
              <span className="inspiration-card-cta">Voir le parcours →</span>
            </span>
          </Link>
        ))}
      </div>
    </section>

    {portfolio.length > 0 && (
      <section>
        <div className="library-section"><div><h2>Portfolio Real3DRender</h2></div><Link href="/portfolio" className="text-link">Voir tout le portfolio ↗</Link></div>
        <div className="inspiration-grid">
          {portfolio.slice(0, 12).map((item) => (
            <Link key={item.id} href="/projets/nouveau?type=photo" className="inspiration-card">
              <span className="inspiration-card-visual">
                {item.mediaType === "video"
                  ? <video src={`/api/portfolio/${item.id}/media`} poster={item.posterFile ? `/api/portfolio/${item.id}/poster` : undefined} muted loop playsInline preload="metadata" />
                  : <Image src={`/api/portfolio/${item.id}/media`} alt="" fill sizes="(max-width: 900px) 50vw, 25vw" style={{ objectFit: "cover" }} unoptimized />}
              </span>
              <span className="inspiration-card-body">
                <strong>{item.title}</strong>
                <small>{PORTFOLIO_CATEGORY_LABELS[item.category]}</small>
                <span className="inspiration-card-cta">Utiliser comme inspiration →</span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    )}
  </AppShell>;
}
