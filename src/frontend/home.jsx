import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Text, Stack, Inline, Button, Link, SectionMessage, Spinner, Heading, List, ListItem, Lozenge, Textfield, Label, Em, Strong } from '@forge/react';
import { invoke } from '@forge/bridge';
import { signoffLabel } from '../lib/signoffState.js';

const LABEL_LOOK = { 'ai-authored': 'moved', 'ai-assisted': 'new', unknown: 'removed', human: 'success' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const App = () => {
  const [project, setProject] = useState(null);
  const [step, setStep] = useState('');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [groups, setGroups] = useState({});
  const [hook, setHook] = useState(null);
  const [repo, setRepo] = useState('');

  const refresh = async () => {
    const p = await invoke('getProject', {});
    setProject(p);
    setGroups(Object.fromEntries(['A', 'B', 'C'].map((k) => [k, (p.reviewerGroups?.[k] ?? []).join(', ')])));
  };
  useEffect(() => {
    refresh().catch((e) => setError(e.message ?? String(e)));
  }, []);

  const run = async (fn) => {
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(e.message ?? String(e));
    } finally {
      setStep('');
    }
  };

  const loadDemo = () =>
    run(async () => {
      setStep('Creating issue types, the Requirement workflow and project PROV…');
      const setup = await invoke('demoSetup');
      setStep('Creating requirements, risk controls and tests…');
      const { keyOf } = await invoke('demoIssues');
      setStep('Importing the sample change history and checking it…');
      const sync = await invoke('demoHistory', { keyOf });
      await refresh();
      setNotice({
        title: 'Demo data is ready',
        lines: [
          `Project ${setup.projectKey}${setup.existed ? ' already existed' : ' created'}. ${sync.kept ? 'Your approvals, test runs and reviewer groups were kept; only missing sample items were added. ' : ''}${sync.open} verification gap(s) open.`,
          setup.validator === 'missing' ? 'The "Verified" validator could not be added automatically. Add "Provenance verification check" to the "Mark verified" transition.' : '',
          `Open ${keyOf.REQ_TUBE} (the blocked-tube requirement) and its Provenance panel, then try "Mark verified".`,
        ].filter(Boolean),
      });
    });

  const record = (release) =>
    run(async () => {
      setStep(`Building the record for release ${release}…`);
      const { jobId, url } = await invoke('generateRecord', { release });
      setStep('Tables are in Confluence. Claude Opus 5 is writing the summary (up to a few minutes)…');
      let job;
      for (let i = 0; i < 100; i++) {
        await sleep(3000);
        job = await invoke('getJob', { jobId });
        if (job.status !== 'pending') break;
      }
      if (job?.status !== 'done') throw new Error(job?.error ?? `Summary not ready yet. The tables are at ${url}.`);
      const done = await invoke('finishRecord', { release, jobId });
      await refresh();
      setNotice({ title: `Record for release ${release} is ready`, lines: [`${done.kept} summary sentence(s) kept, ${done.dropped} dropped for citing no evidence (${done.source}).`], url: done.url });
    });

  const signOff = (release) =>
    run(async () => {
      setStep('Signing off…');
      const so = await invoke('signOff', { release });
      await refresh();
      setNotice({ title: `Release ${release} signed off`, lines: [`Page version ${so.version}, SHA-256 ${so.sha256.slice(0, 16)}…`] });
    });

  const showHook = (rotate) =>
    run(async () => {
      setStep(rotate ? 'Making a new secret…' : 'Getting the webhook address…');
      setHook(await invoke('bitbucketSetup', { repo, rotate: !!rotate }));
    });

  const saveGroups = () =>
    run(async () => {
      setStep('Saving reviewer groups…');
      await invoke('saveReviewerGroups', { groups });
      await refresh();
      setNotice({ title: 'Reviewer groups saved', lines: ['Gaps were checked again.'] });
    });

  const p = project;
  return (
    <Stack space="space.200">
      <Heading as="h1">Provenance</Heading>
      <Text>Prove how AI-written code was checked, before the auditor asks. Provenance labels every code change linked to a requirement as human, AI-assisted, AI-authored or unknown, holds AI-written changes on risk controls to a higher bar, and blocks "Verified" until that bar is met.</Text>

      <Heading as="h3">Try it with demo data</Heading>
      <Text>Creates project PROV (a small insulin pump) with Requirement, Risk Control and Test work items, a Requirement workflow with a "Verified" status guarded by Provenance, reviewer groups per risk class, and a sample change history (commits, pull requests, approvals, test runs). You need to be a Jira admin.</Text>
      <Inline space="space.100" alignBlock="center">
        <Button appearance="primary" isDisabled={!!step} onClick={loadDemo}>
          Load demo data
        </Button>
        {step && <Spinner label="Working" />}
        {step && <Text>{step}</Text>}
      </Inline>

      {error && (
        <SectionMessage appearance="error" title="Something went wrong">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance="success" title={notice.title}>
          {notice.lines.map((l) => (
            <Text key={l}>{l}</Text>
          ))}
          {notice.url && (
            <Link href={notice.url} openNewTab>
              Open the record
            </Link>
          )}
        </SectionMessage>
      )}

      {!p && !error && <Spinner label="Loading" />}
      {p?.missing && <Text>Project {p.projectKey} does not exist yet. Load demo data first.</Text>}

      {p && !p.missing && (
        <Stack space="space.200">
          <Heading as="h3">Project {p.projectKey}</Heading>
          <Text>
            <Strong>Attribution coverage: {p.coverage.percent}%</Strong> ({p.coverage.known} of {p.coverage.total} changes have known authorship). Unknown changes are flagged only when they touch a risk control.
          </Text>

          <Heading as="h4">Requirements</Heading>
          <List type="unordered">
            {p.requirements.map((r) => (
              <ListItem key={r.key}>
                <Link href={r.url} openNewTab>
                  {r.key}
                </Link>{' '}
                {r.summary} ({r.status}) {r.gaps ? <Lozenge appearance="removed">{`${r.gaps} gap${r.gaps === 1 ? '' : 's'}`}</Lozenge> : <Lozenge appearance="success">no gaps</Lozenge>}
              </ListItem>
            ))}
          </List>

          <Heading as="h4">Changes</Heading>
          <List type="unordered">
            {p.changes.map((c) => (
              <ListItem key={c.id}>
                <Inline space="space.050" alignBlock="center" shouldWrap>
                  <Strong>{c.id}</Strong>
                  <Lozenge appearance={LABEL_LOOK[c.label]}>{c.label}</Lozenge>
                  <Text>
                    {c.title} · release {c.release ?? 'none'} · <Em>{c.source}</Em>
                  </Text>
                </Inline>
              </ListItem>
            ))}
          </List>
          {p.historySource && (
            <Text>
              <Em>Source: {p.historySource}</Em>
            </Text>
          )}

          <Heading as="h4">Bitbucket</Heading>
          <Text>Provenance reads Bitbucket through a webhook: Bitbucket sends each push and pull request event here, signed with a shared secret. Pull requests are linked to work items by keys in the title, branch or commit messages. Only events after the webhook is added are seen.</Text>
          <Inline space="space.100" alignBlock="end" shouldWrap>
            <Stack space="space.050">
              <Label labelFor="bb-repo">Repository (workspace/repository)</Label>
              <Textfield id="bb-repo" defaultValue={repo} placeholder="acme/pump-firmware" onChange={(e) => setRepo(e.target.value)} />
            </Stack>
            <Button isDisabled={!!step || !repo.includes('/')} onClick={() => showHook(false)}>
              Connect repository (Jira admins)
            </Button>
          </Inline>
          {hook && (
            <Stack space="space.100">
              <Text>In Bitbucket, open {hook.repo}, then Repository settings, then Webhooks, then Add webhook:</Text>
              <List type="ordered">
                <ListItem>URL: {hook.url}</ListItem>
                <ListItem>Webhook secret: {hook.secret}</ListItem>
                <ListItem>Triggers: Repository push, and Pull request Created, Updated, Approved, Approval removed, Merged.</ListItem>
              </List>
              <Text>Treat both secrets like passwords. They belong to this repository only. Events without a matching signature are refused, and this repository can only add changes to project {hook.projectKey}.</Text>
              <Text>Optional, so the Evidence agent can read pull request diffs: add the Pipelines step from the README with these two secured repository variables. This secret only signs diffs; it can't sign webhook events.</Text>
              <List type="unordered">
                <ListItem>PROVENANCE_URL: {hook.url}</ListItem>
                <ListItem>PROVENANCE_SECRET: {hook.pipelinesSecret}</ListItem>
              </List>
              <Text>{hook.lastEvent ? `Last event: ${hook.lastEvent.eventKey} for ${hook.lastEvent.change} at ${String(hook.lastEvent.at).slice(0, 16)}` : 'No event received yet.'}</Text>
              <Inline>
                <Button appearance="subtle" isDisabled={!!step} onClick={() => showHook(true)}>
                  Make new secrets
                </Button>
              </Inline>
            </Stack>
          )}

          <Heading as="h4">Change-control records</Heading>
          <Text>Tables are built by code. Claude Opus 5 writes the summary; any sentence that cites no evidence row is dropped. Sign-off stores the page version and a SHA-256 of its body.</Text>
          {p.releases.map((rel) => {
            const r = p.records.find((x) => x.release === rel);
            return (
              <Inline key={rel} space="space.100" alignBlock="center" shouldWrap>
                <Strong>Release {rel}</Strong>
                {r?.url && (
                  <Link href={r.url} openNewTab>
                    Open record
                  </Link>
                )}
                {r && <Text>{signoffLabel(r)}</Text>}
                <Button isDisabled={!!step} onClick={() => record(rel)}>
                  {r ? 'Regenerate record' : 'Generate record'}
                </Button>
                {r && (!r.signoff || r.signoffState === 'unverified') && ( // a sign-off that can't be verified can be signed again (#79)
                  <Button appearance="primary" isDisabled={!!step} onClick={() => signOff(rel)}>
                    Sign off
                  </Button>
                )}
              </Inline>
            );
          })}

          <Heading as="h4">Reviewer groups</Heading>
          <Text>Qualified reviewers per risk class: email addresses or Atlassian account IDs, separated by commas. Approvals from Bitbucket are matched by account ID, because Bitbucket hides emails. An AI-written change on a Class C risk control needs approval from a Class C reviewer.</Text>
          {['A', 'B', 'C'].map((k) => (
            <Stack key={k} space="space.050">
              <Label labelFor={`group-${k}`}>Class {k} reviewers</Label>
              <Textfield id={`group-${k}`} defaultValue={groups[k] ?? ''} onChange={(e) => setGroups((g) => ({ ...g, [k]: e.target.value }))} />
            </Stack>
          ))}
          <Inline>
            <Button isDisabled={!!step} onClick={saveGroups}>
              Save reviewer groups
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
