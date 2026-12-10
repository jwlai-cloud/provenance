# Provenance PRD

Show how AI-written code was checked, before the auditor asks.

- **Category:** Apps for Specialized Industries (medical device software first; SOX and DORA change management as the fallback framing)
- **Bonus:** Best Agents (Rovo)
- **Status:** Draft, 2026-11-11, revised after Grill review; scope reviewed 2026-12-09 (#18). **The QA/RA advisor check (due 18 Nov) has no recorded answer in this repo yet** (hub issue 3).

## Pitch

Regulated software teams now ship code written by Rovo Dev, Copilot, Claude Code and Cursor. Branch rules make sure someone approved it. They cannot show an auditor which code was AI-written, or show that AI-written code touching a safety function got the extra checking it needs: an independent qualified reviewer and a passing test. Jira history doesn't help either; it records agent edits under the human who started the agent. Provenance labels every change, holds AI-written safety-related code to a higher bar before a requirement can be marked "Verified", and answers auditor questions with evidence.

## Why now (research, 2026-11-11)

- **Atlassian:** Jira history logs Rovo agent edits under the invoking human (ROVO-1253, open). The Guard audit log records "Invoked Rovo agent" on Premium, not what the agent changed. AMP (Oct 2026) promises agent attribution; agent accounts are "soon", and the mechanism is unpublished.
- **GitHub:** Copilot agent commits name Copilot as author with an `Agent-Logs-Url` trailer. **GitLab:** AI audit dashboard, not linked to requirements. **Ketryx:** IEC 62304 traceability, no tagging of AI-written code.
- **Regulators:** no rule requires disclosing AI coding tools. All frameworks rely on independent verification and evidence: FDA Computer Software Assurance, IEC 62304 Class B/C, SOX segregation of duties, DORA change management (BaFin names AI-generated code).

## Users

- **Primary: QA/RA lead** (quality and regulatory affairs) at a medical device software company. Owns the design history file and faces the auditor.
- **Secondary: engineering lead**, who closes gaps before release.

## Goals

- Label every change linked to a requirement as human, AI-assisted, AI-authored or unknown, with the evidence shown.
- For AI-written or unknown changes linked to a risk control, require all three: an independent human approval, a passing linked test, and a reviewer qualified for that risk class (ADR 0004).
- Block "Verified" until that holds.
- Answer an auditor's question in plain language, with every claim linked to evidence (ADR 0005).
- Produce a change-control record per release whose later edits are detected by a hash (ADR 0003).
- Show attribution coverage so teams can improve their data.

## Non-goals

- Scoring or gating agents, and merge-time checks (Tenure does those).
- Replacing branch protection. Provenance sits on top of it.
- Replacing a full QMS.

## Core flow

1. **Link:** requirements, risk controls and tests are Jira work items, linked as today.
2. **Label:** for each code change linked to a requirement, read the commit author and trailers from Bitbucket, and Jira agent sessions (ADR 0001 as amended). Label it, and show which source set the label.
3. **Check:** for AI-written or unknown changes on a risk control, test the three conditions. The panel names what's missing: "No passing test since this change", "Approved only by Sam, who ran the agent", "Approver not in Class C reviewers".
4. **Gate:** the "Verified" validator blocks while anything is missing.
5. **Ask:** in Rovo Chat, Auditor mode answers questions like "Show every AI-written change to alarm handling in release 2.3 and how each was checked", with links.
6. **Record:** at release, generate the change-control record in Confluence; on sign-off, store its version and hash so any later edit shows.

## Scope

**Must**
- Requirement, Risk Control and Test issue types, created by Load demo data
- Labelling from commit author, `Agent-Logs-Url`, `Co-Authored-By` and `Assisted-by` trailers, and Jira agent sessions
- Bundled sample change history import for judges (shared ADR 0003)
- Sufficiency check with the three conditions, panel and "Verified" validator
- Reviewer groups per risk class in settings
- Audit Prep `rovo:agent` with Auditor mode and the `trace_requirement`, `explain_gap`, `find_changes` actions
- Change-control record in Confluence; edits after sign-off detected with a hash
- Attribution coverage on the project page

**Should** (scope review 2026-12-09, #18: past winners did one thing well; nothing here may risk the demo moment)
- `rovo:skill` "Trace regulated changes" packaging the three actions. **Kept: done** (#7; seen working in Rovo on the dev site, one run per version).
- Evidence agent reads the diff: "does this change touch the safety function?" (#21). **Kept: built for the sample diffs, which are the judge path.** The real-PR source (a Bitbucket Pipelines step) is built but has had no real run, so a real PR still gets "unclear". It stays optional setup, off the judge path and out of the README's judge steps.
- Auditor answers through the agent loop, plus golden evals (#23). **Kept,** because it is the Agents story. The current one-call Auditor mode stays as the fallback. **Trigger:** if the agent-loop answer doesn't pass its live eval at the S5 sprint-end run (16 Dec), the demo uses the one-call mode.

**Deferred** (moved to the Backlog milestone)
- SOX/DORA preset (#9: same check, finance wording: change author, approver, segregation of duties). It adds a second vocabulary to a demo that has to land one story in under 5 minutes, and the QA/RA advisor check is still open. If the advisor says authorship doesn't matter to medical device auditors, the kill criterion below switches the whole framing to SOX, which is a rewrite of the wording, not a preset. So plan B is accepted as unprepared: if it is needed, it costs a wording pass across the app and the demo.

**Could** (not before submit: none is in the demo script)
- Xray or Zephyr test results instead of the built-in Test issue type
- Teamwork Graph connector to write attribution records into the graph
- Read AMP attribution once Atlassian ships it

**Cut**
- Git AI notes
- GitHub

## Demo (under 5 minutes)

The shot-by-shot script is `docs/DEMO.md` (about 4:12). The outline below is the original plan and is superseded by the script: there is no advisor to open with, and the script names no third-party products.

Plain language throughout: "the pump stops insulin when the tube is blocked", not "occlusion alarm risk control".

1. **0:00** QA/RA advisor, on camera or quoted: the question an auditor asked them last time.
2. **0:40** Requirement "Pump stops insulin when the tube is blocked", its safety control, and the PR that changed it.
3. **1:10** Panel: change written by Claude Code. Branch rules passed. Two of three checks missing: no passing test since the change, approver not in Class C reviewers.
4. **1:50** Try to mark "Verified": blocked, with the reasons.
5. **2:20** Qualified reviewer approves; test run passes; recheck goes green.
6. **3:00** Auditor mode: paste the advisor's real auditor question; the agent answers with links to every change, reviewer and test.
7. **4:00** Generate the release record in Confluence; sign it off, edit the page, and show "changed since sign-off". Attribution coverage on the project page. Close.

## Success criteria (for judging)

- On a fresh install, a judge loads demo data and, within 5 minutes, sees a flagged change, a blocked "Verified", an Auditor mode answer with links, and a generated record.
- Every claim the agent makes links to a Jira item, PR or test.

## Risks and kill criteria

- **Biggest risk: the premise.** Auditors may not treat AI-written code differently, and branch protection already enforces review. **Kill criterion, 18 Nov:** the QA/RA advisor answers three questions: would you treat AI-written safety-related code differently, what would an auditor ask, would you use this record? If authorship doesn't matter to them, switch to the SOX framing (agent as privileged user; author and approver must differ). If that also lacks a backer, drop the entry.
- **Build kill criterion, 25 Nov:** label one real Bitbucket PR, and produce one correct sufficiency flag on the dev setup.
- **"Tenure with a compliance skin."** Different user, question, output and enforcement point (shared ADR 0006). Different demo stories.
- **AMP overlap.** Pitch Provenance as the regulated layer that reads attribution from any source, AMP included.
- **Thin attribution data.** Unknown is only flagged on risk-control changes; coverage is shown as a number to improve.
- **Slow Opus narrative.** The video uses a pre-generated record; the judge path uses the code-built tables.

## Open questions

- Who is the QA/RA advisor? (Blocks the premise check.)
- Does Bitbucket stop the person who started Rovo Dev from approving its PR? Does GitHub stop the requester from approving a Copilot PR? (Decides how we phrase "branch rules passed".)
- Record format: Confluence page, PDF export, or both?
