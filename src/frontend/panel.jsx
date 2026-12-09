import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Text, Stack, Inline, Button, Link, SectionMessage, Spinner, Heading, Lozenge, Em, Strong, List, ListItem } from '@forge/react';
import { invoke } from '@forge/bridge';
import { AgentTimeline } from '@codegeist/agent/timeline.jsx';

const LABEL_LOOK = { 'ai-authored': 'moved', 'ai-assisted': 'new', unknown: 'removed', human: 'success' };
const day = (iso) => (iso ? String(iso).slice(0, 10) : '');

const Change = ({ c }) => (
  <Stack space="space.050">
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Strong>{c.id}</Strong>
      <Lozenge appearance={LABEL_LOOK[c.label]}>{c.label}</Lozenge>
      {c.url ? (
        <Link href={c.url} openNewTab>
          {c.title}
        </Link>
      ) : (
        <Text>{c.title}</Text>
      )}
    </Inline>
    <Text>
      <Em>Label set by: {c.source}</Em>
    </Text>
    <Text>
      Author {c.author} · merged {day(c.mergedAt)} · release {c.release} · approvals: {c.approvals.map((a) => `${a.name} (${day(a.at)})`).join(', ') || 'none'}
    </Text>
    {c.checks.map((k) =>
      k.ok ? (
        <Text key={k.riskControl}>
          ✅ Sufficiently verified for {k.riskControl} (Class {k.riskClass})
        </Text>
      ) : (
        <Text key={k.riskControl}>
          ❌ Missing for {k.riskControl} (Class {k.riskClass}): {k.missing.map((m) => m.text).join('; ')}
        </Text>
      ),
    )}
    {c.label === 'human' && <Text>Human-written: counted, no extra check.</Text>}
    {c.label !== 'human' && !c.checks.length && <Text>Not on a risk control: counted, not flagged.</Text>}
  </Stack>
);

// The Evidence agent on a requirement: start a run for a change with gaps, approve or reject its
// proposals (project admins), and see every step it took. State lives in App (one component with hooks).
const Evidence = ({ gaps, view, busy, onStart, onDecide }) => {
  const changes = Array.from(new Set(gaps.map((g) => g.changeId)));
  const active = view && ['queued', 'running', 'awaiting_approval'].includes(view.status);
  return (
    <Stack space="space.100">
      <Heading as="h4">Evidence agent</Heading>
      <Text>The agent reads the evidence and proposes fixes. The rules decide what is missing. A project admin approves every change it makes.</Text>
      {!active && changes.length > 0 && (
        <Inline space="space.100" shouldWrap>
          {changes.map((id) => (
            <Button key={id} isDisabled={busy} onClick={() => onStart(id)}>
              {`Ask the Evidence agent about ${id}`}
            </Button>
          ))}
        </Inline>
      )}
      {view?.waitingForQueue && <Text>Waiting for the queue. The run starts on its own, usually within about 11 minutes.</Text>}
      {(view?.safety ?? []).map((c) => (
        <SectionMessage key={c.riskControl} appearance={c.touches === 'yes' ? 'warning' : 'information'} title={`Touches the safety function of ${c.riskControl}: ${c.touches}`}>
          <Text>{c.reason}</Text>
          {c.lineIds.length > 0 && <Text>{`Lines: ${c.lineIds.map((l) => l.split(':').slice(1).join(':')).join(', ')}`}</Text>}
          <Text>The agent's reading of the diff, for the reviewer. The rules above decide the gaps.</Text>
        </SectionMessage>
      ))}
      {view ? (
        <AgentTimeline view={view} busy={busy} onApprove={(callId) => onDecide(view.runId, callId, true)} onReject={(callId) => onDecide(view.runId, callId, false)} />
      ) : (
        <Text>No agent run yet for this requirement.</Text>
      )}
    </Stack>
  );
};

const App = () => {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setState(await invoke('getPanel'));
    } catch (e) {
      setError(e.message ?? String(e));
    }
  };
  const act = async (name, payload) => {
    setBusy(true);
    setError(null);
    try {
      await invoke(name, payload);
      await load();
    } catch (e) {
      setError(e.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  // Poll while the Evidence agent is working.
  // Stops after 5 minutes, so a stuck run can't keep the panel polling.
  const agentActive = ['queued', 'running'].includes(state?.evidence?.status);
  useEffect(() => {
    if (!agentActive) return undefined;
    let ticks = 0;
    const t = setInterval(() => {
      if (++ticks > 75) return clearInterval(t);
      invoke('getPanel').then(setState).catch(() => {});
    }, 4000);
    return () => clearInterval(t);
  }, [agentActive]);

  if (!state && !error) return <Spinner label="Loading" />;
  const s = state ?? {};

  return (
    <Stack space="space.200">
      {error && (
        <SectionMessage appearance="error" title="Something went wrong">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {s.kind === 'other' && <Text>Provenance tracks Requirement, Risk Control and Test work items. This is a {s.issue?.type}.</Text>}

      {s.kind === 'test' && (
        <Stack space="space.100">
          <Heading as="h4">Test runs</Heading>
          {s.runs.length ? (
            <List type="unordered">
              {s.runs.map((r) => (
                <ListItem key={r.id}>
                  {r.id}: {r.result} on {day(r.at)} by {r.by}
                </ListItem>
              ))}
            </List>
          ) : (
            <Text>No runs recorded.</Text>
          )}
          <Inline space="space.100">
            <Button appearance="primary" isDisabled={busy} onClick={() => act('recordTestRun', { result: 'passed' })}>
              Record a passing run
            </Button>
            <Button isDisabled={busy} onClick={() => act('recordTestRun', { result: 'failed' })}>
              Record a failing run
            </Button>
          </Inline>
        </Stack>
      )}

      {s.kind === 'trace' && (
        <Stack space="space.200">
          {s.gaps.length ? (
            <SectionMessage appearance="warning" title={`Cannot be marked Verified: ${s.gaps.length} gap${s.gaps.length === 1 ? '' : 's'} open`}>
              {s.gaps.map((g) => (
                <Text key={g.id}>
                  {g.changeId} on {g.riskControl}: {g.text}
                </Text>
              ))}
            </SectionMessage>
          ) : (
            <SectionMessage appearance="success" title="No verification gaps">
              <Text>Every AI-written or unknown change on a linked risk control has an independent qualified approval and a passing test since it merged.</Text>
            </SectionMessage>
          )}

          {s.isDemo && s.gaps.some((g) => g.changeId === s.demoFix) && (
            <Stack space="space.100">
              <Text>
                <Em>Demo: close the gaps the way a team would. Real approvals come from Bitbucket; test runs are recorded on the Test work item.</Em>
              </Text>
              <Inline space="space.100" shouldWrap>
                <Button isDisabled={busy} onClick={() => act('demoApprove')}>
                  Demo: Dana Lee (Class C reviewer) approves {s.demoFix}
                </Button>
              </Inline>
            </Stack>
          )}

          <Stack space="space.100">
            <Heading as="h4">Risk controls and tests</Heading>
            {s.riskControls.length ? (
              s.riskControls.map((rc) => (
                <Stack key={rc.key} space="space.050">
                  <Text>
                    <Link href={rc.url} openNewTab>
                      {rc.key}
                    </Link>{' '}
                    {rc.summary} <Lozenge appearance="inprogress">Class {rc.riskClass || '?'}</Lozenge>
                  </Text>
                  {rc.tests.map((t) => (
                    <Text key={t.key}>
                      Test{' '}
                      <Link href={t.url} openNewTab>
                        {t.key}
                      </Link>
                      : {t.latestRun ? `${t.latestRun.result} ${day(t.latestRun.at)} (${t.latestRun.id})` : 'never run'}
                    </Text>
                  ))}
                  {!rc.tests.length && <Text>No linked test.</Text>}
                </Stack>
              ))
            ) : (
              <Text>No linked risk control.</Text>
            )}
          </Stack>

          <Stack space="space.150">
            <Heading as="h4">Code changes</Heading>
            {s.changes.length ? s.changes.map((c) => <Change key={c.id} c={c} />) : <Text>No changes reference this work item.</Text>}
          </Stack>

          {s.issue?.type === 'Requirement' && (
            <Evidence
              gaps={s.gaps}
              view={s.evidence}
              busy={busy}
              onStart={(changeId) => act('startEvidence', { changeId })}
              onDecide={(runId, callId, approve) => act('decideEvidence', { runId, callId, approve })}
            />
          )}

          {s.records?.length > 0 && (
            <Stack space="space.050">
              <Heading as="h4">Change-control records</Heading>
              {s.records.map((r) => (
                <Text key={r.release}>
                  <Link href={r.url} openNewTab>
                    Release {r.release}
                  </Link>
                  {': '}
                  {!r.signoff ? 'not signed off' : r.changedSinceSignoff ? '⚠️ changed since sign-off' : `signed off by ${r.signoff.by}, unchanged${r.signoff.bodyKept ? '; a copy was kept at sign-off' : ''}`}
                </Text>
              ))}
            </Stack>
          )}
          {s.historySource && (
            <Text>
              <Em>Change history: {s.historySource}</Em>
            </Text>
          )}
          <Inline>
            <Button appearance="subtle" isDisabled={busy} onClick={() => act('getPanel')}>
              Refresh
            </Button>
          </Inline>
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
