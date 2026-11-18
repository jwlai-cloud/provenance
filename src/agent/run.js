// The Evidence agent on Forge: one durable run per change and requirement (shared ADR 0008).
// AI investigates and proposes; the three-condition rule decides; a project admin (QA/RA) approves
// every write; every step is in the run's trace.
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { createHash } from 'node:crypto';
import { Queue } from '@forge/events';
import api from '@forge/api';
import { createAgent, timelineRows } from '@codegeist/agent';
import { asUser, route, jira } from '../atlassian.js';
import { deps } from './deps.js';
import { evidenceAgentConfig, goalFor, startRunsForChange, waitingForQueue, safetyCalls } from './evidence.js';
import { dailyCap } from '../lib/cap.js';
import { requireVerdict } from './verdict.js';

// QA/RA approval = may administer the run's Jira project (or Jira). Called from resolvers, as that user.
async function canApprove({ run }) {
  try {
    // Project admins, and Jira admins (the default permission scheme does not make them project admins).
    const res = await jira(asUser(), route`/rest/api/3/mypermissions?projectKey=${run.input.projectKey}&permissions=ADMINISTER_PROJECTS,ADMINISTER`);
    const ok = !!(res?.permissions?.ADMINISTER_PROJECTS?.havePermission || res?.permissions?.ADMINISTER?.havePermission);
    if (!ok) console.warn(`evidence approve refused: not a project or Jira admin for ${run.input.projectKey}`);
    return ok;
  } catch (e) {
    console.warn(`evidence approve refused: permission check failed: ${e.message}`);
    return false;
  }
}

export const agent = createAgent({
  ...evidenceAgentConfig(deps),
  chat: requireVerdict(chat), // #54: a run can't end without record_verdict being asked for
  kvs,
  api,
  queue: new Queue({ key: 'agent-steps' }),
  canApprove,
  dailyCap: dailyCap(), // same per-install cap as the app's other model calls
});

// Storage keys allow only [a-zA-Z0-9:._ -#]: Bitbucket change IDs contain '/', so they are hashed.
// Found on the dev site: the first real webhook PR (one-atlas-vzzq/pump-firmware-PR-1) could not start a run.
const h = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 32);
const lastKey = (requirementKey) => `ev:last:${requirementKey}`;
const doneKey = (requirementKey, changeId, gapKey) => `ev:gaps:${requirementKey}:${h(`${changeId}\n${gapKey}`)}`;

// Start a run for one change and requirement. startedBy is a resolver's context.accountId, or null
// for runs the webhook starts (those use asApp only, and canApprove decides who approves).
// One active run per requirement: a run still working or waiting for approval is returned, not replaced
// (replacing it would hide its pending proposals). A person's start also takes a 10-minute cooldown per
// requirement and change, so repeated clicks can't spend the daily model budget.
const ACTIVE = ['queued', 'running', 'awaiting_approval'];
const isTaken = (e) => e?.code === 'KEY_ALREADY_EXISTS' || e?.responseDetails?.status === 409 || /exist/i.test(String(e?.message));

export async function startEvidence({ changeId, requirementKey, projectKey, startedBy = null, pushRetryDelaysMs }) {
  const last = await kvs.get(lastKey(requirementKey));
  if (last && ACTIVE.includes((await agent.get(last.runId))?.status)) return { runId: last.runId, existing: true };
  if (startedBy) {
    try {
      await kvs.set(`ev:cool:${requirementKey}:${h(changeId)}`, 1, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 10, unit: 'MINUTES' } });
    } catch (e) {
      if (isTaken(e)) throw new Error(`The Evidence agent ran on ${changeId} in the last 10 minutes. Try again later.`);
      throw e;
    }
  }
  // ponytail: a crash between start and this write leaves a run the panel doesn't show. It still ends
  // within its budget, and its writes still wait for approval.
  // queued: false means every push failed; the run stays queued and agent.sweep() pushes it later.
  const { runId, queued } = await agent.start({ goal: goalFor(changeId, requirementKey), input: { changeId, requirementKey, projectKey }, startedBy, pushRetryDelaysMs });
  await kvs.set(lastKey(requirementKey), { runId, changeId, startedBy, queued, at: new Date().toISOString() });
  return { runId, queued };
}

// After a webhook change is stored: start runs where it has new gaps. The same gap set never starts twice.
export async function startForChange(change, traces, projectKey) {
  const results = await startRunsForChange({
    traces,
    changeId: change.id,
    keyOf: (r) => doneKey(r.requirementKey, change.id, r.gapKey),
    // Claimed atomically: concurrent deliveries can't both start a run for the same gaps.
    claim: async (key) => {
      try {
        await kvs.set(key, 1, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 30, unit: 'DAYS' } });
        return true;
      } catch (e) {
        if (isTaken(e)) return false;
        throw e;
      }
    },
    // A failed release would leave the change unable to start for 30 days: say so.
    release: (key) => kvs.delete(key).catch((e) => console.warn(`evidence claim not released (${key}): ${e.message}`)),
    // A queue job (300 s) can wait longer for the queue than a resolver can.
    start: ({ requirementKey }) => startEvidence({ changeId: change.id, requirementKey, projectKey, pushRetryDelaysMs: [2000, 5000, 15000] }),
  });
  // A busy requirement is expected (one active run each): the change gets a run on its next event or by hand.
  for (const r of results.filter((x) => !x.started)) {
    const line = `evidence not started for ${change.id} on ${r.requirementKey}: ${r.reason}`;
    if (r.reason === 'another run is active') console.log(line);
    else console.warn(line);
  }
  return results;
}

export async function evidenceView(requirementKey) {
  const last = await kvs.get(lastKey(requirementKey));
  if (!last) return null;
  const run = await agent.get(last.runId);
  const trace = await agent.trace(last.runId);
  return { runId: last.runId, changeId: last.changeId, waitingForQueue: waitingForQueue(last, run), safety: safetyCalls(trace), ...timelineRows(run, trace), answer: run?.answer ?? null };
}
