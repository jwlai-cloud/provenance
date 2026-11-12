# 0006. How the Jira app reads Bitbucket

Date: 2026-11-12
Status: Proposed. Needs a decision from the user (issue #5).

## Context

ADR 0001 planned for the app to read Bitbucket with `api.asApp().requestBitbucket(...)` and the scopes `read:repository:bitbucket` and `read:pullrequest:bitbucket`.

Adding those scopes to the manifest fails `forge lint`:

> Workspace scopes can not be used with site scopes (MANIFEST_INVALID_RULE)

Provenance is a Jira and Confluence app (site scopes). So one Forge app cannot both gate a Jira transition and call the Bitbucket API. Checked on 2026-11-12 with Forge CLI 15.1.0.

What does work today:
- `src/lib/bitbucket.js` maps Bitbucket Cloud REST 2.0 objects to the change shape the rules use: pull request, participants, commits, and app accounts. It is unit tested with fixtures shaped like the OpenAPI spec. Options 1 and 2 can reuse it, because webhooks and the Bitbucket API send the same `pullrequest` object.
- Bitbucket hides emails, so approvers are now matched by Atlassian account ID. Reviewer groups can list account IDs as well as emails.

## Options

1. **Bitbucket webhooks into a Jira-side web trigger (recommended).**
   - A repo admin adds one webhook in Bitbucket pointing at the app's web trigger URL. The app shows the URL.
   - Events: `pullrequest:fulfilled` and `pullrequest:approved` carry the pull request with participants, approvals and merge commit. `repo:push` carries commits with messages (trailers) and authors. These payload contents are from memory of the Bitbucket webhook docs; confirm them against a real payload before building.
   - For: inbound only, so no outbound egress (keeps "Runs on Atlassian"). One app to install.
   - Security: set a webhook secret in Bitbucket and verify the HMAC signature header on every post before any write; reject unsigned posts. Otherwise anyone who learns the URL could post a fake approved PR. The secret is stored with Forge secret storage.
   - Against: only sees changes after the webhook is added. A late event for an old copy of a PR must not overwrite a newer one (keep the record with the newer `updated_on`). Push payloads can truncate long commit lists, so a big PR may have commits without messages, which labels them `unknown` rather than guessing.
2. **A second Forge app on the Bitbucket workspace.**
   - For: the documented way to read Bitbucket from Forge, including history.
   - Against: it still cannot write to Jira (same scope rule), so it must send data to the Jira app over a web trigger anyway. That means two apps to install, two listings and egress between them.
3. **Jira's development information (the Bitbucket–Jira link).**
   - For: no setup beyond the standard Bitbucket–Jira connection, and it already links PRs to work items.
   - Against: the endpoint (`/rest/dev-status/...`) is not a public API, and it may not return commit messages or approval times. Not safe to build a judge path on.
4. **Outbound fetch with a workspace access token.**
   - Against: the admin pastes a secret, the app needs an egress permission to `api.bitbucket.org`, and it may lose "Runs on Atlassian". This goes against shared ADR 0002's "no keys" stance.

## Recommendation

Option 1. It keeps one app, needs only a webhook secret, and keeps the judge path unchanged (bundled sample history). The 25 Nov kill criterion ("label one real PR, raise one correct flag") becomes: add the webhook to a test repo, merge a PR with a `Co-Authored-By: Claude` trailer that names a PROV risk control, and see the flag.

## Needs from the user

- A decision on the option.
- A Bitbucket workspace and a test repository where we can add a webhook.
