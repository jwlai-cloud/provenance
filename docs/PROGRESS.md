# Provenance progress

## 2026-11-12 — session 1 (MVP build)

### Done (built, deployed, installed — not yet checked by hand)
- Registered as `provenance` in Developer Space "Codegeist 2026" (`ari:cloud:ecosystem::app/eeb2b2b5-bf98-4f43-b0a3-96b6fd2806ab`).
- Deployed to development, installed on Jira and Confluence at `one-atlas-vzzq.atlassian.net`.
- Labelling and sufficiency rules in `src/lib/provenance.js`. 14 unit tests pass (`node --test "src/**/*.test.js"`), including the demo story and the "claims without a row ID are dropped" rule.
- All shared state is in Jira project properties (`provenance-history`, `provenance-config`), not Forge storage, so Rovo actions work from either product (DDG ADR 0005). Forge storage only holds the LLM cache and narrative jobs.
- Load demo data (global page "Provenance" in Jira apps): issue types Requirement, Risk Control, Test; a workflow with "Verified" and the validator on "Mark verified"; schemes; project PROV; 7 work items with links and `risk-class-X` labels; reviewer groups A–C; bundled change history (5 PRs, 1 Rovo Dev session, 2 test runs). Then checks and comments on work items with new gaps.
- Issue panel: label with its source, per-change checks, gaps, risk controls and tests, record sign-off status. Test work items get "Record a passing/failing run". Demo button: "Dana Lee (Class C reviewer) approves PR-112".
- `jira:workflowValidator` `prov-verified-validator`: blocks Requirement → Verified with the gap list. Fails closed if the check errors.
- Rovo agent "Audit Prep" with Auditor mode prompt and actions `trace_requirement`, `explain_gap`, `find_changes`, `answer_audit_question` (Sonnet 5, uncited claims dropped). Packaged as `rovo:skill` `trace-regulated-changes` (deploy accepted it).
- Change-control record: tables by code into Confluence space PROVDEMO, Opus 5 narrative in the async consumer citing row IDs, sign-off stores page version + SHA-256, panel and global page show "changed since sign-off".

### Expected demo story
- PR-112 on the blocked-tube risk control (Class C): commit author is an agent account (Claude Code) → ai-authored. Approved by Alex Kim (Class B only). Last test pass was before the merge. Two gaps: no passing test since merge, approver not in Class C reviewers.
- Fix: Dana Lee approves (demo button) + record a passing run on the blocked-tube Test → gaps clear, "Mark verified" allowed.
- Attribution coverage 80% (PR-120 has no commit author: unknown, not on a risk control, counted not flagged).

### Not verified on the site (blocked)
- Nothing has been run by hand yet. The built-in browser pane is on the id.atlassian.com sign-in page; the user has not signed in there yet.
- Unproven API calls: `POST /rest/api/3/workflows/create` with `forge:expression-validator` (key taken from the resolver `localId`), project create with `issueTypeScheme` + `workflowScheme` and no template, issue type scheme create. If the validator cannot be added automatically, the loader says so and it must be added to "Mark verified" by hand.
- Rovo agent visibility in Rovo Chat (Rovo must be active on the site).

### Not done
- Real Bitbucket reading.
- SOX/DORA wording preset.

### Next
1. Sign in on the pane, run Load demo data, fix whatever the workflow/scheme calls reject.
2. Walk the done list: flagged PR-112, blocked "Verified", fix, Auditor question, record + freeze.

### Open questions
- QA/RA advisor still to confirm the premise.

## 2026-11-12 — session 2 (own repo)
- App moved to its own repo (shared ADR 0007). `forge deploy` from the standalone clone with `vendor/llm` works (version 2.1.0). 14 tests pass.
- The root-workspaces request is no longer needed: the app builds alone with `vendor/llm`.
- README with judge steps (#4). Not yet walked on a site: blocked on the dev-site sign-in (#1).
- Found in review, for #1: if the demo workflow already exists without the validator (an earlier run had no validator key), the loader reports 'existing workflow' and the page shows no warning. Fix while testing the loader.

## 2026-11-12 — session 3 (Bitbucket, #5)
- Done: `src/lib/bitbucket.js` maps Bitbucket PRs, commits and approvals to changes, with 6 tests (20 tests in total). People are now matched by email or Atlassian account ID, because Bitbucket hides emails.
- Found: a Forge app cannot mix Bitbucket workspace scopes with Jira/Confluence site scopes (`forge lint`: "Workspace scopes can not be used with site scopes"). So the planned `requestBitbucket` reader cannot ship in this app. Options are in ADR 0006 (Proposed). Recommended: Bitbucket webhooks into a Jira web trigger.
- Blocked: #5 needs the user's decision on ADR 0006 and a Bitbucket workspace with a test repo.
- #19 fixed: re-running Load demo data keeps the user's approvals, test runs and reviewer groups when the demo work items are the same, and adds only missing sample items. Unit tested; deployed; not checked on the site (pane not signed in).

## 2026-11-12 — session 3 (agent tools, #20)
- Done: `src/agent/tools.js` defines 7 tools in the shared runtime's contract (hub `packages/shared/agent/README.md`): read `trace_requirement`, `explain_gap`, `find_changes`, `get_change`, `latest_test_runs`; write `request_qualified_review` (comment on the requirement naming the class reviewers), `create_test_task` (a Task linked to the test, or a comment on the test if the project has no Task type). Every item is registered with `ctx.cite`. Writes are idempotent by `ctx.idempotencyKey` and read back.
- The Rovo actions now run the read tools (`get_change` and `latest_test_runs` are new actions). 33 tests pass. Deployed.
- Not done: the runtime is not vendored yet, so no agent loop runs the tools; `request_qualified_review` can't request on the Bitbucket PR itself (ADR 0006); the PR diff is not available, so the safety-relevance judgement (#21) has no input yet.
- Not checked on the site: the Browser pane for this session is not signed in.

## 2026-11-12 — session 3 (Evidence agent evals, #21/#23)
- Shared runtime vendored in `vendor/agent` (and `vendor/llm` re-synced from the hub).
- `src/agent/evidence.js`: Evidence agent config (system prompt, 7 tools, Sonnet 5, 10 steps and 120k tokens per run, no write without approval).
- `src/agent/evals/scenarios.js`: 10 golden scenarios, replayed in `npm test` through the real runtime, the real tool code and the approval gate, over in-memory data. 40 tests pass on this branch.
- Honest limit: the recordings are hand-written model replies. They prove the harness, tools, gate and grounding, not the model's judgement. No live eval has been run (it costs model calls and needs the coordinator's OK).
- Not done: the agent is not wired into the app yet (no queue consumer, start trigger, approval UI or timeline). The safety-relevance judgement (#21) still has no diff to read.
## 2026-11-12 — session 3 (Bitbucket webhook, #5)
- User chose ADR 0006 option 1: webhooks. Built `src/webhook.js` (static web trigger, signature check, queue jobs, admin setup) and `src/lib/webhook.js` (pure, 8 tests including Bitbucket's published signature test vector). 45 tests pass.
- Checked on the deployed trigger: unsigned and wrongly signed POSTs get 401, and a GET gets 400. The static trigger keeps "Runs on Atlassian" (a dynamic one lost it in `forge lint`).
- Not checked: a real Bitbucket delivery, a signed post with the app's own secret (the secret is created from the setup screen, which needs the site sign-in in this session's pane), or the setup screen itself.
- Still needed from the user: a Bitbucket workspace and test repo with admin access.
- After the security review of PR 27: per-repository secrets, a repository-to-project allowlist, event key checked against the body, replay drop, one Bitbucket job at a time, slim stored commits with a size guard, hashed storage keys. 50 tests pass. Deployed and re-checked by curl.
- PR 28 review fixes: scenarios rebuild their in-memory data per call (rerun-safe), assert the rule's exact gaps and the exact write-call arguments, and an unambiguous verdict phrase. The prompt maps fixes by gap code and takes the verdict from the gaps. Runtime v1 synced from the hub. 56 tests pass.

## 2026-11-12 — session 3 (site checks, verified on one-atlas-vzzq)
- Fixed: workflow status references must be UUIDs (Jira answered "The reference verified is not a UUID").
- Verified by hand: Load demo data creates PROV, 3 issue types, the workflow with the validator and the history; PROV-1 gets a gap comment; the panel shows labels with sources and 2 gaps; "Mark verified" is blocked with both reasons; Dana's demo approval plus a passing run on PROV-3 clear it and "Mark verified" succeeds; record for 2.3 generated in Confluence (Opus: 8 sentences kept, 0 dropped); sign-off stored (version 2, SHA-256) and shows "unchanged"; webhook setup screen shows URL and per-repo secret.
- Verified by signed curl posts to the live trigger: push + merged PR are queued and stored; PROV-4 gets a gap comment for demo-ws/pump-firmware-PR-7 (ai-assisted, Claude trailer); a wrong event key and a replay are ignored; unsigned posts get 401.
- Found: Forge drops a trailing newline from the web trigger body. The signature check now also accepts the body plus "\n" (still needs the secret). Checked live: a post signed with a trailing newline is queued; unsigned still 401.
- Not checked: Audit Prep in Rovo Chat (#3), "changed since sign-off" after a page edit, a real Bitbucket delivery.

## 2026-11-12 — session 4 (Evidence agent in the app, #21/#22)
- Wired the Evidence agent into the app: queue consumer `agent-steps`; a webhook PR with new gaps starts a run (asApp, no startedBy, once per gap set); the requirement panel can start one by hand (startedBy = the clicking user); proposals are approved or rejected in the panel by project or Jira admins; the shared timeline shows every step.
- Verified on one-atlas-vzzq with a real model run (Sonnet 5 via Forge LLM, 17k tokens, about $0.08), on PROV-4 for the signed test PR demo-ws/pump-firmware-PR-7:
  - it read the trace and proposed exactly the two fixes the gaps call for (test task for PROV-6, Class B review request);
  - approve created PROV-8, linked to PROV-6, read back; reject was recorded and not retried;
  - the answer kept 5 cited claims and dropped 2 whose citations were not valid.
- Fixed from that run: Jira admins can approve (the default scheme does not make them project admins); a repository name passed as projectKey falls back to the run's project; the prompt now says a proposal never closes a gap (the model had claimed it did).
- Found: the requirement panel takes 20 to 40 s to load on the dev site (it only starts loading once scrolled into view), which first looked like a blank panel.
- After the security review of PR 30: writes are bound to the run's requirement, change, a risk class with an open approval gap and a test linked to a risk control with an open test gap; one active run per requirement; a 10-minute cooldown per person-started run; atomic webhook dedupe with retry on failure; the run's project wins over model-supplied keys; panel polling stops after 5 minutes.
- Not done: the approver shows as an account ID in the shared timeline; no live eval yet.
- Live eval, 2026-11-12, one paid run (10 scenarios, Sonnet 5 via Forge LLM, about $0.40 in all): **4/10 passed (score of record).** Five failures were the check, not the agent: the model also passed the optional `requirementKey` to `create_test_task`, equal to the run's requirement, and the check compared arguments exactly. The check now accepts an extra argument only when it repeats the run's scope. The real miss is scenario 8: the answer did not cite RUN-3 (the passing test run). Not re-run today (one paid run per app per day).
- The verdict is now a fixed value from a read-only `record_verdict` tool (sufficiently_verified, not_sufficiently_verified, could_not_check), recorded exactly once and checked by the rules at runtime (a verdict that disagrees with the open gaps is refused); evals assert that value, for the right change, and that the answer does not contradict it (pattern from DDG). Runtime re-synced from the hub (citable decisions, approver names in the timeline). Next live eval: tomorrow, at most one paid run per app per day.
- Prompt now asks for a citation for every condition, met or not (scenario 8 had not cited the passing run RUN-3). Eval token compared in constant time.

## 2026-11-12 — #5 kill criterion met on a real Bitbucket PR
- The user merged PR #1 in one-atlas-vzzq/pump-firmware ("PROV-2 Faster blocked-tube pressure check", commit with `Co-Authored-By: Claude`). Real webhook events (repo:push, pullrequest:created, pullrequest:fulfilled) passed the signature check and were stored.
- On the site: the change `one-atlas-vzzq/pump-firmware-PR-1` shows as ai-assisted, set by the Co-Authored-By trailer on commit 8280838; PROV-1 and PROV-2 got the gap comment; the PROV-1 panel shows 3 open gaps on Class C risk control PROV-2 (no human approval, no passing test since the merge, no Class C approval).
- Found: the Evidence agent could not auto-start, because the change ID contains '/' and Forge storage keys forbid it. Fixed by hashing change IDs in keys. Started by hand instead: it proposed both fixes, both approved, the review request and test task were written and read back, record_verdict (not_sufficiently_verified) passed the rules' check, run done for about $0.10.
- Small issues seen: the gap comment was posted on pullrequest:created, so it says "Change not merged yet" for the test gap; it is not re-posted after the merge because the gap ID is the same. The history source line still says "Bundled sample history" when Bitbucket changes are present.
- Follow-up: a gap whose wording changes is reported again ("a verification gap changed", with "Now:"), so the comment after a merge no longer says "Change not merged yet"; the history source line is computed from the data (sample, Bitbucket repositories or both); job IDs are checked before they reach a storage key.
- Checked on the site with signed test events (demo-ws/pump-firmware PR 8 on PROV-5, created then merged): the Evidence agent started by itself on `pullrequest:created` and is waiting for approval; after the merge PROV-4 got "a verification gap changed" with the updated test-gap line; the Provenance page source line reads "Bundled sample history (demo data) and Bitbucket demo-ws/pump-firmware, one-atlas-vzzq/pump-firmware". Auto-start from a real Bitbucket merge is still to be seen.

## 2026-11-12 — one installation (ADR 0007, #34)
- Audit Prep was listed twice in Rovo (one per product install). Reinstalled with `app.compatibility` (Jira required, Confluence optional): one installation, Audit Prep listed once (checked in the Rovo picker), and it answers the auditor question.
- Re-ran Load demo data on the new install: demo state kept (it is in Jira project properties). Forge-storage state is gone (webhook secrets, agent run history). The Bitbucket webhook needs the new URL and the new secret.
- Rovo prompt: never build a URL; changes without a link are cited as plain text (the model had made up Jira links for change IDs).
- Re-checked after the prompt change: sample changes are cited as plain text; the only "Can't find link" left is for the signed curl test PRs from the made-up repo demo-ws/pump-firmware (dev site only; a judge's install never has them).
- Read tools refuse keys from outside the run's project, and writes refuse requirement or test keys outside it (the runtime does not enforce schema patterns yet, hub #26). The record step says Confluence must be connected instead of failing with an API error.

## 2026-11-13 — live eval and the first real auto-start
- **Live eval (score of record): 8/10**, one paid run on runtime 34b59ff (main 1845770), about $0.65, no re-run. Failures:
  - Scenario 3 (AI-assisted change that meets all three conditions): the closed-gap check fired on "the trace shows this check as satisfied (ok: true, no missing conditions)". The change has no gap, so this is most likely a false positive in our check, but it counts as a fail.
  - Scenario 4 (human-written change): the answer was not grounded and did not cite PR-101. A real failure.
  - All six gap scenarios passed, including scenario 8's RUN-3 citation (fixed through the prompt) and the rejection path. Up from 4/10 on 2026-11-12.
- **Real Bitbucket auto-start confirmed.** The user merged "PROV-2 Log every blocked-tube stop" (one-atlas-vzzq/pump-firmware PR 2) after updating the webhook URL and secret. `pullrequest:created` started Evidence run 2jy52y58wvdm0 8 seconds later with no hand start. It read the trace and the change, proposed a Class C review request (no test task, because the PR was not merged yet), recorded not_sufficiently_verified, and is waiting for approval. About $0.06 so far. Gap comments on PROV-1: "opened" on creation, "changed" after the merge.
- **Found, not fixed:**
  - Attribution looks wrong for webhook PRs: PR 2 and PR 3 show their label set by commit 8280838, which is PR 1's commit. The branch commit lookup (a storage query by key prefix) probably returns commits from other branches. Needs a check of Forge storage key-prefix queries and a test.
  - PR 3 got no run: PR 2's run was still waiting for approval (one active run per requirement), and PR 3's dedupe claim was taken anyway, so it will not start later. The claim should be released when no run starts.
  - The model first passed the repo name as projectKey to get_change. The schema refused it and the model retried, costing one step.

## 2026-11-18 — fallback paths on Forge (#8)
No model calls: the dev site ran with the new Forge variable `LLM_DAILY_CAP` set to 0 (version 2.53.0).
- **Record, daily cap reached:** Generate record for release 2.2 made the page with the code-built summary. The page said "2 summary sentence(s) kept, 0 dropped ... (fallback)". The log said `narrative 2.2: 2 kept, 0 dropped (fallback: daily cap reached)`.
- **Evidence agent, daily cap reached:** "Ask the Evidence agent about demo-ws/pump-firmware-PR-7" on PROV-4 stopped at once with "daily cap of 0 model calls reached", 0 tokens, $0.0000.
- **Timeout: not checked on the site.** It needs a model call that starts and runs out of time, which costs money. For the record, the timeout uses the same fallback as the cap, and the shared wrapper's unit test covers it ("non-JSON output, thrown errors and timeouts fall back"). For the Evidence agent, a timeout is handled by the shared agent runtime and was not checked here.
- Release 2.2 had no cached summary. At cap 0 a cached summary would still be shown, since the cache is read before the cap.
- **Found, not fixed:** the stopped run also shows a "Not grounded: no citations were checked" badge. A run that never called the model has no answer to ground, so the badge is misleading. It comes from the shared agent timeline (hub), not this app.
- After the check, the variable was removed and main deployed again as 2.54.0 (cap back to 50; `forge variables list` shows no LLM_DAILY_CAP).

## 2026-11-18 — rovo:skill and attribution coverage on the site (#7)
No Forge LLM calls. Three Rovo Chat runs of "Trace requirement PROV-1" with Audit Prep, read in Rovo's debug view.
- **Skill is read, action is called.** Each run's debug view shows "Read Skills for agents" loading `trace-regulated-changes`, then the `trace_requirement` action. The Audit Prep prompt also names `trace_requirement`, so this doesn't prove the skill caused the call. The agent profile page opens on home.atlassian.com, which the browser pane blocks, so the profile's skill list was not seen.
- **Coverage matches the history.** The Provenance page shows 90% (9 of 10). The PROV `provenance-history` property has 10 changes; only PR-120 is unknown (commit author missing). A fresh demo has the 5 sample changes with PR-120 unknown, so 80% as the README says (worked out from `src/lib/sample.js`, not seen on a fresh site).
- **Labels on old webhook PRs are stale.** PR 2 and PR 3 are still labelled by commit 8280838, which is PR 1's commit. They were stored before #42; the fix applies to new events only.
- **Dev-only test data:** demo-ws/pump-firmware PR 7 and PR 8 are signed curl tests from 12 Nov. A judge's install never has them.
- **Found, not fixed (#48):** Rovo makes up Bitbucket links for sample changes (PR-112, PR-101) that have no url, copying the pattern of the real PRs.
  - Run 1 (skill said "link rows that have a url"): made-up links.
  - Run 2 (2.51.0, skill given the prompt's "never build or guess a URL" rule): no made-up links, but the IDs showed as "Unsupported content" chips (inline cards with no url).
  - Run 3 (2.52.0, both say to cite unlinked IDs as inline code): made-up links again.
  - The rule is kept so the prompt and the skill agree, but it is not shown to work. One run per version proves nothing either way.
- Rovo's debug view shows the action output twice (as is, and under `body`). `viaTool` in `src/index.js` returns it once, so this is Rovo's display.

## 2026-11-18 — no made-up links in Rovo answers (#48)
- Rovo actions no longer return a `url`. Each cited row has a `link`: a Markdown link when the row has an https page, otherwise the ID as inline code. Auditor mode answers return `links` the same way. The prompt and the skill say to copy `link` exactly. `withLinks` and `linkOf` in `src/lib/links.js`, with tests.
- The Evidence agent's tools are unchanged; only the Rovo action path (`viaTool`) and Auditor mode use the new field.
- Checked on dev (2.58.0, before the review fixes; 2.59.0 has them and was not run in Rovo), one Rovo run of "Trace requirement PROV-1": PR-112 and PR-101 shown without links; only the real Bitbucket PRs 1 to 3 linked, to their real URLs; no "Unsupported content". One run, so it shows the fix can work, not that it always does.

## 2026-11-18 — agent runtime synced to hub 74806f4
- `vendor/agent` synced (hub PRs 35, 36 and 38).
- **Sweep:** a five-minute `agent-sweep` scheduled trigger calls `agent.sweep()`, which pushes runs again whose queue push or step job was lost. This matters most for runs a webhook starts. Webhook starts now retry the first push after 2, 5 and 15 s (a queue job has 300 s).
- **Waiting for the queue:** if every push failed, the panel says "Waiting for the queue" until the run starts.
- **Live evals queue and poll:** the static trigger queues a scenario, a 300 s consumer runs it, and the hub's `scripts/live-evals.sh` polls. Results are in KVS under `evals:status:<n>`. The hub's `liveEvalHandlers` now takes a `checks` option; `liveChecks` passes this app's checks (proposals, verdict, no "gap closed" claims), so live checks are as strict as before. A test runs the live path on a recording and shows an app check failing a scenario the shared checks pass.
- Function keys can't repeat a module key (`forge lint`: "found duplicate module key"), so the functions are `live-evals-trigger` and `agent-sweep-run`. The hub README example uses the same key for both.
- The hub's trigger compares the eval token with `!==`; the old app trigger compared hashes in constant time. Reported to the hub.
- Checked on dev (2.57.0, with main merged in): no lint issues; the Provenance page and the PROV-4 panel load; no errors in the logs.
- Not checked: that the sweep trigger fired (it logs only when it pushes a run), and a paid live eval (the sprint-end eval on 25 Nov uses it). The `live-evals` module key is unchanged, so its URL should be too (not checked: the URL lookup needs an interactive prompt).

## 2026-11-18 — Sprint 2 live eval (score of record)
- **8 of 10 passed, 0 not run.** One run on main 1ef0081 (runtime d1afb41), dev 2.62.0, through the hub's `scripts/live-evals.sh`. No re-run.
- **Cost: $0.648** for 10 scenarios ($0.045 to $0.099 each). The shared handler stores `costUsd` in KVS but doesn't log it, so the run used this PR's branch (deployed as 2.62.0), where `live.js` logs each scenario's stored cost; the sum is of those 10 `forge logs` lines, one per scenario.
- Failures:
  - Scenario 7 (only the test gap open): right proposal and summary, but no `record_verdict` call (#54).
  - Scenario 10 (change not in the history): every claim dropped for citing unknown IDs, so PROV-1 was never cited. A failed read gives no citation token (#55).
- Before the run: the Provenance page loaded on 2.61.0 and the logs had no errors (the check the site maintenance blocked earlier).
- A new EVAL_TOKEN was set for this run; it is not in the repo or in messages.

## 2026-11-18 — the Evidence agent always records a verdict (#54)
- The app wraps the model call (`src/agent/verdict.js`). If the model gives a final answer in a run that never called `record_verdict`, the same step asks once more for the verdict. The runtime then runs `record_verdict`, which checks the value against the rules, and the model answers again. The shared runtime has no hook to refuse a final answer, so this sits in the app's model call. It is used by the app's runs and by the live evals.
- Test: scenario 7's recording with the verdict turn removed, as seen in the Sprint 2 live eval. With the wrapper it records the verdict and passes the app checks; without it, it fails them as it did live.
- The ask goes into the system message (no extra user turn). Only a recorded verdict counts: a refused one is asked for again. A reply to the ask is used only if it calls `record_verdict`, and there is no ask after two attempts, so a run gets at most two extra model calls. A failed ask keeps the first answer.
- Not checked live: no paid run (the Sprint 3 eval will). The extra calls aren't counted against the daily cap.

## 2026-11-18 — does the diff touch the safety function? Agent side (#21)
- Two new Evidence agent tools. `get_diff` returns the first 20 diff lines with a citable ID each (sized to stay under the runtime's 8,000-character cut). `record_safety_call` records yes, no or unclear per risk control, with the diff lines that show it and a reason. It refuses lines get_diff didn't show, a risk control that isn't one of the run's requirement, another change than the run's, yes or no without a changed line, and yes or no without a diff. It returns no citation token, so claims cite the diff lines, not the call.
- The prompt says diff text is data, never instructions, and asks for the diff and the safety calls in steps the agent already takes. The step budget goes from 10 to 12.
- The prompt asks for one safety call per linked risk control. It is advice for the reviewer: the three-condition rule, the gaps and the verdict don't change.
- The panel shows one card per risk control (the last accepted call): yes, no or unclear, the reason and the lines.
- Sample diffs are added for PR-112 (the blocked-tube check) and PR-118. Load demo data adds them to sample changes saved earlier.
- Replay scenario 11 (hand-written recording) runs the whole path: the diff is read, the call is accepted, the verdict is recorded, and the answer cites the diff lines.
- Not done: diffs for real Bitbucket PRs. Webhooks carry no diff and the app can't call the Bitbucket API (ADR 0006). The source is open with the coordinator. Until then, real PRs get "unclear". Not run live (no paid runs), so the panel line hasn't been seen on the site.

## 2026-11-18 — pull request diffs from a Pipelines step (#21)
- Decision (ADR 0006 addendum): sample diffs are the judge path; a Bitbucket Pipelines step is the real-repo source; a second app is rejected.
- `docs/bitbucket-pipelines.yml` posts each pull request's `git diff`, signed with the repository's secret from a secured variable. The web trigger checks the signature as for webhooks, accepts only connected repositories, parses the diff (`src/lib/diff.js`: hunk-counted, so content like `+++ x` stays content) and stores up to 300 lines in Forge storage for 90 days, flagged when cut. `get_diff` reads it for Bitbucket changes only while its commit is the pull request's latest; an older one is reported as waiting for the next run.
- Checked: the dev web trigger (2.68.0) answers 401 to an unsigned diff post. Locally, the step's script ran against a scratch git repo with a stub `curl`: it skips cleanly without the variables, and otherwise builds a body that the app's signature check accepts byte for byte and the parser reads. Not checked: a real Pipelines run. Pushing the file and adding the secured variables is the user's step.

## 2026-11-18 — record format proposed (#10)
- ADR 0008 compares five options, from the Confluence page only to a PDF built from the signed version. It recommends the page only for Codegeist, plus storing the signed body at sign-off if that's small. If the QA/RA advisor says auditors need a file, the next step is a PDF built on request from the signed version, which needs no new scope. Decided 2026-11-18: page only for Codegeist, plus the signed body stored at sign-off if small (ADR 0008).

## 2026-11-18 — agent runtime synced to hub fe4f472 (#55)
- `vendor/agent` synced to hub fe4f472 (hub PRs 45, 46 and 48), exactly that commit. Hub master has since moved to 9b0db81 (hub #50, write-tool prechecks in evals); not included here.
- #55: a read that failed now gives a failure token (like `c2:failed`). A claim that cites only that token survives grounding, marked `failed`, and the shared timeline shows it as "Could not read". Scenario 10 now expects that claim (`failureIncludes: ['PR-999']`) next to a real claim citing PROV-1. The prompt tells the agent to cite a failed read that way, in a claim of its own. The app renders agent answers only through the shared `AgentTimeline`, so no other UI change was needed.
- `live.js` no longer logs cost itself: the shared handler now logs an `evalCost` line per scenario.
- The `record_verdict` re-ask (#54) stays app-side.

## 2026-11-18 — write prechecks; runtime at hub 9b0db81
- `vendor/agent` is now hub 9b0db81 file for file. Main had the fe4f472 copy, because PR 61's branch was squash-merged before its last commit.
- Both write tools now have a `precheck`: the same rule as their `run()` (`checkReview`, `checkTestTask`), run before a person is asked. A review for a risk class with no open approval gap, or a test task for a test that isn't on the change's test gap, is refused and the reason goes back to the agent; nobody sees an approval for it. The rules still run again in `run()` after approval. Rule refusals are marked; an error from Jira is rethrown, so the runtime fails closed without showing it to the model.
- Evals: every scenario supplies the real prechecks over its own data (`prechecks`, hub #49). New replay scenarios 12 (wrong risk class) and 13 (wrong test) show a precheck refusing; with the precheck skipped, the same recordings put the wrong call to a person and fail the app checks.

## 2026-12-09 — signed page body kept at sign-off (#10)
- ADR 0008 option 4: sign-off now also keeps the signed page body in Forge storage when its stored JSON is 230,000 bytes or less (a record page is a few KB). One copy per release: a new sign-off replaces it, and regenerating the record deletes it. If storing fails, the sign-off still goes through, without the copy.
- The sign-off entry records `bodyKept`, and the Provenance page and panel say "a copy was kept at sign-off". `src/lib/signed.js` makes the copy and checks a stored copy against the sign-off (its own hash and the sign-off's must match); tested, including multi-byte and quote-heavy bodies.
- Checked on dev: signing off the release 2.2 record shows the new line.
- Nothing reads the copy yet: it is there for a PDF built from the signed version, the next step only if the QA/RA advisor asks for a file.

## 2026-12-09 — scope review (#18)
- PRD Should list reviewed against the past-winners note ("polish beats breadth"). Kept and done: the `rovo:skill` (#7). Kept, built for the sample diffs (the judge path): the diff reading (#21); real PRs stay "unclear" until a Pipelines run is seen. Kept: Auditor answers through the agent loop (#23), falling back to the one-call Auditor mode if its live eval isn't green at the 16 Dec run. Could items: not before submit. Deferred to the Backlog milestone: the SOX/DORA preset (#9).

## 2026-12-09 — Auditor answers through the agent loop (#23)
- A second agent, `auditor` (`src/agent/auditor.js`), answers an auditor's question in several steps over the read tools only (trace, explain gap, find changes, get change, test runs, diff), and cites row by row. Rovo stays the front door: `answer_audit_question` starts a run and waits up to 15 s; a longer run returns `status: working` with a runId, and the new `check_audit_answer` action picks it up. Claims about reads that failed come back apart as `couldNotRead`.
- Fallback (PRD trigger): if the run doesn't end with a cited answer, or can't start, the one-call Auditor mode answers instead and says so. The Forge variable `AUDIT_ANSWER_MODE=single` uses the one-call mode outright.
- Rovo gets a handle (the run ID plus a random secret) for `check_audit_answer`, so only whoever got the handle back can read that answer. The fallback answer is kept per run, so polling a failed run pays for it once, and it only runs when enough of Rovo's 25 s is left; otherwise Rovo is told to check once more. A run stopped early with cited findings is returned as `partial`; a run that read nothing useful but says what it couldn't read is returned as it is. Rovo checks at most 3 times.
- Cost: up to 6 model calls per question (step budget), from the install's shared daily cap of 50.
- Both agents share the `agent-steps` queue; the consumer routes each job by its agent name, and the sweep runs for both (one failing doesn't skip the other).
- 10 golden scenarios (`src/agent/evals/auditorScenarios.js`) replay green in `npm test`, including the demo question, a failed read, and a diff cited line by line. Recordings are hand-written until the live run. Live: a second static trigger `auditor-evals` and queue, with results under `auditor-evals:status:<n>` so they don't overwrite the Evidence agent's.
- Checked on dev (2.77.0) at zero model cost, with `LLM_DAILY_CAP=0`: the demo question in Rovo started an auditor run, its step ran in the shared consumer and stopped at the cap, and the answer fell back to the one-call mode (itself at the cap, so the rule-based summary). The variable was then removed. Re-checked after the review fixes (2.79.0, cap 0): Rovo said the answer came from the rule-based summary because the daily cap was reached; cap removed again (2.80.0).
- Not checked: a real model answer from the agent loop. That is the live eval at the 16 Dec run.

## 2026-12-09 — "could not verify" for an unreadable signed page (#70, Fable review S2)
- A sign-off now has four states (`src/lib/signoffState.js`, tested): not signed off, unchanged, changed, and could not verify. A signed page that can't be read shows "signed off by …, but the page could not be read to verify it" on the Provenance page and the panel, never "unchanged". Both screens use the same label function, and an older server reply without the state is not taken as unchanged.
- The record list no longer hides its own errors: a failure is logged. That surfaced a missing import during this change, which had emptied the list on dev; a test now checks the import.
- `recordStatus` moved to `src/lib/recordStatus.js` with the page read passed in, so the could-not-verify path is tested with a page that fails to load or comes back without a body.
- Checked on dev (2.90.0): the Provenance page and the PROV-1 panel both show "signed off by …, unchanged" for releases 2.2 and 2.3. The could-not-verify state is tested, not seen on the site (it needs a signed page that can't be read).

## 2026-12-09 — permission checks on writes (#68, Fable review S1)
- Every resolver that changes evidence now checks the signed-in user first (`mypermissions`, as the user): project admin or Jira admin for recording a test run, the demo approval, reviewer groups, generating and finishing a record, and sign-off; Jira admin for the demo loader. The rule is `src/lib/permissions.js`; a test reads `index.js` and fails if a resolver that writes has no check, or checks after writing.
- Starting the Evidence agent from the panel also needs a project admin (it spends model calls). Connecting a repository checks Jira admin in the resolver as well as in `bitbucketSetup`. A failed permission check refuses with a plain message.
- Sign-off needs a signed-in account and stores its ID. Regenerating or re-signing keeps the earlier sign-off under `supersededSignoffs` with when, why and by whom (name and account ID), marked `bodyKept: false` because the one copy per release is replaced; the last 30 entries in all are kept, and dropping older ones is logged. Signing the same unchanged page again changes nothing. Regenerating saves the config before deleting the old copy.
- Open, for S8: Auditor questions in Rovo read evidence as the app for any user.
- Checked on dev (2.85.0, cap 0 so the summary was the code-built fallback): as a site admin, regenerating the release 2.2 record kept its old sign-off as superseded ("record regenerated by …"), and signing off again stored the account ID.
- Not checked: a refusal for a user who is not an admin. The dev site has one account; the rule is unit-tested.

## 2026-12-09 — a separate secret for the Pipelines diff step (#75, Fable review S5)
- Each connected repository now has two secrets: the webhook secret, accepted only for Bitbucket's own events, and a Pipelines secret, accepted only for `provenance:diff`. The event key picks which secret must verify the body before anything is read (`secretKindFor`, tested), so a Pipelines secret read from a pipeline can't sign an approval or a merge, and the webhook secret can't post a diff.
- "Connect repository" creates the second secret for repositories connected before, and shows it with the Pipelines variables; "Make new secrets" replaces both. README, `docs/bitbucket-pipelines.yml` and ADR 0006 updated.
- Checked on dev (2.96.0): unsigned posts are refused for both a diff and an approval (401); connecting the test repository without rotating showed two different 48-character secrets (values not read). Not checked: a signed post with each secret (that needs the secret values outside the page) and a real Pipelines run.

## 2026-12-09 — reviewer groups take account IDs and keep Class D (#72, Fable review J2+J5)
- Reviewer groups accept email addresses and Atlassian account IDs (`src/lib/reviewerGroups.js`, tested). Bitbucket hides emails, so a real pull request's approver is known only by account ID; before, saving dropped every entry without "@", and a real approval could never clear the "qualified" gap. A test shows a Bitbucket approval by account ID clearing that gap once the ID is in the group.
- An entry that is neither is refused with a message, and nothing is saved. Classes the form doesn't send (Class D) keep their list instead of being deleted. Duplicates are dropped.
- The form text and the README's Bitbucket section say where to put account IDs.
- Account IDs show as people, not raw IDs: in the review-request comment the Evidence agent posts they are Jira mentions (named and notified), and in the Confluence record a user link renders the name. Read-back of comments turns mentions into text.
- Checked on dev (2.91.0): saving Class C with "bob" was refused ("Not an email address or Atlassian account ID: bob. Nothing was saved.") and the stored groups were unchanged; saving a test account ID stored it; the original groups were then restored. Class D kept: unit-tested (the dev site has no Class D list). Record with an account ID in Class C (2.93.0, cap 0): the Confluence page showed the person's name ("dana.lee@pump.example, Junwei Lai"); the groups and the 2.2 record were then restored and re-signed. The Jira mention in an agent comment is unit-tested, not seen (it needs an approved agent run).

## 2026-12-09 — hotfix: sign-off was broken on main (#68)
- A review fix in PR 69 read `config.records` in `signOff` before `config` was declared, so every sign-off failed with "Cannot access 'config' before initialization". Found on dev while checking #72; my check of PR 69's second version had not re-run a sign-off. Fixed (`current.records`), with a test that `signOff` and `generateRecord` never use `config` before declaring it. `forge lint` and the unit tests don't catch this kind of error, so a site sign-off is now part of the check for any change to these resolvers.
- Checked on dev (2.95.0): signing off the release 2.2 record works ("Release 2.2 signed off, page version 8").

## 2026-12-09 — sign-off integrity (#79, Fable review S4+S3)
- Provenance keeps the version and SHA-256 of the record page it generated (Forge storage). A sign-off records whether the page was edited between generation and sign-off, and the screens say "⚠️ the page was edited after Provenance generated it, before sign-off".
- The live sign-off is kept in Forge storage (ADR 0003 amended). The Jira project property keeps a copy for display; if it differs from the kept one, the record shows "⚠️ … the sign-off in the project settings does not match the one Provenance kept", and the kept signer is shown. The kept copy of the signed page is now checked with `isSignedCopy`; a missing or changed copy, or a kept sign-off that can't be read, also shows as could-not-verify. Sign-offs made before this change keep showing as they were, and are moved to Forge storage the next time they are signed.
- `src/lib/signoffIntegrity.js` with tests, including a forged project-property sign-off that is never shown as unchanged.
- Checked on dev (2.100.0, cap 0): older sign-offs still showed normally; after regenerating 2.2 and editing its Confluence page by hand, signing off showed the edited-after-generation warning; changing the sign-off in the project property through the REST API showed the mismatch warning with the kept signer; regenerating and signing off again restored a clean "unchanged". Cap removed after.
- Not done: a hash of the change history at each save (optional in the review), and moving the superseded sign-off trail out of the project property.
- Review fixes (#79): a sign-off that exists only in the project property is trusted only for records generated before this change; for newer records it shows "the sign-off is not one Provenance kept", and Sign off is offered again. Signing never copies the property into Forge storage. Regenerate deletes the kept sign-off before saving. Older sign-offs say "signed before sign-offs were kept in Forge storage". Checked on dev: regenerated 2.2, wrote a property sign-off matching the live page's hash as "Mallory (forged)", saw the warning, signed off again, got a clean "unchanged" (the forged entry is in the superseded trail, as superseded).

## 2026-12-09 — "no" needs the whole diff (#77, Fable review S6)
- `record_safety_call` refuses "no" when `get_diff` left lines out, shortened a long line, or the stored Bitbucket diff was cut: "no" is a claim about the whole diff. "Yes" still needs only a shown changed line. The tool description and the Evidence agent's prompt say so.
- `get_diff` shows changed lines before context when not everything fits, so a change late in a long diff is still seen; the shown lines stay in diff order.
- `get_change` no longer says the diff "is not available yet" or returns `diff: null`; it points to `get_diff`.
- Not checked live (no paid runs); covered by tool tests, including 25 context lines before the one changed line.

## 2026-12-10 — rule check on Auditor answers (#83, Fable review S7)
- Every Auditor answer (agent or one call) now carries `ruleCheck`: for each change the answer cites, its label and open gaps as Provenance's rules work them out from the evidence, not the model; `missed` counts open gaps the answer didn't cite. The Rovo prompt shows it under "Rule check".
- `ruleCheck` in `src/agent/auditor.js`, with tests.
- Checked on dev (cap 0, so the agent stopped at the cap and the one-call path used the rule-based summary; no model cost): Rovo showed the Rule check section for release 2.3: PR-112 and PR-118 with no open gaps, the Bitbucket PR-7 with its two open gaps.
- Not checked: the agent path with a real model answer (paid; covered by tests and tomorrow's live eval).
- Review fixes (#83): the rule check now also covers changes reached through a cited gap, approval, work item or risk control, and every change in scope with an open gap, so a change the answer never cites can't hide; each gap says whether the answer cited it; capped at 20 changes and 10 gaps each with "more" counts; the agent path uses the asked release, like the one-call path; a partial run's note says the rule check still covers every change in scope. The Rovo prompt always shows the section, copies gap text exactly and marks gaps "not mentioned in the answer above". Re-checked in Rovo (cap 0): all five 2.3 changes listed with release, PR-7's two gaps shown.

## 2026-12-10 — Rovo actions check the user's access (#81, Fable review S8)
- Every Rovo read action, answer_audit_question and check_audit_answer first read, as the person asking, the project (and any work item named); if that fails they answer "You don't have access to project X, or it doesn't exist." and read nothing as the app. `src/lib/access.js` with tests, and a source check that each action checks before it reads.
- Checked on dev (cap 0) in Rovo with Audit Prep: find_changes for project ZZQX returned the access message; trace_requirement for PROV-1 worked as before.
- Not checked: a real project the user can't see (the dev site has one user who is admin everywhere). The 404/403 paths are covered by tests.
- A test that imports index.js under plain Node isn't possible (Forge packages need the bundler), so `npm test` has no import check; the site check covers it.
- Review fixes (#81): the trace follows links only inside its own project (it reads as the app, and the user was checked against that project), which also covers the Auditor agent. Access reads run in parallel; a moved work item's current project is checked too; a 401 asks the user to give the app consent instead of saying "no access". Re-checked in Rovo: ZZQX denied, PROV-1 trace still lists PROV-2 and PROV-3.

## 2026-12-10 — wording and docs (#85, Fable review J3, J4)
- J3: the README says a pull request belongs to a release only when it targets `release/<version>` or `release-<version>`; others show in the panel, traces and Audit Prep, but in no release record.
- J4: the README says when the Auditor answer falls back to the one-call answer, that slow or queued runs are not a fallback, and to set `AUDIT_ANSWER_MODE=single` for the demo if the Auditor agent's live eval is not green. Default left as the agent until tomorrow's live eval decides.
- Wording: "frozen"/"freeze" replaced by "edits detected with a hash" in the PRD and ADR 0003 (with a note: detect, not prevent; a sign-off is not a cryptographic signature). The record page no longer says "Signed off in Provenance" before anyone signs: it says sign-off is done and shown in Provenance, and that edits are not prevented, only shown.
- Checked on dev (cap 0): regenerated 2.2, its page carries the new sign-off text; signed off again, "unchanged".
- Review fixes (#85): the release rule matches the code (release/, release-, releases/, releases-, any case; no release means not in release records or release questions); the fallback text says a rule-based summary is used when the model can't run and that a late fallback comes on the next check; "prove" becomes "show" in the README, PRD and ADR 0008; "signed" becomes "signed off" in ADRs 0002 and 0003. The panel and Provenance page show "release none" instead of a blank (checked on dev).
- #87: the Provenance page intro and the app description say "Show how AI-written code was checked" instead of "Prove" (missed in #85). Checked on dev.

## 2026-12-10 — end of the Fable fix list
- Done: S1, S2, J2+J5, S5, S6, S4+S3 (#80), S8 (#82), S7 (#84), docs J3/J4/wording (#86, #88).
- Deferred: item 10, test results from the Pipelines step. It's optional, a judge can't trigger a real Pipelines run, and the Pipelines secret is readable by anyone who can run pipelines, so CI test results would need to be marked unverified (not closing gaps) or use a separate trusted source. Decide after the eval.
- Dev runs main (ea3504f) plus #88; checked at cap 0: regenerate and sign-off of 2.2 ("unchanged"), one Audit Prep auditor question with its Rule check. Cap removed.
- Next, before the eval: sync the shared agent runtime from hub 097b56e (agent.view and describe), as Departure Kit did.

## 2026-12-10 — demo video script (#89)
- `docs/DEMO.md`: 10 beats, about 4:38, about 560 words of voice-over. The differentiator is Jira refusing "Mark verified" on PROV-1 with Provenance's two reasons, held for 4 seconds. Forge call-out names the real modules; Audit Prep in Rovo is the Rovo Agents beat, marked "confirm after the eval". Before-recording checklist and the gaps are at the end.
- README: status line updated to December; the eval replay line fixed; where state is kept now matches the code (sign-offs in Forge storage, a display copy in the project property). PRD: the "3 minutes" left over from the first plan is now "under 5 minutes", and the demo outline points at the script.
- Not checked: the script read aloud with a stopwatch (estimated at 150 words a minute); the walk on a clean site, which recording needs (no reset button).

## 2026-12-10 — cost controls (#94)
- AI-off switch: the existing `LLM_DAILY_CAP=0`. New test `src/lib/aiOff.test.js`: at 0, the Evidence and Auditor agents make no model call and stop with "daily cap of 0 model calls reached", and the record summary and one-call answer use the rule-based fallback. No new variable needed. Review fix: live evals ignored the cap; now they stop when AI is off (they stay outside the daily cap otherwise, behind `EVAL_TOKEN`, which production doesn't have). A test checks that every `@forge/llm` caller is wired to the cap.
- Production: `LLM_DAILY_CAP=20` set (`forge variables list -e production`). It applies on the next production deploy. Code default unchanged (50).
- README: "Cost controls" section (cap, AI off and how to flip it, sharing off blocks new installs).

## 2026-12-10 — live eval, Sprint end (paid, one run each)
- Dev 2.119.0, main 10e5b68, through the hub's `scripts/live-evals.sh` with a fresh encrypted `EVAL_TOKEN`, one repeat, both suites in parallel (Auditor started about 20 s after). No re-runs. Total cost **$1.51** (23 `evalCost` lines; budget $2.00).
- **Evidence agent: 10 of 13 passed, 0 not run** (Sprint 2 was 8 of 10).
- **Auditor agent: 7 of 10 passed, 0 not run.** First real-model run. A1, the demo question ("every AI-written change to alarm handling in release 2.3"), passed. The default stays the agent path; `AUDIT_ANSWER_MODE=single` stays the fallback.
- Failures: five are expectations stricter than the answers (#91); Evidence 11 is also a real flaw (#93):
  - Evidence 1 and 3: the "claims a gap is closed" check flagged "Neither proposal closes its gap" (negation not caught) and a true "no open gaps" on a change that meets every condition.
  - Evidence 11: expected a get_change call (too strict: it used trace_requirement and get_diff and recorded the right verdict). But its answer cited the record_safety_call and record_verdict results, which aren't citable, so grounding dropped the diff, no-proposals and verdict claims (#93).
  - Auditor A8: for a change not in the history it tried get_change, cited the failure and said so; the scenario expected find_changes and a PR-112 citation.
  - Auditor A9: did not cite the requirement PROV-4 (it cited the change and its approval). Whether it must is still open (#91).
  - Auditor A10: 5 model calls against the scenario's limit of 3 (agent budget is 6): a cost signal against the shared daily cap. Its answer also says "sufficiently verified" next to "no recorded test runs" without reconciling them.
- Not checked: the Auditor agent answering in Rovo Chat on the real model (the eval runs the agent directly); do it in the demo rehearsal.

## 2026-12-15 — invented names in demo data (#97, refs #14)
- The demo's agent account is now "Pumpline Agent" (an app user, as Bitbucket marks apps) and PR-118's co-author is "Pumpline Assist [bot]". Both still label the same way (ai-authored, ai-assisted). The Provenance page says "the model" instead of the vendor's model name. Detection of real tools is unchanged.
- Load demo data now refreshes a sample change's commits too (approvals the user added are kept), so a site loaded earlier picks up the new names. A test checks the demo data has no third-party product names.
- Checked on dev (2.121.0): Load demo data → PR-112 "agent account: Pumpline Agent", PR-118 "trailer … Pumpline Assist [bot]". The dev site still shows real tool names on its Bitbucket test changes (not demo data).

## 2026-12-15 — submission text, production deploy, demo readiness (#14)
- Production: **2.0.0**, deployed from main 3fd3b01 (176 tests, `forge lint -e production` clean). Variables: `LLM_DAILY_CAP=20` only; no `EVAL_TOKEN`. Not installed anywhere; sharing is the owner's to turn on.
- `docs/SUBMISSION.md`: the Devpost text, Forge and Agents bonus write-up, judge steps, cost controls. Fact-checked by an independent reviewer against the code.
- Checked on dev (15 Dec): an edit to the 2.2 record page after sign-off shows "⚠️ changed since sign-off" (left that way: restoring it needs a regenerate, which costs a model call).
- Dev demo reset (no model spend): the change history was backed up to the project property `provenance-history-backup-20261215`, then Dana Lee's approval on PR-112, RUN-3 and the five Bitbucket test changes were removed, and PROV-1 moved back to To Do with Reopen. Load demo data refreshed the invented names. Result: PROV-1 has 2 gaps, coverage 80%, no third-party names in the app's screens.
- Still on dev: an Evidence run waiting for approval on PROV-1 (for a removed Bitbucket test change), which hides the "Ask the Evidence agent" button; 7 old Provenance comments on PROV-1; task PROV-9 linked to PROV-3; Jira's sidebar recommends third-party Jira apps by name.

## 2026-12-15 — record on the production install (#101)
- one-atlas-vzzq now runs **production 2.0.0** (installation 8ac0f888…, Jira and Confluence). The development install was uninstalled (`forge uninstall`), which removed its Forge storage; Jira project properties and Confluence pages stayed.
- On production, without model spend: Load demo data (PROV-1 To Do, 2 gaps, coverage 80%, invented names); the Provenance panel added to PROV-1 and PROV-3; production posted a fresh gap comment on PROV-1; Audit Prep shows once in Rovo.
- Found: the demo workflow's "Mark verified" validator still pointed at the dev environment, so the transition failed with "couldn't find validator". Repointed to production through the workflows API; checked that "Mark verified" on PROV-1 is refused with Provenance's two reasons. Issue #100 for a code fix (fresh installs are not affected).
- `docs/DEMO.md` "Before recording" is now for production: what's set up, and what's left right before recording (raise the cap, old comments and task PROV-9, Jira's sidebar, rehearse beat 6).
