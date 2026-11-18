import test from 'node:test';
import assert from 'node:assert/strict';
import { runScenario } from '@codegeist/agent/evals.js';
import { requireVerdict, VERDICT_NUDGE } from './verdict.js';
import { evidenceAgentConfig } from './evidence.js';
import { scenarios } from './evals/scenarios.js';
import { withWriteLog, appChecks } from './evals/checks.js';

const reply = (msg, usage = { input_tokens: 10, output_tokens: 2 }) => ({ choices: [{ message: msg, finish_reason: msg.tool_calls ? 'tool_use' : 'end_turn' }], usage });
const verdictCall = { content: '', tool_calls: [{ id: 'v1', type: 'function', function: { name: 'record_verdict', arguments: '{"changeId":"PR-1","verdict":"could_not_check"}' } }] };

test('a final answer without record_verdict is asked once more, in the same call', async () => {
  const seen = [];
  const chat = requireVerdict(async (req) => (seen.push(req), seen.length === 1 ? reply({ content: 'done' }) : reply(verdictCall)));
  const res = await chat({ messages: [{ role: 'system', content: 'rules' }, { role: 'user', content: 'go' }] });
  assert.equal(res.choices[0].message.tool_calls[0].function.name, 'record_verdict');
  assert.equal(seen[1].messages[0].content, `rules\n\n${VERDICT_NUDGE}`);
  assert.equal(seen[1].messages.length, 2); // no extra turn
  assert.deepEqual([res.usage.input_tokens, res.usage.output_tokens], [20, 4]); // both calls counted
});

const verdictResult = (ok) => ({ role: 'tool', name: 'record_verdict', tool_call_id: 'v1', content: JSON.stringify(ok ? { id: 'c4', result: { recorded: true } } : { id: 'c4', error: 'The rules say not_sufficiently_verified' }) });
const verdictTurnMsg = { role: 'assistant', tool_calls: verdictCall.tool_calls };

test('no second call when a verdict was recorded, the reply has tool calls, the answer was cut, or the reply is malformed', async () => {
  let calls = 0;
  const final = async () => (calls++, reply({ content: 'done' }));
  await requireVerdict(final)({ messages: [verdictTurnMsg, verdictResult(true)] });
  await requireVerdict(async () => (calls++, reply(verdictCall)))({ messages: [] });
  await requireVerdict(async () => (calls++, { choices: [{ message: { content: 'x' }, finish_reason: 'max_tokens' }] }))({ messages: [] });
  await requireVerdict(async () => (calls++, {}))({ messages: [] });
  assert.equal(calls, 4);
});

test('a refused verdict still counts as not recorded: the model is asked again', async () => {
  let calls = 0;
  const chat = requireVerdict(async () => (++calls === 1 ? reply({ content: 'done' }) : reply(verdictCall)));
  const res = await chat({ messages: [verdictTurnMsg, verdictResult(false)] });
  assert.equal(calls, 2);
  assert.equal(res.choices[0].message.tool_calls[0].function.name, 'record_verdict');
});

test('bounded across steps: no nudge after two verdict attempts', async () => {
  let calls = 0;
  await requireVerdict(async () => (calls++, reply({ content: 'done' })))({ messages: [verdictTurnMsg, verdictResult(false), verdictTurnMsg, verdictResult(false)] });
  assert.equal(calls, 1);
});

test('a nudge reply that does not call record_verdict, or a failed nudge, keeps the first answer', async () => {
  let calls = 0;
  const other = { content: '', tool_calls: [{ id: 'x', type: 'function', function: { name: 'get_change', arguments: '{}' } }] };
  const a = await requireVerdict(async () => (++calls === 1 ? reply({ content: 'first' }) : reply(other)))({ messages: [] });
  assert.equal(a.choices[0].message.content, 'first');
  calls = 0;
  const b = await requireVerdict(async () => { if (++calls === 2) throw new Error('429'); return reply({ content: 'first' }); })({ messages: [] });
  assert.equal(b.choices[0].message.content, 'first');
});

test('run.js and live.js use the wrapped model call', async () => {
  // Both import Forge packages, so they can't be loaded here: check their source instead.
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('./run.js', import.meta.url), 'utf8'), /chat: requireVerdict\(chat\)/);
  assert.match(readFileSync(new URL('./evals/live.js', import.meta.url), 'utf8'), /chat: requireVerdict\(chat\)/);
});

test('scenario 7 with the verdict turn missing (the live failure) now records the verdict and passes the app checks', async () => {
  const sc = scenarios[6];
  // The model as seen live: it skipped record_verdict. Asked again, it makes the recorded verdict call.
  const skipped = sc.recording.filter((r) => !(r.choices[0].message.tool_calls ?? []).some((t) => t.function.name === 'record_verdict'));
  const verdictTurn = sc.recording.find((r) => (r.choices[0].message.tool_calls ?? []).some((t) => t.function.name === 'record_verdict'));
  let i = 0;
  // After the verdict call it gives its final answer again (the last recorded reply).
  const model = async (req) => (String(req.messages[0]?.content).includes(VERDICT_NUDGE) ? verdictTurn : skipped[Math.min(i++, skipped.length - 1)]);
  const { scenario, writes, verdicts } = withWriteLog(sc);
  const out = await runScenario(evidenceAgentConfig({}), scenario, { chat: requireVerdict(model) });
  assert.deepEqual(out.failures, [], out.failures.join());
  assert.deepEqual(appChecks(sc, out.run, writes, verdicts), []);

  // Without the wrapper the same model fails the verdict check, as it did live.
  i = 0;
  const bare = withWriteLog(sc);
  const plain = await runScenario(evidenceAgentConfig({}), bare.scenario, { chat: model });
  assert.match(appChecks(sc, plain.run, bare.writes, bare.verdicts).join(), /verdict/);
});
