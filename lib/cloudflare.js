// Cloudflare: as duas rotas da IA a partir do núcleo (sem dependências). O Claude pago só existe na versão Vercel.
import { analyze, configBody, reader } from './core.js';
import { count, limited, panel, tag } from './uso.js';

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

export async function handleApi(request, env, ctx) {
  const E = reader(env);
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  if (path === '/api/uso') return panel(request, env);
  if (path === '/api/config') {
    const q = new URL(request.url).searchParams;
    if (q.has('v')) count(env, ctx, { t: 'abrir', de: tag(q.get('de')), novo: q.get('novo') === '1' });
    return json(200, configBody(E));
  }
  if (path === '/api/analyze') {
    if (request.method !== 'POST') return json(405, { code: 'method_not_allowed' });
    // a chave grátis é para esta página: outros sites não a podem gastar a partir do navegador
    const org = request.headers.get('origin');
    if (org && org !== new URL(request.url).origin) return json(403, { code: 'origem' });
    let body = {};
    try { body = await request.json(); } catch {}
    const ip = request.headers.get('cf-connecting-ip') || '';
    if (await limited(env, ip)) return json(429, { code: 'rate_limited' });
    const t0 = Date.now(), de = tag(body?.de);
    const end = (ok) => count(env, ctx, ok ? { t: 'analise', de, ms: Date.now() - t0 } : { t: 'erro', de });
    const [status, out] = await analyze(E, body, request.headers.get('authorization'), ip, { stream: true });
    if (!out.next) { if (status !== 400 && status !== 401) end(status === 200); return json(status, out); }
    // texto em contínuo: a página lê o JSON ainda incompleto e mostra o que já chegou
    const enc = new TextEncoder(); let first = out.first, fin;
    const life = new Promise((r) => { fin = r; }); ctx?.waitUntil?.(life);
    return new Response(new ReadableStream({
      async pull(c) {
        try {
          const t = first ?? await out.next(); first = null;
          if (t == null) { c.enqueue(enc.encode('\n#' + (out.motivo || 'SEM_FIM'))); end(true); fin(); c.close(); } else c.enqueue(enc.encode(t));
        } catch (e) { console.error('[IA] cortado', e?.message); end(false); fin(); c.error(e); }
      },
      cancel() { fin(); },
    }), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Modelo': out.model, 'X-Espera': String(out.espera) } });
  }
  return json(404, { code: 'not_found' });
}
