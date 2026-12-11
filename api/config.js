// Vercel · GET /api/config — diz à página o que está ligado. Só valores públicos, nunca as chaves.
import { configBody } from '../lib/core.js';
import { E, extra } from './_ai.js';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(configBody(E, extra));
}
