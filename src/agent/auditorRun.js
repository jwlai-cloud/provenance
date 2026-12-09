// The Auditor agent on Forge (#23): Rovo's answer_audit_question starts a run and waits briefly for it;
// check_audit_answer picks up a run that took longer. Steps share the 'agent-steps' queue with the
// Evidence agent; index.js routes each job by its agent name.
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import api from '@forge/api';
import { createAgent } from '@codegeist/agent';
import { deps } from './deps.js';
import { auditorAgentConfig, auditGoal, FINISHED } from './auditor.js';
export { auditResult, RUN_ID } from './auditor.js';
import { dailyCap } from '../lib/cap.js';

export const auditor = createAgent({
  ...auditorAgentConfig(deps),
  chat,
  kvs,
  api,
  queue: new Queue({ key: 'agent-steps' }),
  dailyCap: dailyCap(), // shared with the Evidence agent and the record summary
});

export async function startAudit({ question, release, projectKey }) {
  const { runId } = await auditor.start({ goal: auditGoal(question, release), input: { projectKey, release: release || null } });
  return runId;
}

// Waits up to waitMs for the run to finish. Rovo action functions have 25 s in all.
export async function waitForAudit(runId, waitMs, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const until = Date.now() + waitMs;
  for (;;) {
    const run = await auditor.get(runId);
    if (!run || FINISHED.includes(run.status) || Date.now() >= until) return run;
    await sleep(1500);
  }
}
