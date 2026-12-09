# 0003. Generate the change-control record in Confluence and detect later edits with a hash

Date: 2026-11-11
Status: Accepted

## Context

The output auditors see is a per-release record: trace matrix, AI-written changes, reviewers, tests, open exceptions. It must be readable, linkable and provably unchanged after sign-off.

## Decision

- The Audit Prep `rovo:agent` (and a "Generate record" button) builds the record in Confluence.
- The tables (trace matrix, changes, reviewers, tests) are built by plain code from stored data. `claude-opus-5` writes only the summary narrative (shared ADR 0004), and every claim in it must cite a row ID or it is dropped.
- On sign-off, we store the Confluence page version number and a SHA-256 of the page body in Forge storage. The panel shows "record changed since sign-off" if they no longer match.

## Alternatives considered

- **Model writes the whole record.** Risk of invented rows in an audit document.
- **PDF export only.** Harder to link and review; Confluence can export PDF anyway.
- **Confluence page restrictions as the freeze.** Admins can lift them silently; a stored hash shows any change.

## Consequences

- The record template comes from the QA/RA advisor interview.
- Forge storage holds a small sign-off entry per release.

## Wording, 2026-12-10 (#85)

- "Freeze" here means detect, not prevent: the Confluence page stays editable, and Provenance shows an edit after sign-off as "changed since sign-off". A sign-off is a record of who signed off which version and hash in Provenance, not a cryptographic signature. The file name keeps "frozen" so links stay valid.

## Amendment, 2026-12-09 (#79, Fable review S3/S4)

- The live sign-off is kept in Forge storage, as this ADR intended. The Jira project property keeps a copy for display; if the two differ, the record shows "could not verify" instead of "unchanged".
- Provenance keeps the version and SHA-256 of the record page it generated. A sign-off records whether the page was edited between generation and sign-off, and the screens say so.
- The kept copy of the signed-off page (ADR 0008) is checked against the sign-off; a missing or changed copy also shows as "could not verify".
- A sign-off that exists only in the project property is trusted only for records generated before this change (they have no generated-page mark); for any newer record it shows "the sign-off is not one Provenance kept". Signing again never copies the property into Forge storage: it signs afresh as the person clicking. The superseded trail takes the kept sign-off, not the property copy.
- Order: regenerating deletes the kept sign-off before saving the config; signing writes the kept sign-off before the property. A failure in between shows "could not verify" until the next attempt, never a false "unchanged".
- Edits made between generating the record and the summary step are overwritten by that step and not flagged; edits after it are.
- Not done: a hash of the change history at each save, to flag history edited outside Provenance.
