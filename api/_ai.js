// Fornecedores de IA. Usa o primeiro que tiver chave; se atingir o limite, passa ao seguinte.
// Grátis: Gemini (GEMINI_API_KEY) e Groq (GROQ_API_KEY). Pago: Claude (ANTHROPIC_API_KEY).
// Os nomes dos modelos grátis mudam muito: sem GEMINI_MODEL / GROQ_MODEL, o servidor descobre-os sozinho.

const env = (k) => (process.env[k] || '').trim();
export class AIError extends Error {
  constructor(code, msg) { super(msg || code); this.code = code; }
}

const pick = (names, prefs) => {
  for (const p of prefs) { const n = names.find((x) => p.test(x)); if (n) return n; }
  return names[0];
};

// ---------- Google Gemini (plano grátis) ----------
let geminiModel = null;
async function geminiFind(key) {
  if (env('GEMINI_MODEL')) return env('GEMINI_MODEL');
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
async function gemini(prompt) {
  const key = env('GEMINI_API_KEY');
  const model = await geminiFind(key);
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
async function groqFind(key) {
  if (env('GROQ_MODEL')) return env('GROQ_MODEL');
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
async function groq(prompt) {
  const key = env('GROQ_API_KEY');
  const model = await groqFind(key);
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

// ---------- Claude (pago, opcional) ----------
let anthropic = null;
async function claude(prompt, tier) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  anthropic = anthropic || new Anthropic(); // lê ANTHROPIC_API_KEY
  const model = env('TIHLO_MODEL') || 'claude-opus-5-5';
  const fallback = /^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5)/.test(model);
  const params = {
    model, max_tokens: 16000,
    output_config: { effort: tier === 'quick' ? 'low' : 'medium' },
    messages: [{ role: 'user', content: prompt }],
  };
  try {
    const res = fallback
      ? await anthropic.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : await anthropic.messages.create(params);
    if (res.stop_reason === 'refusal') throw new AIError('refused');
    const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (!text) throw new AIError('empty_answer');
    return { text, provider: 'claude', model };
  } catch (e) {
    if (e instanceof AIError) throw e;
    if (e instanceof Anthropic.RateLimitError) throw new AIError('rate_limited', 'Claude: limite');
    if (e instanceof Anthropic.AuthenticationError) throw new AIError('bad_key', 'Claude: chave inválida');
    throw new AIError('ai_error', 'Claude: ' + (e?.message || e));
  }
}

const ALL = { gemini: { key: 'GEMINI_API_KEY', run: gemini, free: true }, groq: { key: 'GROQ_API_KEY', run: groq, free: true }, claude: { key: 'ANTHROPIC_API_KEY', run: claude, free: false } };

// Ordem: AI_PROVIDERS="gemini,groq,claude" (por omissão), só os que têm chave.
export function providers() {
  const order = (env('AI_PROVIDERS') || 'gemini,groq,claude').split(',').map((s) => s.trim().toLowerCase());
  return order.filter((p) => ALL[p] && env(ALL[p].key));
}
// Modelos grátis: 1 rodada por análise, para o limite diário render. Claude: 3 rodadas.
export const rounds = () => Number(env('AI_ROUNDS')) || (ALL[providers()[0]]?.free ? 1 : 3);

export async function generate(prompt, tier) {
  const list = providers();
  if (!list.length) throw new AIError('ai_not_configured');
  let last = null;
  for (const p of list) {
    try { return await ALL[p].run(prompt, tier); }
    catch (e) {
      last = e instanceof AIError ? e : new AIError('ai_error', String(e?.message || e));
      console.error('[IA]', p, last.code, last.message);
      // limite, chave errada ou erro: tenta o seguinte. Recusa: não insiste.
      if (last.code === 'refused') break;
    }
  }
  if (last?.code === 'bad_key') throw new AIError('ai_not_configured', last.message);
  throw last;
}
