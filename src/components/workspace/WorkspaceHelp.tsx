"use client";

import { useId, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale } from "@/components/i18n/LanguageProvider";
import { Icon, type IconName } from "@/components/ui/Icon";
import styles from "./WorkspaceHelp.module.css";

type HelpStep = { icon: IconName; title: string; copy: string; href: string; action: string };

/** Contextual instructions with real destinations. Opening help performs no project mutation. */
export function WorkspaceHelp({ admin = false }: { admin?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId();
  const en = useLocale() === "en", t = (fr: string, english: string) => en ? english : fr;
  const path = usePathname();
  const media = path.startsWith("/videos") || path.startsWith("/rendus");
  const objects = path.startsWith("/bibliotheque");
  const settings = path.startsWith("/parametres");
  const steps: HelpStep[] = admin ? [
    { icon: "user", title: t("Accompagner un utilisateur", "Help a user"), copy: t("Recherchez son compte pour consulter ses accès. Les projets sont accessibles dans la rubrique Projets.", "Find their account to review access. Projects are listed in the Projects section."), href: "/admin/utilisateurs", action: t("Ouvrir les comptes", "Open accounts") },
    { icon: "sparkle", title: t("Configurer et suivre l’IA", "Configure and monitor AI"), copy: t("Les fournisseurs déterminent les fonctions disponibles. Consultez Usage IA pour suivre les générations et les crédits.", "Providers determine which features are available. Visit AI Usage to monitor generations and credits."), href: "/admin/providers", action: t("Voir les fournisseurs", "View providers") },
    { icon: "library", title: t("Enrichir le catalogue", "Grow the catalogue"), copy: t("Ajoutez les visuels, dimensions et modèles des produits, puis contrôlez leur publication dans le catalogue.", "Add product images, dimensions and models, then review their catalogue publication."), href: "/admin/catalogue", action: t("Gérer les produits", "Manage products") },
  ] : settings ? [
    { icon: "user", title: t("Personnaliser votre espace", "Personalise your workspace"), copy: t("Votre profil et votre mode d’utilisation adaptent l’accueil à votre activité.", "Your profile and usage mode adapt the dashboard to your work."), href: "/parametres?tab=profil", action: t("Mon profil", "My profile") },
    { icon: "sparkle", title: t("Choisir votre source IA", "Choose your AI source"), copy: t("Utilisez les crédits disponibles ou configurez votre propre fournisseur. Le coût est présenté avant une génération payante.", "Use available credits or configure your own provider. The cost is shown before a paid generation."), href: "/parametres?tab=ia", action: t("Mes réglages IA", "My AI settings") },
    { icon: "plan", title: t("Essayer dans un projet", "Try it in a project"), copy: t("Ouvrez votre maquette et utilisez Tutoriel pour découvrir les outils pas à pas.", "Open your model and use Guide to discover the tools step by step."), href: "/projets", action: t("Mes projets", "My projects") },
  ] : objects ? [
    {icon:"structure",title:t("Créer un objet à vos mesures","Create a dimensioned object"),copy:t("Choisissez un canapé, une table ou un objet libre. Saisissez les dimensions en centimètres et ajustez chaque élément.","Choose a sofa, table or custom object. Enter centimetre dimensions and adjust each part."),href:"/bibliotheque/atelier",action:t("Ouvrir l’atelier guidé","Open the guided workshop")},
    {icon:"plan",title:t("Partir d’un croquis","Start with a sketch"),copy:t("Dans l’atelier, importez une vue de face et tracez son contour. Donnez-lui une profondeur pour créer le volume. Choisissez ensuite les matières et les couleurs.","In the workshop, import a front view and trace its outline. Enter a depth to create the volume, then choose materials and colours."),href:"/bibliotheque/atelier?guide=1",action:t("Créer depuis mes cotes","Create from my dimensions")},
    {icon:"library",title:t("Utiliser votre création","Use your creation"),copy:t("Enregistrez dans votre bibliothèque privée. La fiche permet de rouvrir les paramètres, de placer le modèle dans un projet 3D ou de préparer une photo client.","Save to your private library. The product page lets you reopen its parameters, place it in a 3D project or prepare a client photo."),href:"/bibliotheque",action:t("Mes objets","My objects")},
  ] : media ? [
    { icon: "camera", title: t("Commencer par un bon cadrage", "Start with good framing"), copy: t("Dans votre projet, placez la caméra puis ouvrez Rendu. Choisissez une image depuis la maquette ou une proposition IA.", "In your project, position the camera and open Render. Choose an image from the model or an AI proposal."), href: "/projets", action: t("Choisir un projet", "Choose a project") },
    { icon: "render", title: t("Comparer avant de partager", "Compare before sharing"), copy: t("Dans Mes rendus, ouvrez la comparaison. Vérifiez les volumes, les portes et les fenêtres avant de valider une proposition.", "In My renders, open the comparison. Check volumes, doors and windows before approving a proposal."), href: "/rendus", action: t("Voir mes images", "View my images") },
    { icon: "video", title: t("Animer une image validée", "Animate an approved image"), copy: t("Le bouton Vidéo du rendu ouvre les mouvements de caméra, la durée et le format. Une vidéo IA doit aussi être contrôlée visuellement.", "The render’s Video button opens camera motion, duration and format settings. AI videos also need a visual review."), href: "/videos", action: t("Voir mes vidéos", "View my videos") },
  ] : [
    { icon: "plan", title: t("Un dossier, un projet", "One dossier, one project"), copy: t("Déposez ensemble plans, façades et coupes. Vérifiez les pages et leurs niveaux, puis lancez l’analyse choisie.", "Upload floor plans, elevations and sections together. Check pages and their floors, then start your chosen analysis."), href: "/projets/nouveau?type=plan", action: t("Importer mon dossier", "Import my documents") },
    { icon: "structure", title: t("Une maquette que vous contrôlez", "A model you control"), copy: t("Cliquez un mur, une ouverture ou une pièce pour modifier ses propriétés. Tutoriel vous montre les boutons et explique chaque geste.", "Click a wall, opening or room to edit its properties. Guide highlights the controls and explains each action."), href: "/projets", action: t("Ouvrir mes projets", "Open my projects") },
    { icon: "render", title: t("De la 3D à la présentation", "From 3D to presentation"), copy: t("Choisissez les matières et le cadrage, créez une image, comparez-la à la maquette, puis préparez une vidéo ou une visite 360°.", "Choose materials and framing, create an image, compare it with the model, then prepare a video or 360° tour."), href: "/aide", action: t("Explorer les explications", "Explore the instructions") },
  ];
  const close = () => dialog.current?.close();
  return <>
    <button type="button" className={styles.trigger} onClick={() => dialog.current?.showModal()} aria-label={t("Ouvrir l’aide de cet écran", "Open help for this screen")}><Icon name="help" size={17} /><span>{t("Comment faire ?", "How does it work?")}</span></button>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onClick={event => { if (event.target === event.currentTarget) { const r = event.currentTarget.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close(); } }}>
      <header><span className={styles.kicker}>{admin ? "REAL3D ADMIN" : "REAL3D · GUIDE"}</span><button type="button" className={styles.close} onClick={close} aria-label={t("Fermer l’aide", "Close help")} autoFocus>×</button><h2 id={titleId}>{admin ? t("Les commandes de votre studio.", "Your studio’s controls.") : t("Un objectif. Un chemin clair.", "One goal. A clear path.")}</h2><p>{t("Choisissez l’étape qui vous intéresse. Vous pourrez revenir ici à tout moment.", "Choose the step you need. You can return here at any time.")}</p></header>
      <ol className={styles.steps}>{steps.map((step, index) => <li key={step.href}><span className={styles.number}>{String(index + 1).padStart(2, "0")}</span><div><h3><Icon name={step.icon} size={17} />{step.title}</h3><p>{step.copy}</p><Link href={step.href} onClick={close}>{step.action}<Icon name="arrow-right" size={16} /></Link></div></li>)}</ol>
      {!admin && <footer><span><strong>{t("Vous préférez essayer ?", "Prefer to try it?")}</strong><small>{t("Explorez un exemple avec le tutoriel interactif.", "Explore an example with the interactive guide.")}</small></span><Link href="/decouvrir/villa-architecture?guide=1" onClick={close}>{t("Me guider en 3D", "Guide me in 3D")}<Icon name="arrow-right" size={16} /></Link></footer>}
    </dialog>
  </>;
}
