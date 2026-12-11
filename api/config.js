// GET /api/config — diz à página o que está ligado. Só valores públicos, nunca as chaves.
import { providers, rounds } from './_ai.js';
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const p = providers();
  res.status(200).json({
    ai: p.length > 0,
    rounds: rounds(),
    supabaseUrl: process.env.SUPABASE_URL || null,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || null,
  });
}
