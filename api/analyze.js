// POST /api/analyze — envia um pedido à IA (Claude) e devolve o texto.
// Quem não tem conta faz poucas análises por dia; o plano e os números exigem conta.
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const client = new Anthropic(); // lê ANTHROPIC_API_KEY
const MODEL = process.env.TIHLO_MODEL || 'claude-opus-5-5';
// O recurso automático quando um pedido é recusado só existe nestes modelos.
const FALLBACK = /^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5)/.test(MODEL);
const ANON_CALLS = Number(process.env.ANON_DAILY_CALLS || 9);   // 3 análises (3 rodadas cada)
const USER_CALLS = Number(process.env.USER_DAILY_CALLS || 150);

const sb = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  : null;

const ipKey = (req) => {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'sem-ip';
  return 'ip:' + crypto.createHash('sha256').update(ip + (process.env.IP_SALT || 'tihlo')).digest('hex').slice(0, 32);
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ code: 'method_not_allowed' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ code: 'ai_not_configured' });

  const { prompt, tier, kind } = req.body || {};
  if (typeof prompt !== 'string' || prompt.length < 20 || prompt.length > 24000) {
    return res.status(400).json({ code: 'bad_request' });
  }

  // Quem está a pedir: conta Supabase (token) ou visitante sem conta.
  let user = null;
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (token && sb) {
    const { data } = await sb.auth.getUser(token);
    user = data?.user || null;
  }
  if (kind === 'plan' && !user) return res.status(401).json({ code: 'login_required' });

  // Limite diário, contado na base de dados.
  if (sb) {
    const { data: allowed, error } = await sb.rpc('bump_usage', {
      p_key: user ? 'u:' + user.id : ipKey(req),
      p_limit: user ? USER_CALLS : ANON_CALLS,
    });
    if (error) console.error('bump_usage', error.message);
    else if (!allowed) return res.status(429).json({ code: user ? 'daily_limit' : 'anon_limit' });
  }

  try {
    const params = {
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: tier === 'quick' ? 'low' : 'medium' },
      messages: [{ role: 'user', content: prompt }],
    };
    const response = FALLBACK
      ? await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : await client.messages.create(params);

    if (response.stop_reason === 'refusal') return res.status(422).json({ code: 'refused' });
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (!text) return res.status(502).json({ code: 'empty_answer' });
    return res.status(200).json({ text });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return res.status(429).json({ code: 'rate_limited' });
    if (err instanceof Anthropic.AuthenticationError) {
      console.error('Chave da Anthropic inválida');
      return res.status(503).json({ code: 'ai_not_configured' });
    }
    if (err instanceof Anthropic.APIError) {
      console.error('Anthropic', err.status, err.message);
      return res.status(502).json({ code: 'ai_error' });
    }
    console.error(err);
    return res.status(500).json({ code: 'server_error' });
  }
}
