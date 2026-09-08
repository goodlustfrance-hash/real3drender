import { requireAdmin } from "@/lib/auth/session";
import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { createDeletePortfolioHandler, createUpdatePortfolioHandler } from "@/lib/portfolio/portfolio-handler";

export const PATCH = createUpdatePortfolioHandler({ requireAdmin, store: portfolioStore });
export const DELETE = createDeletePortfolioHandler({ requireAdmin, store: portfolioStore });
