// Vercel: junta o Claude (pago, opcional, pelo SDK oficial) ao núcleo grátis de lib/core.js.
import { AIError, reader } from '../lib/core.js';
export const E = reader(process.env);

// ---------- Claude (pago, opcional) ----------
let anthropic = null;
async function claude(E, prompt, tier) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  anthropic = anthropic || new Anthropic(); // lê ANTHROPIC_API_KEY
  const model = E('TIHLO_MODEL') || 'claude-opus-5-5';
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

export const extra = { claude: { key: 'ANTHROPIC_API_KEY', run: claude } };
