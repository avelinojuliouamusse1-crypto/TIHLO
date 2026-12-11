// Teste local das rotas da IA sem gastar: chaves falsas → "ai_not_configured".
// node tools/test-api.mjs
import worker from '../worker.js';
const env = { GEMINI_API_KEY: 'chave-falsa-gemini', ASSETS: { fetch: () => new Response('site') } };
const call = async (path, body) => {
  const r = await worker.fetch(new Request('https://tihlo.test' + path, body ? { method: 'POST', body: JSON.stringify(body) } : {}), env);
  return [r.status, await r.text()];
};
console.log('Cloudflare config:', await call('/api/config'));
console.log('Cloudflare página:', await call('/'));
console.log('Cloudflare curto:', await call('/api/analyze', { prompt: 'oi' }));
console.log('Cloudflare plano sem conta:', await call('/api/analyze', { prompt: 'x'.repeat(40), kind: 'plan' }));
console.log('Cloudflare chave falsa:', await call('/api/analyze', { prompt: 'Responde só com o JSON {"ok":true}' }));
console.log('Cloudflare sem chave:', await worker.fetch(new Request('https://tihlo.test/api/config'), { ASSETS: env.ASSETS }).then((r) => r.text()));

process.env.GEMINI_API_KEY = 'chave-falsa-gemini';
const { default: vercel } = await import('../api/analyze.js');
const res = await new Promise((ok) => vercel({ method: 'POST', headers: {}, body: { prompt: 'Responde só com o JSON {"ok":true}' } },
  { setHeader() {}, status(c) { this.c = c; return this; }, json(j) { ok([this.c, j]); } }));
console.log('Vercel chave falsa:', res);
