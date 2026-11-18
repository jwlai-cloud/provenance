// Live evals (hub README, "Evals"): the static web trigger queues one scenario, a 300 s queue consumer
// runs it against the real model with this app's checks, and scripts/live-evals.sh polls.
// Results are in KVS under evals:status:<n>. Set the secret once: forge variables set --encrypt EVAL_TOKEN <random>
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import { liveEvalHandlers } from '@codegeist/agent/evals.js';
import { evidenceAgentConfig } from '../evidence.js';
import { scenarios } from './scenarios.js';
import { liveChecks } from './checks.js';
import { requireVerdict } from '../verdict.js';

const evals = liveEvalHandlers({
  agentConfig: evidenceAgentConfig({}), // tools are replaced by each scenario's fixtures
  scenarios,
  chat: requireVerdict(chat), // same model call as the app (#54)
  kvs,
  queue: new Queue({ key: 'live-evals' }),
  checks: liveChecks,
});
export const liveEvals = (req) => evals.trigger(req); // ?scenario=n&start=<nonce> queues; ?scenario=n polls
// The shared handler stores costUsd in KVS but doesn't log it, and KVS can't be read from the CLI:
// log it here so a live run's real cost can be summed from `forge logs`. Sum one line per nonce: a
// redelivered job logs its scenario's stored result again.
export const liveEvalsRun = async (event) => {
  await evals.consumer(event);
  try {
    const { evalScenario: n, nonce } = event?.body ?? {};
    const s = Number.isInteger(n) ? await kvs.get(`evals:status:${n}`) : null;
    if (s?.nonce === nonce && s.state !== 'pending') console.log(JSON.stringify({ evalCost: true, scenario: n, nonce, state: s.state, costUsd: s.costUsd ?? null, usage: s.usage ?? null }));
  } catch (e) {
    console.warn(`eval cost not logged: ${e?.message ?? e}`); // logging must never fail the job
  }
};
