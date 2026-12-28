// TIHLO · núcleo do servidor, sem dependências: corre no Vercel (Node) e no Cloudflare (Workers/Pages).
// IA grátis: Gemini (GEMINI_API_KEY) e Groq (GROQ_API_KEY). O Claude (pago) é ligado de fora com extra.claude.
// Os nomes dos modelos grátis mudam muito: sem GEMINI_MODEL / GROQ_MODEL, o servidor descobre-os sozinho.

export class AIError extends Error {
  constructor(code, msg) { super(msg || code); this.code = code; }
}
const pick = (names, prefs) => {
  for (const p of prefs) { const n = names.find((x) => p.test(x)); if (n) return n; }
  return names[0];
};
// E(k) lê uma variável do ambiente (process.env no Vercel, env no Cloudflare)
export const reader = (obj) => (k) => String((obj && obj[k]) || '').trim();

// ---------- Google Gemini (plano grátis) ----------
// Os modelos grátis ficam muitas vezes sobrecarregados (503) ou no limite (429):
// tenta de novo uma vez e depois passa ao Flash seguinte.
let geminiList = null;
// Pedir a lista ao Google chega a demorar 10 s: começa pelos modelos conhecidos e só a pede se todos falharem.
const CONHECIDOS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest'];
async function geminiModels(E, key) {
  if (E('GEMINI_MODEL')) return E('GEMINI_MODEL').split(',').map((x) => x.trim()).filter(Boolean);
  if (geminiList) return geminiList;
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
  if (r.status === 400 || r.status === 401 || r.status === 403) throw new AIError('bad_key', 'Gemini: chave inválida');
  if (!r.ok) throw new AIError('ai_error', 'Gemini models ' + r.status);
  const names = ((await r.json()).models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => /^gemini-[\d.]+-flash/.test(n) && !/image|tts|audio|live|embed|thinking|exp/.test(n));
  if (!names.length) throw new AIError('ai_error', 'Gemini: nenhum modelo Flash disponível');
  const ver = (n) => parseFloat(n.slice(7));
  const rank = (n) => (/preview/.test(n) ? 2 : 0) + (/lite/.test(n) ? 1 : 0); // estável primeiro, lite depois
  const sorted = names.sort((a, b) => rank(a) - rank(b) || ver(b) - ver(a));
  // 1.º o Flash-Lite mais recente (responde mais depressa e está menos cheio); 2.º o Flash mais recente; depois os outros
  const lite = sorted.find((n) => /lite/.test(n) && !/preview/.test(n));
  geminiList = [...new Set([lite, sorted[0], ...sorted].filter(Boolean))].slice(0, 4);
  return geminiList;
}
// Menos raciocínio = resposta muito mais rápida. Gemini 2.x usa thinkingBudget; Gemini 3+ usa thinkingLevel.
// GEMINI_THINKING: minimal (por omissão, o mais rápido), low, medium, high, ou off (o modelo decide; mais lento).
const thinkingFor = (E, model) => {
  if ((E('GEMINI_THINKING') || '').toLowerCase() === 'off') return null;
  const v = parseFloat(model.slice(7));
  if (v >= 3) return { thinkingLevel: (E('GEMINI_THINKING') || 'minimal').toLowerCase() };
  if (v >= 2.5) return { thinkingBudget: 0 };
  return null;
};
async function geminiOnce(key, model, prompt, thinking, signal) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.4, maxOutputTokens: 8192, ...(thinking ? { thinkingConfig: thinking } : {}) },
    }),
  });
  if (r.ok) {
    const j = await r.json();
    if (j.promptFeedback?.blockReason) throw new AIError('refused', 'Gemini recusou');
    const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    if (!text) throw new AIError('empty_answer', 'Gemini: resposta vazia (' + model + ')');
    return text;
  }
  const t = (await r.text()).slice(0, 300);
  if (r.status === 429) throw new AIError('rate_limited', 'Gemini 429 ' + model + ': ' + t);
  if (r.status === 503 || r.status === 500 || r.status === 504) throw new AIError('busy', 'Gemini ' + r.status + ' ' + model + ': ' + t);
  if (r.status === 404) throw new AIError('busy', 'Gemini 404 ' + model);
  if (r.status === 401 || r.status === 403 || (r.status === 400 && /API key|PERMISSION|location/i.test(t))) throw new AIError('bad_key', 'Gemini ' + r.status + ': ' + t);
  if (r.status === 400 && thinking && /think/i.test(t)) throw new AIError('no_thinking_cfg', t);
  throw new AIError('ai_error', 'Gemini ' + r.status + ' ' + model + ': ' + t);
}
// Nível de raciocínio que cada modelo aceita (aprende à primeira recusa, para não repetir a ida e volta).
const thinkOK = new Map();
async function geminiAttempt(E, key, model, prompt, signal) {
  const t0 = Date.now();
  let think = thinkOK.has(model) ? thinkOK.get(model) : thinkingFor(E, model);
  for (;;) {
    try {
      const text = await geminiOnce(key, model, prompt, think, signal);
      thinkOK.set(model, think);
      console.log('[IA] ok gemini', model, JSON.stringify(think), (Date.now() - t0) + 'ms');
      return { text, provider: 'gemini', model };
    } catch (e) {
      if (e.code !== 'no_thinking_cfg') throw e;
      // "minimal" recusado → "low"; "low" recusado → sem configuração
      think = think?.thinkingLevel && think.thinkingLevel !== 'low' ? { thinkingLevel: 'low' } : null;
      thinkOK.set(model, think);
    }
  }
}
// Modelos que perderam a corrida há pouco: ficam para segundo durante 10 minutos.
const slow = new Map();
const byspeed = (models) => {
  const [a, b, ...rest] = models;
  return b && (slow.get(a) || 0) > Date.now() && !((slow.get(b) || 0) > Date.now()) ? [b, a, ...rest] : models;
};
const markSlow = (m) => slow.set(m, Date.now() + 600e3);

// ---------- Gemini em contínuo ----------
// O texto segue para a página à medida que é escrito. A corrida decide-se pela primeira palavra, não pela resposta inteira.
async function streamOpen(E, key, model, prompt, signal) {
  let think = thinkOK.has(model) ? thinkOK.get(model) : thinkingFor(E, model);
  for (;;) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.4, maxOutputTokens: 8192, ...(think ? { thinkingConfig: think } : {}) },
      }),
    });
    if (!r.ok) {
      const t = (await r.text()).slice(0, 300);
      if (r.status === 400 && think && /think/i.test(t)) {
        think = think.thinkingLevel && think.thinkingLevel !== 'low' ? { thinkingLevel: 'low' } : null;
        thinkOK.set(model, think); continue;
      }
      if (r.status === 401 || r.status === 403 || (r.status === 400 && /API key|PERMISSION|location/i.test(t))) throw new AIError('bad_key', 'Gemini ' + r.status);
      throw new AIError(r.status === 429 ? 'rate_limited' : r.status >= 500 || r.status === 404 ? 'busy' : 'ai_error', 'Gemini ' + r.status + ' ' + model + ': ' + t);
    }
    thinkOK.set(model, think);
    const rd = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = ''; const o = { model, motivo: '' };
    // devolve o próximo pedaço de texto, ou null no fim
    const next = async () => {
      for (;;) {
        const i = buf.search(/\r?\n/);
        if (i >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i).replace(/^\r?\n/, '');
          if (!line.startsWith('data:')) continue;
          const j = JSON.parse(line.slice(5));
          if (j.error) { console.error('[IA] a meio', model, j.error.code, j.error.message); o.motivo = 'ERRO_' + j.error.code; return null; }
          if (j.promptFeedback?.blockReason) throw new AIError('refused', 'Gemini recusou');
          if (j.candidates?.[0]?.finishReason) o.motivo = j.candidates[0].finishReason;
          const t = (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
          if (t) return t;
          continue;
        }
        const { done, value } = await rd.read();
        if (done) { if (!buf.trim()) return null; buf += '\n'; continue; }
        buf += value;
      }
    };
    const first = await next();
    if (first == null) throw new AIError('empty_answer', 'Gemini: resposta vazia (' + model + ')');
    return Object.assign(o, { first, next });
  }
}
// Começa pelo Flash-Lite. Se a 1.ª palavra demorar, abre outro modelo a cada HEDGE ms (até 3) e fica com o primeiro a responder.
export async function geminiStream(E, prompt) {
  const key = E('GEMINI_API_KEY');
  if (E('GEMINI_MODEL') || geminiList) return race(E, key, await geminiModels(E, key), prompt);
  try { return await race(E, key, CONHECIDOS, prompt); }
  catch (e) { if (e.code === 'bad_key' || e.code === 'refused' || e.code === 'rate_limited') throw e; return race(E, key, await geminiModels(E, key), prompt); }
}
async function race(E, key, models, prompt) {
  const list = models.slice(0, 3);
  const HEDGE = Number(E('GEMINI_HEDGE_MS') || 3000), t0 = Date.now(), ctl = [];
  const win = await new Promise((resolve, reject) => {
    let next = 0, pending = 0, timer = null, over = false;
    const start = () => {
      clearTimeout(timer);
      if (over || next >= list.length) return;
      const n = next++, m = list[n]; ctl[n] = new AbortController(); pending++;
      if (next < list.length) timer = setTimeout(start, HEDGE);
      streamOpen(E, key, m, prompt, ctl[n].signal).then((o) => {
        if (over) return; over = true; clearTimeout(timer);
        ctl.forEach((c, k) => { if (k !== n) c.abort(); }); resolve(o);
      }, (e) => {
        if (over) return;
        console.error('[IA] gemini', m, e.code || e.name, e.message);
        pending--;
        if (e.code === 'bad_key' || e.code === 'refused') { over = true; clearTimeout(timer); return reject(e); }
        if (next < list.length) start(); else if (!pending) { over = true; reject(e); }
      });
    };
    start();
  });
  console.log('[IA] 1.ª palavra', win.model, (Date.now() - t0) + 'ms');
  win.espera = Date.now() - t0;
  return win;
}

// Se o primeiro modelo não responder em HEDGE ms, pede o mesmo ao segundo (Flash-Lite) e fica com o que chegar primeiro.
async function gemini(E, prompt) {
  const key = E('GEMINI_API_KEY');
  const models = byspeed(E('GEMINI_MODEL') || geminiList ? await geminiModels(E, key) : CONHECIDOS);
  const HEDGE = Number(E('GEMINI_HEDGE_MS') || 5000);
  const log = (m, e) => console.error('[IA] gemini', m, e.code, e.message);
  const fatal = (e) => e.code === 'bad_key' || e.code === 'refused';
  let last = null;

  // 1.ª fase: corrida entre os dois primeiros modelos
  const [m1, m2] = models;
  const c1 = new AbortController(), c2 = new AbortController();
  try {
    const result = await new Promise((resolve, reject) => {
      let pending = 1, started2 = false, timer = null;
      const fail = (m, e) => {
        if (e?.name === 'AbortError') return;
        log(m, e); last = e;
        if (fatal(e)) return reject(e);
        if (!started2) start2();
        if (--pending === 0) reject(last);
      };
      const start2 = () => {
        if (started2 || !m2) return; started2 = true; pending++; clearTimeout(timer);
        geminiAttempt(E, key, m2, prompt, c2.signal).then((r) => { c1.abort(); markSlow(m1); resolve(r); }, (e) => fail(m2, e));
      };
      geminiAttempt(E, key, m1, prompt, c1.signal).then((r) => { clearTimeout(timer); c2.abort(); resolve(r); }, (e) => fail(m1, e));
      if (m2 && HEDGE > 0) timer = setTimeout(start2, HEDGE);
      if (!m2) pending = 1;
    });
    return result;
  } catch (e) {
    if (fatal(e)) throw e;
    last = e;
  }

  // 2.ª fase: os restantes modelos, um a um
  for (const model of models.slice(2)) {
    try { return await geminiAttempt(E, key, model, prompt); }
    catch (e) { log(model, e); last = e; if (fatal(e)) throw e; }
  }
  if (last?.code === 'busy' || last?.code === 'rate_limited') throw new AIError('ai_busy', last.message);
  throw last;
}

// ---------- Groq (plano grátis: Llama, Qwen, gpt-oss…) ----------
let groqModel = null;
async function groqFind(E, key) {
  if (E('GROQ_MODEL')) return E('GROQ_MODEL');
  if (groqModel) return groqModel;
  const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: 'Bearer ' + key } });
  if (r.status === 401 || r.status === 403) throw new AIError('bad_key', 'Groq: chave inválida');
  if (!r.ok) throw new AIError('ai_error', 'Groq models ' + r.status);
  const names = ((await r.json()).data || []).filter((m) => m.active !== false).map((m) => m.id)
    .filter((n) => !/whisper|tts|guard|vision|audio|compound|embed/i.test(n));
  if (!names.length) throw new AIError('ai_error', 'Groq: nenhum modelo disponível');
  groqModel = pick(names, [/gpt-oss-120b/, /llama-3\.3-70b/, /llama-4-maverick/, /qwen.*32b/, /llama-4-scout/, /70b/, /./]);
  return groqModel;
}
async function groq(E, prompt) {
  const key = E('GROQ_API_KEY');
  const model = await groqFind(E, key);
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify({
      model, temperature: 0.4, max_tokens: 8192,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (r.status === 429) throw new AIError('rate_limited', 'Groq: limite atingido');
  if (r.status === 401 || r.status === 403) throw new AIError('bad_key', 'Groq: chave inválida');
  if (r.status === 404) { groqModel = null; throw new AIError('ai_error', 'Groq: modelo ' + model + ' já não existe'); }
  if (!r.ok) throw new AIError('ai_error', 'Groq ' + r.status + ': ' + (await r.text()).slice(0, 200));
  const text = (await r.json()).choices?.[0]?.message?.content || '';
  if (!text) throw new AIError('empty_answer');
  return { text, provider: 'groq', model };
}


const FREE = { gemini: { key: 'GEMINI_API_KEY', run: gemini }, groq: { key: 'GROQ_API_KEY', run: groq } };

// Ordem: AI_PROVIDERS="gemini,groq,claude" (por omissão), só os que têm chave.
export function providers(E, extra = {}) {
  const all = { ...FREE, ...extra };
  return (E('AI_PROVIDERS') || 'gemini,groq,claude').split(',').map((s) => s.trim().toLowerCase())
    .filter((p) => all[p] && E(all[p].key));
}
// Modelos grátis: 1 rodada por análise, para o limite diário render. Claude: 3 rodadas.
export const rounds = (E, extra = {}) => Number(E('AI_ROUNDS')) || (providers(E, extra)[0] === 'claude' ? 3 : 1);

export async function generate(E, prompt, tier, extra = {}) {
  const all = { ...FREE, ...extra };
  const list = providers(E, extra);
  if (!list.length) throw new AIError('ai_not_configured');
  let last = null;
  for (const p of list) {
    try { return await all[p].run(E, prompt, tier); }
    catch (e) {
      last = e instanceof AIError ? e : new AIError('ai_error', String(e?.message || e));
      console.error('[IA]', p, last.code, last.message);
      if (last.code === 'refused') break; // recusa: não insiste noutro
    }
  }
  if (last?.code === 'bad_key') throw new AIError('ai_not_configured', last.message);
  throw last;
}

// ---------- Supabase por REST (sem biblioteca) ----------
const sbHeaders = (key, bearer) => {
  const h = { apikey: key, 'Content-Type': 'application/json' };
  h.Authorization = 'Bearer ' + (bearer || key);
  if (!bearer && key.startsWith('sb_')) delete h.Authorization; // chaves novas "sb_secret_…" só no apikey
  return h;
};
async function sbUser(E, token) {
  const url = E('SUPABASE_URL'), key = E('SUPABASE_ANON_KEY') || E('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key || !token) return null;
  const r = await fetch(url.replace(/\/$/, '') + '/auth/v1/user', { headers: sbHeaders(key, token) });
  if (!r.ok) return null;
  const u = await r.json();
  return u?.id ? u : null;
}
async function sbBump(E, k, limit) {
  const url = E('SUPABASE_URL'), key = E('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return true; // sem Supabase: sem contador
  const r = await fetch(url.replace(/\/$/, '') + '/rest/v1/rpc/bump_usage', {
    method: 'POST', headers: sbHeaders(key), body: JSON.stringify({ p_key: k, p_limit: limit }),
  });
  if (!r.ok) { console.error('bump_usage', r.status, (await r.text()).slice(0, 200)); return true; }
  return (await r.json()) !== false;
}
const sha = async (s) => {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
};

// ---------- as duas rotas ----------
export function configBody(E, extra = {}) {
  return {
    ai: providers(E, extra).length > 0,
    rounds: rounds(E, extra),
    supabaseUrl: E('SUPABASE_URL') || null,
    supabaseAnonKey: E('SUPABASE_ANON_KEY') || null,
  };
}
// body: o JSON do pedido; auth: o cabeçalho Authorization; ip: o IP de quem pede.
// Devolve [estado HTTP, JSON].
export async function analyze(E, body, auth, ip, extra = {}) {
  if (!providers(E, extra).length) return [503, { code: 'ai_not_configured' }];
  const { prompt, tier, kind } = body || {};
  if (typeof prompt !== 'string' || prompt.length < 20 || prompt.length > 24000) return [400, { code: 'bad_request' }];
  const user = await sbUser(E, String(auth || '').replace(/^Bearer\s+/i, ''));
  if (kind === 'plan' && !user) return [401, { code: 'login_required' }];
  const ok = await sbBump(E,
    user ? 'u:' + user.id : 'ip:' + (await sha((ip || 'sem-ip') + (E('IP_SALT') || 'tihlo'))),
    user ? Number(E('USER_DAILY_CALLS') || 150) : Number(E('ANON_DAILY_CALLS') || 9));
  if (!ok) return [429, { code: user ? 'daily_limit' : 'anon_limit' }];
  // em contínuo quando quem chama sabe ler (Cloudflare) e o Gemini é o primeiro da lista
  if (body.stream && extra.stream && providers(E, extra)[0] === 'gemini') {
    try { return [200, await geminiStream(E, prompt)]; }
    catch (e) { console.error('[IA] contínuo', e?.code, e?.message); if (e?.code === 'refused') return [422, { code: 'refused' }]; }
  }
  try {
    const { text } = await generate(E, prompt, tier, extra);
    return [200, { text }];
  } catch (e) {
    const code = e?.code || 'server_error';
    return [{ ai_not_configured: 503, rate_limited: 429, ai_busy: 503, refused: 422 }[code] || 502, { code }];
  }
}
