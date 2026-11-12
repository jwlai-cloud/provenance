# 0007. One installation for Jira and Confluence

Date: 2026-11-12
Status: Accepted (coordinator's decision, option a)

## Context

Provenance was installed twice on a site, once on Jira and once on Confluence. In Rovo Chat the agent picker then listed **Audit Prep twice**, and a judge can't tell which to pick (issue #34). The Forge docs don't say how agents are listed per installation. They do say that with `app.compatibility`, "the installation ID of your app is shared across both the required and optional Atlassian apps".

## Decision

- Declare Jira as required and Confluence as optional in `manifest.yml`:
  ```yaml
  app:
    compatibility:
      jira:
        required: true
      confluence:
        required: false
  ```
- Install on Jira first, then connect Confluence (`forge install -p Confluence`). The app keeps its Confluence features: the change-control record and sign-off.

## What we did on the dev site (2026-11-12)

1. Uninstalled both of Provenance's installs on one-atlas-vzzq (Jira 5d4ef0d2…, Confluence a4d1a5f6…). The Forge app-compatibility docs say the required app can only be changed while the app has no installations, so we did not try changing it in place.
2. Deployed with `app.compatibility`, installed on Jira (now 5375a52f…, "Jira (required)"), then connected Confluence.
3. Checked: the Rovo agent picker lists Audit Prep **once**, and it answers the auditor question.
4. Re-ran Load demo data. Project PROV, the history, test runs, reviewer groups and sign-offs are kept, because they live in Jira project properties (DDG ADR 0005).

## Consequences

- **Lost:** everything in Forge storage, as expected. That covers the per-repository webhook secrets, agent run history and timelines, the model-answer cache, and the replay markers. Agent runs from before the reinstall (2jy61uae746h2, 2jy60af58vprw and 2jy601yojsonx, all logged in PROGRESS.md) can no longer be opened.
- **New web trigger URL:** the URL belongs to the installation, so the Bitbucket webhook needs both the new URL and the new secret.
- **Judges install once,** on Jira, and add Confluence for the record. How a sharing link connects Confluence is not checked yet (#12). Without Confluence, the record step shows a clear message.
- The single Audit Prep entry is one observation on our dev site. It has not been checked on a fresh site through a sharing link (#12).
- Customers must install on Jira first. The docs say uninstalling the required app uninstalls the optional ones (not tried).
- No in-place upgrade path from two installs: a site with the old two installs needs an uninstall, which wipes Forge storage. Only our dev site had that.
- The app-compatibility docs say a Marketplace-listed app with this setup must be paid. Provenance isn't a Marketplace entry.
- For later: the manifest schema also lets Bitbucket be an **optional** app in `compatibility`. That may lift the "workspace scopes can't be used with site scopes" limit behind ADR 0006. Not tried.
