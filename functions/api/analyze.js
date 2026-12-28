// Cloudflare Pages · POST /api/analyze
import { handleApi } from '../../lib/cloudflare.js';
export const onRequest = (c) => handleApi(c.request, c.env, c);
