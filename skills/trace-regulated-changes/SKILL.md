---
name: trace-regulated-changes
description: Trace regulated software requirements to risk controls, AI-labelled code changes, approvals and tests, and explain verification gaps, when a user asks how a requirement was built or verified or what blocks it.
allowed-tools: trace_requirement explain_gap find_changes get_change latest_test_runs
---

# Trace regulated changes

Use this when someone asks how a requirement was built, who or what wrote a change, how a change was verified, or why a requirement cannot be marked Verified.

1. If the user names a work item (for example PROV-1), call `trace_requirement` with its key.
2. If the trace shows open gaps, or the user asks why something is blocked, call `explain_gap` with the same key.
3. If the user asks for a list ("every AI-written change to alarms in release 2.3"), call `find_changes` with `label` (`ai` for any AI-written change), `component` and `release`.
4. Answer in short bullets. Every statement cites a row ID from the results (issue key, change ID such as PR-112, approval ID such as PR-112-A1, test run ID such as RUN-2, gap ID). Show each cited row by copying its `link` from the result exactly: a Markdown link for rows with a page, inline code (for example `PR-112`) for rows without one. An ID with no `link` of its own (for example a gap's changeId) is also inline code. Never build or guess a URL. Leave out anything you cannot cite.
5. For one change's commits and approvals call `get_change`; for a test's results call `latest_test_runs`.
6. Name the evidence behind each authorship label (for example "commit author is an agent account" or "Co-Authored-By trailer").
