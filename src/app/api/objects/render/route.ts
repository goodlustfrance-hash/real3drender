import { join } from 'node:path';
import { requireVerifiedUser } from '@/lib/auth/session';
import { rateLimit } from '@/lib/ai-guard/rate-limiter';
import { listModelsForProvider } from '@/lib/ai-guard/provider-catalog';
import { createAiCallLogger } from '@/lib/ai-guard/ai-call-log';
import { resolveImageRenderCredentials } from '@/lib/render/image-render-provider';
import { createImageEditClient } from '@/lib/render/image-edit-core';
import { createProductRenderHandler } from '@/lib/render/product-render-handler';
import { productRenderClaim } from '@/lib/render/product-render-claim';
import { creditGate } from '@/lib/credits/credit-service';
import { consumeQuota, quotaLimit } from '@/lib/quota/quota-store';

export const runtime='nodejs';
export const POST=createProductRenderHandler({
  requireUser:requireVerifiedUser,rateLimit,resolve:resolveImageRenderCredentials,models:listModelsForProvider,
  client:provider=>createImageEditClient(provider,'PRODUCT_RENDER'),credits:creditGate,
  quota:async userId=>(await consumeQuota({userId,capability:'image-render',limit:quotaLimit('image-render', userId)})).allowed,
  claim:productRenderClaim(join(process.cwd(),'data','product-render-claims')),log:createAiCallLogger(),
});
