# Spike #6: does Bitbucket or GitHub stop the agent's starter from approving its PR?

Date: 2026-11-18. Sources: official docs only, read on 2026-11-18. No model calls, and no test on the dev workspace: our pane is not signed in to Bitbucket, and the dev repo has one human account, so an approval by a second person can't be tried there.

## Answer

| | PR author approves own PR | Person who started the agent approves | Source |
|---|---|---|---|
| **GitHub, Copilot cloud agent** | Not allowed | **Not allowed** if they assigned Copilot to the issue. With required reviews, their approval doesn't count. | [1], [2] |
| **GitHub, any PR** | Not allowed | Not covered: someone who ran Claude Code or Cursor locally and opened the PR is the PR author, so the author rule applies. A co-author who did not open the PR is not excluded. | [1], [3] |
| **Bitbucket Cloud** | Allowed to click Approve, but on Premium the author's approval does not count toward "minimum approvals" | No rule found for Rovo Dev, or for an agent run on someone's behalf | [4], [5] (wording only partly read) |

Sources:
1. GitHub, "Approving a pull request with required reviews": "Pull request authors cannot approve their own pull requests. You will also not be able to approve a pull request that was raised by GitHub Copilot if it was you who assigned Copilot to the issue to which the pull request relates." https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/approving-a-pull-request-with-required-reviews
2. GitHub, "Review Copilot PRs": "If your repository requires pull request approvals, your approval of a Copilot pull request won't count toward the required number." https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/review-copilot-prs
3. GitHub, "About protected branches": optionally, "the most recent reviewable push must be approved by someone other than the person who pushed it". https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
4. Bitbucket, "Suggest or require checks before a merge". The approvals section was cut off when read: the reading tool's summary says an author's own approval "does not count towards the number of approvals needed for the merge check to pass". **Not verified word for word.** https://support.atlassian.com/bitbucket-cloud/docs/suggest-or-require-checks-before-a-merge/
5. Bitbucket, "Use pull requests for code review": minimum approvals need a Premium plan. https://support.atlassian.com/bitbucket-cloud/docs/use-pull-requests-for-code-review/

## Not found
- Who Bitbucket shows as the author of a PR that Rovo Dev opens, and whether the person who started Rovo Dev can approve it. The Rovo Dev pages we tried returned 404, and the Agentic Pipelines page doesn't say.
- How either product treats a co-author (a `Co-Authored-By` trailer) for approvals. Neither says.

## What it means for Provenance (ADR 0004)
- **Independent approval** (condition 1) overlaps with GitHub's rules for Copilot, and with the PR-author rule on both products. Provenance still adds to it:
  - Bitbucket without Premium has no minimum-approvals check at all.
  - When a colleague opens the PR for work someone else ran with an agent, branch rules see the colleague as the author. Provenance treats the person who ran the agent as the runner.
  - Rovo Dev's behaviour isn't documented.
- **Qualified reviewer** (condition 3) and **a passing test after the merge** (condition 2), tied to a risk control and its class, have no equivalent in either product. That answers "what does Provenance add over branch protection".
- Pitch wording: "GitHub already stops the person who assigned Copilot from approving its PR. Provenance adds a higher bar for AI-written changes to safety functions: a reviewer qualified for that risk class and a test that passed after the merge, enforced before the requirement can be marked Verified, on Bitbucket and GitHub alike."

## To check when we can
- A second Bitbucket account on the dev workspace: can the PR author approve, and does Provenance then flag it?
- A Rovo Dev PR on a Bitbucket repository: who is the author?
