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
export const liveEvalsRun = (event) => evals.consumer(event); // the shared handler logs each scenario's cost
