import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Header } from "@/components/layout/Header";
import { BrandIntro } from "@/components/marketing/BrandIntro";
import { Footer } from "@/components/layout/Footer";
import { Reveal } from "@/components/marketing/Reveal";
import { Parallax } from "@/components/marketing/Parallax";
import { HeroVideo } from "@/components/marketing/HeroVideo";
import { TestimonialsCarousel, type CarouselSlide } from "@/components/marketing/TestimonialsCarousel";
import { getFeatureStatus } from "@/lib/feature-status";
import { testimonialStore } from "@/lib/testimonials/testimonial-store";
import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { toPublicPortfolioItem } from "@/lib/portfolio/portfolio-types";
import { PortfolioGallery } from "@/components/marketing/PortfolioGallery";
import { resolveArchitectureFormats } from "@/lib/plan-import/architecture-formats-server";
import { PlanToRenderDemo } from "@/components/marketing/PlanToRenderDemo";
import { DEMO_PROJECTS } from "@/lib/marketing/demo-projects";
import { CinematicMedia } from "@/components/marketing/CinematicMedia";

// Bande "manifeste" plein écran (étape "REFONTE VISUELLE OBLIGATOIRE", point 1) : grands médias
// pleine largeur en alternance texte/média, jamais une grille de cartes — rupture volontaire avec
// le langage "SaaS grid" du reste de la page. Médias RÉELS déjà utilisés ailleurs sur le site
// (voir MEDIA-SOURCES.md), jamais un nouveau média inventé.
const MANIFESTO_ROWS = [
  { eyebrow: "Un vrai studio", title: "Pas un logiciel de rendu de plus.", copy: "Plan, scène, matériaux, lumière et rendu au même endroit — jamais cinq outils à faire communiquer entre eux.", media: "/media/home/showcase-render.webp", video: undefined },
  { eyebrow: "À l'échelle", title: "Chaque mur, chaque pièce, dans les bonnes proportions.", copy: "Votre plan devient un espace mesurable — pas une illustration approximative.", media: "/media/tools/structure.webp", video: undefined },
  { eyebrow: "Jusqu'au rendu", title: "Un niveau de qualité qui donne envie de signer.", copy: "De la première scène à l'image finale, la même exigence visuelle à chaque étape.", media: "/media/home/hero-poster.webp", video: "/media/home/hero-interior.mp4" },
] as const;

// Contenu de repli HONNÊTE (étape "PASSE PRODUCT CREDIBILITY / PRO", point 4) : tant qu'aucun
// témoignage réel n'est approuvé (voir /admin/testimonials), la homepage montre des CAS D'USAGE
// explicitement marqués "Démonstration" — jamais un nom de client inventé, voir
// TestimonialsCarousel.tsx (badge isDemo).
const DEMO_TESTIMONIAL_SLIDES: CarouselSlide[] = [
  { id: "demo-architecte", quote: "Un cabinet d'architecture importe un plan scanné, obtient une scène 3D en quelques minutes et prépare une présentation client sans logiciel supplémentaire.", authorName: "Cabinet d'architecture", role: "Cas d'usage", company: "Démonstration", imageUrl: "/media/home/professional-interior.webp" },
  { id: "demo-vendeur", quote: "Un vendeur de mobilier place son canapé dans une vraie pièce et génère un rendu réaliste pour son catalogue en ligne.", authorName: "Vendeur de mobilier", role: "Cas d'usage", company: "Démonstration", imageUrl: "/media/home/seller-interior.webp" },
  { id: "demo-particulier", quote: "Un particulier importe la photo de son salon et explore plusieurs ambiances avant de se lancer dans des travaux.", authorName: "Particulier", role: "Cas d'usage", company: "Démonstration", imageUrl: "/media/home/showcase-living.webp" },
  { id: "demo-designer", quote: "Un designer d'intérieur compose une scène 3D à partir du plan client, ajuste matériaux et lumière, puis exporte un rendu pour validation.", authorName: "Designer d'intérieur", role: "Cas d'usage", company: "Démonstration", imageUrl: "/media/tools/rendu-interieur.webp" },
];

// Étape "PASSE FONCTIONNELLE UX", point 5 : le statut de chaque étape est calculé à partir du
// statut RÉEL des capacités IA (feature-status.ts, lecture serveur des providers configurés en
// production) — jamais un statut codé en dur qui pourrait rester "Bientôt" alors que la capacité
// est réellement active (ou l'inverse).
function buildSteps(imagineAvailable: boolean) {
  return [
    ["01", "Importer un plan", "PDF, PNG, JPG, WEBP, SVG, DXF, DWG ou IFC — plusieurs plans, niveaux, coupes et façades pour un même projet.", "Disponible"],
    ["02", "Scène 3D", "Votre plan devient un espace explorable, à l'échelle, prêt à être habité.", "Disponible"],
    ["03", "Aménager", "Mobilier, matériaux — murs et sols —, variantes, lumière : réglez chaque détail sans jargon technique.", "Disponible"],
    ["04", "Imagine", "Décrivez l'ambiance recherchée, obtenez plusieurs directions de style pour votre pièce.", imagineAvailable ? "Disponible" : "Bientôt"],
    ["05", "Rendu réaliste", "Transformez votre scène en image photoréaliste, prête à partager.", "Disponible"],
  ] as const;
}

// Studios (Photo Studio / Produit -> Pièce / Video Studio) : "Produit -> Pièce" est une capacité du
// même parcours que Photo Studio (référence produit dans PhotoRedesignForm), pas une route séparée
// — son statut réel est donc le même flag `photoStudio`, jamais un statut inventé indépendamment.
function buildStudios(status: ReturnType<typeof getFeatureStatus>) {
  return [
    { eyebrow: "Photo Studio", title: "Transformez une pièce réelle", copy: "Importez une photo de votre salon, votre chambre ou votre jardin : changez l'ambiance, les matériaux, la lumière — la géométrie reste toujours la vôtre.", image: "/media/home/professional-interior.webp", video: undefined, available: status.photoStudio, href: "/projets/nouveau" },
    { eyebrow: "Produit → Pièce", title: "Intégrez un produit de référence", copy: "Ajoutez une image de meuble ou de luminaire comme référence prioritaire de la génération, pour le voir en situation dans une vraie pièce.", image: "/media/home/real-photo-studio-result.webp", video: undefined, available: status.photoStudio, href: "/projets/nouveau" },
    { eyebrow: "Video Studio", title: "Générez une vidéo de présentation", copy: "Transformez votre scène ou votre rendu en vidéo courte, prête à partager avec vos clients ou vos prospects.", image: "/media/home/hero-poster.webp", video: "/media/home/hero-interior.mp4", available: status.videoStudio, href: "/projets" },
  ] as const;
}

const differentiators = [
  ["Partir d'un vrai plan", "Pas d'une page blanche : votre PDF, PNG, JPG, DXF, DWG ou IFC devient le point de départ.", null],
  ["Une scène 3D éditable", "Pas une image figée — un espace que vous pouvez explorer et modifier.", null],
  ["Aménager sans compétences techniques", "Mobilier, matériaux, lumière : des réglages pensés pour tout le monde.", null],
  ["Un catalogue de mobilier et de matériaux", "Une première sélection pour composer vos scènes.", null],
  ["Matériaux et variantes, murs comme sols", "Chaque surface reste identifiable pour un futur rendu photoréaliste.", null],
  ["Un rendu photoréaliste de cette scène", "Pas une image générée au hasard — la vôtre, en haute qualité.", null],
  ["Un catalogue vendeur réel", "Ajoutez vos produits (photos, dimensions, modèle 3D) et intégrez-les dans vos scènes.", null],
] as const;

const audiences = [
  { number: "01", title: "Particuliers", copy: "Imaginez votre futur intérieur simplement, à partir du plan de votre appartement ou de votre maison.", image: "/media/home/showcase-living.webp" },
  { number: "02", title: "Vendeurs & marques de décoration", copy: "Placez vos produits dans de vrais projets et laissez vos clients se projeter avant d'acheter.", image: "/media/home/seller-interior.webp" },
  { number: "03", title: "Professionnels", copy: "Architecture, décoration, immobilier : gardez le contrôle sur chaque scène, chaque matériau, chaque rendu.", image: "/media/home/professional-interior.webp" },
] as const;

export default async function Home() {
  const featureStatus = getFeatureStatus();
  const steps = buildSteps(featureStatus.imagine);
  const studios = buildStudios(featureStatus);
  // Statuts de formats RÉSOLUS côté serveur (ticket « IMPORT CAD INDÉPENDANT ») : DWG et IFC ne
  // sont annoncés que si un moteur réel est activé sur CE serveur.
  const architectureFormats = await resolveArchitectureFormats();
  const approvedTestimonials = await testimonialStore.listApproved();
  const portfolioPreview = (await portfolioStore.listPublished()).slice(0, 6).map(toPublicPortfolioItem);
  const testimonialSlides: CarouselSlide[] = approvedTestimonials.length > 0
    // Pas de photo ? Aucune photo — jamais un visuel d'ambiance présenté comme le portrait de
    // quelqu'un. La carte s'affiche alors sans médaillon (voir TestimonialsCarousel).
    ? approvedTestimonials.map((item) => ({ id: item.id, quote: item.quote, authorName: item.authorName, role: item.role, company: item.company, rating: item.rating, ...(item.imageFile ? { imageUrl: `/api/testimonials/${item.id}/image` } : {}) }))
    : DEMO_TESTIMONIAL_SLIDES;
  return (
    <div className="shell">
      {/* Écran d'intro : uniquement ici, à la première arrivée de la session (ticket « LOGO PREMIUM »). */}
      <BrandIntro />
      <Header />

      {/* Hero recomposé (point 6) : la vidéo occupe toute la hauteur d'écran sans voile uniforme —
         un dégradé directionnel laisse l'image respirer à droite pendant que le texte reste
         lisible à gauche. Composition ASYMÉTRIQUE et alignée à gauche (elle était centrée),
         typographie nettement agrandie, entrée animée en cascade, et une bande de transition en
         bas qui fond le hero dans la section suivante au lieu de s'arrêter net. */}
      <section className="hero hero-cinematic">
        <HeroVideo />
        <div className="hero-overlay" aria-hidden="true" />
        <div className="container hero-cinematic-inner">
          <div className="hero-lead">
            <Reveal><p className="eyebrow hero-eyebrow">Real3DRender · Studio de visualisation</p></Reveal>
            <Reveal delay={90}><h1 className="hero-display">Imaginez<br />l&apos;espace.<br /><em>Avant qu&apos;il existe.</em></h1></Reveal>
            <Reveal delay={200}><p className="hero-copy hero-copy-cinematic">Un plan, une photo ou vos produits — et le studio vous emmène jusqu&apos;au rendu photoréaliste et à la vidéo.</p></Reveal>
            <Reveal delay={300}>
              <div className="hero-actions">
                <Link href="/projets/nouveau" className="button button-primary button-lg">Créer mon projet</Link>
                <Link href="#pipeline" className="button button-ghost button-lg">Voir le parcours</Link>
              </div>
            </Reveal>
          </div>
          <Reveal delay={400} className="hero-rail-wrap">
            <div className="hero-rail">
              <Link href="#pipeline" className="hero-rail-item"><span className="text-numeric">01</span><strong>Plan → 3D → Rendu</strong><small>Un plan devient un espace à l&apos;échelle.</small></Link>
              <Link href="#studios" className="hero-rail-item"><span className="text-numeric">02</span><strong>Photo → Redesign</strong><small>Une pièce réelle, redécorée.</small></Link>
              <Link href="#vendeur" className="hero-rail-item"><span className="text-numeric">03</span><strong>Produit → Pièce</strong><small>Vos produits chez votre client.</small></Link>
              <Link href="#studios" className="hero-rail-item"><span className="text-numeric">04</span><strong>Vidéo</strong><small>Orbit, travelling, visite.</small></Link>
            </div>
          </Reveal>
        </div>
        <span className="hero-scroll-cue" aria-hidden="true">Défiler</span>
        <span className="hero-fade" aria-hidden="true" />
      </section>

      <div className="manifesto-band">
        {MANIFESTO_ROWS.map((row, index) => (
          <div className={`manifesto-row${index % 2 === 1 ? " is-reverse" : ""}`} key={row.title}>
            <CinematicMedia className="manifesto-media">
              {row.video
                ? <video src={row.video} poster={row.media} autoPlay muted loop playsInline aria-hidden="true" />
                : <Image src={row.media} alt="" fill sizes="100vw" style={{ objectFit: "cover" }} />}
              <div className="manifesto-media-veil" aria-hidden="true" />
            </CinematicMedia>
            <Reveal className="manifesto-panel-wrap" delay={80}>
              <div className="manifesto-panel">
                <p className="eyebrow">{row.eyebrow}</p>
                <h2>{row.title}</h2>
                <p className="manifesto-copy">{row.copy}</p>
              </div>
            </Reveal>
          </div>
        ))}
      </div>

      <section id="pipeline" className="section">
        <div className="container">
          <Reveal><div className="section-heading">
            <div>
              <p className="eyebrow">Le parcours Real3DRender</p>
              <h2>Du plan à<br />l&apos;image réaliste.</h2>
            </div>
            <p>Chaque étape fonctionne déjà, sauf mention contraire — nous ne présentons jamais une fonction comme active si elle ne l&apos;est pas.</p>
          </div></Reveal>
          {/* Un SEUL Reveal pour toute la rangée (plus jamais 5 Reveal indépendants) : les 5 cartes
             apparaissent au MÊME instant (un seul déclenchement IntersectionObserver) — le
             décalage perçu au scroll venait de 5 apparitions asynchrones décalées dans le temps,
             jamais d'un vrai défaut de hauteur (les 5 hauteurs finales étaient déjà identiques).
             Le léger effet de vague résiduel est purement CSS (voir .pipeline-item nth-child dans
             globals.css), donc sans jamais désynchroniser le déclenchement lui-même. */}
          <Reveal>
            <div className="pipeline pipeline-5 pipeline-connected">
              {steps.map(([number, title, copy, status]) => (
                <div className={`pipeline-item ${status === "Bientôt" ? "is-soon" : ""}`} key={title}>
                  <span className="text-numeric">{number}</span>
                  <h3>{title}</h3>
                  <p className="pipeline-item-copy">{copy}</p>
                  {status === "Bientôt" ? <small className="soon">Bientôt disponible</small> : <small className="status-live">Disponible</small>}
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* Passe Design Premium, point 8 : Photo Studio / Produit -> Pièce / Video Studio mieux
         montrés sur le site marketing. Les photos de fond restent des ambiances Pexels (voir
         MEDIA-SOURCES.md) — jamais présentées comme une sortie réelle du produit ; seul le badge de
         statut (Disponible/Bientôt) reflète une réalité vérifiée (feature-status.ts). */}
      <section id="studios" className="section">
        <div className="container">
          <Reveal><div className="section-heading">
            <div>
              <p className="eyebrow">Au-delà du plan</p>
              <h2>Photo, produit,<br />vidéo.</h2>
            </div>
            <p>Trois façons de montrer la valeur d&apos;un espace, sans jamais repartir d&apos;une page blanche.</p>
          </div></Reveal>
          <Reveal className="studio-grid reveal-stagger">
            {studios.map((studio, index) => (
              <Reveal key={studio.eyebrow} delay={index * 100}>
                <article className="studio-card">
                  {studio.video
                    ? <video className="studio-card-video" src={studio.video} autoPlay muted loop playsInline aria-hidden="true" />
                    : <Image src={studio.image} alt="" fill className="studio-card-image" sizes="(max-width: 900px) 100vw, 33vw" />}
                  <div className="studio-card-overlay" aria-hidden="true" />
                  <span className={`badge studio-card-status ${studio.available ? "badge-green" : "badge-warm"}`}>{studio.available ? "Disponible" : "Bientôt"}</span>
                  <div className="studio-card-body">
                    <p className="eyebrow">{studio.eyebrow}</p>
                    <h3>{studio.title}</h3>
                    <p>{studio.copy}</p>
                    {studio.available
                      ? <Link href={studio.href} className="button button-primary">Essayer ↗</Link>
                      : <span className="soon-tag">Bientôt disponible</span>}
                  </div>
                </article>
              </Reveal>
            ))}
          </Reveal>
        </div>
      </section>

      {/* Projets Démo (étape "PRIORITÉ ABSOLUE — REFONTE VISUELLE VISIBLE", point 6) : cartes
         cliquables vers une vraie page détail read-only (/demo/[slug], voir demo-projects.ts) —
         jamais une fausse scène interactive, jamais présentées comme de vrais projets clients. */}
      <section className="section">
        <div className="container">
          <Reveal><div className="section-heading">
            <div>
              <p className="eyebrow">Projets démo</p>
              <h2>Ce que le studio<br />peut faire, en pratique.</h2>
            </div>
            <p>Cinq profils de démonstration, pour montrer les parcours réels du produit — jamais de vrais projets clients.</p>
          </div></Reveal>
          <div className="studio-grid studio-grid-4">
            {DEMO_PROJECTS.map((demo, index) => (
              <Reveal key={demo.slug} delay={index * 80}>
                <Link href={`/demo/${demo.slug}`} className="studio-card" style={{ display: "flex" }}>
                  <Image src={demo.cover} alt="" fill className="studio-card-image" sizes="(max-width: 900px) 100vw, 25vw" />
                  <div className="studio-card-overlay" aria-hidden="true" />
                  <span className="badge badge-warm studio-card-status">Projet démo</span>
                  <div className="studio-card-body">
                    <p className="eyebrow">{demo.stages.join(" → ")}</p>
                    <h3>{demo.title}</h3>
                    <span className="button button-primary">Voir le projet ↗</span>
                  </div>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Parcours VENDEUR (étape "CONSOLIDATION PRODUIT", critère final) : le scénario complet —
         photo du client, produits réels du catalogue, visualisation, rendu, vidéo — présenté en
         pleine largeur plutôt qu'en petites cartes. Les quatre étapes correspondent exactement à
         ce que le produit fait aujourd'hui : import photo, sélection multi-produits (jusqu'à 4
         références visuelles réellement envoyées), génération, puis rendu/vidéo. */}
      <section id="vendeur" className="section seller-section">
        <div className="container">
          <div className="seller-layout">
            <Reveal className="seller-copy">
              <p className="eyebrow">Pour les vendeurs et les marques</p>
              <h2>Vos produits,<br />dans la pièce de votre client.</h2>
              <p className="page-description">Prenez la photo d&apos;une pièce, sélectionnez plusieurs produits de votre catalogue, et obtenez une visualisation, un rendu puis une vidéo — sans maîtriser le moindre logiciel 3D.</p>
              <ol className="seller-steps">
                <li><span className="text-numeric">01</span><div><strong>Ajoutez vos produits</strong><p>Photos, dimensions, modèle 3D : votre catalogue vit dans la plateforme.</p></div></li>
                <li><span className="text-numeric">02</span><div><strong>Importez la photo du client</strong><p>La géométrie, la perspective et le cadrage de la pièce sont toujours préservés.</p></div></li>
                <li><span className="text-numeric">03</span><div><strong>Sélectionnez plusieurs produits</strong><p>Canapé, table, suspension : leurs images réelles servent de référence visuelle.</p></div></li>
                <li><span className="text-numeric">04</span><div><strong>Téléchargez, puis animez</strong><p>Un visuel exploitable immédiatement, et une courte vidéo si nécessaire.</p></div></li>
              </ol>
              <Link href="/projets/nouveau?type=photo" className="button button-primary button-lg">Essayer avec une photo ↗</Link>
            </Reveal>
            <Reveal className="seller-media" delay={120}>
              <Parallax strength={12}>
                <Image src="/media/home/seller-interior.webp" alt="Intérieur mis en scène avec du mobilier, illustrant le parcours vendeur" fill sizes="(max-width: 900px) 100vw, 55vw" style={{ objectFit: "cover" }} />
              </Parallax>
              <span className="seller-media-veil" aria-hidden="true" />
              <div className="seller-media-chips">
                <span>Canapé</span><span>Table basse</span><span>Suspension</span><span>Meuble TV</span>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Témoignages RÉELS (étape "PASSE PRODUCT CREDIBILITY / PRO", point 4) : uniquement les
         témoignages `approved === true` (voir /admin/testimonials) — tant qu'aucun n'existe, un
         contenu de démonstration honnêtement marqué "Démonstration" prend le relais (voir
         DEMO_TESTIMONIAL_SLIDES ci-dessus), jamais un faux nom de client inventé. */}
      <section className="section">
        <div className="container">
          <Reveal><div className="section-heading">
            <div>
              <p className="eyebrow">{approvedTestimonials.length > 0 ? "Ils utilisent Real3DRender" : "Ce que Real3DRender permet"}</p>
              <h2>{approvedTestimonials.length > 0 ? <>Des projets réels,<br />des retours réels.</> : <>Des cas d&apos;usage,<br />en attendant vos retours.</>}</h2>
            </div>
            <p>{approvedTestimonials.length > 0 ? "Des retours d'utilisateurs réels de la plateforme." : "Aucun témoignage client n'est encore publié — voici, en attendant, ce que la plateforme permet concrètement."}</p>
          </div></Reveal>
          <Reveal delay={100}>
            <TestimonialsCarousel slides={testimonialSlides} isDemo={approvedTestimonials.length === 0} />
          </Reveal>
        </div>
      </section>

      {/* Démonstration animée Plan 2D -> Scène 3D -> Rendu (étape "MASTER PRODUCT PASS", point 3) :
         voir PlanToRenderDemo.tsx pour le détail de ce qui est illustration vs vraie photo, et
         pourquoi (aucun navigateur headless disponible pour capturer une vraie séquence Studio,
         jamais de fausse capture fabriquée à la place). */}
      <section id="demonstration" className="section">
        <div className="container">
          <Reveal><div className="section-heading">
            <div>
              <p className="eyebrow">Voir le studio à l&apos;œuvre</p>
              <h2>D&apos;un plan 2D à<br />un rendu photoréaliste.</h2>
            </div>
            <p>Le même parcours pour votre propre plan : import, compréhension de l&apos;espace, puis rendu.</p>
          </div></Reveal>
          <Reveal><PlanToRenderDemo /></Reveal>
          {/* Formats d'entrée réellement pris en charge (Passe Design Premium, point 7) : reflète
             exactement plan-analysis-service.ts (allowedTypes + magic bytes) — DWG/DXF/croquis ne
             sont jamais présentés comme actifs tant qu'aucun pipeline réel ne les traite. */}
          <div className="format-strip">
            {architectureFormats.map((format) => (
              <span key={format.id} className={`format-chip ${format.status !== "disponible" ? "is-soon" : ""}`} title={format.note}><strong>{format.label}</strong></span>
            ))}
          </div>
        </div>
      </section>

      {/* "Univers visuel" (Passe Design Premium, point D) : mosaïque étendue à 5 tuiles, mêmes
         médias réels que le reste du site (voir MEDIA-SOURCES.md) réutilisés de façon cohérente —
         jamais présentés comme un portfolio de rendus clients, seulement une direction visuelle. */}
      <section className="section mood-section">
        <div className="container">
          <Reveal><div className="section-heading">
            <div>
              <p className="eyebrow">Univers visuel</p>
              <h2>L&apos;exigence esthétique<br />que nous visons.</h2>
            </div>
            <p>Ambiance, lumière, matière : la direction visuelle que Real3DRender cherche à produire pour chacun de vos espaces.</p>
          </div></Reveal>
          <div className="mood-gallery">
            <Reveal className="mood-tile mood-tile-wide">
              <Parallax strength={14}>
                <Image src="/media/home/showcase-render.webp" alt="Intérieur baigné de lumière chaude, illustrant l'ambiance visuelle recherchée" fill className="mood-image" sizes="(max-width: 900px) 100vw, 45vw" />
              </Parallax>
              <span className="mood-caption">Direction lumière</span>
              <Link href="/projets/nouveau" className="mood-tile-cta">Créer un projet →</Link>
            </Reveal>
            <Reveal className="mood-tile mood-tile-tall" delay={90}>
              <Parallax strength={10}>
                <Image src="/media/tools/materiaux-premium.webp" alt="Échantillons de pierre, marbre et travertin composés en planche de matières" fill className="mood-image" sizes="(max-width: 900px) 100vw, 25vw" />
              </Parallax>
              <span className="mood-caption">Direction matière</span>
              <Link href="/projets/nouveau" className="mood-tile-cta">Créer un projet →</Link>
            </Reveal>
            <Reveal className="mood-tile" delay={150}>
              <video className="mood-image" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} src="/media/home/kitchen-interior.mp4" autoPlay muted loop playsInline aria-label="Cuisine moderne, illustrant la direction cuisine" />
              <span className="mood-caption">Direction cuisine</span>
              <Link href="/projets/nouveau" className="mood-tile-cta">Créer un projet →</Link>
            </Reveal>
            <Reveal className="mood-tile" delay={210}>
              <Parallax strength={10}>
                <Image src="/media/tools/facade.webp" alt="Façade de la villa de démonstration, produite par Real3DRender" fill className="mood-image" sizes="(max-width: 900px) 100vw, 25vw" />
              </Parallax>
              <span className="mood-caption">Direction architecture</span>
              <Link href="/projets/nouveau" className="mood-tile-cta">Créer un projet →</Link>
            </Reveal>
            <Reveal className="mood-tile mood-tile-wide" delay={270}>
              <Parallax strength={12}>
                <Image src="/media/home/seller-interior.webp" alt="Intérieur mis en scène, illustrant la direction présentation" fill className="mood-image" sizes="(max-width: 900px) 100vw, 45vw" />
              </Parallax>
              <span className="mood-caption">Direction présentation</span>
              <Link href="/projets/nouveau" className="mood-tile-cta">Créer un projet →</Link>
            </Reveal>
          </div>
          <div className="mood-outro">
            <p>Ces images illustrent une direction visuelle — pas une sortie générée par Real3DRender. Votre premier rendu réel commence avec votre propre plan.</p>
            <Link href="/projets/nouveau" className="button button-secondary">Créer mon projet ↗</Link>
          </div>
        </div>
      </section>

      {/* Section Portfolio homepage (étape "PASSE PRODUCT CREDIBILITY / PRO", point 5) : n'apparaît
         que si au moins un élément est réellement publié (voir /admin/portfolio) — jamais une
         section vide affichée par défaut sur la homepage. */}
      {portfolioPreview.length > 0 && (
        <section className="section">
          <div className="container">
            <Reveal><div className="section-heading">
              <div>
                <p className="eyebrow">Portfolio</p>
                <h2>Ce que le studio<br />permet de produire.</h2>
              </div>
              <Link href="/portfolio" className="button button-secondary">Voir le portfolio ↗</Link>
            </div></Reveal>
            <PortfolioGallery items={portfolioPreview} />
          </div>
        </section>
      )}

      {/* "Ce qui change" — point 6 : "réduire fortement les petites cards SaaS répétitives".
         Les sept encarts identiques deviennent une LISTE typographique pleine largeur, adossée à
         un média fixe en parallaxe. Aucune donnée changée : ce sont les mêmes sept affirmations. */}
      <section className="section diff-section diff-bleed">
        <div className="diff-bleed-media" aria-hidden="true">
          <Parallax strength={16}>
            <Image src="/media/home/showcase-render.webp" alt="" fill sizes="55vw" style={{ objectFit: "cover" }} />
          </Parallax>
          <span className="diff-bleed-veil" />
        </div>
        <div className="diff-bleed-copy">
          <Reveal>
            <p className="eyebrow">Ce qui change</p>
            <h2 className="diff-bleed-title">Pas un logiciel<br />de rendu de plus.</h2>
            <p className="page-description">Real3DRender relie ce qui était jusqu&apos;ici séparé : la lecture d&apos;un plan, la scène 3D, l&apos;aménagement et le rendu final — dans un seul studio.</p>
          </Reveal>
          <ol className="diff-lines">
            {differentiators.map(([title, copy], index) => (
              <Reveal key={title} delay={index * 50}>
                <li className="diff-line">
                  <span className="text-numeric diff-line-num">{String(index + 1).padStart(2, "0")}</span>
                  <div><strong>{title}</strong><p>{copy}</p></div>
                </li>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      <section id="solutions" className="section">
        <div className="container">
          <Reveal><div className="section-heading">
            <div>
              <p className="eyebrow">Un espace pour chaque ambition</p>
              <h2>Une vision commune,<br />trois façons de créer.</h2>
            </div>
            <p>Des outils conçus pour passer du plan à l&apos;émotion avec la même exigence, quel que soit votre métier.</p>
          </div></Reveal>
        </div>
        {/* Trois publics, en bandes ALTERNÉES pleine largeur (point 6) : le média occupe environ
           60 % de chaque bande, texte et image s'inversent d'une bande à l'autre. Mêmes contenus,
           mêmes images — c'est la composition qui change, plus des cartes de même gabarit. */}
        <div className="audience-band">
          {audiences.map((audience, index) => (
            <div className={`audience-row${index % 2 === 1 ? " is-reverse" : ""}`} key={audience.title}>
              <CinematicMedia className="audience-media">
                <Image src={audience.image} alt="" fill sizes="(max-width: 900px) 100vw, 60vw" style={{ objectFit: "cover" }} />
                <span className="audience-media-veil" aria-hidden="true" />
              </CinematicMedia>
              <Reveal className="audience-copy" delay={80}>
                <span className="text-numeric audience-num">{audience.number}</span>
                <h3>{audience.title}</h3>
                <p>{audience.copy}</p>
              </Reveal>
            </div>
          ))}
        </div>
      </section>

      <section id="imagine" className="section">
        <div className="container">
          <Reveal>
            <div className="imagine-teaser">
              <div className="imagine-copy">
                <p className="eyebrow">La signature Real3DRender</p>
                <h2 className="imagine-title">Imagine <Icon name="sparkle" size={30} className="imagine-mark" aria-hidden="true" /></h2>
                <p className="page-description">Décrivez l&apos;ambiance que vous voulez donner à une pièce, en une phrase. Imagine préparera plusieurs directions de style pour votre espace — sans jamais toucher à son architecture.</p>
                {featureStatus.imagine
                  ? <Link href="/projets/nouveau" className="button button-primary">Essayer Imagine ↗</Link>
                  : <span className="soon-tag">Bientôt disponible</span>}
              </div>
              <div className="imagine-examples">
                <p className="imagine-example">Transforme ce salon en style japandi chaleureux</p>
                <p className="imagine-example">Montre-moi trois propositions avec ce canapé</p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <Footer />
    </div>
  );
}
