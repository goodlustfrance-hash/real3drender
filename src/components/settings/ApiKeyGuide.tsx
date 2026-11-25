"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import styles from './ApiKeyGuide.module.css';

export function ApiKeyGuide({ admin = false }: { admin?: boolean }) {
  const ui = useTranslations();
  return <section className={styles.guide} aria-label={ui("Comprendre les clés API")}>
    <p className={styles.eyebrow}>{ui("Qui utilise quelle clé ?")}</p>
    <h2>{ui(admin ? 'La clé de l’application et vos clés personnelles' : 'Votre clé, votre compte fournisseur')}</h2>
    <div className={styles.cards}>
      <article><h3>{ui("Application · clé plateforme")}</h3><p>{ui("L’administrateur l’enregistre pour le service commun. Le fournisseur facture le compte de l’application ; les clients utilisent les crédits Real3DRender selon le tarif configuré.")}</p>{admin && <a href="/admin/providers#provider-video-generation">{ui("Configurer la vidéo de l’application →")}</a>}</article>
      <article><h3>{ui("Administrateur · clé personnelle")}</h3><p>{ui("Elle sert uniquement au compte de l’administrateur connecté. Elle n’alimente pas les générations des autres clients. Le fournisseur facture le propriétaire de cette clé.")}</p></article>
      <article><h3>{ui("Client · clé personnelle")}</h3><p>{ui("Chaque client ajoute sa propre clé dans Paramètres → IA. En vidéo, il choisit « Ma clé API » : son fournisseur le facture directement, sans débit de crédits Real3DRender.")}</p><a href="/parametres?tab=ia#api-key-video-generation">{ui("Mes clés personnelles →")}</a></article>
    </div>
    <p>{ui("Une clé personnelle n’est jamais partagée avec un autre client. Pour la vidéo, le choix « Ma clé API » ou « Crédits Real3DRender » est explicite : une clé absente ne déclenche pas un appel avec l’autre facturation.")}</p>
    <details><summary>{ui("Fournisseur, modèle et clé API : que choisir ?")}</summary>
      <p><strong>{ui("Le fournisseur")}</strong>{ui(" est le service auquel vous payez l’appel, par exemple OpenRouter ou fal.ai. ")}<strong>{ui("Le modèle")}</strong>{ui(" est l’IA choisie chez ce fournisseur, par exemple Grok, Kling ou Veo. Une clé xAI directe ne fonctionne pas dans le champ OpenRouter ou fal.ai.")}</p>
      <p><strong>{ui("Vidéo :")}</strong>{ui(" OpenRouter et fal.ai sont intégrés. Choisissez un modèle « Départ + fin » pour deux images. Grok est dans les listes de modèles quand le catalogue le propose ; sa compatibilité avec deux images dépend de la version et de la passerelle.")}</p>
      <p><strong>{ui("Images :")}</strong>{ui(" OpenRouter, Google Gemini, Replicate et fal.ai sont intégrés. ")}<strong>Claude :</strong>{ui(" ses modèles produisent du texte ; ils ne sont donc pas proposés pour générer une image ou une vidéo. Ils peuvent apparaître dans les catalogues texte d’OpenRouter.")}</p>
      <p>{ui("« Tester » contrôle la connexion, sans générer de contenu. Cela ne prouve pas qu’un modèle précis est accessible ni que votre compte fournisseur dispose du solde nécessaire.")}</p>
    </details>
    {admin && <p><strong>{ui("Fournisseurs IA")}</strong>{ui(" enregistre les clés. ")}<strong>{ui("Système")}</strong>{ui(" règle les modèles par défaut, l’activation, les quotas et les tarifs ; ses champs « Clé API » modifient la même clé plateforme. Un identifiant de modèle n’est ni une adresse e-mail ni une clé API.")}</p>}
    {admin && <p><strong>{ui("Utilisateurs → IA & quotas")}</strong>{ui(" permet d’autoriser chaque source de clés, de tester les clés d’un client et de définir ses limites mensuelles. Les quotas couvrent les clés de l’application et les clés personnelles ; seuls les appels sur une clé de l’application peuvent consommer des crédits Real3DRender.")}</p>}
    <p className={styles.note}>{ui("Chaque usage conserve actuellement une clé par compte et une clé plateforme. Enregistrer un autre fournisseur pour le même usage remplace cette entrée. La vidéo peut aussi réutiliser une clé OpenRouter ou fal.ai déjà enregistrée pour un autre usage, en respectant le compte et la facturation choisis.")}</p>
  </section>;
}
