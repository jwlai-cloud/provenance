# Provenance

Prove how AI-written code was checked, before the auditor asks.

Provenance labels every code change linked to a requirement as human, AI-assisted, AI-authored or unknown, and shows which evidence set the label. AI-written or unknown changes on a risk control need three things before the requirement can be marked "Verified": approval by a human who did not run the agent, a linked test that passed after the merge, and a reviewer qualified for the risk class. See `docs/PRD.md` and `docs/adr/`.

> Status: these steps have not yet been walked end to end on a site. See `docs/PROGRESS.md`.

## Try it (judge steps)

You need a Jira and Confluence Cloud site where you are a site admin, with Rovo turned on for step 7. It takes about 5 minutes.

1. **Install** the app from the sharing link on Jira and on Confluence.
2. **Load demo data.** In Jira, open **Apps → Provenance** and click **Load demo data**. It creates:
   - project **PROV**, a small insulin pump, with Requirement, Risk Control and Test work items;
   - a Requirement workflow whose "Mark verified" transition is guarded by Provenance;
   - reviewer groups per risk class, and a sample change history (commits, pull requests, approvals, test runs).

   The page then shows attribution coverage (80%) and every change with its label.
3. **See the flagged change.** Open the requirement **"Pump stops insulin when the tube is blocked"**. It has a comment from Provenance. Open the **Provenance** panel from the apps button under the title. Change PR-112 is AI-authored (its commit author is an agent account). Two checks are missing:
   - no passing test since the change merged;
   - the approver is not in the Class C reviewers.
4. **Try to verify it.** Move the requirement to **Verified** ("Mark verified"). Jira blocks the move and lists the same reasons.
5. **Close the gaps.**
   - In the panel, click **Demo: Dana Lee (Class C reviewer) approves PR-112**. In real use, approvals come from Bitbucket.
   - Open the linked Test work item ("Blocked-tube test…") and click **Record a passing run** in its Provenance panel.

   Back on the requirement, the panel shows no gaps. "Mark verified" now works.
6. **Generate the record.** On **Apps → Provenance**, click **Generate record** for release 2.3. Provenance builds the change-control record in Confluence: trace matrix, changes with their labels, approvals, test runs, open gaps and reviewer groups. Claude Opus 5 then writes the summary, which can take a few minutes. Every sentence cites row IDs, and any sentence without evidence is dropped. Click **Sign off**. Edit the Confluence page, and the Provenance page and panel show **changed since sign-off**.
7. **Ask the auditor's question.** Open Rovo Chat, choose **Browse agents**, enable **Audit Prep**, and paste: *"Show every AI-written change to alarm handling in release 2.3 and how each was verified."* Each claim in the answer links to the change, approval, test run or gap behind it.

To try your own data: create a Requirement, link a Risk Control to it (label it `risk-class-C`), and link a Test to the risk control. Changes reach Provenance through the change history. The sample is bundled; reading Bitbucket is not built yet.

## Develop

Forge CLI 15 needs Node 22.23.4 or newer.

```bash
npm install
npm test
forge lint
forge deploy -e development
forge install --upgrade -s <site>.atlassian.net -p Jira -e development
forge install --upgrade -s <site>.atlassian.net -p Confluence -e development
forge logs -e development --since 15m
```

- A scope change is a major version. Add `--approve MAJOR_VERSION_RULE` to `forge deploy`, then upgrade both installs.
- Every model call costs money; there is no free allowance. The cap is 50 calls per install per day (`src/record.js`).
- `vendor/llm` is a copy of the hub's shared wrapper. Change it in the hub and sync it; do not edit it here.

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

Shared state (change history, reviewer groups, sign-offs) is stored in Jira project properties, because Forge storage is split between Jira and Confluence (DDG ADR 0005).
