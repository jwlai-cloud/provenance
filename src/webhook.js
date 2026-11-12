// Bitbucket webhook receiver (ADR 0006, option 1). Inbound only: Bitbucket posts signed events to
// this app's web trigger; nothing calls out of Atlassian.
import { webTrigger } from '@forge/api';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import { randomBytes } from 'node:crypto';
import { asUser, route, jira } from './atlassian.js';
import { loadProject, saveHistory, saveConfig, syncGaps } from './data.js';
import { verifySignature, header, pushedCommits, isPullRequestEvent, pullRequestChange, mergeWebhookChange, projectsOf } from './lib/webhook.js';

export const HOOK_KEY = 'prov-bitbucket-hook';
const SECRET_KEY = 'bitbucket-webhook-secret';
const queue = new Queue({ key: 'prov-jobs' });
// Static web trigger (Runs on Atlassian): the handler returns one of the outputs in manifest.yml.
const reply = (outputKey) => ({ outputKey });

// ---------- Web trigger: check, log, queue. Answers fast; the work runs in the queue. ----------

export async function onBitbucket(request) {
  if (request.method !== 'POST') return reply('bad-request');
  const secret = await kvs.getSecret(SECRET_KEY);
  // Fail closed: no secret set up yet, or a bad signature, and nothing is stored.
  if (!verifySignature(secret, request.body, header(request.headers, 'x-hub-signature'))) return reply('unauthorized');
  const eventKey = header(request.headers, 'x-event-key') ?? '';
  let payload;
  try {
    payload = JSON.parse(request.body);
  } catch {
    return reply('bad-request');
  }
  // Logged on every delivery, so the first real event confirms the payload fields we rely on.
  console.log(`bitbucket ${eventKey} ${header(request.headers, 'x-request-uuid') ?? ''} fields=${Object.keys(payload).join(',')} pr=${Object.keys(payload.pullrequest ?? {}).join(',')}`);
  const receivedAt = new Date().toISOString();
  if (eventKey === 'repo:push') {
    await queue.push({ body: { type: 'bitbucket-push', pushes: pushedCommits(payload), receivedAt } });
  } else if (isPullRequestEvent(eventKey)) {
    // Only the fields the mapper reads, to keep the queue message small.
    const { pullrequest: pr, repository, approval } = payload;
    const slim = {
      pullrequest: { id: pr?.id, title: pr?.title, state: pr?.state, author: pr?.author, source: pr?.source, destination: pr?.destination, updated_on: pr?.updated_on, links: pr?.links, participants: pr?.participants },
      repository: { full_name: repository?.full_name },
      approval,
    };
    await queue.push({ body: { type: 'bitbucket-pr', eventKey, payload: slim, receivedAt } });
  } else {
    return reply('ignored');
  }
  return reply('queued');
}

// ---------- Queue jobs ----------

const branchKey = (repo, branch) => `bbb:${repo}:${branch}`.slice(0, 500);

export async function storePushes({ pushes }) {
  for (const p of pushes ?? []) {
    for (const c of p.commits) await kvs.set(`bbc:${c.hash}`, { ...c, message: c.message == null ? null : String(c.message).slice(0, 2000) });
    // ponytail: newest 100 commit hashes per branch. A longer-lived branch loses its oldest commits,
    // which then show as missing and label the change unknown rather than guess.
    const old = (await kvs.get(branchKey(p.repo, p.branch))) ?? [];
    await kvs.set(branchKey(p.repo, p.branch), [...new Set([...old, ...p.commits.map((c) => c.hash)])].slice(-100));
  }
}

export async function storePullRequest({ eventKey, payload, receivedAt }) {
  const repo = payload.repository?.full_name;
  const hashes = (await kvs.get(branchKey(repo, payload.pullrequest?.source?.branch?.name))) ?? [];
  const commits = (await Promise.all(hashes.slice(-50).map((h) => kvs.get(`bbc:${h}`)))).filter(Boolean);
  const change = pullRequestChange({ eventKey, payload, commits, receivedAt });
  const projects = projectsOf(change);
  if (!projects.length) return console.log(`bitbucket ${change.id}: names no work item, not stored`);
  for (const projectKey of projects) {
    try {
      const { history, config } = await loadProject(projectKey);
      const old = history.changes.find((c) => c.id === change.id);
      // Keep stored commit messages short: the project property holds at most 32 KB.
      const merged = mergeWebhookChange(old, change);
      merged.commits = merged.commits.map((c) => ({ ...c, message: c.message == null ? null : c.message.slice(0, 500) }));
      await saveHistory(projectKey, { ...history, changes: [...history.changes.filter((c) => c.id !== change.id), merged] });
      await saveConfig(projectKey, { ...config, bitbucket: { ...(config.bitbucket ?? {}), lastEvent: { eventKey, change: change.id, at: receivedAt } } });
      await syncGaps(projectKey);
    } catch (e) {
      // A key prefix that is not a Jira project (e.g. "UTF-8") lands here and is skipped.
      console.warn(`bitbucket ${change.id}: not stored in ${projectKey}: ${e.message}`);
    }
  }
}

// ---------- Setup (Jira admins only: the secret is shown) ----------

export async function bitbucketSetup({ projectKey }) {
  const perms = await jira(asUser(), route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (!perms?.permissions?.ADMINISTER?.havePermission) throw new Error('Only Jira admins can see the webhook setup.');
  let secret = await kvs.getSecret(SECRET_KEY);
  if (!secret) {
    secret = randomBytes(24).toString('hex');
    await kvs.setSecret(SECRET_KEY, secret);
  }
  const { config } = await loadProject(projectKey);
  return { url: await webTrigger.getUrl(HOOK_KEY), secret, lastEvent: config.bitbucket?.lastEvent ?? null };
}
