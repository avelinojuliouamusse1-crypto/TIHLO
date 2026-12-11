// Teste local do /api/analyze sem gastar: chave falsa → deve responder "ai_not_configured".
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'sk-ant-chave-falsa';
const { default: handler } = await import('../api/analyze.js');
const run = (body) => new Promise((ok) => {
  const res = { h: {}, setHeader(k, v) { this.h[k] = v }, status(c) { this.c = c; return this }, json(j) { ok([this.c, j]) } };
  handler({ method: 'POST', headers: {}, body }, res);
});
console.log('curto:', await run({ prompt: 'oi' }));
console.log('plano sem conta:', await run({ prompt: 'x'.repeat(40), kind: 'plan' }));
console.log('chave falsa:', await run({ prompt: 'Responde só com {"ok":true}', tier: 'quick' }));
