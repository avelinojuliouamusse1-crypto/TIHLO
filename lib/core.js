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
  // 1.º o Flash mais recente; 2.º o Flash-Lite mais recente (mais rápido e menos procurado); depois os outros
  const lite = sorted.find((n) => /lite/.test(n) && !/preview/.test(n));
  geminiList = [...new Set([sorted[0], lite, ...sorted].filter(Boolean))].slice(0, 4);
  return geminiList;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Menos raciocínio = resposta muito mais rápida. Gemini 2.x usa thinkingBudget; Gemini 3+ usa thinkingLevel.
// GEMINI_THINKING: minimal (por omissão, o mais rápido), low, medium, high, ou off (o modelo decide; mais lento).
const thinkingFor = (E, model) => {
  if ((E('GEMINI_THINKING') || '').toLowerCase() === 'off') return null;
  const v = parseFloat(model.slice(7));
  if (v >= 3) return { thinkingLevel: (E('GEMINI_THINKING') || 'minimal').toLowerCase() };
  if (v >= 2.5) return { thinkingBudget: 0 };
  return null;
};
async function geminiOnce(key, model, prompt, thinking) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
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
async function gemini(E, prompt) {
  const key = E('GEMINI_API_KEY');
  const models = await geminiModels(E, key);
  let last = null;
  for (const model of models) {
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const t0 = Date.now();
      let think = thinkingFor(E, model);
      try {
        let text;
        try { text = await geminiOnce(key, model, prompt, think); }
        catch (e) {
          if (e.code !== 'no_thinking_cfg') throw e;
          // o modelo não aceita "minimal": tenta "low"; se nem isso, sem configuração
          think = think?.thinkingLevel && think.thinkingLevel !== 'low' ? { thinkingLevel: 'low' } : null;
          try { text = await geminiOnce(key, model, prompt, think); }
          catch (e2) { if (e2.code !== 'no_thinking_cfg') throw e2; think = null; text = await geminiOnce(key, model, prompt, null); }
        }
        console.log('[IA] ok gemini', model, JSON.stringify(think), (Date.now() - t0) + 'ms');
        return { text, provider: 'gemini', model };
      }
      catch (e) {
        last = e;
        console.error('[IA] gemini', model, e.code, e.message);
        if (e.code === 'bad_key' || e.code === 'refused') throw e;
        // sobrecarregado (503) ou no limite (429): passa logo ao modelo seguinte, que costuma estar livre.
        // Só volta a tentar o mesmo modelo se for o último da lista.
        if (e.code !== 'busy' || tentativa === 1 || model !== models[models.length - 1]) break;
        await wait(800);
      }
    }
  }
  if (last?.code === 'busy') throw new AIError('ai_busy', last.message);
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
  try {
    const { text } = await generate(E, prompt, tier, extra);
    return [200, { text }];
  } catch (e) {
    const code = e?.code || 'server_error';
    return [{ ai_not_configured: 503, rate_limited: 429, ai_busy: 503, refused: 422 }[code] || 502, { code }];
  }
}
