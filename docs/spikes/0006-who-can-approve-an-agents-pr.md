# Spike #6: does Bitbucket or GitHub stop the agent's starter from approving its PR?

Date: 2026-11-18. Sources: official docs only, read on 2026-11-18. No model calls, and no test on the dev workspace: our pane is not signed in to Bitbucket, and the dev repo has one human account, so an approval by a second person can't be tried there.

## Answer

| | PR author approves own PR | Person who started the agent approves | Source |
|---|---|---|---|
| **GitHub, Copilot cloud agent** | Not allowed | **Not allowed** to approve if they assigned Copilot to the issue [1]. If the repo requires approvals, an approval of a Copilot PR doesn't count toward them [2]. | [1], [2] |
| **GitHub, any PR** | Not allowed | Covered only when they are the author or the last pusher. Someone who ran Claude Code or Cursor locally and opened the PR is the author [1]. If the repo turns on the last-push rule, whoever pushed the latest commits can't approve them either [3]. Someone who ran the agent but neither opened nor last pushed the PR: no rule found. | [1], [3] |
| **Bitbucket Cloud** | Not verified. A summary of [4] says the author's approval doesn't count toward the minimum approvals merge check, which needs Premium [5]. We did not read whether the author can click Approve. | No rule found for Rovo Dev, or for an agent run on someone's behalf | [4], [5], both only partly read |

Sources:
1. GitHub, "Approving a pull request with required reviews": "Pull request authors cannot approve their own pull requests. You will also not be able to approve a pull request that was raised by GitHub Copilot if it was you who assigned Copilot to the issue to which the pull request relates." https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/approving-a-pull-request-with-required-reviews
2. GitHub, "Review Copilot PRs": "If your repository requires pull request approvals, your approval of a Copilot pull request won't count toward the required number." https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/review-copilot-prs
3. GitHub, "About protected branches": optionally, "the most recent reviewable push must be approved by someone other than the person who pushed it". https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
4. Bitbucket, "Suggest or require checks before a merge". The approvals section was cut off when read: we have only a summary from an automated fetch, not the page text. The summary says an author's own approval "does not count towards the number of approvals needed for the merge check to pass". **Not verified word for word.** https://support.atlassian.com/bitbucket-cloud/docs/suggest-or-require-checks-before-a-merge/
5. Bitbucket, "Use pull requests for code review": minimum approvals need a Premium plan (from the same kind of summary; not quoted). https://support.atlassian.com/bitbucket-cloud/docs/use-pull-requests-for-code-review/

## Not found
- Who Bitbucket shows as the author of a PR that Rovo Dev opens, and whether the person who started Rovo Dev can approve it. We could not find it: the Rovo Dev pages we tried returned 404, and the Agentic Pipelines page (Bitbucket's agent runs in Pipelines) doesn't say.
- How either product treats a co-author (a `Co-Authored-By` trailer) for approvals. We found nothing on it.
- Code owners and required reviewers on either product. We did not read those docs (see below).

## What it means for Provenance (ADR 0004)
ADR 0004 sets three conditions before a requirement can be marked "Verified" in Jira: (1) approval by a human who did not run the agent, (2) a linked test that passed after the merge, (3) an approver from the reviewer group for the requirement's risk class (A, B or C, from IEC 62304).

- **Independent approval** (condition 1) overlaps with GitHub's rules for Copilot, and with the PR-author rule on both products. Provenance still adds to it:
  - Bitbucket's minimum-approvals check needs Premium [5]. We did not check Bitbucket's other controls (required or default reviewers).
  - When a colleague opens the PR for work someone else ran with an agent, branch rules see the colleague as the author. Provenance treats the person who ran the agent as the runner.
  - We could not find how Rovo Dev PRs are treated.
- **Qualified reviewer** (condition 3) and **a passing test after the merge** (condition 2), tied to a risk control and its class: we found no equivalent in the docs we read. We did not read GitHub CODEOWNERS or Bitbucket code owners and required reviewers. Code owners can require a named group to approve changes to certain files, which is close to condition 3 but keyed to file paths, not to a requirement's risk class. Check those docs before using this in the pitch.
- Pitch wording (draft): "GitHub already stops the person who assigned the Copilot cloud agent from approving its PR. Provenance adds a higher bar for AI-written changes to safety functions: a reviewer qualified for that risk class and a test that passed after the merge. Jira won't mark the requirement Verified until both are there." Provenance reads Bitbucket only today, so don't claim GitHub support. The Bitbucket and Rovo Dev rows above are not verified.

## To check when we can
- A second Bitbucket account on the dev workspace: can the PR author approve, and does Provenance then flag it?
- A Rovo Dev PR on a Bitbucket repository: who is the author?
