import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, firstJSON } from '../worker/src/core.js';
import { calculate, runTool } from '../worker/src/tools.js';
import { makeEnv, fakeAI, req } from './helpers.js';

const call = async (env, path, body, opts, origin) => { const r = await handle(req(path, body, origin), env, opts); return { status: r.status, data: await r.json() }; };

test('calculator is exact and refuses code', () => {
  assert.equal(calculate('(1200*0.19)+35'), 263);
  assert.equal(calculate('2^10 - 24'), 1000);
  assert.throws(() => calculate('process.exit()'));
  assert.throws(() => calculate('1+'));
});

test('firstJSON finds the object inside prose and never evaluates', () => {
  assert.deepEqual(firstJSON('sure! {"tool":"calculator","args":{"expression":"1+1"}} done'), { tool: 'calculator', args: { expression: '1+1' } });
  assert.equal(firstJSON('no json here'), null);
});

test('agent calls a tool, feeds the result back, then answers', async () => {
  const ai = fakeAI((m, msgs, n) => (n === 1 ? '{"tool":"calculator","args":{"expression":"6*7"}}' : '{"answer":"Отговорът е 42."}'));
  const env = makeEnv(ai);
  const r = await call(env, '/api/agent', { question: 'колко е 6 по 7?' });
  assert.equal(r.status, 200);
  assert.equal(r.data.answer, 'Отговорът е 42.');
  assert.equal(r.data.steps[0].tool, 'calculator');
  assert.match(ai.calls[1].input.messages.at(-1).content, /tool_result[\s\S]*42/);
});

test('web tools only reach fixed hosts', async () => {
  const seen = [];
  const f = async (url) => { seen.push(new URL(url).host); return new Response(JSON.stringify({ query: { search: [] } }), { status: 200 }); };
  await runTool('wikipedia', { query: 'Sofia', lang: 'bg' }, f);
  await runTool('wikipedia', { query: 'x', lang: 'evil.com/' }, f);
  assert.deepEqual(seen, ['bg.wikipedia.org', 'en.wikipedia.org']);
  assert.equal((await runTool('fetch_any_url', { url: 'http://169.254.169.254' }, f)).error, 'unknown_tool:fetch_any_url');
});

test('unknown model falls back to the default; daily cap refuses further calls', async () => {
  const ai = fakeAI(() => 'hi');
  const env = makeEnv(ai, { MAX_AI_CALLS_PER_DAY: '2' });
  const a = await call(env, '/api/chat', { model: 'evil', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(a.data.model, 'm-big');
  await call(env, '/api/chat', { messages: [{ role: 'user', content: 'hi' }] });
  const c = await call(env, '/api/chat', { messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(c.status, 429);
  assert.equal(c.data.error, 'daily_limit');
});

test('compare asks 2-3 models in parallel', async () => {
  const env = makeEnv(fakeAI((m) => `answer from ${m}`));
  const r = await call(env, '/api/compare', { models: ['m-big', 'm-small'], question: 'q' });
  assert.deepEqual(r.data.results.map((x) => x.answer), ['answer from m-big', 'answer from m-small']);
});

test('job scoring keeps only known ids and clamps fit', async () => {
  const env = makeEnv(fakeAI(() => '{"results":[{"id":"a","fit":140,"why":"добро"},{"id":"zzz","fit":90}]}'));
  const r = await call(env, '/api/jobs/score', { profile: 'ITIL', jobs: [{ id: 'a', title: 'Service Manager' }] }, undefined, null);
  assert.deepEqual(r.data.results, [{ id: 'a', fit: 100, why: 'добро', gaps: '' }]);
});

test('foreign origins are refused', async () => {
  const env = makeEnv(fakeAI(() => 'x'));
  assert.equal((await call(env, '/api/status', undefined, undefined, 'https://evil.example')).status, 403);
});

test('native tool calls and empty replies are handled', async () => {
  let n = 0;
  const ai = { run: async () => { n++; if (n === 1) return { choices: [{ message: { content: '' } }] }; if (n === 2) return { choices: [{ message: { content: null, tool_calls: [{ function: { name: 'calculator', arguments: '{"expression":"2+2"}' } }] } }] }; return { choices: [{ message: { content: '{"answer":"4"}' } }] }; } };
  const env = makeEnv(ai);
  const r = await call(env, '/api/agent', { question: '2+2?' });
  assert.equal(r.data.answer, '4');
  assert.equal(r.data.steps[0].tool, 'calculator');
});

test('after the tool limit the agent is told to answer and a tool call is not shown as the answer', async () => {
  let n = 0;
  const ai = { run: async (m, input) => { n++; const last = input.messages.at(-1).content; const txt = /No more tool calls/.test(last) ? '{"answer":"done"}' : '{"tool":"calculator","args":{"expression":"1+1"}}'; return { choices: [{ message: { content: txt } }] }; } };
  const env = makeEnv(ai, { AGENT_MAX_STEPS: '2' });
  const r = await call(env, '/api/agent', { question: 'x' });
  assert.equal(r.data.answer, 'done');
  assert.equal(r.data.steps.length, 2);
});

test('complete keeps the caller system prompt and caps tokens', async () => {
  const ai = fakeAI((m, msgs) => JSON.stringify({ roles: msgs.map((x) => x.role) }));
  const env = makeEnv(ai);
  const r = await call(env, '/api/complete', { messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }], max_tokens: 99999 }, undefined, null);
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.data.text).roles, ['system', 'user']);
  assert.equal(ai.calls[0].input.max_tokens, 4000);
});

test('job search asks one fixed address with checked parameters only', async () => {
  const seen = [];
  const fetchImpl = async (u) => { seen.push(String(u)); return new Response(JSON.stringify({ data: [{ title: 'Service Manager', company: 'A', location: 'Sofia', apply_url: 'https://a.example/1', posted_at: '2026-12-30', description: 'x'.repeat(20000), secret: 1 }] })); };
  const env = makeEnv(fakeAI(() => ''));
  const r = await call(env, '/api/jobs/search?q=service+manager&countries=bg,CH,evil%26x&languages=en&url=https://evil.example', undefined, { fetchImpl });
  assert.equal(r.status, 200);
  assert.equal(new URL(seen[0]).origin, 'https://freehire.me');
  assert.equal(new URL(seen[0]).searchParams.get('countries'), 'bg,ch');
  assert.equal(r.data.jobs[0].text.length, 9000);
  assert.equal('secret' in r.data.jobs[0], false);
  assert.equal((await call(env, '/api/jobs/search?q=&countries=bg', undefined, { fetchImpl })).status, 502);
  assert.equal((await call(env, '/api/jobs/search?q=a&countries=bg', undefined, { fetchImpl }, 'https://evil.example')).status, 403);
});

test('BgGPT takes the visitor key, sends it to one address only and leaves the shared allowance alone', async () => {
  const seen = [], key = 'visitor-key-0123456789';
  let status = 200;
  const fetchImpl = async (u, o) => { seen.push([String(u), o]); return new Response(JSON.stringify({ choices: [{ message: { content: '<think>x</think>{"a":1}' } }] }), { status }); };
  const env = makeEnv(fakeAI(() => ''));
  const ask = async (k, origin = 'https://emillion-lab.github.io') => { const q = req('/api/bggpt', { model: 'other', messages: [{ role: 'user', content: 'U' }] }, origin); if (k) q.headers.set('X-User-BgGPT-Key', k); const r = await handle(q, env, { fetchImpl }); return { status: r.status, text: await r.text() }; };
  assert.equal((await ask('')).status, 401);
  assert.equal((await ask(key, 'https://evil.example')).status, 403);
  assert.equal(seen.length, 0);
  const good = await ask(key);
  assert.equal(good.status, 200);
  assert.equal(JSON.parse(good.text).text, '{"a":1}');
  assert.equal(seen[0][0], 'https://api.bggpt.ai/v1/chat/completions');
  assert.equal(seen[0][1].headers.authorization, `Bearer ${key}`);
  assert.equal(JSON.parse(seen[0][1].body).model, 'BgGPT-4-G4-31B');
  status = 401;
  const bad = await ask(key);
  assert.equal(bad.status, 401);
  assert.equal((good.text + bad.text).includes(key), false);
  assert.equal((await call(env, '/api/status')).data.today.aiCalls, 0);
});
