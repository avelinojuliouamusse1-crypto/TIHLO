// POST /api/analyze — envia um pedido à IA e devolve o texto.
// Quem não tem conta faz poucas análises por dia; o plano e os números exigem conta.
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import { generate, providers } from './_ai.js';

const ANON_CALLS = Number(process.env.ANON_DAILY_CALLS || 9);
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
  if (!providers().length) return res.status(503).json({ code: 'ai_not_configured' });

  const { prompt, tier, kind } = req.body || {};
  if (typeof prompt !== 'string' || prompt.length < 20 || prompt.length > 24000) {
    return res.status(400).json({ code: 'bad_request' });
  }

  let user = null;
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (token && sb) user = (await sb.auth.getUser(token)).data?.user || null;
  if (kind === 'plan' && !user) return res.status(401).json({ code: 'login_required' });

  if (sb) {
    const { data: allowed, error } = await sb.rpc('bump_usage', {
      p_key: user ? 'u:' + user.id : ipKey(req),
      p_limit: user ? USER_CALLS : ANON_CALLS,
    });
    if (error) console.error('bump_usage', error.message);
    else if (!allowed) return res.status(429).json({ code: user ? 'daily_limit' : 'anon_limit' });
  }

  try {
    const { text, provider } = await generate(prompt, tier);
    res.setHeader('X-AI-Provider', provider);
    return res.status(200).json({ text });
  } catch (e) {
    const code = e?.code || 'server_error';
    const status = { ai_not_configured: 503, rate_limited: 429, refused: 422 }[code] || 502;
    return res.status(status).json({ code });
  }
}
