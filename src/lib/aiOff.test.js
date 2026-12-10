// #94: LLM_DAILY_CAP=0 is Provenance's AI-off switch. It must mean zero model calls for both agents and
// for the record summary and one-call Auditor answer, with a clear reason and no crash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScenario } from '@codegeist/agent/evals.js';
import { memoryKvs } from '@codegeist/agent/testing.js';
import { createLlm } from '@codegeist/llm';
import { readFileSync, readdirSync } from 'node:fs';
import { dailyCap, aiOff } from './cap.js';
import { evidenceAgentConfig } from '../agent/evidence.js';
import { auditorAgentConfig } from '../agent/auditor.js';
import { scenarios } from '../agent/evals/scenarios.js';
import { auditorScenarios } from '../agent/evals/auditorScenarios.js';

const off = dailyCap({ LLM_DAILY_CAP: '0' }, () => {});
const counting = () => {
  const c = async () => {
    c.calls += 1;
    throw new Error('the model must not be called when AI is off');
  };
  c.calls = 0;
  return c;
};

for (const [name, config, scenario] of [
  ['Evidence agent', evidenceAgentConfig({}), scenarios[0]],
  ['Auditor agent', auditorAgentConfig({}), auditorScenarios[0]],
]) {
  test(`AI off (LLM_DAILY_CAP=0): the ${name} makes no model call and stops at the cap`, async () => {
    const chat = counting();
    const { run } = await runScenario({ ...config, dailyCap: off }, scenario, { chat });
    assert.equal(chat.calls, 0);
    assert.equal(run.status, 'stopped');
    assert.match(run.reason, /daily cap of 0 model calls reached/);
  });
}

test('AI off: the record summary and the one-call Auditor answer use the rule-based fallback, no model call', async () => {
  const chat = counting();
  const llm = createLlm({ chat, store: memoryKvs(), dailyCap: off });
  const r = await llm({ system: 's', user: 'u', fallback: () => ({ claims: [] }) });
  assert.equal(chat.calls, 0);
  assert.equal(r.source, 'fallback');
  assert.match(r.reason, /daily cap reached/);
});

test('aiOff is true only for LLM_DAILY_CAP=0', () => {
  assert.equal(aiOff({ LLM_DAILY_CAP: '0' }), true);
  for (const v of [undefined, '', '20', 'off', '-1']) assert.equal(aiOff({ LLM_DAILY_CAP: v }), false, String(v));
});

test('every model call path is wired to the cap (record, Evidence agent, Auditor agent, live evals)', () => {
  const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(src('../record.js'), /createLlm\(\{[^}]*dailyCap: dailyCap\(\)/);
  assert.match(src('../agent/run.js'), /dailyCap: dailyCap\(\)/);
  assert.match(src('../agent/auditorRun.js'), /dailyCap: dailyCap\(\)/);
  const live = src('../agent/evals/live.js');
  assert.equal((live.match(/\.\.\.offCap\(\)/g) ?? []).length, 2, 'both eval suites stop when AI is off');
  // No other file talks to the model directly: a new caller must be added here, with its cap.
  const root = new URL('../', import.meta.url);
  const callers = readdirSync(root, { recursive: true })
    .filter((f) => f.endsWith('.js') && !f.endsWith('.test.js') && readFileSync(new URL(f, root), 'utf8').includes("from '@forge/llm'"))
    .sort();
  assert.deepEqual(callers, ['agent/auditorRun.js', 'agent/evals/live.js', 'agent/run.js', 'record.js']);
});
