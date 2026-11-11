# 0001. Attribute changes from several sources, and show the evidence

Date: 2026-11-11
Status: Accepted. Amended by 0004 (Git AI notes removed; unknown flagged only on risk-control changes).

## Context

There is no single reliable signal for "this change was AI-written":

- Jira work item history logs a Rovo agent's edit under the human who invoked it (ROVO-1253).
- Rovo Dev commits in Bitbucket carry no documented AI marker.
- GitHub Copilot coding agent commits name Copilot as author and add an `Agent-Logs-Url` trailer. VS Code has added `Co-authored-by: Copilot` even to human-only commits, so trailers can be noisy.
- Fedora uses an `Assisted-by:` trailer. The Linux kernel adopted `Assisted-by: AGENT:MODEL`, with its status now disputed.
- Git AI stores per-line agent, model and prompt in git notes, and supports Rovo Dev.
- Jira agent sessions can link Claude Code, Cursor, Codex and Rovo Dev runs to work items.
- AMP promises agent identities, but agent accounts are "soon".

## Decision

Each code change gets a label (`human`, `ai-assisted`, `ai-authored`, `unknown`) from these sources, in priority order:

1. Commit author is an agent account, or an `Agent-Logs-Url` trailer: `ai-authored`
2. Git AI notes with line counts: `ai-authored` if most lines are AI, else `ai-assisted`
3. `Co-Authored-By` or `Assisted-by` trailer naming an AI tool: `ai-assisted`
4. A Jira agent session linked to the work item in the change's time window: `ai-assisted`
5. None of the above: `human` if the commits have a human author and no AI markers; `unknown` if data is missing

The label always shows which source set it. `unknown` on a risk-control change needs review just like `ai-authored`.

## Alternatives considered

- **Trust Jira history.** It names the invoker, which is the exact problem.
- **One source only (trailers).** Too easy to miss or fake.
- **Wait for AMP.** Not shipped, mechanism not published.

## Consequences

- Bitbucket REST reads for commits, notes and PR approvals (`read:repository:bitbucket`, `read:pullrequest:bitbucket`).
- Judge path: a bundled sample history (commits with trailers, PRs, approvals) is imported into Forge storage, so the same labelling code runs without a repo.
- When AMP ships attribution, it becomes source 0.
