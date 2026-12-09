# 0002. Check independence at requirement verification, not at merge

Date: 2026-11-11
Status: Accepted. Check rule superseded by 0004; gate location still applies.

## Context

The core check: an AI-written or unknown change linked to a risk control must be approved by a human who is not the person who ran the agent. This mirrors IEC 62304 segregated review for Class B and C, SOX segregation of duties, and DORA change management.

We could enforce it at merge with `bitbucket:mergeCheck`, but Tenure already gates at merge (Tenure ADR 0002). Two entries gating the same place weakens the "substantially different" case (shared ADR 0006). Hard merge blocks also need Bitbucket Premium. Regulated teams also sign off at verification and release, not at merge.

## Decision

- Enforce with `jira:workflowValidator` on the Requirement's transition to "Verified": blocked while any linked risk-control change has an open independence gap.
- Show the gap in a `jira:issuePanel` on the Requirement and on the Risk Control.
- No merge check in Provenance.

## Alternatives considered

- **Merge check.** Overlaps Tenure, needs Premium, and the wrong point in a regulated process.
- **Report only.** Auditors want proof the gap could not be closed silently.

## Consequences

- Works on every Jira site, including judges', with no Bitbucket plan dependency.
- Gaps can still be merged; they are caught before verification and release, which is where the regulated record is signed off.
