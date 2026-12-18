# Provenance privacy policy

Provenance is a Forge app built by an individual developer for Atlassian Codegeist 2026. This page says what data it keeps, where, and for how long.

## Where data goes

- Data is stored in Forge hosted storage for your site's installation, and in Jira project properties on your site.
- The app declares no external egress. It sends nothing to servers outside Atlassian.
- Three features send data to Forge LLMs, Atlassian's hosted AI models:
  - **Record summary:** the evidence rows for a release: work item keys and summaries, change IDs and titles, labels and how they were set (which can name a commit author), pull request author names, approver names, test run results and who recorded them, and open gaps (which can name an approver).
  - **Auditor answers (Audit Prep in Rovo):** the auditor's question, and what Provenance's read-only tools return: the same kinds of data as the record summary, plus pull request diffs when they are read.
  - **Evidence agent:** the requirement, its risk controls and tests, the changes with their commits (author names and messages), approvals and diffs, and what its tools return, including the qualified reviewers it names in a proposed comment.
- Rovo Chat itself runs in Rovo, Atlassian's own chat.

## What Provenance stores

Provenance stores personal data about Jira users and about people in your Bitbucket repositories.

**In Jira project properties** on the project. Anyone who can browse the project can read them through the Jira API; changing them needs project admin rights.

- `provenance-history`: the change history.
  - Each change: its ID, title, link, release, component, the work item keys it names, merge time, and author (name, email address or Atlassian account ID).
  - Its commits: hash, date, message, and author (name, email address or account ID).
  - Its approvals: approver name, email address or account ID, and when.
  - Test runs: the test, result, time, and the display name of who recorded it.
  - Jira agent sessions in the demo data: the tool, the work item, and who ran it.
- `provenance-config`:
  - reviewer groups per risk class (email addresses or account IDs);
  - links to the change-control record pages;
  - a copy of each sign-off for display: page version, SHA-256, the signer's display name and account ID, and when;
  - up to 30 earlier sign-offs kept as superseded, with who superseded them (display name and account ID) and why;
  - which gaps were already reported in a comment.

**In Forge storage:**

- The trusted sign-off for each release (as above), the version and SHA-256 of the record page Provenance generated, and a copy of the signed-off page when it is small enough.
- Bitbucket data for connected repositories:
  - the repository's name, the projects it is connected to, and its two webhook secrets (in Forge's encrypted secret storage);
  - each pushed commit (hash, date, message and author) by branch;
  - pull request diffs, up to 300 lines each;
  - a marker for each delivery already handled, and the last event per project.
- Agent runs (Evidence agent and Auditor agent):
  - the goal (for the Auditor agent, the auditor's question), the run's message history, including the Jira and Bitbucket data its tools read, and its answers;
  - each proposed change, who approved or rejected it (account ID), when and why;
  - who started an Evidence run (account ID), and a record of each change it made.
- Record summary jobs: the summary's sentences and the row IDs they cite.
- Saved model answers (the record summary and the one-call Auditor answer), so the same request isn't paid for twice. They can name people from the evidence.
- Each agent tool call's result, so a retried step doesn't repeat it: approver, author and test-recorder names, diff lines and work item text.
- Daily model-call counters, and short-lived locks and markers.

## What Provenance writes to your site

- **Load demo data** (Jira admins only) creates the issue types Requirement, Risk Control and Test, the workflow "Provenance requirement workflow (demo)" and its scheme, project PROV (with the admin who clicked as project lead) and sample work items, and the project properties above.
- **Comments** on requirements and risk controls when a verification gap opens or changes, signed by the app.
- **The Evidence agent**, after a project or Jira admin clicks Approve: a comment naming the qualified reviewers (email addresses as text, account IDs as mentions), or a Jira task labelled `provenance-task` to rerun a test (or a comment on the test if the project has no Task type).
- **Change-control records:** a Confluence page per release, in the space PROVDEMO, which Provenance creates. If it can't create that space, it uses the first existing global space it can find. The page lists change and pull request authors, approvers, who recorded test runs, and the reviewer groups (email addresses as text, account IDs as user mentions). Anyone who can see that space can read it.

## How long it keeps data

| Data | Kept |
|---|---|
| Project properties (change history, settings, sign-off copies) | Until a project admin removes them or the project is deleted. Uninstalling the app doesn't remove them. |
| Confluence record pages, comments and tasks | Until someone deletes them in Jira or Confluence |
| Sign-offs, generated-page marks, signed-off page copies, Bitbucket commits and repository settings, delivery markers, agent run records and message histories, record summaries, saved model answers, agent tool results | Until the app is uninstalled |
| Pull request diffs | 90 days |
| Agent run trace events (each step, with tool arguments and result excerpts, and the account IDs of who started, approved or rejected) | 90 days |
| Approval, rejection and cancel records | 30 days |
| Evidence agent "already handled this gap" markers | 30 days |
| Auditor answer handles and saved fallback answers | 1 day |
| Daily model-call counters | 2 days |
| Evidence agent cool-down marker | 10 minutes |

After Provenance is uninstalled, Atlassian handles its Forge storage under the Forge data retention rules.

## Logs

Forge logs can include work item keys, change IDs, repository names, release names, and the text of error responses from Jira, Confluence or Bitbucket. The shared agent runtime logs no account IDs or names. Live-eval logs can include answers to fixed test scenarios, which contain no site data. Atlassian sets how long Forge logs are kept.

## Inbound data

- **Bitbucket webhook (optional):** a web trigger that accepts push and pull request events only from repositories a Jira admin connected, signed with that repository's secret. Pull request diffs come from an optional Bitbucket Pipelines step, signed with a second, separate secret. Unsigned or wrongly signed requests are refused, and changes are kept only for projects the repository was connected to.
- **Live-eval web triggers:** they answer only requests that carry the app's secret eval token, and run fixed test scenarios against no site data. Production has no eval token, so they refuse every request there.
- **Rovo actions:** they read data only after checking, as the person asking, that they can see the project and any work item named. After that check, the Auditor agent reads as the app within that project.
