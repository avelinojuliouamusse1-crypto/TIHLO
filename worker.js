// Cloudflare Workers · /api/* vai para a IA; o resto são os ficheiros do site.
import { handleApi } from './lib/cloudflare.js';
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/')) return handleApi(request, env);
    return env.ASSETS.fetch(request);
  },
};
