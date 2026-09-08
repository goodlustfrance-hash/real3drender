import { requireAdmin } from "@/lib/auth/session";
import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { createServePortfolioMediaHandler } from "@/lib/portfolio/portfolio-handler";

export const GET = createServePortfolioMediaHandler({ requireAdmin, store: portfolioStore });
