# Provenance demo video script

Codegeist 2026, Apps for Specialized Industries, Rovo Agents bonus. Solo individual entry.

- **Target runtime:** 4:12 (hard limit 5:00; judges stop at 5:00). Each slot is the beat's spoken time plus its holds; the waits are cut.
- **Voice-over:** about 550 words (about 3:40 spoken), read at about 150 words a minute. Silent holds and on-screen text make up the rest.
- **Differentiator frame:** Jira refusing "Mark verified" on PROV-1 with Provenance's two reasons (beat 4). Hold it for 4 seconds.
- **Upload:** public YouTube. No music unless it is royalty-free and has no third-party marks; no third-party logos on screen beyond the Atlassian product itself.

Keys below are the ones on the dev site (PROV-1 requirement, PROV-2 risk control, PROV-3 test). On another site, Load demo data may give other numbers: check them on the Provenance page before recording and update the voice-over.

## Shot list

| # | Time | Beat |
|---|---|---|
| 1 | 0:00–0:13 | Cold open: the stake |
| 2 | 0:13–0:33 | Who it's for and why it matters |
| 3 | 0:33–1:12 | The panel: label, evidence, two gaps |
| 4 | 1:12–1:32 | Jira blocks "Verified" (differentiator, held) |
| 5 | 1:32–2:05 | Evidence agent proposes fixes; a person approves |
| 6 | 2:05–2:28 | Close the gaps; "Verified" goes through |
| 7 | 2:28–3:08 | Audit Prep in Rovo answers the auditor (Rovo Agents bonus) |
| 8 | 3:08–3:36 | Change-control record, sign-off, edit detected |
| 9 | 3:36–4:02 | How it's built on Forge |
| 10 | 4:02–4:12 | Close |

### 1. Cold open (0:00–0:13)

- **On screen:** PROV-1 "Pump stops insulin when the tube is blocked" in Jira, already scrolled to the Provenance panel. Zoom on the PR-112 row: the **AI-authored** lozenge and "Label set by: …". Title text from the first frame: **Provenance**, with the line "AI wrote this safety change. Was it checked?"
- **Click path:** none (pre-opened).
- **Voice-over (33 words):** "This change to an insulin pump's blocked-tube alarm was written by an AI coding agent. Branch rules passed. But no qualified reviewer approved it, and no test has run since. Provenance catches that."
- **Data:** demo data loaded, gaps open on PR-112.

### 2. Who it's for (0:13–0:33)

- **On screen:** the Provenance page (**Apps → Provenance**), top section and the **Changes** list with its labels (human, AI-assisted, AI-authored, unknown).
- **Click path:** Apps → Provenance. Cut the page load.
- **Voice-over (50 words):** "Teams building regulated software, like medical devices under IEC 62304, now ship code written by agents. Auditors will ask which code was AI-written and how it was checked. Jira can't answer: it records agent work under the person who started the agent. Provenance labels every change, and shows the evidence."

### 3. The panel (0:33–1:12)

- **On screen:** back on PROV-1, the Provenance panel. Pan down: the warning **"Cannot be marked Verified: 2 gaps open"**, then **Risk controls and tests** (PROV-2, Class C; test PROV-3), then **Code changes** with PR-112's two ❌ lines.
- **Click path:** open PROV-1 → apps button under the title → **Provenance**. Cut the panel load (it can take up to 30 seconds).
- **Voice-over (95 words):** "Here's the requirement: the pump stops insulin when the tube is blocked. Its risk control is Class C, the highest risk. PR-112 changed it. Provenance labels it AI-authored, because the commit author is an agent account, and it says which evidence set that label. For AI-written code on a risk control, Provenance asks for three things: a human approver who didn't run the agent, a passing test after the merge, and a reviewer qualified for the risk class. Two are missing: no passing test since the merge, and the approver isn't a Class C reviewer."

### 4. Jira blocks "Verified" (1:12–1:32), the differentiator

- **On screen:** the status button on PROV-1 → **Mark verified**. Jira refuses with the validator's message: *"Provenance: PROV-1 cannot be marked Verified. 2 verification gaps open: PR-112 on PROV-2: No passing test since this change merged (PROV-3); PR-112 on PROV-2: Approver not in Class C reviewers (Alex Kim)."*
- **Technique:** **hold the error for 4 seconds**, then zoom on the two reasons.
- **Voice-over (39 words, after the hold):** "So Jira won't let anyone mark it Verified. This is a Forge workflow validator: the check runs inside Jira's own transition, and it fails closed. The gate sits at verification, where the regulated record is made, not at merge."

### 5. Evidence agent (1:32–2:05)

- **On screen:** the panel's **Evidence agent** section → **Ask the Evidence agent about PR-112**. The timeline fills in. Two proposals appear, **"Approve request_qualified_review?"** (a comment naming the Class C reviewers) and **"Approve create_test_task?"** (a task to rerun the test), each with **Approve** and **Reject**. Click **Approve** on the first; show the new comment on PROV-1.
- **Click path:** Ask the Evidence agent about PR-112 → wait (cut) → Approve.
- **Waits to cut:** the agent run (it can take a minute or more; if the queue is slow, the panel says "Waiting for the queue").
- **Voice-over (69 words):** "The Evidence agent works the gap. It reads the requirement, the risk control, the test and the diff, and says whether the change touches the safety function. The rules, not the model, decide what's missing. Then it proposes fixes: a comment naming the qualified Class C reviewers, and a task to rerun the test. Nothing changes until an admin clicks Approve. Every step it took is in the timeline."
- **Cost:** this run makes a few paid model calls. Record it once.

### 6. Close the gaps (2:05–2:28)

- **On screen:** click **Demo: Dana Lee (Class C reviewer) approves PR-112**. Open test PROV-3 → its panel → **Record a passing run**. Back on PROV-1: **"No verification gaps"** (green). Click **Mark verified**: it goes through.
- **Waits to cut:** each panel reload.
- **Voice-over (44 words):** "Now the team does the work. A Class C reviewer approves. In real use, that approval comes from Bitbucket through a signed webhook. The test is run again and passes. The panel goes green, and this time Jira lets the requirement move to Verified."

### 7. Audit Prep in Rovo (2:28–3:08), the Rovo Agents bonus

> **Confirm after the eval.** The Auditor agent has not yet answered on a real model; its live eval is the next run. If the eval is not green, record with the Forge variable `AUDIT_ANSWER_MODE=single` (the one-call answer) and keep the voice-over, dropping "multi-step".

- **On screen:** Rovo Chat → agent picker → **Audit Prep**. Click the starter **"Auditor mode: show every AI-written change to alarm handling in release 2.3"**. Scroll the answer: claims with links (PR-112, PR-118, approvals, test runs), then the **Rule check** section.
- **Click path:** Ask Rovo → agent name → search "Audit" → Audit Prep → starter.
- **Waits to cut:** the answer (up to about 15 seconds, more if Rovo checks again).
- **On-screen text:** "Rovo agent + rovo:skill + 7 Forge actions".
- **Voice-over (88 words):** "On audit day, the QA lead asks Audit Prep, a Rovo agent built into Provenance. It runs a multi-step Auditor agent over Provenance's read-only actions, and every claim cites the row it came from: the change, the approval, the test run. A claim without evidence is dropped. Below it, a rule check lists every change in scope with an open gap, worked out by the rules, not the model, so a fluent answer can't leave one out. Rovo also checks that the person asking can see the project."

### 8. Record and sign-off (3:08–3:36)

- **On screen:** Provenance page → **Change-control records** → **Generate record** for release 2.3 → **Open the record** (Confluence page: trace matrix, changes, approvals, test runs, summary). Back → **Sign off**: notice "Release 2.3 signed off" with page version and SHA-256. Edit the Confluence page, save. The Provenance page shows **"⚠️ changed since sign-off"**.
- **Waits to cut:** the summary (can take a few minutes), each reload.
- **Voice-over (54 words):** "At release, Provenance writes the change-control record in Confluence. The tables come from code; the model writes only the summary, and every sentence cites a row. Sign-off stores the page version and a SHA-256 of its body. Provenance doesn't lock the page. If anyone edits it after sign-off, Provenance shows it: changed since sign-off."

### 9. Built on Forge (3:36–4:02)

- **On screen:** a simple diagram card (Jira panel and page, workflow validator, Rovo agent and actions, Confluence record, Bitbucket webhook, Forge LLMs, Forge storage), or `manifest.yml` scrolled slowly.
- **Voice-over (61 words, the Forge call-out):** "Provenance is one Forge app across Jira and Confluence. A Jira global page and issue panel, a workflow validator for the gate, a Rovo agent with a skill and seven actions, a web trigger for Bitbucket, queues and a scheduled trigger for the agent runs, Forge LLMs for Claude, and Forge storage for the sign-offs. The app itself runs entirely on Forge."

### 10. Close (4:02–4:12)

- **On screen:** Provenance page: **Attribution coverage** line. End card: "Provenance: show how AI-written code was checked, before the auditor asks." Devpost link.
- **Voice-over (21 words):** "Provenance labels every change, holds AI-written safety code to a higher bar, and answers the auditor with evidence. Before they ask."

## Before recording

- **Site and install:** the dev site, one-atlas-vzzq, development install (Jira and Confluence, one installation). Signed in as a Jira admin in a browser profile with no other Atlassian accounts.
- **Fresh demo state:** beats 3–6 need PR-112's gaps open. On the dev site they are closed (Dana's approval and passing runs were added in testing). There is no reset button. Either:
  - use a second clean test site: install, then **Load demo data**; or
  - remove Dana Lee's approval on PR-112 and the test runs recorded after 20 Oct 2026 from the `provenance-history` project property, then reload the panel.
- **Requirement status:** PROV-1 must not already be **Verified**. Move it back first if it is.
- **Records:** release 2.3 must have no sign-off, or a regenerated one, so beat 8 shows Generate → Sign off fresh.
- **Variables:**
  - `LLM_DAILY_CAP` unset (the default 50 per day). At 0, the Evidence agent stops at the cap and the record and Auditor answers fall back to plain summaries.
  - `AUDIT_ANSWER_MODE` unset, unless the Auditor agent's live eval is not green: then `single`.
  - Check with `forge variables list -e development`.
- **Rovo:** Audit Prep enabled for the account (Browse agents). Start a new chat so the latest prompt is used.
- **Browser:** zoom 110–125% so text reads on video; hide bookmarks and other tabs; notifications off.
- **Takes:** record each beat as its own clip and cut the waits in the edit.

## Gaps (claims not yet true or not yet checked)

- **Auditor agent on a real model:** not seen yet. Its live eval is the next run. Beat 7 is scripted for the agent path, with the one-call fallback ready.
- **No demo reset:** recording needs a clean site or a hand edit of the project property (see above).
- **Panel load time:** up to 30 seconds; it must be cut, not shown.
- **Evidence agent proposal labels:** the approval cards show the tool name ("Approve request_qualified_review?"); a friendlier description comes with the shared runtime sync (hub 097b56e, `describe`), planned before the eval. Re-check the wording after that sync.
- **Bitbucket:** the demo uses the bundled sample history. A real Bitbucket pull request works through the webhook but is not shown, and the Pipelines diff step has had no real run.
- **"Changed since sign-off" after editing:** checked on the dev site (December), not yet in one continuous walk on a clean site.
- **Coverage number:** 80% on fresh demo data; the dev site shows 90% because it also has a Bitbucket test change. Read it off the screen.
