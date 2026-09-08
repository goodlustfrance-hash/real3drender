import { BrandLockup } from "@/components/ui/Brand";
import Link from "next/link";

const COLUMNS: Array<{ title: string; links: Array<{ label: string; href?: string }> }> = [
  { title: "Produit", links: [{ label: "Fonctionnalités", href: "/#pipeline" }, { label: "Portfolio", href: "/portfolio" }, { label: "Catalogue", href: "/catalogue" }] },
  // Étape "PASSE FONCTIONNELLE UX" : /aide et /contact existent désormais réellement (voir
  // src/app/aide/page.tsx et src/app/contact/page.tsx) — plus jamais affichées "Bientôt".
  { title: "Ressources", links: [{ label: "Aide", href: "/aide" }, { label: "Contact", href: "/contact" }] },
  // Conditions d'utilisation volontairement absente : aucune page réelle n'a été créée pour ce
  // document, contrairement aux Mentions légales et à la Politique de confidentialité ci-dessous.
  { title: "Légal", links: [{ label: "Mentions légales", href: "/mentions-legales" }, { label: "Politique de confidentialité", href: "/politique-confidentialite" }] },
];

export function Footer() {
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer">
      <div className="container site-footer-grid">
        <div className="site-footer-brand">
          <span className="brand brand-footer"><BrandLockup width={128} /></span>
          <p>Visualisation 3D et rendu photoréaliste assistés par IA pour particuliers, vendeurs et professionnels.</p>
        </div>
        {COLUMNS.map((column) => (
          <div className="site-footer-column" key={column.title}>
            <p className="text-label">{column.title}</p>
            <ul>
              {column.links.map((link) => (
                <li key={link.label}>
                  {link.href ? <Link href={link.href}>{link.label}</Link> : <span className="is-disabled">{link.label} <span className="soon-tag">Bientôt</span></span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="site-footer-column">
          <p className="text-label">Société</p>
          <p className="site-footer-company">Software4u LLC</p>
        </div>
      </div>
      <div className="container site-footer-bottom">
        <span>© {year} Software4u LLC — Real3DRender. Tous droits réservés.</span>
      </div>
    </footer>
  );
}
