// Contenu de /aide (étape "PASSE FONCTIONNELLE UX", page 13) — chaque question ne décrit QUE des
// parcours réellement existants dans le produit aujourd'hui, avec un lien réel quand une route
// dédiée existe. "Matériaux" (sélecteur dédié) n'a PAS de page propre : les matériaux se modifient
// aujourd'hui DANS la scène 3D d'un projet ouvert, jamais documentés comme une page à part entière
// qui n'existe pas.
export interface HelpQuestion { question: string; answer: string; link?: { href: string; label: string } }
export interface HelpSection { id: string; title: string; questions: HelpQuestion[]; }

export const HELP_SECTIONS: HelpSection[] = [
  {
    id: "bien-demarrer",
    title: "Bien démarrer",
    questions: [
      { question: "Comment créer mon premier projet ?", answer: "Choisissez un type de projet (immobilier, design intérieur ou mise en scène mobilier), puis importez votre plan ou votre photo.", link: { href: "/projets/nouveau", label: "Créer un projet" } },
      { question: "Ai-je besoin d'un compte ?", answer: "Oui. Créez un compte gratuitement (email et mot de passe suffisent), puis confirmez votre adresse email : c'est cette confirmation qui ouvre votre espace.", link: { href: "/inscription", label: "Créer un compte" } },
      { question: "Pourquoi mon espace est-il fermé après mon inscription ?", answer: "Tant que votre adresse email n'est pas confirmée, l'espace de travail reste fermé : projets, Studio, Photo Studio, bibliothèque, rendus, vidéos, visites 360° et DAT. Ouvrez le lien reçu par email — ou demandez-en un nouveau depuis l'écran de vérification, où vous pouvez aussi corriger une adresse mal saisie.", link: { href: "/verification-requise", label: "Écran de vérification" } },
    ],
  },
  {
    id: "importer-un-plan",
    title: "Importer un plan",
    questions: [
      { question: "Quels formats de plan sont acceptés ?", answer: "PDF, PNG, JPG, WEBP, SVG, DXF, DWG et IFC. Les formats vectoriels et BIM (SVG, DXF, DWG, IFC) sont convertis à partir de leur géométrie réelle ; les autres passent par l'analyse d'image.", link: { href: "/projets/nouveau", label: "Importer un plan" } },
      { question: "Puis-je déposer plusieurs plans dans le même projet ?", answer: "Oui, et c'est le fonctionnement normal : plusieurs plans, niveaux, coupes et façades appartiennent au MÊME projet. Déposez-les ensemble — ils sont classés, puis analysés en un seul bâtiment, avec ses étages.", link: { href: "/projets/nouveau", label: "Créer un projet" } },
      { question: "Comment fonctionne l'analyse de plan ?", answer: "Une fois votre plan importé, Real3DRender identifie automatiquement pièces, murs, portes et fenêtres, puis génère une scène 3D explorable à partir de ces éléments." },
      { question: "Mon plan n'est pas bien reconnu, que faire ?", answer: "La qualité de reconnaissance dépend de la clarté du plan importé (résolution, contraste). Vous pouvez ensuite ajuster manuellement murs, portes et ouvertures dans l'éditeur de scène 3D." },
    ],
  },
  {
    id: "photo-studio",
    title: "Utiliser Photo Studio",
    questions: [
      { question: "À quoi sert Photo Studio ?", answer: "Photo Studio transforme une photo réelle (pièce existante) selon vos instructions, sans jamais modifier l'architecture, le mobilier existant ou les proportions, sauf si vous le demandez explicitement." },
      { question: "Puis-je comparer avant/après ?", answer: "Oui, chaque projet photo conserve un historique de vos propositions, comparables à la photo originale à tout moment depuis la page du projet." },
      { question: "Comment démarrer un projet Photo Studio ?", answer: "Choisissez \"Design intérieur\" ou \"Mise en scène mobilier\" lors de la création d'un nouveau projet, puis importez votre photo." },
    ],
  },
  {
    id: "mobilier",
    title: "Ajouter / remplacer du mobilier",
    questions: [
      { question: "Comment ajouter du mobilier à ma scène ?", answer: "Dans l'éditeur 3D d'un projet ouvert, parcourez le catalogue de mobilier (voir aussi /catalogue) et placez un élément directement dans votre scène." },
      { question: "Puis-je déplacer ou remplacer un meuble déjà placé ?", answer: "Oui, chaque meuble placé reste sélectionnable et déplaçable directement dans la scène 3D, et peut être remplacé par une autre variante du catalogue." },
    ],
  },
  {
    id: "sols-murs-materiaux",
    title: "Modifier sols, murs, couleurs et matériaux",
    questions: [
      { question: "Comment changer la couleur ou le matériau d'un mur ou d'un sol ?", answer: "Directement dans l'éditeur de scène 3D d'un projet ouvert : sélectionnez la surface concernée pour accéder à ses variantes de matériau et de couleur." },
      { question: "Existe-t-il une bibliothèque de matériaux ?", answer: "Oui : la Bibliothèque réunit vos matières (sol, peinture, pierre, carrelage) et vos modèles 3D, et un matériau s'applique ensuite à une surface depuis la scène du projet.", link: { href: "/bibliotheque", label: "Ouvrir la bibliothèque" } },
    ],
  },
  {
    id: "imagine",
    title: "Utiliser Imagine",
    questions: [
      { question: "Que fait Imagine ?", answer: "Décrivez en une phrase l'ambiance recherchée pour une pièce : Imagine propose plusieurs directions de style pour votre scène, sans jamais modifier son architecture." },
      { question: "Où trouver Imagine dans un projet ?", answer: "Depuis un projet ouvert (voir /projets), Imagine est accessible dans le panneau de conception de la scène." },
    ],
  },
  {
    id: "rendu-realiste",
    title: "Générer un rendu réaliste",
    questions: [
      { question: "Comment générer un rendu photoréaliste ?", answer: "Une fois votre scène aménagée, lancez un rendu depuis le projet ouvert : Real3DRender transforme votre scène 3D en image photoréaliste haute qualité." },
      { question: "Combien de rendus puis-je générer ?", answer: "Un quota mensuel raisonnable s'applique par compte pour éviter tout usage incontrôlé — votre consommation restante est visible dans /parametres." },
    ],
  },
  {
    id: "video",
    title: "Créer une vidéo",
    questions: [
      { question: "Comment générer une vidéo de ma scène ?", answer: "Depuis un projet contenant déjà un rendu ou une photo, Video Studio permet de générer un court travelling vidéo de votre scène, sans jamais modifier l'architecture, le mobilier ou les couleurs." },
      { question: "Quels formats/durées sont proposés ?", answer: "Les formats et durées disponibles sont affichés directement dans l'interface de génération vidéo du projet — ils peuvent évoluer avec le temps." },
    ],
  },
  {
    id: "gerer-projets",
    title: "Gérer ses projets",
    questions: [
      { question: "Comment renommer, dupliquer ou supprimer un projet ?", answer: "Cliquez sur le bouton ⋯ (trois points) d'une carte de projet pour Renommer, Dupliquer ou Supprimer. La suppression demande une confirmation et est définitive.", link: { href: "/projets", label: "Voir mes projets" } },
      { question: "Que devient un projet dupliqué ?", answer: "Le plan, les modifications de scène et les photos sont copiés dans un nouveau projet indépendant. Les rendus et vidéos déjà générés, eux, restent liés au projet d'origine." },
      { question: "La suppression d'un projet supprime-t-elle aussi mes rendus et vidéos ?", answer: "Oui, supprimer un projet supprime définitivement ses rendus et vidéos associés, sans jamais affecter vos autres projets." },
    ],
  },
  {
    id: "compte",
    title: "Compte / email / mot de passe",
    questions: [
      { question: "Comment changer mon adresse email ?", answer: "Dans Paramètres, section Email : indiquez la nouvelle adresse et votre mot de passe actuel pour confirmer. Un nouveau lien de vérification est envoyé à la nouvelle adresse, qui redevient non vérifiée jusqu'à confirmation.", link: { href: "/parametres", label: "Aller à Paramètres" } },
      { question: "J'ai oublié mon mot de passe, que faire ?", answer: "Utilisez le lien \"Mot de passe oublié ?\" sur la page de connexion pour recevoir un lien de réinitialisation valable 1 heure.", link: { href: "/mot-de-passe-oublie", label: "Réinitialiser mon mot de passe" } },
      { question: "Comment changer mon mot de passe une fois connecté ?", answer: "Dans Paramètres, section Sécurité : indiquez votre mot de passe actuel puis le nouveau.", link: { href: "/parametres", label: "Aller à Paramètres" } },
      { question: "Comment me déconnecter ?", answer: "Le bouton Déconnexion se trouve en bas de la barre latérale de votre espace." },
    ],
  },
];
