# Provenance

Prove how AI-written code was checked, before the auditor asks.

Provenance labels every code change linked to a requirement as human, AI-assisted, AI-authored or unknown, and shows which evidence set the label. AI-written or unknown changes on a risk control need three things before the requirement can be marked "Verified": approval by a human who did not run the agent, a linked test that passed after the merge, and a reviewer qualified for the risk class. See `docs/PRD.md` and `docs/adr/`.

> Status: these steps have not yet been walked end to end on a site. See `docs/PROGRESS.md`.

## Try it (judge steps)

You need a Jira and Confluence Cloud site where you are a site admin, with Rovo turned on for step 7. Use a test site: the demo adds site-wide items (see step 2).

1. **Install** the app on Jira from the sharing link given on our Devpost entry. Step 6 (the change-control record) also needs the app added to Confluence on the same site. It is one installation that both products share. Without Confluence, everything else works and step 6 says what is missing.
2. **Load demo data.** In Jira, open **Apps → Provenance** and click **Load demo data**. It creates:
   - project **PROV**, a small insulin pump, with Requirement, Risk Control and Test work items;
   - a Requirement workflow whose "Mark verified" transition is guarded by Provenance;
   - reviewer groups per risk class, and a sample change history (commits, pull requests, approvals, test runs).

   It also adds site-wide items: the issue types Requirement, Risk Control and Test (existing types with these names are reused), the workflow "Provenance requirement workflow (demo)" and its workflow scheme. Step 6 adds the Confluence space PROVDEMO.

   Running it again keeps approvals, test runs and reviewer groups you changed, and only adds missing sample items. If the page says the validator could not be added, add **Provenance verification check** to the "Mark verified" transition by hand (Project settings → Workflows).

   The page then shows attribution coverage (80%) and every change with its label.
3. **See the flagged change.** Open the requirement **"Pump stops insulin when the tube is blocked"**. It has a comment from Provenance. Open the **Provenance** panel from the apps button under the title. Change PR-112 is AI-authored (its commit author is an agent account). Two checks are missing:
   - no passing test since the change merged;
   - the approver is not in the Class C reviewers.
4. **Try to verify it.** Move the requirement to **Verified** ("Mark verified"). Jira blocks the move and lists the same reasons.
5. **Close the gaps.**
   - In the panel, click **Demo: Dana Lee (Class C reviewer) approves PR-112**. Reading approvals from Bitbucket is planned, not built.
   - Open the linked Test work item ("Blocked-tube test…") and click **Record a passing run** in its Provenance panel.

   Back on the requirement, the panel shows no gaps. "Mark verified" now works.
6. **Generate the record.** On **Apps → Provenance**, click **Generate record** for release 2.3. Provenance builds the change-control record in Confluence: trace matrix, changes with their labels, approvals, test runs, open gaps and reviewer groups. Claude Opus 5 then writes the summary, which can take a few minutes. Every sentence cites row IDs, and any sentence without evidence is dropped. Click **Sign off**. Edit the Confluence page, and the Provenance page and panel show **changed since sign-off**.
7. **Ask the auditor's question.** Open Rovo Chat, choose **Browse agents**, enable **Audit Prep**, and paste: *"Show every AI-written change to alarm handling in release 2.3 and how each was verified."* Each claim in the answer cites the row IDs behind it (work items, changes such as PR-112, approvals such as PR-112-A1, test runs such as RUN-2, gaps), with links for work items. Expect two changes: PR-112 (AI-authored, the commit author is an agent account) and PR-118 (AI-assisted, a Copilot co-author trailer), with how each was verified.

Your own work items: create a Requirement, link a Risk Control to it (label it `risk-class-C`), and link a Test to the risk control. The panel and the "Verified" check work on them. Code changes come only from the bundled sample history for now; reading Bitbucket is not built yet.

## Connect Bitbucket (optional)

Provenance reads Bitbucket through a webhook. Only events after you add it are seen.

1. On **Apps → Provenance**, type the repository as `workspace/repository` and click **Connect repository** (Jira admins only). It shows a URL and a secret for that repository.
2. In Bitbucket, open the repository, then **Repository settings → Webhooks → Add webhook**. Paste the URL and the secret.
3. Choose these triggers: Repository push, and Pull request Created, Updated, Approved, Approval removed and Merged.
4. Name a work item key (for example `PROV-2`) in the pull request title, its branch or a commit message.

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
- Every model call costs money; there is no free allowance. The cap is 50 calls per install per day (`src/lib/cap.js`). To change it, set the Forge variable `LLM_DAILY_CAP` and deploy again, for example `forge variables set -e development LLM_DAILY_CAP 0`. It must be a whole number from 0 to 1000; when it is unset or not valid, the cap is 50. 0 turns model calls off, but a record summary already in the cache is still shown.
- `vendor/llm` is a copy of the `@forge/llm` wrapper shared by our four apps. Its source is in the team hub repo; do not edit the copy here.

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
| `src/frontend/` | UI Kit screens: Provenance page, issue panel |
| `prompts/agent.txt` | Audit Prep agent prompt |
| `skills/trace-regulated-changes/` | `rovo:skill` packaging the trace actions |

Shared state (change history, reviewer groups, sign-offs) is stored in Jira project properties, because Forge storage is split between Jira and Confluence: what the Jira side stores, the Confluence side cannot read.
