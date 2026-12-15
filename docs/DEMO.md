# Provenance demo video script

Codegeist 2026, Apps for Specialized Industries, Rovo Agents bonus. Solo individual entry.

- **Target runtime:** 4:38 (hard limit 5:00; judges stop at 5:00). Each slot is the beat's spoken time plus its clicks and holds; waits are cut, and the voice-over runs over the cuts.
- **Voice-over:** about 560 words (about 3:45 spoken), read at about 150 words a minute.
- **Differentiator frame:** Jira refusing "Mark verified" on PROV-1 with Provenance's two reasons (beat 4). Hold it for 4 seconds.
- **Upload:** public YouTube. No music unless it is royalty-free. No third-party trademarks: see "Names on screen" below.

Keys below are the ones on the dev site (PROV-1 requirement, PROV-2 risk control, PROV-3 test). On a new site, Load demo data may give other numbers: check them on the Provenance page before recording and update the voice-over.

## Shot list

| # | Time | Beat |
|---|---|---|
| 1 | 0:00–0:14 | Cold open: the stake |
| 2 | 0:14–0:37 | Who it's for and why it matters |
| 3 | 0:37–1:17 | The panel: label, evidence, two gaps |
| 4 | 1:17–1:40 | Jira blocks "Verified" (differentiator, held) |
| 5 | 1:40–2:15 | Evidence agent proposes fixes; a person approves |
| 6 | 2:15–2:57 | Audit Prep in Rovo answers the auditor (Rovo Agents bonus) |
| 7 | 2:57–3:25 | Close the gaps; "Verified" goes through |
| 8 | 3:25–3:58 | Change-control record, sign-off, edit detected |
| 9 | 3:58–4:27 | How it's built on Forge |
| 10 | 4:27–4:38 | Close |

Beats 3–7 change the demo state and there is no reset, so record them in one pass, in this order (see "Before recording").

### 1. Cold open (0:00–0:14)

- **On screen:** PROV-1 "Pump stops insulin when the tube is blocked" in Jira, already scrolled to the Provenance panel. Zoom on the PR-112 row: the **ai-authored** lozenge. The "Label set by" line names the invented agent account, Pumpline Agent. Title text from the first frame: **Provenance**, with the line "AI wrote this safety change. Was it checked?"
- **Click path:** none (pre-opened).
- **Voice-over (29 words):** "This change to an insulin pump's blocked-tube alarm was written by an AI coding agent. Someone approved it. But not a qualified reviewer, and no test has run since."
- **Data:** demo data loaded, PR-112's gaps open.

### 2. Who it's for (0:14–0:37)

- **On screen:** the Provenance page (**Apps → Provenance**): the top text and the **Changes** list with its labels (human, ai-assisted, ai-authored, unknown).
- **Click path:** Apps → Provenance. Cut the page load.
- **Voice-over (53 words):** "This is Provenance. It's for teams building regulated software, like medical devices under IEC 62304, who now ship code written by agents. An auditor will ask which code was AI-written and how it was checked. Jira's history alone makes that hard to show. Provenance labels every change and shows the evidence behind it."

### 3. The panel (0:37–1:17)

- **On screen:** back on PROV-1, the Provenance panel. Pan down: the warning **"Cannot be marked Verified: 2 gaps open"** with the two gaps, then **Risk controls and tests** (PROV-2, Class C; test PROV-3), then **Code changes**: PR-112 with one ❌ line for PROV-2 listing both gaps.
- **Technique:** crop or blur the "Demo: Dana Lee (Class C reviewer) approves PR-112" button during this pan; it is shown in beat 7.
- **Click path:** open PROV-1 → apps button under the title → **Provenance**. Cut the panel load (it can take up to 30 seconds).
- **Voice-over (97 words):** "Here's the requirement: the pump stops insulin when the tube is blocked. Its risk control is Class C, the highest risk in this project. PR-112 changed it. Provenance labels it AI-authored, because the commit author is an agent account, and says which evidence set that label. For AI-written code on a risk control, it asks for three things: a human approver who didn't run the agent, a passing test after the merge, and a reviewer qualified for the risk class. Two are missing: no passing test since the merge, and the approver isn't a Class C reviewer."

### 4. Jira blocks "Verified" (1:17–1:40), the differentiator

- **On screen:** the status button on PROV-1 → **Mark verified**. Jira refuses with the validator's message: *"Provenance: PROV-1 cannot be marked Verified. 2 verification gaps open: PR-112 on PROV-2: No passing test since this change merged (PROV-3); PR-112 on PROV-2: Approver not in Class C reviewers (Alex Kim)."*
- **Technique:** **hold the error for 4 seconds** with no voice-over, then zoom on the two reasons.
- **Voice-over (39 words, after the hold):** "So Jira won't let anyone mark it Verified. This is a Forge workflow validator: the check runs inside Jira's own transition, and it fails closed. The gate sits at verification, where the regulated record is made, not at merge."

### 5. Evidence agent (1:40–2:15)

- **On screen:** the panel's **Evidence agent** section → **Ask the Evidence agent about PR-112**. The timeline fills in. Proposals appear as approval cards, each with **Approve** and **Reject** (on the current runtime the titles are "Approve request_qualified_review?" and "Approve create_test_task?", with the arguments below). Click **Approve** on the review request; show the new comment on PROV-1.
- **Click path:** Ask the Evidence agent about PR-112 → wait (cut) → Approve.
- **Waits to cut:** the agent run (a minute or more). If the panel says "Waiting for the queue", the run can take up to about 11 minutes, and the panel stops polling after 5 minutes: click **Refresh**.
- **Retake rule:** a model proposes the fixes, so the set can differ per run. If no review request is proposed, use the run's other proposal and adjust the voice-over, or retake on a clean state.
- **Voice-over (70 words):** "The Evidence agent works the gap. It reads the requirement, the risk control, the test and the diff, and says whether the change touches the safety function. The rules, not the model, decide what's missing. Then it proposes fixes, like a review request to the qualified Class C reviewers, or a task to rerun the test. Nothing changes until an admin clicks Approve, and every step is in the timeline."
- **Cost:** a few paid model calls. Record it once.

### 6. Audit Prep in Rovo (2:15–2:57), the Rovo Agents bonus

> **Passed once in the eval (10 Dec 2026).** The Auditor agent passed 7 of 10 scenarios on the real model, including this exact demo question (A1), in one run, called directly rather than through Rovo. None of the three failures is on the demo path (#91). Keep the agent path. The fallback stays: if a take goes wrong, set the Forge variable `AUDIT_ANSWER_MODE=single` (the one-call answer) and drop "multi-step" from the voice-over.

- **On screen:** Rovo Chat → agent picker → **Audit Prep**. Click the starter **"Auditor mode: show every AI-written change to alarm handling in release 2.3"**. Scroll the answer: claims citing their rows (work item keys are links; change, approval and test run IDs are shown as code), then the **Rule check** section, where PR-112 shows its two open gaps.
- **Click path:** Ask Rovo → agent name → search "Audit" → Audit Prep → starter.
- **Waits to cut:** the answer (up to about 15 seconds, more if Rovo checks again).
- **On-screen text:** "Rovo agent + rovo:skill + 7 Forge actions".
- **Voice-over (84 words):** "Mid-audit, the QA lead asks Audit Prep, a Rovo agent built into Provenance. It runs a multi-step Auditor agent over Provenance's read-only actions, and every claim cites the row it came from: the change, the approval, the test run. A claim without evidence is dropped. Below it, a rule check lists every change in scope with an open gap, from the rules, not the model, so a fluent answer can't leave one out. Provenance also checks that the person asking can see the project."

### 7. Close the gaps (2:57–3:25)

- **On screen:** click **Demo: Dana Lee (Class C reviewer) approves PR-112**. Open test PROV-3 → its panel → **Record a passing run**. Back on PROV-1: **"No verification gaps"** (green). Click **Mark verified**: it goes through.
- **Waits to cut:** each panel reload.
- **Voice-over (44 words):** "Now the team does the work. A Class C reviewer approves. In real use, that approval comes from Bitbucket through a signed webhook. The test is run again and passes. The panel goes green, and this time Jira lets the requirement move to Verified."

### 8. Record and sign-off (3:25–3:58)

- **On screen:** Provenance page → **Change-control records** → **Generate record** for release 2.3 (it reads **Regenerate record** if a record exists) → **Open the record** (Confluence page: summary, trace matrix, changes, test runs, open gaps, reviewer groups). Back → **Sign off**: the notice "Release 2.3 signed off" with page version and SHA-256. Edit the Confluence page and save. The Provenance page shows **"⚠️ changed since sign-off"**.
- **Waits to cut:** the summary (can take a few minutes), each reload.
- **Voice-over (54 words):** "At release, Provenance writes the change-control record in Confluence. The tables come from code; the model writes only the summary, and every sentence cites a row. Sign-off stores the page version and a SHA-256 of its body. Provenance doesn't lock the page. If anyone edits it after sign-off, Provenance shows it: changed since sign-off."

### 9. Built on Forge (3:58–4:27)

- **On screen:** a simple diagram card (Jira page and issue panel, workflow validator, Rovo agent and actions, the record page in Confluence, Bitbucket webhook, Forge LLMs, Forge storage), or `manifest.yml` scrolled slowly.
- **Voice-over (66 words, the Forge call-out):** "Provenance is one Forge app across Jira and Confluence. A Jira global page and issue panel, a workflow validator for the gate, a Rovo agent with a skill and seven actions, a web trigger for Bitbucket, queues and a scheduled trigger for the agent runs, Forge LLMs for the model calls, and Forge storage for sign-offs. It declares no outside hosts: the data stays in Atlassian."

### 10. Close (4:27–4:38)

- **On screen:** Provenance page: the **Attribution coverage** line. End card: "Provenance: show how AI-written code was checked, before the auditor asks." Devpost link.
- **Voice-over (21 words):** "Provenance labels every change, holds AI-written safety code to a higher bar, and answers the auditor with evidence. Before they ask."

## Names on screen (trademarks)

The demo data uses invented names only (#97): the agent account is **Pumpline Agent** and the AI assistant in PR-118's co-author trailer is **Pumpline Assist [bot]**. The Provenance page says "the model", not a vendor. Atlassian products (Jira, Confluence, Rovo, Bitbucket, Forge) are the platform the video must show. The voice-over names no third-party products.

Load demo data refreshes the names on a site loaded before #97. A site with real Bitbucket test changes (like the dev site) still shows real tool names on those: record on a clean site (see "Before recording"). PR-121's label shows "Rovo Dev", an Atlassian product, which is fine.

## Before recording

- **Site:** use a second, clean test site as the main option: install the development build there (Jira and Confluence, one installation), then **Load demo data**. The dev site (one-atlas-vzzq) has leftovers from testing: PR-112's gaps already closed, an earlier agent run and its comment and task, Bitbucket test changes (they appear in Changes, in the Rule check and in a 90% coverage), and signed-off records.
- **Dev site (one-atlas-vzzq), state on 15 Dec:** reset without model spend. Dana Lee's approval on PR-112, RUN-3 and the Bitbucket test changes are removed (backup in the project property `provenance-history-backup-20261215`), PROV-1 is back in To Do, and the demo names are the invented ones. PROV-1 shows 2 gaps; coverage is 80%. Still to do there before recording:
  - **End the old Evidence run on PROV-1.** It waits for approval on a removed Bitbucket test change, which hides "Ask the Evidence agent about PR-112". Click **Reject** on its pending proposals (the run then finishes, which may use one model step).
  - **Old comments and task:** PROV-1 has 7 Provenance comments from November testing (one names a Bitbucket test PR), and PROV-3 links to task PROV-9. Delete them in Jira, or keep the activity section off screen.
  - **Release 2.2** shows "⚠️ changed since sign-off" (checked on 15 Dec). It's harmless in beat 8; regenerate it if you want it clean.
  - **Jira sidebar** lists recommended third-party Jira apps by name: collapse the sidebar or crop it.
- **Shared runtime:** sync the agent runtime from hub 097b56e (agent.view and describe) before recording; the approval card titles change with it. Then re-check beat 5's on-screen text.
- **Reviewer groups:** the Class C group on the Provenance page still lists Dana Lee, or the demo approval won't clear the "qualified" gap.
- **Confluence:** the app is added to Confluence on the same site, and the space PROVDEMO can be written.
- **Auditor eval:** passed the demo question on 10 Dec (see beat 6); rehearse beat 6 once in Rovo before recording.
- **Variables:** `LLM_DAILY_CAP` unset (50 calls a day) or raised for the day: the Evidence run, the record summary and up to 6 calls per Auditor question share it, and retakes add up. `AUDIT_ANSWER_MODE` unset, unless beat 6 misbehaves in the rehearsal: then `single`. Check with `forge variables list -e development`.
- **Rovo:** Audit Prep enabled for the account (Browse agents). Start a new chat so the latest prompt is used.
- **Browser:** zoom 110–125% so text reads on video; hide bookmarks and other tabs; notifications off.
- **Takes:** beats 1, 2, 8, 9 and 10 can be separate clips. Beats 3–7 change state: record them in one pass.

## Gaps (claims not yet true or not yet checked)

- **Auditor agent on a real model:** its live eval passed the demo question (10 Dec, 7 of 10 overall). It has not yet been seen answering in Rovo Chat on the real model: check it in the rehearsal.
- **"Changed since sign-off" after an edit:** shown by the code and unit tests, and edits before sign-off and a changed project property were checked on the dev site (9 Dec). An edit after sign-off on the site has not been checked in the current version: do it in the rehearsal.
- **No demo reset:** recording needs a clean site or a hand edit of the project property.
- **Evidence agent proposals:** chosen by the model, so they can differ per run. The approval cards show tool names until the runtime sync.
- **Names on screen:** fixed in the demo data (#97); Load demo data refreshes them on an existing site. The dev site also has Bitbucket test changes that name real tools, and older agent comments and tasks: record on a clean site only.
- **Bitbucket:** the demo uses the bundled sample history. A real Bitbucket pull request works through the webhook but is not shown, and the Pipelines diff step has had no real run.
- **Coverage number:** 80% on fresh demo data; read it off the screen.
