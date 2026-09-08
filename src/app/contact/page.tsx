import type { Metadata } from "next";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { ContactForm } from "@/components/marketing/ContactForm";

export const metadata: Metadata = { title: "Contact — Real3DRender" };

export default function ContactPage() {
  return (
    <div className="shell">
      <Header />
      <section className="section legal-page">
        <div className="container legal-container">
          <p className="eyebrow">Nous contacter</p>
          <h1 className="text-h1">Contact</h1>
          <p className="page-description">Une question, un problème technique, un partenariat ? Écrivez-nous, nous répondons personnellement à chaque message.</p>

          <p style={{ marginTop: 24 }}><strong>Software4u LLC</strong><br /><a href="mailto:contact@real3drender.com">contact@real3drender.com</a></p>
          <p>Voir aussi notre <a href="/politique-confidentialite">Politique de confidentialité</a>.</p>

          <ContactForm />
        </div>
      </section>
      <Footer />
    </div>
  );
}
