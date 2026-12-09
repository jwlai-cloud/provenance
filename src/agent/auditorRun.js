// The Auditor agent on Forge (#23): Rovo's answer_audit_question starts a run and waits briefly for it;
// check_audit_answer picks up a run that took longer. Steps share the 'agent-steps' queue with the
// Evidence agent; index.js routes each job by its agent name.
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import api from '@forge/api';
import { createAgent } from '@codegeist/agent';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { deps } from './deps.js';
import { auditorAgentConfig, auditGoal, FINISHED } from './auditor.js';
export { auditResult } from './auditor.js';
import { dailyCap } from '../lib/cap.js';

export const auditor = createAgent({
  ...auditorAgentConfig(deps),
  chat,
  kvs,
  api,
  queue: new Queue({ key: 'agent-steps' }),
  dailyCap: dailyCap(), // shared with the Evidence agent and the record summary
});

const handleKey = (runId) => `audit:handle:${runId}`;
const fallbackKey = (runId) => `audit:fallback:${runId}`;
const DAY = { ttl: { value: 1, unit: 'DAYS' } };

// -> { runId, handle, queued }. queued false: the queue push failed and the sweep starts the run later.
export async function startAudit({ question, release, projectKey }) {
  const { runId, queued } = await auditor.start({ goal: auditGoal(question, release), input: { projectKey, release } });
  const secret = randomBytes(12).toString('hex');
  await kvs.set(handleKey(runId), secret, DAY);
  return { runId, handle: `${runId}.${secret}`, queued };
}

// The run ID of a handle, if its secret matches. Constant-time compare.
export async function runOfHandle({ runId, secret }) {
  const stored = await kvs.get(handleKey(runId));
  if (typeof stored !== 'string' || stored.length !== secret.length) return null;
  return timingSafeEqual(Buffer.from(stored), Buffer.from(secret)) ? runId : null;
}

// The one-call fallback answer is kept per run, so polling a failed run never pays for it twice.
export const cachedFallback = (runId) => kvs.get(fallbackKey(runId));
export const keepFallback = (runId, value) => kvs.set(fallbackKey(runId), value, DAY).catch(() => {});

// Waits up to waitMs for the run to finish. Rovo action functions have 25 s in all.
export async function waitForAudit(runId, waitMs, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const until = Date.now() + waitMs;
  for (;;) {
    const run = await auditor.get(runId);
    const left = until - Date.now();
    if (!run || FINISHED.includes(run.status) || left <= 0) return run;
    await sleep(Math.min(1500, left));
  }
}
