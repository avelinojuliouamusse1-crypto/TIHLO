// Vercel · POST /api/analyze — envia um pedido à IA e devolve o texto.
import { analyze } from '../lib/core.js';
import { E, extra } from './_ai.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ code: 'method_not_allowed' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const [status, json] = await analyze(E, req.body, req.headers.authorization, ip, extra);
  return res.status(status).json(json);
}
