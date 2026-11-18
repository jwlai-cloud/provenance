# Provenance

Prove how AI-written code was checked, before the auditor asks.

Provenance labels every code change linked to a requirement as human, AI-assisted, AI-authored or unknown, and shows which evidence set the label. AI-written or unknown changes on a risk control need three things before the requirement can be marked "Verified": approval by a human who did not run the agent, a linked test that passed after the merge, and a reviewer qualified for the risk class. See `docs/PRD.md` and `docs/adr/`.

> Status: steps 1 to 8 were walked by hand on our dev site (12–13 Nov 2026). They have not yet been followed on a clean site by someone outside the team (#12). See `docs/PROGRESS.md`.

## Try it (judge steps)

You need a Jira and Confluence Cloud site where you are a site admin, with Rovo turned on for step 8. Use a test site: the demo adds site-wide items (see step 2).

1. **Install** the app on Jira from the sharing link given on our Devpost entry. Step 7 (the change-control record) also needs the app added to Confluence on the same site. It is one installation that both products share. Without Confluence, everything else works and step 7 says what is missing.
2. **Load demo data.** In Jira, open **Apps → Provenance** and click **Load demo data**. It creates:
   - project **PROV**, a small insulin pump, with Requirement, Risk Control and Test work items;
   - a Requirement workflow whose "Mark verified" transition is guarded by Provenance;
   - reviewer groups per risk class, and a sample change history (commits, pull requests, approvals, test runs).

   It also adds site-wide items: the issue types Requirement, Risk Control and Test (existing types with these names are reused), the workflow "Provenance requirement workflow (demo)" and its workflow scheme. Step 7 adds the Confluence space PROVDEMO.

   Running it again keeps approvals, test runs and reviewer groups you changed, and only adds missing sample items. If the page says the validator could not be added, add **Provenance verification check** to the "Mark verified" transition by hand (Project settings → Workflows).

   The page then shows attribution coverage (80%) and every change with its label.
3. **See the flagged change.** Open the requirement **"Pump stops insulin when the tube is blocked"**. It has a comment from Provenance. Open the **Provenance** panel from the apps button under the title. The panel can take up to half a minute to load, and loads once it is scrolled into view. Change PR-112 is AI-authored (its commit author is an agent account). Two checks are missing:
   - no passing test since the change merged;
   - the approver is not in the Class C reviewers.
4. **Try to verify it.** Move the requirement to **Verified** ("Mark verified"). Jira blocks the move and lists the same reasons.
5. **Ask the Evidence agent.** In the same panel, the **Evidence agent** section has **Ask the Evidence agent about PR-112**. The agent reads the trace and the change, the rules decide what is missing, and it proposes fixes: a review request to the qualified reviewers, or a task to run the linked test. Each proposal waits for a project or Jira admin to **Approve** or **Reject**, and the timeline shows every step. For a change that comes in through the Bitbucket webhook, the agent starts by itself. Each run makes a few model calls.
6. **Close the gaps.**
   - In the panel, click **Demo: Dana Lee (Class C reviewer) approves PR-112**. In real use, approvals come from Bitbucket through the webhook (see Connect Bitbucket).
   - Open the linked Test work item ("Blocked-tube test…") and click **Record a passing run** in its Provenance panel.

   Back on the requirement, the panel shows no gaps. "Mark verified" now works.
7. **Generate the record.** On **Apps → Provenance**, click **Generate record** for release 2.3. Provenance builds the change-control record in Confluence: trace matrix, changes with their labels, approvals, test runs, open gaps and reviewer groups. Claude Opus 5 then writes the summary, which can take a few minutes. Every sentence cites row IDs, and any sentence without evidence is dropped. Click **Sign off**. Edit the Confluence page, and the Provenance page and panel show **changed since sign-off**.
8. **Ask the auditor's question.** Open Rovo Chat, pick **Audit Prep** in the agent picker (search for it, or enable it under **Browse agents**), and paste: *"Show every AI-written change to alarm handling in release 2.3 and how each was verified."* Each claim in the answer cites the row IDs behind it (work items, changes such as PR-112, approvals such as PR-112-A1, test runs such as RUN-2, gaps), with links for work items. Expect two changes: PR-112 (AI-authored, the commit author is an agent account) and PR-118 (AI-assisted, a Copilot co-author trailer), with how each was verified.

Your own work items: create a Requirement, link a Risk Control to it (label it `risk-class-C`), and link a Test to the risk control. The panel and the "Verified" check work on them. Code changes come from the bundled sample history, or from your own Bitbucket repository (next section).

## Connect Bitbucket (optional)

Provenance reads Bitbucket through a webhook. Only events after you add it are seen.

1. On **Apps → Provenance**, type the repository as `workspace/repository` and click **Connect repository** (Jira admins only). It shows a URL and a secret for that repository.
2. In Bitbucket, open the repository, then **Repository settings → Webhooks → Add webhook**. Paste the URL and the secret.
3. Choose these triggers: Repository push, and Pull request Created, Updated, Approved, Approval removed and Merged.
4. Name a work item key (for example `PROV-2`) in the pull request title, its branch or a commit message. To show AI help, add a trailer to the commit message, for example `Co-Authored-By: Claude <noreply@anthropic.com>`.

Within a minute of the pull request being created, the requirement gets a gap comment and the Evidence agent starts. After the merge, a "gap changed" comment follows.

Events without a matching signature are refused. A repository can only add changes to the project it was connected to.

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
- Every model call costs money; there is no free allowance. The cap is 50 calls per install per day, shared by the record, Auditor mode and the Evidence agent (`src/record.js`, `src/agent/run.js`).
- `npm test` replays the Evidence agent's 10 golden scenarios with recorded model replies (free). The paid live eval runs once per sprint.
- `vendor/llm` and `vendor/agent` are copies of the model wrapper and the agent runtime shared by our four apps. Their source is in the team hub repo; do not edit the copies here.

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

Shared state (change history, reviewer groups, sign-offs) is stored in Jira project properties, because Forge storage is split between Jira and Confluence: what the Jira side stores, the Confluence side cannot read.
