import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { testimonialStore } from "@/lib/testimonials/testimonial-store";
import { AdminTestimonialsManager } from "@/components/admin/AdminTestimonialsManager";

export default async function AdminTestimonialsPage() {
  const items = await testimonialStore.listAll();
  return (
    <>
      <BackLink href="/admin" label="Retour au dashboard admin" />
      <PageHeader eyebrow="Console Admin" title="Testimonials" description="Seuls les témoignages approuvés apparaissent sur la homepage." />
      <AdminTestimonialsManager initial={items} />
    </>
  );
}
