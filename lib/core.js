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
let geminiModel = null;
async function geminiFind(E, key) {
  if (E('GEMINI_MODEL')) return E('GEMINI_MODEL');
  if (geminiModel) return geminiModel;
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
  if (r.status === 400 || r.status === 401 || r.status === 403) throw new AIError('bad_key', 'Gemini: chave inválida');
  if (!r.ok) throw new AIError('ai_error', 'Gemini models ' + r.status);
  const names = ((await r.json()).models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => /^gemini-[\d.]+-flash/.test(n) && !/image|tts|audio|live|embed|thinking|exp/.test(n))
    .sort((a, b) => parseFloat(b.slice(7)) - parseFloat(a.slice(7)));
  if (!names.length) throw new AIError('ai_error', 'Gemini: nenhum modelo Flash disponível');
  // Prefere o Flash estável mais recente (sem "preview" nem "lite").
  geminiModel = pick(names, [/^gemini-[\d.]+-flash$/, /^gemini-[\d.]+-flash-\d+$/, /^gemini-[\d.]+-flash(?!.*preview)/, /./]);
  return geminiModel;
}
async function gemini(E, prompt) {
  const key = E('GEMINI_API_KEY');
  const model = await geminiFind(E, key);
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.4, maxOutputTokens: 8192 },
    }),
  });
  if (r.status === 429) throw new AIError('rate_limited', 'Gemini: limite atingido');
  if (r.status === 400 || r.status === 401 || r.status === 403) {
    const t = await r.text();
    throw new AIError(/API key|PERMISSION|location/i.test(t) ? 'bad_key' : 'ai_error', 'Gemini ' + r.status + ': ' + t.slice(0, 200));
  }
  if (r.status === 404) { geminiModel = null; throw new AIError('ai_error', 'Gemini: modelo ' + model + ' já não existe'); }
  if (!r.ok) throw new AIError('ai_error', 'Gemini ' + r.status);
  const j = await r.json();
  if (j.promptFeedback?.blockReason) throw new AIError('refused', 'Gemini recusou');
  const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (!text) throw new AIError('empty_answer');
  return { text, provider: 'gemini', model };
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
    return [{ ai_not_configured: 503, rate_limited: 429, refused: 422 }[code] || 502, { code }];
  }
}
