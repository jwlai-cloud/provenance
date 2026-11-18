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
  const res = await chat({ messages: [{ role: 'user', content: 'go' }] });
  assert.equal(res.choices[0].message.tool_calls[0].function.name, 'record_verdict');
  assert.equal(seen[1].messages.at(-1).content, VERDICT_NUDGE);
  assert.deepEqual([res.usage.input_tokens, res.usage.output_tokens], [20, 4]); // both calls counted
});

test('no second call when the verdict was called, the reply has tool calls, or the answer was cut', async () => {
  let calls = 0;
  const base = async () => (calls++, reply({ content: 'done' }));
  await requireVerdict(base)({ messages: [{ role: 'assistant', tool_calls: verdictCall.tool_calls }] });
  await requireVerdict(async () => (calls++, reply(verdictCall)))({ messages: [] });
  await requireVerdict(async () => (calls++, { choices: [{ message: { content: 'x' }, finish_reason: 'max_tokens' }] }))({ messages: [] });
  assert.equal(calls, 3);
});

test('asks only once: a second final answer is kept', async () => {
  let calls = 0;
  const res = await requireVerdict(async () => (calls++, reply({ content: `answer ${calls}` })))({ messages: [] });
  assert.equal(calls, 2);
  assert.equal(res.choices[0].message.content, 'answer 1');
});

test('scenario 7 with the verdict turn missing (the live failure) now records the verdict and passes the app checks', async () => {
  const sc = scenarios[6];
  // The model as seen live: it skipped record_verdict. Asked again, it makes the recorded verdict call.
  const skipped = sc.recording.filter((r) => !(r.choices[0].message.tool_calls ?? []).some((t) => t.function.name === 'record_verdict'));
  const verdictTurn = sc.recording.find((r) => (r.choices[0].message.tool_calls ?? []).some((t) => t.function.name === 'record_verdict'));
  let i = 0;
  // After the verdict call it gives its final answer again (the last recorded reply).
  const model = async (req) => (req.messages.at(-1)?.content === VERDICT_NUDGE ? verdictTurn : skipped[Math.min(i++, skipped.length - 1)]);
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
