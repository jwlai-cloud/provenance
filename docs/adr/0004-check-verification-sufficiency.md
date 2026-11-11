# 0004. Check verification sufficiency, not just reviewer independence

Date: 2026-11-11
Status: Accepted. Supersedes the check rule in 0002 (the gate still sits on "Verified"). Amends 0001.

## Context

The Grill review found that a pure "reviewer is independent" check is partly covered already. Bitbucket and GitHub stop PR authors approving their own PRs, and GitHub likely stops the person who asked Copilot from approving its PR (to be checked). A judge with branch protection would ask what Provenance adds.

What branch rules cannot express is a higher bar for AI-written code that touches a risk control, tied to the requirement and its tests. That bar is also what the risk-based frameworks point at (FDA Computer Software Assurance, IEC 62304 Class B/C review, SOX segregation of duties).

## Decision

An AI-authored, AI-assisted or unknown change linked to a risk control is **sufficiently verified** only when all three hold:

1. **Independent approval:** at least one approval from a human who is not the person who ran the agent and not a bot or agent account.
2. **Linked test passed:** the risk control has at least one linked test whose latest result is "passed" after the change merged.
3. **Qualified reviewer:** the approver is in the reviewer group configured for that risk class (e.g. "Class C reviewers").

The "Verified" validator (0002) blocks while any linked change is not sufficiently verified. The panel names which of the three is missing.

Amendments to 0001:
- Git AI notes are removed as a source (scope cut). Sources are: agent account as commit author, `Agent-Logs-Url` trailer, `Co-Authored-By` or `Assisted-by` trailer, Jira agent session.
- `unknown` is only flagged when the change is linked to a risk control. Elsewhere it is counted, not flagged.
- The project page shows **attribution coverage**: the share of changes with known authorship, as a number teams can improve.

## Alternatives considered

- **Independence only (0002 as written).** Partly duplicates branch protection, weak answer to "what does this add?".
- **Flag every unknown change.** Floods the panel, because attribution data is thin today.

## Consequences

- Needs reviewer groups per risk class in app settings, and test results on Jira work items (test issue type with a result field in demo data; Xray or Zephyr later).
- Premise check before building: the QA/RA advisor must confirm AI-written risk-control code deserves this bar (PRD kill criterion).
- Week-1 checks: Bitbucket self-approval rules for PRs opened by Rovo Dev; GitHub's rule for Copilot requesters.
