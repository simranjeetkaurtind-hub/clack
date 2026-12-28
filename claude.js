// Asks Claude for drawing commands. The rules are the app's own and stay on the server, so a signed-in person can only ask for drawings.
const Anthropic = require('@anthropic-ai/sdk');
require('./public/app/engine.js');
require('./public/app/ai.js');

const RULES = globalThis.Clack.RULES;
const LIMIT = { perMinute: 60, atOnce: 3 };

function drawer(env) {
  if (!env.ANTHROPIC_API_KEY) return null;
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1 });
  // Live speech needs the fastest model. Written instructions for a whole page need the careful one.
  const live = env.CLACK_LIVE_MODEL || 'claude-haiku-5-5', careful = env.CLACK_CAREFUL_MODEL || 'claude-opus-5-6';
  const people = new Map();

  function enter(email) {
    const now = Date.now(), p = people.get(email) || { times: [], open: 0 };
    p.times = p.times.filter((t) => now - t < 60000);
    if (p.times.length >= LIMIT.perMinute || p.open >= LIMIT.atOnce) return null;
    p.times.push(now); p.open++; people.set(email, p);
    return () => { p.open--; if (!p.open && !p.times.some((t) => Date.now() - t < 60000)) people.delete(email); };
  }

  return {
    enter,
    async draw({ page, isCareful, signal, onText }) {
      const system = [{ type: 'text', text: RULES, cache_control: { type: 'ephemeral' } }], messages = [{ role: 'user', content: page }];
      const stream = isCareful
        ? client.beta.messages.stream({ model: careful, max_tokens: 64000, output_config: { effort: 'medium' }, system, messages, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal })
        : client.messages.stream({ model: live, max_tokens: 8000, output_config: { effort: 'low' }, system, messages }, { signal });
      stream.on('text', onText);
      const { stop_reason: stop } = await stream.finalMessage();
      if (stop === 'refusal') throw new Error('Claude declined');
    },
    status: (error) => (error instanceof Anthropic.RateLimitError ? 429 : error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError ? 503 : 502),
  };
}
module.exports = { drawer };
