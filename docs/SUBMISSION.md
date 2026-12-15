# Submission: Devpost text and production build

Codegeist 2026. Category: Apps for Specialized Industries. Bonus: Agents. Solo entry, written as "I".
Deadline: 23 Dec 2026, 04:00 AWST.

## Production build

- Production runs **2.0.0**, deployed from `main` (3fd3b01) on 15 Dec 2026. `npm test` (176 pass) and `forge lint` (clean) were run before the deploy. The deploy output says it is eligible for Runs on Atlassian.
- Production variables: `LLM_DAILY_CAP=20`. No `EVAL_TOKEN`, so the live-eval triggers refuse every request in production. No `AUDIT_ANSWER_MODE`.
- Not installed on any site from production. Sharing is turned on by the app owner; the installation link is kept outside git. Paste it into Devpost from there, never into this repo.

## Devpost story (paste into the entry)

### One line

AI agents now write regulated code, and auditors will ask how it was checked: Provenance shows them, and blocks "Verified" until it was.

### Inspiration

Teams that build regulated software, like medical device software under IEC 62304, now ship code written by AI coding agents. Branch rules make sure someone approved a pull request. They can't show an auditor which code was AI-written, or that AI-written code touching a safety function got the extra checking it needs. Jira's history alone makes that hard to show.

### What it does

Provenance is a Forge app for Jira and Confluence.

- **Labels every change** linked to a requirement as human, AI-assisted, AI-authored or unknown, and shows which evidence set the label (an agent account as commit author, an AI co-author trailer, an agent-logs link, a Jira agent session).
- **Holds AI-written code on a risk control to a higher bar.** It needs three things: approval by a human who didn't run the agent, a linked test that passed after the merge, and a reviewer qualified for the risk class. The panel on the requirement names what is missing.
- **Blocks "Verified".** A Jira workflow validator refuses "Mark verified" while a gap is open, with the reasons, and fails closed.
- **Evidence agent:** reads the requirement, its risk controls, tests, changes and the diff (on the demo data; for real Bitbucket pull requests the diff comes from an optional Pipelines step), says whether the change touches the safety function, and proposes fixes (a comment asking the qualified reviewers to review, a task to rerun the test). The rules, not the model, decide what is missing. Nothing changes until a project or Jira admin clicks Approve.
- **Audit Prep in Rovo:** an auditor's question, such as "show every AI-written change to alarm handling in release 2.3", is answered by a multi-step Auditor agent over Provenance's read-only actions. Every claim cites the row it came from; a claim without evidence is dropped. A rule check lists every change in scope with an open gap, worked out by the rules, so a fluent answer can't leave one out. Provenance first checks that the person asking can see the project.
- **Change-control record in Confluence** per release: trace matrix, changes with their labels, test runs, open gaps and reviewer groups, built by code; the model writes only the summary, and every sentence cites a row. Sign-off stores the page version and a SHA-256 of its body in Forge storage. Provenance doesn't lock the page: an edit after sign-off shows as "changed since sign-off".

### How it uses Forge

- **Modules:** `jira:globalPage` (the Provenance page), `jira:issuePanel` (the panel on each work item), `jira:workflowValidator` (the "Verified" gate), `rovo:agent` (Audit Prep), `rovo:skill` (trace regulated changes) and 7 `action` modules, `webtrigger` (the signed Bitbucket webhook, plus two eval triggers that refuse every request without the eval token), `consumer` queues (agent steps and the record summary), a `scheduledTrigger` (a sweep that resumes stalled agent runs), and `llm` (Forge LLMs).
- **Model calls:** Forge LLMs only, Atlassian-hosted.
- **Storage:** Forge storage for sign-offs, a kept copy of the signed-off page when it is small enough, pull request diffs and agent runs; Jira project properties for the change history and reviewer groups.
- **No egress:** the manifest declares no outside hosts. The app is eligible for Runs on Atlassian.
- **One installation** shared by Jira (required) and Confluence (optional), so Rovo lists Audit Prep once.

### Agents bonus

- **Two AI agents on Forge LLMs:** the Evidence agent (proposes fixes, with approvals) and the Auditor agent (answers auditors, read-only).
- **Audit Prep** is a `rovo:agent` with a `rovo:skill` and 7 actions that other agents can call too.
- **Tested against the real model:** a live eval on 10 Dec 2026, calling the agents directly, passed 10 of 13 Evidence agent scenarios and 7 of 10 Auditor agent scenarios, including the demo question, for $1.51 in total. The failures and what I'm doing about them are tracked in the repository.

### How I built it

- **A shared agent runtime** I built on Forge and use across my Codegeist apps: queue-based steps, citations, an audit trail and daily caps. The model only proposes, rules decide, and nothing changes until a person clicks Approve.
- **Rules in plain, tested code:** labelling, the three conditions and the gate are pure functions with unit tests. `npm test` runs 176 tests, including replays of 13 Evidence agent and 10 Auditor agent scenarios with saved model replies, so it costs nothing.
- **Independent review:** each pull request was reviewed by a separate AI reviewer that hadn't seen my reasoning, and I fixed what it found.

### Challenges I ran into

- **Grounding:** every claim must cite a row a tool returned. Getting citations right had to be designed into the tools, not asked for in the prompt.
- **Trusting a sign-off:** project admins can edit Jira project properties through the API. The trusted sign-off moved to Forge storage, and a forged copy in the project property shows as a warning instead of "unchanged".
- **Scoping Rovo:** Rovo actions read as the app, so each one first checks, as the person asking, that they can see the project and work item.
- **Cost on judges' sites:** every model call is billed to me, so there is a per-site daily cap and an AI-off switch.

### Accomplishments that I'm proud of

- A hard gate inside the Jira workflow, with the same reasons shown in the panel and in the Rovo answer.
- An Auditor answer where every sentence cites evidence, with a rule check underneath that the model can't talk its way around.
- A change-control record whose edits after sign-off are detected.

### What I learned

- Agents are most useful when rules decide and people approve.
- Checks against the real model find things replays don't, like citations of the agent's own tool results.

### What's next

- Read AI attribution from more sources as Atlassian publishes agent identities.
- Test results from CI as evidence, marked by how far they can be trusted.
- A SOX and DORA wording preset for finance change management.

### Forge and bonus requirements (put in the entry)

- **Forge technology:** a Forge app on Jira and Confluence, eligible for Runs on Atlassian, using the modules above.
- **Agents:** Audit Prep (`rovo:agent`, `rovo:skill`, 7 actions) plus two AI agents on Forge LLMs, shown in the video.

### Judge setup (short version; full steps in the README, "Try it", in a slightly different order)

You need a Jira and Confluence Cloud site where you are a site admin, with Rovo on. Use a test site: the demo adds site-wide items (the issue types Requirement, Risk Control and Test, a demo workflow and scheme, and the Confluence space PROVDEMO).

1. Install Provenance from the installation link in this entry. Add it to Confluence on the same site for the record step.
2. **Apps → Provenance → Load demo data.** It creates project PROV (a small insulin pump), its work items, a "Verified" workflow and a sample change history.
3. Open the requirement "Pump stops insulin when the tube is blocked" and its **Provenance** panel: PR-112 is AI-authored with two gaps.
4. Try **Mark verified**: Jira blocks it and lists the reasons.
5. Click **Ask the Evidence agent about PR-112**, then **Approve** a proposal.
6. In Rovo Chat, pick **Audit Prep** and ask: "Show every AI-written change to alarm handling in release 2.3 and how each was verified."
7. Close the gaps (the demo approval, then **Record a passing run** on the test), and "Mark verified" goes through.
8. On the Provenance page, **Generate record** for release 2.3 and **Sign off**.

Each site gets at most 20 AI model steps a day. One walk-through is close to that: an Evidence run can use up to 12, an Auditor question up to 6, and the record summary 1. Past the cap, the agents stop and say so, and everything else keeps working.

## Cost controls

Every model call is billed to the app owner, not to the site that installed the app.

1. **Daily cap:** `LLM_DAILY_CAP=20` in production, per installation per day, shared by the Evidence agent, the Auditor agent, the one-call Auditor answer and the record summary. An Evidence run can also make up to 2 short follow-up calls outside the cap, asking for its verdict. Budgets are 12 steps for an Evidence run and 6 for an Auditor question, so a long walk-through can reach the cap.
2. **AI off for every site:** `forge variables set -e production LLM_DAILY_CAP 0`, then `forge deploy -e production`. The agents stop before their first model call, and the record and Auditor answer fall back to the rule-based summary. Labels, gaps, the gate and sign-off keep working. To turn AI back on, set the cap again and deploy.
3. **Stop new installs:** turn off sharing in the developer console. Sites that already installed the app keep it, under the cap.
