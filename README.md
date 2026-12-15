# Provenance

Show how AI-written code was checked, before the auditor asks.

Provenance labels every code change linked to a requirement as human, AI-assisted, AI-authored or unknown, and shows which evidence set the label. AI-written or unknown changes on a risk control need three things before the requirement can be marked "Verified": approval by a human who did not run the agent, a linked test that passed after the merge, and a reviewer qualified for the risk class. See `docs/PRD.md` and `docs/adr/`.

> Status (15 Dec 2026): each step has been done by hand on my dev site, though not in one sitting in this order. Sign-off checks were done on the site: an edit before sign-off and a changed project property (9–10 Dec), and "changed since sign-off" after editing the record page (15 Dec). Not checked yet: the whole walk on a clean site by someone else (#12), and Audit Prep answering in Rovo Chat on the real model. Live eval on 10 Dec, one run each on the real model: Evidence agent 10 of 13 scenarios, Auditor agent 7 of 10, including the demo question. Five of the six failures are expectations stricter than the answers (#91); one is a real citation flaw in the Evidence agent's answer (#93). See `docs/PROGRESS.md`.

## Try it (judge steps)

You need a Jira and Confluence Cloud site where you are a site admin, with Rovo turned on for step 8. Use a test site: the demo adds site-wide items (see step 2).

1. **Install** the app on Jira from the installation link given in the Devpost entry. Step 7 (the change-control record) also needs the app added to Confluence on the same site. It is one installation that both products share. Without Confluence, everything else works and step 7 says what is missing.
2. **Load demo data.** In Jira, open **Apps → Provenance** and click **Load demo data**. It creates:
   - project **PROV**, a small insulin pump, with Requirement, Risk Control and Test work items;
   - a Requirement workflow whose "Mark verified" transition is guarded by Provenance;
   - reviewer groups per risk class, and a sample change history (commits, pull requests, approvals, test runs).

   It also adds site-wide items: the issue types Requirement, Risk Control and Test (existing types with these names are reused), the workflow "Provenance requirement workflow (demo)" and its workflow scheme. Step 7 adds the Confluence space PROVDEMO.

   Running it again keeps approvals, test runs and reviewer groups you changed, and only adds missing sample items. If the page says the validator could not be added, add **Provenance verification check** to the "Mark verified" transition by hand (Project settings → Workflows).

   The page then shows attribution coverage (80%) and every change with its label.
3. **See the flagged change.** Open the requirement **"Pump stops insulin when the tube is blocked"**. It has a comment from Provenance. Open the **Provenance** panel from the apps button under the title. The panel can take up to half a minute to load, and loads once it is scrolled into view. Change PR-112 is AI-authored (its commit author is an agent account). Two checks are missing (Provenance calls each missing check a *gap*):
   - no passing test since the change merged;
   - the approver is not in the Class C reviewers.
4. **Try to verify it.** Move the requirement to **Verified** ("Mark verified"). Jira blocks the move and lists the same reasons.
5. **Ask the Evidence agent** (do this before step 6, while the gaps are open). In the same panel, the **Evidence agent** section has **Ask the Evidence agent about PR-112**. The agent reads the requirement, its risk controls, tests and changes. Provenance's rules, not the model, decide what is missing. The agent then proposes a fix for each gap:
   - a comment on the requirement that names the qualified reviewers for the risk class;
   - a Jira task, linked to the test, to run the test again (or a comment on the test if the project has no Task type).

   Each proposal waits for a project or Jira admin to click **Approve** or **Reject**. Approving creates that comment or task on your site. Approving doesn't close a gap: step 6 does. The timeline shows every step the agent took. Each run makes a few model calls.
6. **Close the gaps.**
   - In the panel, click **Demo: Dana Lee (Class C reviewer) approves PR-112**. In real use, approvals come from Bitbucket through the webhook (see Connect Bitbucket).
   - Open the linked Test work item ("Blocked-tube test…") and click **Record a passing run** in its Provenance panel.

   Back on the requirement, the panel shows no gaps. "Mark verified" now works.
7. **Generate the record.** On **Apps → Provenance**, click **Generate record** for release 2.3. Provenance builds the change-control record in Confluence: trace matrix, changes with their labels, approvals, test runs, open gaps and reviewer groups. The model (Claude, through Forge LLMs) then writes the summary, which can take a few minutes. Every sentence cites row IDs, and any sentence without evidence is dropped. Click **Sign off**. Provenance stores the page version, a SHA-256 of its body and who signed off. It does not lock the page: edit it, and the Provenance page and panel show **changed since sign-off**.
8. **Ask the auditor's question.** Open Rovo Chat, click the agent name at the top of the chat to open the agent picker, and pick **Audit Prep** (search for it, or enable it under **Browse agents**), and paste: *"Show every AI-written change to alarm handling in release 2.3 and how each was verified."* Each claim in the answer cites the row IDs behind it (work items, changes such as PR-112, approvals such as PR-112-A1, test runs such as RUN-2, gaps), with links for work items. Expect two changes: PR-112 (AI-authored, the commit author is an agent account, Pumpline Agent) and PR-118 (AI-assisted, a co-author trailer from an AI assistant, Pumpline Assist [bot]), with how each was verified.

Your own work items: create a Requirement, link a Risk Control to it (label it `risk-class-C`), and link a Test to the risk control. The panel and the "Verified" check work on them. Code changes come from the bundled sample history, or from your own Bitbucket repository (next section).

Who can change evidence: recording a test run, adding the demo approval, saving reviewer groups, starting the Evidence agent (it spends model calls), generating a record and signing it off need a project or Jira admin; loading demo data and connecting a repository need a Jira admin. A sign-off stores the signer's account ID. A regenerated or re-signed record keeps its earlier sign-off as superseded (with its hash, when, why and by whom; the last 30 are kept). Rovo actions and Auditor questions first check, as the person asking, that they can see the project and any work item named; otherwise they answer "You don't have access…".

## Connect Bitbucket (optional)

Provenance reads Bitbucket through a webhook. Only events after you add it are seen.

1. On **Apps → Provenance**, type the repository as `workspace/repository` and click **Connect repository** (Jira admins only). It shows a URL and a secret for that repository.
2. In Bitbucket, open the repository, then **Repository settings → Webhooks → Add webhook**. Paste the URL and the secret.
3. Choose these triggers: Repository push, and Pull request Created, Updated, Approved, Approval removed and Merged.
4. Name a work item key (for example `PROV-2`) in the pull request title, its branch or a commit message. A pull request belongs to a release only when it targets a branch whose name starts with `release/`, `release-`, `releases/` or `releases-`, in any case (for example `release/2.3`). Pull requests to other branches, such as `main`, have no release: they show in the panel, the traces and Audit Prep questions that name no release, but not in a release record or in answers about a release. To show AI help, add a trailer to the commit message, for example `Co-Authored-By: Claude <noreply@anthropic.com>`.

Connecting a repository needs step 2 done first, and work item keys must be in project PROV.

Bitbucket hides email addresses, so approvals from a real pull request are matched by Atlassian account ID. To let a real approval clear the "qualified" check, add the reviewer's account ID (from their Atlassian profile URL, for example `712020:…`) to the reviewer group for the risk class on the Provenance page.

When a pull request names a PROV key and its change is AI-written (or of unknown authorship) on a risk control with an open gap, the requirement gets a "verification gap opened" comment and the Evidence agent starts on its own. If another agent run on that requirement is still waiting for approval, the new change gets its run on its next webhook event, or by hand from the panel. After the merge, a "verification gap changed" comment shows the updated test gap.

Events without a matching signature are refused. A repository can only add changes to the project it was connected to.

### Optional: let the Evidence agent read pull request diffs

With the webhook alone, the Evidence agent can't see what a pull request changed, so its "does this touch the safety function?" call is "unclear". A Pipelines step can send each pull request's diff:

1. In the repository, open **Repository settings → Repository variables** and add two **Secured** variables:
   - `PROVENANCE_URL`: the URL shown by **Connect repository**.
   - `PROVENANCE_SECRET`: the Pipelines secret shown there. It is not the webhook secret: it can only sign diffs, so someone who reads it from a pipeline can't fake an approval or a merge.
2. Copy [`docs/bitbucket-pipelines.yml`](docs/bitbucket-pipelines.yml) to `bitbucket-pipelines.yml` at the repository root (or add its step to your existing file), and enable Pipelines.
3. Open or update a pull request. The step signs the diff with the secret and posts it.

- Provenance keeps up to 300 diff lines (context included) per pull request, and the step sends at most the first 200 KB. The agent is told when a diff was cut.
- A diff is used only while it matches the pull request's latest commit; after a new push it waits for the next pipeline run.
- The step never fails the pipeline. Pull requests from forks don't get secured variables, so nothing is sent for them.
- The secret stays in the secured variable; never put it in the file. Anyone who can run pipelines in the repository can read it, which is why it is separate from the webhook secret. "Make new secrets" replaces both.

Upgrading from a version before the separate Pipelines secret: click **Connect repository** again and put the new Pipelines secret in `PROVENANCE_SECRET`. A step still using the webhook secret is refused, and since the step never fails the pipeline, that shows only as "Provenance did not accept the diff" in its log.

The demo data already has diffs, so the judge steps don't need this.

## Develop

Forge CLI 15 needs Node 22.23.4 or newer. To deploy your own copy, run `forge login`, then `forge register` to get your own app ID in `manifest.yml`.

```bash
npm install
npm test
forge lint
forge deploy -e development
forge install --upgrade -s <site>.atlassian.net -p Jira -e development
forge install --upgrade -s <site>.atlassian.net -p Confluence -e development   # connects Confluence to the same installation
forge logs -e development --since 15m
```

- A scope change is a major version. Add `--approve MAJOR_VERSION_RULE` to `forge deploy`, then upgrade both installs.
- Every model call costs money; there is no free allowance. The cap is 50 calls per install per day, shared by the record summary, Audit Prep's answers and the Evidence agent (`src/lib/cap.js`). At the cap the record uses a plain summary, and an agent run stops with "daily cap reached". To change it, set the Forge variable `LLM_DAILY_CAP` and deploy again, for example `forge variables set -e development LLM_DAILY_CAP 0`. It must be a whole number from 0 to 1000; when it is unset or not valid, the cap is 50. 0 turns model calls off, but a record summary already in the cache is still shown.
- Auditor mode answers through the Auditor agent, a multi-step run over the read tools: up to 6 model calls per question, from the same daily cap. It falls back to the one-call answer (one model call over the same evidence rows, or a rule-based summary when the model can't run, for example at the daily cap) when the agent can't start, or when its run ends without a cited answer. If that happens late in the request, Rovo gets the fallback on its next `check_audit_answer`. A run that is slow or queued is not a fallback: Rovo is told to ask again with `check_audit_answer`; the prompt asks it to check at most 3 times. The answer says which path made it ("via": "agent" or "one call"); a fallback also has a note saying why. Set the Forge variable `AUDIT_ANSWER_MODE` to `single` to always use the one-call answer: faster, and the fallback for the demo if the agent path misbehaves in rehearsal (it passed the demo question in the 10 Dec live eval).
- `npm test` also replays 13 Evidence agent scenarios and 10 Auditor agent scenarios with saved model replies, so it costs nothing. The paid run against the real model happens once per sprint. Last run, 10 Dec 2026: Evidence agent 10 of 13, Auditor agent 7 of 10, $1.51 for both; the failures are in #91 and #93.
- `vendor/llm` and `vendor/agent` are copies of the model wrapper and the agent runtime shared by my Codegeist apps. Their source is in my hub repo; do not edit the copies here.

## Cost controls

Every model call is billed to the app owner, not to the site that installed it. Three controls limit that:

- **Daily cap.** `LLM_DAILY_CAP` is the number of model steps per installation per day, shared by the Evidence agent, the Auditor agent, the one-call Auditor answer and the record summary. Production is set to **20**. Development uses the default of 50 unless it's set. It is a whole number from 0 to 1000. The cap is per installation, so the total grows with the number of sites that install the app. An Evidence run can also make up to 2 short follow-up calls outside the cap, asking for its verdict.
- **AI off.** Set the cap to 0: `forge variables set -e production LLM_DAILY_CAP 0`, then `forge deploy -e production`. Both agents stop before their first model call with "daily cap of 0 model calls reached". The record and the Auditor answer fall back to the rule-based summary. Live evals stop too. Everything else in Provenance (labels, gaps, the "Verified" gate, sign-off) does not use the model and keeps working. Rovo Chat itself runs on Atlassian's model, not on this cap; Provenance's Rovo actions do use it. To turn AI back on, set the cap again (for example to 20) and deploy. A test checks that 0 means no model calls (`src/lib/aiOff.test.js`).
- **Sharing.** Turning off the app's sharing link in the developer console stops new installations. Sites that already installed it keep it, under the cap.

A changed variable takes effect on the next deploy to that environment. Live evals run outside the daily cap, behind `EVAL_TOKEN`; production has no `EVAL_TOKEN`, so its eval triggers refuse every request.

## Where things are

| Path | What |
|---|---|
| `manifest.yml` | Modules, scopes |
| `src/lib/provenance.js` | Labelling, sufficiency check, coverage, citation rule (unit tested) |
| `src/lib/sample.js` | Bundled demo project and change history |
| `src/data.js` | Reads the trace from Jira, runs the rules, comments on new gaps |
| `src/demo.js` | Load demo data: issue types, workflow with the validator, project, work items, history |
| `src/record.js` | Change-control record, sign-off hash, Auditor mode answers |
| `src/index.js` | Resolvers, workflow validator, Rovo actions, async consumer |
| `src/webhook.js`, `src/lib/webhook.js` | Bitbucket webhook: signature check, push and pull request events (ADR 0006) |
| `src/lib/bitbucket.js` | Maps Bitbucket pull requests, commits and approvals to changes |
| `src/agent/` | Evidence agent: tools, prompt, runs, golden eval scenarios |
| `src/frontend/` | UI Kit screens: Provenance page, issue panel |
| `prompts/agent.txt` | Audit Prep agent prompt |
| `skills/trace-regulated-changes/` | `rovo:skill` packaging the trace actions |

Where state is kept:

- **Jira project properties:** the change history, the reviewer groups, the record page links, and a copy of each sign-off for display.
- **Forge storage:** the trusted sign-off, the mark of the page Provenance generated, the kept copy of the signed-off page, pull request diffs, and agent runs.

If the copy in the project property differs from the one in Forge storage, the record shows a warning instead of "unchanged" (ADR 0003). Diffs are kept for 90 days.
