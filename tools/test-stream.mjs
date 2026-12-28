// Teste local do contínuo e do contador, com um Gemini falso. node tools/test-stream.mjs
import worker, { Contador } from '../worker.js';
import assert from 'node:assert';
const real = globalThis.fetch; let calls = [];
const wait = (ms, sig) => new Promise((r, j) => { const t = setTimeout(r, ms); sig?.addEventListener('abort', () => { clearTimeout(t); j(Object.assign(new Error('x'), { name: 'AbortError' })); }); });
let mode = 'parado';
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.includes('/models?')) throw new Error('não devia pedir a lista'); if (0) return Response.json({ models: ['gemini-3.5-flash', 'gemini-3.5-flash-lite'].map((n) => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] })) });
  const m = u.match(/models\/([^:]+):/)[1]; calls.push(m);
  if (m === 'gemini-3.5-flash-lite') { if (mode === '503') return new Response('cheio', { status: 503 }); await wait(9000, o.signal); }
  await wait(50, o.signal);
  const ev = ['{"palavra":"Café', ' é bom",', '"vago":false}'].map((t) => 'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] }) + '\r\n\r\n').join('');
  const b = new TextEncoder().encode(ev); // corta a meio de um acento de propósito
  return new Response(new ReadableStream({ start(c) { for (let i = 0; i < b.length; i += 7) c.enqueue(b.slice(i, i + 7)); c.close(); } }));
};
const mem = new Map(), storage = { get: async (k) => structuredClone(mem.get(k)), put: async (k, v) => { mem.set(k, structuredClone(v)); }, list: async ({ prefix }) => new Map([...mem].filter(([k]) => k.startsWith(prefix))) };
const obj = new Contador({ storage });
const env = { GEMINI_API_KEY: 'falsa', PAINEL_KEY: 'segredo-de-teste', USO: { idFromName: () => 1, get: () => ({ fetch: (u, o) => obj.fetch(new Request(u, o)) }) } };
const ps = [], ctx = { waitUntil: (p) => ps.push(p) };
const post = (p, b) => worker.fetch(new Request('https://t.test' + p, { method: 'POST', body: JSON.stringify(b) }), env, ctx);
const ask = async () => { const t = Date.now(), r = await post('/api/analyze', { prompt: 'x'.repeat(40), stream: true, de: 'Grupo-A!' }); return [Date.now() - t, r.headers.get('x-modelo'), JSON.parse((await r.text()).replace(/\n#\w+$/, ''))]; };
let r = await ask(); console.log('1.º pedido (modelo parado):', r); assert(r[0] < 3700 && r[1] === 'gemini-3.5-flash' && r[2].palavra === 'Café é bom');
mode = '503'; r = await ask(); console.log('2.º pedido (503 passa logo ao seguinte):', r); assert(r[0] < 400);
await worker.fetch(new Request('https://t.test/api/config?v=1&de=grupo-a&novo=1'), env, ctx); await Promise.all(ps);
assert.equal((await post('/api/uso', { chave: 'errada' })).status, 401);
const u = await (await post('/api/uso', { chave: 'segredo-de-teste' })).json(); console.log('contador:', JSON.stringify(u));
assert(u.links['grupo-a'].analise === 2 && u.links['grupo-a'].novo === 1 && u.days[0].abrir === 1);
for (let i = 0; i < 10; i++) await post('/api/uso', { chave: 'x' }); assert.equal((await post('/api/uso', { chave: 'segredo-de-teste' })).status, 429);
delete env.PAINEL_KEY; assert.equal((await post('/api/uso', { chave: '' })).status, 503);
// limite por ligação e origem
const deIp = (h) => worker.fetch(new Request('https://t.test/api/analyze', { method: 'POST', headers: h, body: JSON.stringify({ prompt: 'oi' }) }), env, ctx);
assert.equal((await deIp({ origin: 'https://outro.site' })).status, 403);
const st = []; for (let i = 0; i < 42; i++) st.push((await deIp({ 'cf-connecting-ip': '1.2.3.4' })).status);
assert(st.slice(0, 40).every((x) => x === 400) && st[40] === 429); assert.equal((await deIp({ 'cf-connecting-ip': '5.6.7.8' })).status, 400);
assert(![...mem.keys(), JSON.stringify([...mem.values()])].join().includes('1.2.3.4'), 'o IP não pode ficar gravado');
console.log('tudo certo'); globalThis.fetch = real; process.exit(0);
