# 0008. Record format: Confluence page, PDF, or both

Date: 2026-11-18
Status: Accepted 2026-11-18 (option 1, plus option 4 if small; decided by the coordinator). Extends ADR 0003.

## Context

ADR 0003 builds the change-control record as a Confluence page. The tables come from code, the summary from the model, and sign-off stores the page version and a SHA-256 of the page body. If the page is edited later, the Provenance page and the issue panel show "changed since sign-off" (the Confluence page itself is static text and does not). The PRD left open whether auditors also need a PDF.

The record must:
- be readable and linkable by the team while the release is open;
- be shown to an auditor as it was at sign-off;
- show whether it changed since sign-off.

What we know, and what we don't:
- Confluence Cloud can export a page to PDF from the page menu. Not checked: whether it can export an older version of a page. If it can't, an export made after a later edit is not the signed record.
- While the stored hash still matches the page, an export of the current page shows the signed content. Provenance doesn't hash the exported file, so it can't vouch for a given file.
- Building a PDF inside the app (with a JavaScript library such as pdf-lib) keeps everything in Forge, with no outside service. Not checked: time and memory limits of a Forge function, and bundle size.
- Attaching a file to a Confluence page goes through the older Confluence REST API, which very likely needs a new scope. A new scope is a major version that every install must approve again.
- Regulated teams are believed to file signed records as documents in their quality system. This is general knowledge, not yet confirmed by our QA/RA advisor (hub issue 3, pending).
- `recordBody()` builds the page from the current data when the record is generated. The rows are not stored separately at sign-off, so a PDF built later would have to come from the signed page itself, or from rows stored at sign-off.

## Options

1. **Confluence page only (today).** Anyone who needs a file uses Confluence's export.
   - For: no work, one source, and the hash check already works.
   - Against: Provenance can't vouch for a file, and an export after a later edit may not be the signed record.
2. **Page, plus a PDF the app builds and attaches at sign-off**, with the PDF's SHA-256 stored next to the page's.
   - For: a fixed file that matches what was signed, which fits filing in a quality system.
   - Against: a second renderer that must match the page exactly, a likely new scope (major version), and an estimated day of work (a guess).
3. **PDF built on request from the signed page version**, offered as a download on the Provenance page. Not attached, so no new scope.
   - For: the file always comes from the signed version, and there is no second stored copy.
   - Against: the file isn't kept anywhere, so its hash shows only that it matches the signed-off page; there is still a second renderer to build.
4. **Store more at sign-off now, decide the file later.** Also store the signed page body (or its rows) with the hash, so any later PDF can be built from exactly what was signed.
   - For: small change, and keeps options 2 and 3 open.
   - Against: no file yet.
5. **PDF only.** ADR 0003 already rejected this: it loses linking, comments and the "changed since sign-off" check.

## Recommendation

Option 1 for Codegeist, plus option 4 if it's small. This is a time call, not a finding that a PDF isn't needed:
- The judge path already shows the page, the sign-off and "changed since sign-off". A PDF adds little to a 3-minute demo.
- Option 2 likely forces a major version and install approval close to the deadline. Option 3 avoids that, so if the advisor says auditors need a file, take option 3 first.
- In the README and the demo, say plainly: the page is the record, the sign-off hash shows whether it changed (Provenance detects edits; it doesn't prevent them), and a PDF built from the signed version is the next step.

## Decision

Accepted on 2026-11-18, as recommended:
- For Codegeist the record is the Confluence page only (option 1).
- If it is small, sign-off also stores the signed page body (option 4), so a later PDF can be built from exactly what was signed.
- A PDF built on request from the signed version (option 3) is the next step, and only if the QA/RA advisor says auditors need a file.

How option 4 is built (#10): the copy is kept in Forge storage under a hash of the project and release, one per release, when its stored JSON is 230,000 bytes or less. A new sign-off replaces it; regenerating the record deletes it. A failed copy never blocks the sign-off.
