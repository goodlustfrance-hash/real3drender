import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { AdminMediaLibrary } from "@/components/admin/AdminMediaLibrary";
import { mediaLibraryStore } from "@/lib/media/media-library-store";

export const dynamic = "force-dynamic";

export default async function AdminMediaPage() {
  const items = await mediaLibraryStore.list();
  const used = items.filter((item) => item.usages.length > 0).length;
  return (
    <>
      <BackLink href="/admin" label="Retour au dashboard admin" />
      <PageHeader
        eyebrow="Console Admin"
        title="Médiathèque"
        description={`${items.length} médias éditoriaux réellement présents sur le serveur, dont ${used} référencés par une page. Les assets techniques du moteur 3D (modèles, textures, logo) ne sont volontairement pas administrables ici.`}
      />
      <AdminMediaLibrary initial={items} />
    </>
  );
}
