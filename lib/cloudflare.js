// Cloudflare: as duas rotas da IA a partir do núcleo (sem dependências). O Claude pago só existe na versão Vercel.
import { analyze, configBody, reader } from './core.js';

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

export async function handleApi(request, env) {
  const E = reader(env);
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  if (path === '/api/config') return json(200, configBody(E));
  if (path === '/api/analyze') {
    if (request.method !== 'POST') return json(405, { code: 'method_not_allowed' });
    let body = {};
    try { body = await request.json(); } catch {}
    const ip = request.headers.get('cf-connecting-ip') || '';
    const [status, out] = await analyze(E, body, request.headers.get('authorization'), ip);
    return json(status, out);
  }
  return json(404, { code: 'not_found' });
}
