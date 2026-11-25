import { getTranslations } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { AdminMediaLibrary } from "@/components/admin/AdminMediaLibrary";
import { mediaLibraryStore } from "@/lib/media/media-library-store";

export const dynamic = "force-dynamic";

export default async function AdminMediaPage() {
  const ui = await getTranslations();

  const items = await mediaLibraryStore.list();
  const used = items.filter((item) => item.usages.length > 0).length;
  return (
    <>
      <BackLink href="/admin" label={ui("Retour au dashboard admin")} />
      <PageHeader
        eyebrow={ui("Console Admin")}
        title={ui("Médiathèque")}
        description={ui("{0} médias éditoriaux réellement présents sur le serveur, dont {1} référencés par une page. Les assets techniques du moteur 3D (modèles, textures, logo) ne sont volontairement pas administrables ici.", items.length, used)}
      />
      <AdminMediaLibrary initial={items} />
    </>
  );
}
