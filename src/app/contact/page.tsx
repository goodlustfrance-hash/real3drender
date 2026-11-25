import Image from "next/image";
import Link from "next/link";
import { getTranslations } from "@/lib/i18n/server";
import type { Metadata } from "next";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { ContactForm } from "@/components/marketing/ContactForm";

export async function generateMetadata(): Promise<Metadata> {
  const ui = await getTranslations();
  return { title: ui("Contact — Real3DRender") };
}

export default async function ContactPage() {
  const ui = await getTranslations();
  return (
    <div className="shell couture-public">
      <Header />
      <main id="main-content" className="couture-contact container">
        <div className="couture-contact-story">
          <p className="eyebrow">{ui("La conversation commence ici")}</p>
          <h1>
            {ui("Parlons de")}
            <br />
            <em>{ui("votre vision.")}</em>
          </h1>
          <p>
            {ui(
              "Un projet à imaginer, une question sur le studio ou l’envie de collaborer. Nous sommes à votre écoute.",
            )}
          </p>
          <a
            className="couture-contact-email"
            href="mailto:contact@real3drender.com"
          >
            contact@real3drender.com <span aria-hidden="true">↗</span>
          </a>
          <div className="couture-contact-image">
            <Image
              src="/media/home/premium/render-interior-dark.webp"
              alt={ui(
                "Ambiance intérieure aux matières naturelles et à la lumière chaleureuse",
              )}
              fill
              sizes="(max-width: 900px) 90vw, 45vw"
            />
          </div>
          <p className="couture-contact-note">Software4u LLC · Real3DRender</p>
        </div>
        <div className="couture-contact-form">
          <p className="eyebrow">{ui("Un mot, un premier pas")}</p>
          <h2>{ui("Écrivez-nous.")}</h2>
          <ContactForm />
          <p className="couture-contact-note">
            {ui("Vos coordonnées servent à vous répondre.")}{" "}
            <Link href="/politique-confidentialite">
              {ui("Politique de confidentialité")}
            </Link>
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
