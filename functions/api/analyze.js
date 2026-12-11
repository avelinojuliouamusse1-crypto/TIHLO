// Cloudflare Pages · POST /api/analyze
import { handleApi } from '../../lib/cloudflare.js';
export const onRequest = ({ request, env }) => handleApi(request, env);
