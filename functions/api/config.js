// Cloudflare Pages · GET /api/config
import { handleApi } from '../../lib/cloudflare.js';
export const onRequest = ({ request, env }) => handleApi(request, env);
