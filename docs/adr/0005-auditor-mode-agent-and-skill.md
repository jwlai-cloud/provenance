# 0005. Auditor mode: the Rovo agent answers audit questions with evidence

Date: 2026-11-11
Status: Accepted

## Context

Provenance aims at the Best Agents bonus. The Grill review found the planned agent thin: "what's blocking release 2.3?" is a lookup. Agents-bonus judges will look for an agent doing real work, and for reusable `rovo:skill` and `action` modules other agents can call.

The most valuable moment for a QA/RA lead is an audit: an auditor asks a question, and the team scrambles for evidence.

## Decision

- The Audit Prep `rovo:agent` gets an **Auditor mode**. A user types or pastes an auditor's question, e.g. "Show me every AI-written change to alarm handling in release 2.3 and how each was verified."
- The agent calls `action` modules that return stored, code-built data:
  - `trace_requirement(key)`: requirement → risk controls → changes (with attribution) → approvals → tests
  - `explain_gap(key)`: which of the three sufficiency conditions (ADR 0004) is missing, per change
  - `find_changes(filter)`: changes by component, release, attribution label
- `claude-sonnet-5` writes the answer. Every claim must cite a returned row ID, or the claim is dropped. If evidence is missing, the agent says so.
- The three actions are also packaged as a `rovo:skill` ("Trace regulated changes"), so other agents (including customers' own Rovo agents) can call them.

## Alternatives considered

- **Lookup-only agent.** Weak for the Agents bonus and a weak demo.
- **Agent that writes evidence.** Dangerous in an audit context; the agent reads and explains, only code writes records.

## Consequences

- Demo gets a strong 60-second moment: an auditor question answered with links.
- `rovo:skill` is Preview; if it fails on the dev site, ship the actions on the agent only.
