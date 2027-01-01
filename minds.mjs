// Which AIs there are to ask. Without "ai" in the private settings: Muse, DeepSeek and Kimi, all on one OpenCode Go plan.
// "ai": "own" (made by setup.mjs): the AI you signed in to in Hermes, called "aiName". More of them go in "models":
// [{ "id": "gpt", "name": "ChatGPT", "model": "provider:model" }], and one that may be used a few times a day in
// "strong": { "name": "...", "model": "provider:model", "perDay": 10 }.
export function minds(config = {}) {
  const more = (config.models ?? []).filter((m) => /^[a-z0-9-]{1,30}$/.test(m.id ?? '') && m.name && m.model), full = (model) => (model.includes(':') ? model : `opencode-go:${model}`);
  const best = (b, id, name) => ({ id, name: b.name ?? name, about: 'The strongest, and it draws', model: full(b.model), effort: b.effort, perDay: b.perDay });
  if (config.ai === 'own') return { first: { id: 'own', name: config.aiName ?? 'My AI', about: 'Your own AI', effort: '' }, more, strong: config.strong?.model ? best({ effort: '', perDay: 30, ...config.strong }, 'strong', 'Strong') : null };
  return {
    first: { id: 'muse', name: 'Muse', about: 'Quick, for everyday', effort: 'high' },
    more: [{ id: 'deepseek', name: 'DeepSeek', about: 'Thinks longer', model: 'opencode-go:deepseek-v4.1-flash', effort: 'max' }, ...more],
    strong: best({ model: 'kimi-k3.1-pro', effort: 'high', perDay: 30, ...config.strong }, 'kimi', 'Kimi'),
  };
}
