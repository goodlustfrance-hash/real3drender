import { testimonialStore } from "@/lib/testimonials/testimonial-store";
import { createListApprovedTestimonialsHandler } from "@/lib/testimonials/testimonial-handler";

export const GET = createListApprovedTestimonialsHandler({ store: testimonialStore });
