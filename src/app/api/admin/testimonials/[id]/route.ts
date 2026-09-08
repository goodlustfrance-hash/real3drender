import { requireAdmin } from "@/lib/auth/session";
import { testimonialStore } from "@/lib/testimonials/testimonial-store";
import { createDeleteTestimonialHandler, createUpdateTestimonialHandler } from "@/lib/testimonials/testimonial-handler";

export const PATCH = createUpdateTestimonialHandler({ requireAdmin, store: testimonialStore });
export const DELETE = createDeleteTestimonialHandler({ requireAdmin, store: testimonialStore });
