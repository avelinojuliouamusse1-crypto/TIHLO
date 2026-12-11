// Teste local do /api/analyze sem gastar: chaves falsas → deve responder "ai_not_configured".
process.env.GEMINI_API_KEY ||= 'chave-falsa-gemini';
process.env.GROQ_API_KEY ||= 'chave-falsa-groq';
const { default: handler } = await import('../api/analyze.js');
const { default: config } = await import('../api/config.js');
const run = (h, body) => new Promise((ok) => {
  const res = { h: {}, setHeader(k, v) { this.h[k] = v }, status(c) { this.c = c; return this }, json(j) { ok([this.c, j]) } };
  h({ method: 'POST', headers: {}, body }, res);
});
console.log('config:', await run(config, {}));
console.log('curto:', await run(handler, { prompt: 'oi' }));
console.log('plano sem conta:', await run(handler, { prompt: 'x'.repeat(40), kind: 'plan' }));
console.log('chaves falsas:', await run(handler, { prompt: 'Responde só com o JSON {"ok":true}', tier: 'quick' }));
