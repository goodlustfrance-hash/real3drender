import { requireAdmin } from "@/lib/auth/session";
import { testimonialStore } from "@/lib/testimonials/testimonial-store";
import { createServeTestimonialImageHandler } from "@/lib/testimonials/testimonial-handler";

export const GET = createServeTestimonialImageHandler({ requireAdmin, store: testimonialStore });
