// Bitbucket webhook receiver (ADR 0006, option 1). Inbound only: Bitbucket posts signed events to
// this app's web trigger; nothing calls out of Atlassian.
import { webTrigger } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { Queue } from '@forge/events';
import { randomBytes } from 'node:crypto';
import { asUser, route, jira } from './atlassian.js';
import { loadProject, saveHistory, syncGaps } from './data.js';
import { startForChange } from './agent/run.js';
import { DIFF_EVENT, diffDelivery, parseUnifiedDiff, diffKey, secretKindFor } from './lib/diff.js';
import {
  verifyDelivery, header, sha, isRepoName, claimedRepo, pushedCommits, isPullRequestEvent, slimPullRequestPayload, consistent,
  pullRequestChange, slimCommit, mergeWebhookChange, projectsOf, fitHistory, commitsForPullRequest,
} from './lib/webhook.js';

export const HOOK_KEY = 'prov-bitbucket-hook';
const queue = new Queue({ key: 'prov-jobs' });
// One Bitbucket job at a time: jobs read, change and write the same Jira project property.
const serial = { concurrency: { key: 'bitbucket', limit: 1 } };
// Static web trigger (Runs on Atlassian): the handler returns one of the outputs in manifest.yml.
const reply = (outputKey) => ({ outputKey });

// Storage keys are hashes: repo and branch names contain characters Forge storage keys do not allow.
const secretKey = (repo) => `bbs:${sha(repo)}`;
const pipelinesSecretKey = (repo) => `bbp:${sha(repo)}`; // signs provenance:diff only (#75)
const keyFor = { webhook: secretKey, pipelines: pipelinesSecretKey };
const repoKey = (repo) => `bbr:${sha(repo)}`;
const branchPrefix = (repo, branch) => `bbb:${sha(`${repo}\n${branch}`).slice(0, 40)}:`;

// ---------- Web trigger: check, log, queue. Answers fast; the work runs in the queue. ----------

export async function onBitbucket(request) {
  try {
    if (request.method !== 'POST' || typeof request.body !== 'string') return reply('bad-request');
    // Each repo has its own secret, so a leaked one affects that repo only. No secret: refused.
    const repo = claimedRepo(request.body);
    // The event key isn't signed, but it picks which secret must have signed the body: a diff only with
    // the Pipelines secret, everything else only with the webhook secret (#75).
    const eventKey = header(request.headers, 'x-event-key') ?? '';
    const kind = secretKindFor(eventKey);
    const secret = repo && (await kvs.getSecret(keyFor[kind](repo)));
    if (!verifyDelivery(secret, request.body, header(request.headers, 'x-hub-signature'))) {
      // No secret or body content in logs: only what is needed to see why a delivery was refused.
      console.warn(`bitbucket refused: repo=${repo ?? 'none'} ${kind} secret=${secret ? 'set' : 'missing'} signature=${header(request.headers, 'x-hub-signature') ? 'present' : 'missing'} bodyLength=${request.body.length}`);
      return reply('unauthorized');
    }
    const payload = JSON.parse(request.body);
    // Field names only, so the first real delivery confirms the payload fields we rely on.
    console.log(`bitbucket ${eventKey} fields=${Object.keys(payload).join(',')} pr=${Object.keys(payload.pullrequest ?? {}).join(',')}`);

    // A Pipelines step's diff of a pull request (#21), signed with the repository's Pipelines secret.
    if (eventKey === DIFF_EVENT) return reply(await storeDiff(repo, payload));

    const isPush = eventKey === 'repo:push';
    if (!isPush && !(isPullRequestEvent(eventKey) && consistent(eventKey, payload))) return reply('ignored');
    // A signed delivery replayed later is dropped: the same body is handled once.
    // ponytail: one small key per delivery, never cleaned up. Add a scheduled clean-up if volume grows.
    const seen = `bbd:${sha(`${eventKey}\n${request.body}`)}`;
    if (await kvs.get(seen)) return reply('ignored');
    await kvs.set(seen, 1);

    const receivedAt = new Date().toISOString();
    if (isPush) await queue.push({ body: { type: 'bitbucket-push', pushes: pushedCommits(payload), receivedAt }, ...serial });
    else await queue.push({ body: { type: 'bitbucket-pr', eventKey, payload: slimPullRequestPayload(payload), receivedAt }, ...serial });
    return reply('queued');
  } catch (e) {
    console.error(`bitbucket webhook failed: ${e.message}`);
    return reply('error');
  }
}

// Stored straight away: parsing is quick, and a diff can be bigger than a queue message allows.
// No replay drop: writing the same diff again changes nothing, and a reverted PR posts an identical body.
// An older diff is never trusted blindly: get_diff compares its commit with the PR's latest one.
async function storeDiff(repo, payload) {
  const d = diffDelivery(payload);
  if (!d || !(await kvs.get(repoKey(repo)))) return 'ignored'; // only connected repositories
  const changeId = `${repo}-PR-${d.prId}`;
  const { files, truncated, paths } = parseUnifiedDiff(d.diff, { cut: d.cut });
  // ponytail: kept 90 days; a diff can arrive before the pull request event, so it isn't tied to a change.
  await kvs.set(diffKey(changeId), { files, truncated, paths, commit: d.commit, at: new Date().toISOString() }, { ttl: { value: 90, unit: 'DAYS' } });
  console.log(`bitbucket diff ${changeId}: ${files.length} files, ${files.reduce((n, f) => n + f.lines.length, 0)} lines${truncated ? ', truncated' : ''}`);
  return 'queued';
}

// ---------- Queue jobs ----------

export async function storePushes({ pushes, receivedAt }) {
  for (const p of pushes ?? []) {
    // One key per commit, so two pushes to a branch cannot overwrite each other's list. The first time a
    // commit is seen on a branch is kept (seenAt): it tells inherited commits from a PR's own (#42).
    // ponytail: one read per commit, at most 50 commits per push (pushedCommits caps it).
    for (const c of p.commits) {
      const key = `${branchPrefix(p.repo, p.branch)}${c.hash}`;
      const old = await kvs.get(key);
      await kvs.set(key, { ...c, seenAt: old?.seenAt ?? receivedAt });
    }
  }
}

async function branchCommits(repo, branch) {
  // ponytail: first 100 commits of a branch. Beyond that, commits are missing and the change is unknown.
  const res = await kvs.query().where('key', WhereConditions.beginsWith(branchPrefix(repo, branch))).limit(100).getMany();
  return (res.results ?? []).map((r) => r.value);
}

export async function storePullRequest({ eventKey, payload, receivedAt }) {
  const repo = payload.repository?.full_name;
  const setup = await kvs.get(repoKey(repo));
  const pr = payload.pullrequest;
  const source = await branchCommits(pr.source?.repository?.full_name ?? repo, pr.source?.branch?.name);
  const destination = await branchCommits(pr.destination?.repository?.full_name ?? repo, pr.destination?.branch?.name);
  // ponytail: Bitbucket's created_on is compared with Forge's delivery time (seenAt). A merge push is
  // seconds after creation, so clock skew is not expected to matter; add slack if it ever does.
  const commits = commitsForPullRequest(source, destination, pr.created_on);
  const change = pullRequestChange({ eventKey, payload, commits, receivedAt });
  // A repo writes only to the Jira projects an admin connected it to.
  const projects = projectsOf(change, setup?.projectKeys ?? []);
  if (!projects.length) return console.log(`bitbucket ${change.id}: names no work item in a connected project, not stored`);
  for (const projectKey of projects) {
    const { history } = await loadProject(projectKey);
    const merged = mergeWebhookChange(history.changes.find((c) => c.id === change.id), change);
    merged.commits = merged.commits.slice(0, 30).map(slimCommit);
    const { history: next, evicted, fits } = fitHistory({ ...history, changes: [...history.changes.filter((c) => c.id !== change.id), merged] });
    if (!fits) throw new Error(`history of ${projectKey} does not fit a project property even after dropping old Bitbucket changes`);
    if (evicted.length) console.warn(`bitbucket: dropped oldest changes from ${projectKey} to fit: ${evicted.join(', ')}`);
    await saveHistory(projectKey, next);
    // Kept in Forge storage, not in project config: config is edited by people at the same time.
    await kvs.set(`bbl:${projectKey}`, { eventKey, change: change.id, at: receivedAt, evicted });
    // ponytail: a full re-check per event. Throttle to once a minute per project if events burst.
    const { traces } = await syncGaps(projectKey);
    // Gaps on this change: the Evidence agent investigates and proposes fixes for QA/RA to approve.
    await startForChange(merged, traces, projectKey).catch((e) => console.warn(`bitbucket ${change.id}: Evidence agent not started: ${e.message}`));
  }
}

// ---------- Setup (Jira admins only: the secret is shown) ----------

export async function bitbucketSetup({ projectKey, repo, rotate }) {
  const perms = await jira(asUser(), route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (!perms?.permissions?.ADMINISTER?.havePermission) throw new Error('Only Jira admins can set up the Bitbucket webhook.');
  const name = String(repo ?? '').trim();
  if (!isRepoName(name)) throw new Error('Give the repository as workspace/repository, for example acme/pump-firmware.');
  await jira(asUser(), route`/rest/api/3/project/${projectKey}`); // the project must exist and be visible to this admin
  // Two secrets per repository: one for Bitbucket's webhook, one for the optional Pipelines diff step (#75).
  for (const key of [secretKey(name), pipelinesSecretKey(name)]) {
    if (rotate || !(await kvs.getSecret(key))) await kvs.setSecret(key, randomBytes(24).toString('hex'));
  }
  const old = (await kvs.get(repoKey(name))) ?? { repo: name, projectKeys: [] };
  await kvs.set(repoKey(name), { repo: name, projectKeys: [...new Set([...old.projectKeys, projectKey])] });
  return {
    repo: name,
    projectKey,
    url: await webTrigger.getUrl(HOOK_KEY),
    secret: await kvs.getSecret(secretKey(name)), // read back, so two admins see the same stored value
    pipelinesSecret: await kvs.getSecret(pipelinesSecretKey(name)),
    lastEvent: (await kvs.get(`bbl:${projectKey}`)) ?? null,
  };
}
