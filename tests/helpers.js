import { GateCore } from '../worker/src/core.js';

class Mem { constructor() { this.m = new Map(); } async get(k) { return this.m.get(k); } async put(k, v) { this.m.set(k, v); } }
export function makeEnv(ai, over = {}) {
  const env = { ALLOWED_ORIGINS: 'https://emillion-lab.github.io', MODELS: 'm-big,m-small,m-mid', MAX_AI_CALLS_PER_DAY: '50', RATE_LIMIT_PER_MINUTE: '1000', AI: ai, ...over };
  const gate = new GateCore({ storage: new Mem() }, env);
  env.GATE = { idFromName: () => 'g', get: () => ({ fetch: (r) => gate.fetch(r) }) };
  return env;
}
// fake AI: script(model, messages, n) -> string (the model's text)
export function fakeAI(script) {
  const calls = [];
  return { calls, run: async (model, input) => { calls.push({ model, input }); const t = await script(model, input.messages, calls.length); return { choices: [{ message: { content: t } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }; } };
}
export function req(path, body, origin = 'https://emillion-lab.github.io') {
  const h = { 'content-type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' };
  if (origin) h.Origin = origin;
  return new Request(`https://w.example${path}`, { method: body === undefined ? 'GET' : 'POST', headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}
