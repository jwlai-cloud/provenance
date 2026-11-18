// Forge wiring for the live evals (logic and tests in liveApp.js). Set the secret once:
// forge variables set --encrypt EVAL_TOKEN <random>
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import { evidenceAgentConfig } from '../evidence.js';
import { scenarios } from './scenarios.js';
import { liveEvalApp } from './liveApp.js';

const app = liveEvalApp({ scenarios, config: evidenceAgentConfig({}), store: kvs, queue: new Queue({ key: 'live-evals' }), model: chat });
export const liveEvals = (req) => app.trigger(req); // ?scenario=n&start=<nonce> queues; ?scenario=n polls
export const liveEvalsRun = (event) => app.consumer(event);
