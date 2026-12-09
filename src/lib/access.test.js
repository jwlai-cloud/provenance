import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accessTargets, checkAccess } from './access.js';

test('accessTargets: projects and work items named in the args; the demo project when none', () => {
  assert.deepEqual(accessTargets({}), { projects: ['PROV'], issues: [] });
  assert.deepEqual(accessTargets({ key: 'abc-12' }), { projects: ['ABC'], issues: ['ABC-12'] });
  assert.deepEqual(accessTargets({ testKey: 'PROV-3', projectKey: 'OTHER' }), { projects: ['PROV', 'OTHER'], issues: ['PROV-3'] });
  assert.deepEqual(accessTargets({ projectKey: 'acme/pump-firmware' }), { projects: ['PROV'], issues: [] }); // not a key: default, as the tools do
  assert.deepEqual(accessTargets({ changeId: 'PR-112' }), { projects: ['PROV'], issues: [] }); // a change ID is not a work item
});

test('checkAccess: allowed when every read works', async () => {
  const seen = [];
  assert.equal(await checkAccess({ key: 'PROV-1' }, async (k, key) => seen.push(`${k}:${key}`)), null);
  assert.deepEqual(seen, ['project:PROV', 'issue:PROV-1']);
});

test('checkAccess: denied on 404, 403, 401, a server error or a thrown error without status', async () => {
  for (const status of [404, 403, 401, 500, undefined]) {
    const r = await checkAccess({ projectKey: 'SECRET' }, async () => { throw Object.assign(new Error('no'), { status }); });
    assert.match(r.error, /don't have access to project SECRET/);
  }
  const r = await checkAccess({ key: 'PROV-9' }, async (kind) => { if (kind === 'issue') throw Object.assign(new Error('x'), { status: 404 }); });
  assert.match(r.error, /work item PROV-9/);
});

test('index.js: every Rovo read action and both audit actions check access as the user', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const via = src.slice(src.indexOf('const viaTool'), src.indexOf('export const traceRequirementAction'));
  assert.ok(via.indexOf('await userCanRead(args)') > 0 && via.indexOf('await userCanRead(args)') < via.indexOf('tool.run('), 'checked before the tool runs');
  for (const fn of ['answerAuditQuestionAction', 'checkAuditAnswerAction']) {
    const body = src.slice(src.indexOf(`export async function ${fn}`)).split('\nexport ')[0];
    const at = body.indexOf('await userCanRead(');
    assert.ok(at > 0, `${fn} checks access`);
    for (const later of ['oneCallAnswer(', 'startAudit(', 'agentAnswer(']) if (body.includes(later)) assert.ok(at < body.indexOf(later), `${fn}: check before ${later}`);
  }
  assert.match(src, /asUser\(\), kind === 'project'/);
});
