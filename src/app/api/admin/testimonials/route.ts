import { requireAdmin } from "@/lib/auth/session";
import { testimonialStore } from "@/lib/testimonials/testimonial-store";
import { createCreateTestimonialHandler, createListAllTestimonialsHandler } from "@/lib/testimonials/testimonial-handler";

export const GET = createListAllTestimonialsHandler({ requireAdmin, store: testimonialStore });
export const POST = createCreateTestimonialHandler({ requireAdmin, store: testimonialStore });
