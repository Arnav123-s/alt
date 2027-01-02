// Which AIs there are to ask. Without "ai" in the private settings: DeepSeek, and Muse behind "More", on one OpenCode Go plan through Hermes.
// No Kimi: the user took it out (2027-01-01).
// "opencode": true: straight through OpenCode, without Hermes (opencode.mjs): its free DeepSeek, and the same one on your plan. Those with
// "extra" are behind "More" at the end of the list on the lens (the user, 2027-01-01); a new one is one more line there.
// "plan": false next to it: nobody signed in to OpenCode on that computer, so only its free ones are there.
// "ai": "own" (made by setup.mjs): the AI you signed in to in Hermes, called "aiName". More of them go in "models":
// [{ "id": "gpt", "name": "ChatGPT", "model": "provider:model" }], and one that may be used a few times a day in
// "strong": { "name": "...", "model": "provider:model", "perDay": 10 }.
export function minds(config = {}) {
  const more = (config.models ?? []).filter((m) => /^[a-z0-9-]{1,30}$/.test(m.id ?? '') && m.name && m.model), full = (model) => (model.includes(':') ? model : `opencode-go:${model}`);
  const best = (b, id, name) => ({ id, name: b.name ?? name, about: 'The strongest, and it draws', model: full(b.model), effort: b.effort, perDay: b.perDay });
  if (config.ai === 'own') return { first: { id: 'own', name: config.aiName ?? 'My AI', about: 'Your own AI', effort: '' }, more, strong: config.strong?.model ? best({ effort: '', perDay: 30, ...config.strong }, 'strong', 'Strong') : null };
  if (config.opencode === true && config.plan === false) { const all = minds({ ...config, plan: true }); return { first: all.first, more: all.more.filter((m) => m.via !== 'opencode' || m.free), strong: null }; }
  if (config.opencode === true) return {
    first: { id: 'deepseek', name: 'DeepSeek', about: 'Free, for everyday', via: 'opencode', model: 'opencode/deepseek-v4.1-flash-free', effort: 'max', small: 'low', free: true }, more: [...more,
      { id: 'muse', name: 'Muse', about: 'Free and very quick', via: 'opencode', model: 'opencode/muse-ember-1.1-free', effort: 'high', free: true, extra: true },
      { id: 'muse-paid', name: 'Muse paid', about: 'On your plan', via: 'opencode', model: 'opencode-go/muse-ember-1.1', effort: 'high', extra: true }],
    strong: { id: 'deepseek-paid', name: 'DeepSeek paid', about: 'On your plan, and it draws', via: 'opencode', model: 'opencode-go/deepseek-v4.1-flash', effort: 'max', perDay: config.strong?.perDay ?? 100 },
  };
  return {
    first: { id: 'deepseek', name: 'DeepSeek', about: 'On your plan, for everyday', model: 'opencode-go:deepseek-v4.1-flash', effort: 'high' },
    more: [...more, { id: 'muse', name: 'Muse', about: 'On your plan, very quick', model: 'opencode-go:muse-ember-1.1', effort: 'high', extra: true }],
    strong: best({ model: 'deepseek-v4.1-flash', effort: 'max', perDay: 30, ...config.strong }, 'deepseek-paid', 'DeepSeek strong'),
  };
}
