import { requireAdmin } from "@/lib/auth/session";
import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { createCreatePortfolioHandler, createListAllPortfolioHandler } from "@/lib/portfolio/portfolio-handler";

export const GET = createListAllPortfolioHandler({ requireAdmin, store: portfolioStore });
export const POST = createCreatePortfolioHandler({ requireAdmin, store: portfolioStore });
