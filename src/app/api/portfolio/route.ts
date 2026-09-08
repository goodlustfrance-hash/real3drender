import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { createListPublishedPortfolioHandler } from "@/lib/portfolio/portfolio-handler";

export const GET = createListPublishedPortfolioHandler({ store: portfolioStore });
