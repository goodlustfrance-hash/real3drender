import type { ToolEntry } from './tool-catalog';

/** The same descriptions drive discovery cards, search and the tool's instructions. */
export interface ToolGuide {
  cost: string;
  benefit: string;
  audience: string;
  steps: readonly string[];
}

export const GRAPHIC_TOOLS: (ToolEntry & { guide: ToolGuide })[] = [
  {
    preview: '/images/workshop/collection.webp', id: 'atelier-objets-3d', label: 'Atelier d’objets 3D', family: 'Intérieur',
    href: '/bibliotheque/atelier', icon: 'product', cta: 'Créer mon objet 3D',
    description: 'Créez un meuble à vos mesures, du croquis aux formes courbes.',
    detail: 'Personnalisez un canapé, une table, une lampe, un lustre, un tapis, un miroir ou un vase. Importez aussi vos modèles 3D, ou rassemblez plusieurs plans cotés pour tracer leurs éléments. Assemblez des volumes, tracez un croquis ou dessinez une courbe pour créer un dossier, un plateau ou un pied arrondi. Chaque élément conserve ses dimensions, sa couleur et sa matière. Enregistrez le modèle dans votre bibliothèque privée pour le placer dans Plan Studio.',
    keywords: ['meuble', 'canapé', 'croquis', 'mesures', 'dimensions', 'objet', 'atelier', 'couleurs', 'matières', 'créer', 'courbe', 'organique', 'spline'],
    guide: {
      cost: 'Sans crédit IA', benefit: 'Présentez un meuble sur mesure avant sa fabrication.',
      audience: 'Vendeurs de meubles, designers, fabricants et particuliers.',
      steps: ['Choisissez un modèle et renseignez ses mesures en centimètres.', 'Sélectionnez un élément pour modifier sa matière, sa couleur ou sa forme. « Dessin & courbes » permet de dessiner à main levée.', 'Enregistrez dans votre bibliothèque ou téléchargez le modèle 3D.'],
    },
  },
  {
    preview:'/images/workshop/mirror.webp',id:'import-objet-3d',label:'Importer & modifier un objet 3D',family:'Intérieur',
    href:'/bibliotheque/atelier?atelier=import3d',icon:'product',cta:'Importer mon objet 3D',
    description:'Vos modèles GLB, glTF, OBJ ou STL deviennent personnalisables dans l’atelier.',
    detail:'Importez votre fichier 3D, ajustez ses dimensions en centimètres et sélectionnez ses pièces pour changer leurs couleurs et leurs finitions. Déplacez, redimensionnez ou masquez une pièce dans les réglages avancés. La séparation des pièces dépend du fichier fourni. GLB/glTF autonome, OBJ sans MTL et STL (millimètres par défaut), 30 Mo maximum.',
    keywords:['import','objet','3D','GLB','glTF','OBJ','STL','modifier','dimensions','fournisseur'],
    guide:{cost:'Sans crédit IA',benefit:'Adaptez un modèle existant à votre catalogue et à votre marque.',audience:'Designers, vendeurs, fabricants et particuliers.',steps:['Choisissez votre fichier 3D et vérifiez ses dimensions.','Cliquez sur une pièce, puis ajustez sa couleur, sa matière ou son assemblage.','Gardez le modèle dans votre bibliothèque, exportez le GLB ou préparez un rendu avec ou sans IA.']},
  },
  {
    preview:'/images/workshop/table.webp',id:'plans-objet-3d',label:'Plans cotés → objet 3D',family:'Intérieur',
    href:'/bibliotheque/atelier?atelier=plans',icon:'plan',cta:'Importer mes plans cotés',
    description:'Un plan complet ou plusieurs vues pour recréer votre objet, élément par élément.',
    detail:'Importez des images ou un PDF multipage (12 pages maximum). Choisissez une vue de face, de dessus ou de côté, tracez le contour d’un élément et recopiez ses dimensions. Le volume est créé en 3D puis assemblé et personnalisé dans l’atelier. Il s’agit d’une reconstruction guidée : les vues ne sont pas fusionnées automatiquement.',
    keywords:['plan','PDF','croquis','dessin','dimensions','mesures','face','dessus','objet','multivue'],
    guide:{cost:'Sans crédit IA',benefit:'Passez d’une fiche cotée à des volumes 3D aux mesures saisies.',audience:'Fabricants, designers, vendeurs et particuliers.',steps:['Importez vos vues PDF, JPG, PNG ou WebP dans « Mes dimensions ».','Tracez un élément, choisissez son orientation et indiquez largeur, hauteur et profondeur.','Créez le volume, assemblez les autres éléments puis choisissez leurs finitions.']},
  },
  {
    preview: '/media/home/premium/portfolio-mobilier.webp', id: 'dessin-courbes-3d', label: 'Dessin à main levée → objet 3D', family: 'Intérieur',
    href: '/bibliotheque/atelier?atelier=formes#atelier-formes', icon: 'product', cta: 'Dessiner mon objet en 3D',
    description: 'Dessinez une forme, donnez-lui ses mesures et transformez-la en volume 3D.',
    detail: 'Tracez à la souris, au doigt ou au stylet. Un contour fermé devient une forme avec épaisseur ; un profil tourné crée une silhouette de lampe, de vase ou de pied de meuble. Ajustez les points des courbes, assemblez plusieurs éléments et choisissez leurs couleurs et matières. Les profils tournés sont des volumes pleins.',
    keywords: ['dessin', 'main levée', 'courbe', 'spline', 'lampe', 'vase', 'pied', 'meuble', 'objet', 'croquis'],
    guide: {
      cost: 'Sans crédit IA', benefit: 'Passez de votre tracé à une forme 3D cotée et modifiable.',
      audience: 'Designers, fabricants, vendeurs et particuliers.',
      steps: ['Choisissez un contour avec épaisseur ou un profil tourné et renseignez les dimensions.', 'Dessinez en gardant la souris ou le doigt appuyé. Ajustez les points si nécessaire.', 'Cliquez sur « Générer ma forme en 3D ». Assemblez vos éléments, puis enregistrez dans votre bibliothèque.'],
    },
  },
  {
    preview: '/media/tools/materiaux-premium.webp', id: 'motifs-logos', label: 'Motifs & logos sur vos meubles', family: 'Intérieur',
    href: '/bibliotheque/atelier?atelier=motifs#atelier-motifs', icon: 'material', cta: 'Ajouter mon visuel',
    description: 'Posez un logo ou répétez un motif SVG sur votre création 3D.',
    detail: 'Importez un visuel SVG, PNG, JPG ou WebP. Appliquez-le comme motif et réglez son échelle, sa répétition, son orientation et son décalage. Pour un logo, activez la pose puis cliquez sur la surface du meuble. Les visuels restent associés à votre modèle enregistré.',
    keywords: ['logo', 'svg', 'motif', 'branding', 'texture', 'tissu', 'marque', 'graphiste'],
    guide: {
      cost: 'Sans crédit IA', benefit: 'Montrez votre tissu ou votre marque directement sur le produit.',
      audience: 'Graphistes, marques de mobilier et décorateurs.',
      steps: ['Choisissez le meuble et sélectionnez l’élément à personnaliser.', 'Dans « Motifs vectoriels & logos », importez votre visuel.', 'Choisissez un motif, ou activez « Placer le logo sur la 3D » puis cliquez sur le meuble.'],
    },
  },
  {
    preview: '/media/premium/design-materials-premium-v1.webp', id: 'moodboard-couleurs', label: 'Planche de couleurs & matières', family: 'Intérieur',
    href: '/bibliotheque/atelier?atelier=couleurs#atelier-vue', icon: 'layers', cta: 'Composer mes couleurs',
    description: 'Changez une teinte et voyez immédiatement le résultat sur votre objet 3D.',
    detail: 'Réunissez les couleurs et les textures de votre objet dans une planche liée à la 3D. Saisissez un code HEX, explorez des harmonies ou importez votre nuancier autorisé au format CSV ou JSON. Les nuanciers Pantone, RAL et NCS ne sont pas fournis : vous pouvez importer vos propres données numériques.',
    keywords: ['moodboard', 'couleur', 'matière', 'nuancier', 'pantone', 'ral', 'ncs', 'hex', 'harmonie', 'palette'],
    guide: {
      cost: 'Sans crédit IA', benefit: 'Comparez des associations de couleurs avec votre client.',
      audience: 'Designers d’intérieur, graphistes et particuliers.',
      steps: ['La « Planche de couleurs + 3D » s’ouvre à côté de votre objet.', 'Sélectionnez un élément, puis changez sa teinte, son motif ou son harmonie.', 'Pour vos références métier, importez un nuancier CSV ou JSON dont vous possédez les droits d’utilisation.'],
    },
  },
  {
    preview: '/media/tools/produit-piece-premium.webp', id: 'studio-mockup', label: 'Studio Mockup · produit, logo & photo', family: 'Rendu',
    href: '/bibliotheque/mockup', icon: 'photo', cta: 'Ajouter mon produit au mockup',
    description: 'Ajoutez un meuble 3D, posez votre logo ou motif, puis présentez-le dans la photo d’une pièce.',
    detail: 'Trois parcours : « Mon produit 3D » pour importer un GLB/glTF ou choisir un meuble dans la bibliothèque ; « Logo & motif » pour personnaliser sa surface par clic ; « Dans une pièce » pour charger une photo et y déplacer manuellement le meuble. Exportez le PNG transparent ou la composition avant/après. Les manipulations sont locales, sans crédit IA. Pour remplacer un meuble existant ou harmoniser la scène par IA, un lien ouvre Photo Studio avec sa confirmation avant génération.',
    keywords: ['mockup', 'png', 'transparent', 'logo', 'motif', 'photo', 'catalogue', 'produit', 'ombre'],
    guide: {
      cost: 'Sans crédit IA', benefit: 'Préparez un visuel facile à intégrer dans vos supports de vente.',
      audience: 'Vendeurs, fabricants, graphistes et boutiques en ligne.',
      steps: ['Choisissez « Mon produit 3D », puis votre meuble dans la bibliothèque ou un fichier GLB/glTF.', 'Dans « Logo & motif », importez votre visuel et cliquez sur le meuble. Réglez sa taille ou sa répétition.', 'Dans « Dans une pièce », importez la photo, cliquez sur « Utiliser mon meuble 3D », puis placez-le. Comparez Avant/Après et téléchargez votre composition.'],
    },
  },
  {
    preview: '/media/home/premium/architecture-studio.webp', id: 'dossier-objet-pdf', label: 'Plans & couleurs en PDF', family: 'Rendu',
    href: '/bibliotheque/atelier?atelier=pdf#atelier-livrables', icon: 'plan', cta: 'Préparer mon dossier PDF',
    description: 'Réunissez les vues de face, de dessus et de côté, les cotes et les couleurs.',
    detail: 'Exportez un dossier PDF avec des dessins vectoriels de votre objet, ses dimensions, sa nomenclature et ses couleurs. Le document reprend votre création actuelle : vérifiez et modifiez le modèle avant l’export. Les tracés restent nets lorsque le document est agrandi ou imprimé.',
    keywords: ['pdf', 'vectoriel', 'plans', 'blueprint', 'cotes', 'livrable', 'fiche technique', 'fabrication'],
    guide: {
      cost: 'Sans crédit IA', benefit: 'Transmettez une présentation cotée à un client ou à un fabricant.',
      audience: 'Designers, fabricants, vendeurs et graphistes.',
      steps: ['Préparez votre objet dans l’atelier : nom, dimensions, éléments et finitions.', 'Dans « Mon résultat », choisissez « Dossier PDF vectoriel · plans & couleurs ».', 'Relisez le document téléchargé. Modifiez l’objet puis exportez à nouveau si nécessaire.'],
    },
  },
  {
    preview: '/media/home/premium/render-interior.webp', id: 'rendu-local-gpu', label: 'Rendu local gratuit', family: 'Rendu',
    href: '/bibliotheque/mockup', icon: 'render', cta: 'Rendre mon objet ou mon meuble',
    description: 'Calculez la lumière et les reflets de votre meuble, directement dans l’atelier ou le mockup.',
    detail: 'Dans l’atelier ou le Studio Mockup, cliquez sur « Rendu réaliste de cet objet ». Choisissez une image studio rapide ou le calcul réaliste sur GPU. Le rendu s’affine progressivement puis s’exporte en PNG, sans clé API ni crédit IA. Il utilise la carte graphique de votre appareil : la compatibilité et la durée dépendent de son matériel et de la complexité du projet.',
    keywords: ['gratuit', 'gpu', 'local', 'path tracing', 'reflets', 'lumière', 'png', 'rendu'],
    guide: {
      cost: 'Gratuit · GPU compatible', benefit: 'Produisez une image de votre scène sans dépenser de crédits IA.',
      audience: 'Tous les profils disposant d’une scène 3D et d’un appareil compatible.',
      steps: ['Créez votre meuble dans l’atelier, ou importez-le dans le Studio Mockup. Choisissez votre cadrage.', 'Cliquez sur « Rendu réaliste de cet objet », puis choisissez l’image studio rapide ou le calcul GPU.', 'Lancez volontairement le rendu et téléchargez votre PNG. Aucun projet d’architecture n’est nécessaire.'],
    },
  },
  {
    preview: '/media/home/premium/portfolio-rendu.webp', id: 'retouche-ia', label: 'Retouche créative avec l’IA', family: 'Rendu',
    href: '/projets', action: 'render', icon: 'sparkle', cta: 'Préparer ma retouche IA',
    description: 'Décrivez une finition ou un style à partir de votre scène, sur toute l’image ou une sélection.',
    detail: 'Dans « Rendu réaliste », choisissez « Premium · IA cloud » et décrivez le résultat souhaité. Pour cibler un meuble ou une surface, sélectionnez-le puis activez « Retoucher uniquement la sélection ». Vérifiez le modèle et le coût avant de confirmer : ouvrir cet outil ne lance aucune génération.',
    keywords: ['premium', 'ia', 'retouche', 'inpainting', 'sélection', 'style', 'prompt', 'openrouter'],
    guide: {
      cost: 'Premium · crédits IA', benefit: 'Explorez une autre finition ou ambiance pour présenter votre projet.',
      audience: 'Décorateurs, graphistes, vendeurs et particuliers.',
      steps: ['Ouvrez votre projet et sélectionnez un objet ou une surface si vous souhaitez une retouche ciblée.', 'Choisissez « Premium · IA cloud », décrivez votre idée et activez la sélection si nécessaire.', 'Relisez le coût affiché et confirmez pour lancer la génération.'],
    },
  },
];
