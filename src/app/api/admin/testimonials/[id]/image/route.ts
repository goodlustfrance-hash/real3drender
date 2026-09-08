import { requireAdmin } from "@/lib/auth/session";
import { testimonialStore } from "@/lib/testimonials/testimonial-store";
import { createUploadTestimonialImageHandler } from "@/lib/testimonials/testimonial-handler";

export const POST = createUploadTestimonialImageHandler({ requireAdmin, store: testimonialStore });
