# 0008. Record format: Confluence page, PDF, or both

Date: 2026-11-19
Status: Proposed (for the coordinator to decide; issue #10)

## Context

ADR 0003 builds the change-control record as a Confluence page. The tables come from code, the summary from the model, and sign-off stores the page version and a SHA-256 of the page body. The PRD left open whether auditors also need a PDF.

What the record must do:
- be readable and linkable by the team while the release is open;
- be shown to an auditor as it was at sign-off;
- prove it is unchanged since sign-off (today: page version + hash, and "changed since sign-off" on the page and panel).

Facts:
- Confluence Cloud already exports any page to PDF (page menu, Export). That PDF is made on request, so its bytes change with every export and it carries no sign-off hash.
- A Forge app can build a PDF in its own code with a pure-JavaScript library (for example pdf-lib), with no outside service, so the app keeps "Runs on Atlassian". Not built or measured yet.
- Attaching a file to a Confluence page needs an attachment write call and possibly a new scope. A scope change is a major version that every install must approve. Not checked yet.
- Regulated teams usually file signed records as documents (in an eQMS or a design history file), not as wiki links. This is general knowledge, not yet confirmed by our QA/RA advisor (hub #3, pending).

## Options

1. **Confluence page only (today).** Anyone who needs a file uses Confluence's PDF export.
   - For: no work; one source; the hash check already works.
   - Against: an exported PDF can't be tied to the signed version; the auditor gets a file Provenance can't vouch for.
2. **Page, plus a PDF snapshot at sign-off.** At sign-off the app renders the same stored rows and the kept summary into a PDF, attaches it to the page, and stores its SHA-256 with the page version.
   - For: a fixed file that matches what was signed, with a hash the app shows; fits how signed records are filed; the page stays the working copy.
   - Against: about a day of work (layout, tables, attachment upload, tests); bigger bundle; maybe a scope change; two things to keep in step.
3. **PDF only.**
   - Against: loses linking, comments and the "changed since sign-off" view on the page. ADR 0003 already rejected it.

## Recommendation

Option 1 for Codegeist, with option 2 as the first step after it if the QA/RA advisor says auditors want a filed document.

- The judge path already shows the page, the sign-off and "changed since sign-off". A PDF adds little to a 3-minute demo and costs a day plus a possible scope change.
- In the README and demo, say plainly: the page is the record; the sign-off hash proves it unchanged; a PDF snapshot at sign-off is the next step.
- If the advisor answer makes a filed document central to the story, choose option 2 before the demo is recorded, and confirm the attachment scope first.

## Decision

Pending. To be recorded here by the coordinator.
