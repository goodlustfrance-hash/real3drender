import { getTranslations } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { testimonialStore } from "@/lib/testimonials/testimonial-store";
import { AdminTestimonialsManager } from "@/components/admin/AdminTestimonialsManager";

export default async function AdminTestimonialsPage() {
  const ui = await getTranslations();

  const items = await testimonialStore.listAll();
  return (
    <>
      <BackLink href="/admin" label={ui("Retour au dashboard admin")} />
      <PageHeader eyebrow={ui("Console Admin")} title={ui("Testimonials")} description={ui("Seuls les témoignages approuvés apparaissent sur la homepage.")} />
      <AdminTestimonialsManager initial={items} />
    </>
  );
}
