import { requireAdmin } from "@/lib/auth/session";
import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { createUploadPortfolioMediaHandler } from "@/lib/portfolio/portfolio-handler";

export const POST = createUploadPortfolioMediaHandler({ requireAdmin, store: portfolioStore });
