import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUnifiedDiff, diffDelivery, diffFreshness, MAX_DIFF_LINES, secretKindFor } from './diff.js';

const SAMPLE = `diff --git a/firmware/occlusion.c b/firmware/occlusion.c
index 1111111..2222222 100644
--- a/firmware/occlusion.c
+++ b/firmware/occlusion.c
@@ -38,3 +38,3 @@ void check_occlusion(const pressure_window_t *window) {
 void check_occlusion(const pressure_window_t *window) {
-  if (latest_pressure(window) > OCCLUSION_LIMIT_KPA) {
+  if (pressure_slope(window) > OCCLUSION_SLOPE_KPA_PER_S) {
     motor_stop(MOTOR_STOP_OCCLUSION);
\\ No newline at end of file
diff --git a/old.txt b/old.txt
deleted file mode 100644
--- a/old.txt
+++ /dev/null
@@ -1 +0,0 @@
-gone
diff --git a/logo.png b/logo.png
Binary files a/logo.png and b/logo.png differ
diff --git a/firmware/config.h b/firmware/config.h
--- a/firmware/config.h
+++ b/firmware/config.h
@@ -11,0 +12 @@
+#define OCCLUSION_SLOPE_KPA_PER_S 8
`;

test('parseUnifiedDiff: kinds and line numbers per file, skipping deleted and binary files', () => {
  const r = parseUnifiedDiff(SAMPLE);
  assert.equal(r.truncated, false);
  assert.deepEqual(r.paths, ['firmware/occlusion.c', 'firmware/config.h']);
  assert.deepEqual(r.files, [
    {
      path: 'firmware/occlusion.c',
      lines: [
        ['=', 38, 'void check_occlusion(const pressure_window_t *window) {'],
        ['-', 39, '  if (latest_pressure(window) > OCCLUSION_LIMIT_KPA) {'],
        ['+', 39, '  if (pressure_slope(window) > OCCLUSION_SLOPE_KPA_PER_S) {'],
        ['=', 40, '    motor_stop(MOTOR_STOP_OCCLUSION);'],
      ],
    },
    { path: 'firmware/config.h', lines: [['+', 12, '#define OCCLUSION_SLOPE_KPA_PER_S 8']] },
  ]);
});

test('parseUnifiedDiff: caps lines and text, and ignores junk', () => {
  const big = `+++ b/a.c\n@@ -1,0 +1,999 @@\n${Array.from({ length: 999 }, () => `+${'x'.repeat(500)}`).join('\n')}`;
  const r = parseUnifiedDiff(big);
  assert.equal(r.files[0].lines.length, MAX_DIFF_LINES);
  assert.equal(r.files[0].lines[0][2].length, 200);
  assert.equal(r.truncated, true);
  assert.deepEqual(parseUnifiedDiff('not a diff').files, []);
  assert.deepEqual(parseUnifiedDiff(null).files, []);
  assert.equal(parseUnifiedDiff('+++ b/a.c\n@@ -1 +1 @@\n+x', { cut: true }).truncated, true); // the sender cut it
  // Multi-byte or escaped text: the stored size stays under the KVS limit.
  const wide = `+++ b/a.c\n@@ -1,0 +1,300 @@\n${Array.from({ length: 300 }, () => `+${'\u0001'.repeat(200)}`).join('\n')}`;
  const w = parseUnifiedDiff(wide);
  assert.ok(JSON.stringify(w.files).length <= 160_000);
  assert.equal(w.truncated, true);
});

test('diffDelivery accepts only the Pipelines body shape', () => {
  const ok = { repository: { full_name: 'ws/repo' }, pullrequest: { id: 7 }, commit: 'abc1234', diff: SAMPLE };
  assert.deepEqual(diffDelivery(ok), { repo: 'ws/repo', prId: 7, commit: 'abc1234', diff: SAMPLE, cut: false });
  assert.equal(diffDelivery({ ...ok, commit: 'not a sha' }).commit, null);
  for (const bad of [{ ...ok, pullrequest: { id: '7' } }, { ...ok, pullrequest: { id: 0 } }, { ...ok, diff: 3 }, { ...ok, repository: {} }, null]) assert.equal(diffDelivery(bad), null);
});

test('parseUnifiedDiff: content that looks like a header stays content, counted by the hunk header', () => {
  const tricky = [
    'diff --git a/q.sql b/q.sql',
    '--- a/q.sql',
    '+++ b/q.sql',
    '@@ -1,2 +1,2 @@',
    '--- old comment',
    '+++ new comment',
    ' select 1;\r',
    '@@ -10 +10 @@',
    '-a',
    '+b',
    'diff --git "a/caf\\303\\251.c" "b/caf\\303\\251.c"',
    '--- "a/caf\\303\\251.c"',
    '+++ "b/caf\\303\\251.c"',
    '@@ -1 +1 @@',
    '+y',
  ].join('\n');
  const r = parseUnifiedDiff(tricky);
  assert.deepEqual(r.files[0], { path: 'q.sql', lines: [['-', 1, '-- old comment'], ['+', 1, '++ new comment'], ['=', 2, 'select 1;'], ['-', 10, 'a'], ['+', 10, 'b']] });
  assert.equal(r.files[1].path, 'caf\\303\\251.c');
});

test('diffFreshness: a diff from an older commit is not current', () => {
  const change = { commits: [{ sha: 'aaaaaaa1111', date: '2026-11-01T00:00:00Z' }, { sha: 'bbbbbbb2222', date: '2026-11-02T00:00:00Z' }] };
  assert.equal(diffFreshness({ commit: 'bbbbbbb2222' }, change).current, true);
  assert.equal(diffFreshness({ commit: 'bbbbbbb' }, change).current, true); // short hash
  const old = diffFreshness({ commit: 'aaaaaaa1111' }, change);
  assert.equal(old.current, false);
  assert.match(old.note, /next Pipelines run/);
  assert.equal(diffFreshness({ commit: null }, change).current, true); // can't tell: shown, with a note
  assert.match(diffFreshness({ commit: 'x1' }, { commits: [] }).note, /could not be compared/);
});

test('parseUnifiedDiff: a new file header ends a hunk whose header over-counted', () => {
  const r = parseUnifiedDiff(['+++ b/a.c', '@@ -1,9 +1,9 @@', '+x', 'diff --git a/b.c b/b.c', '--- a/b.c', '+++ b/b.c', '@@ -1 +1 @@', '+y'].join('\n'));
  assert.deepEqual(r.files.map((f) => [f.path, f.lines.length]), [['a.c', 1], ['b.c', 1]]);
});

test('secretKindFor: only the diff event uses the Pipelines secret', () => {
  assert.equal(secretKindFor('provenance:diff'), 'pipelines');
  for (const k of ['pullrequest:approved', 'pullrequest:fulfilled', 'repo:push', '', undefined, 'PROVENANCE:DIFF']) assert.equal(secretKindFor(k), 'webhook', String(k));
});

test('a body signed with the Pipelines secret is refused as a webhook event, and the reverse', async () => {
  const { verifyDelivery } = await import('./webhook.js');
  const { createHmac } = await import('node:crypto');
  const sign = (secret, body) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  const secrets = { webhook: 'w-secret', pipelines: 'p-secret' };
  const body = JSON.stringify({ repository: { full_name: 'ws/r' }, pullrequest: { id: 1 } });
  // What onBitbucket does: the event key picks the secret that must verify.
  const accepted = (eventKey, signedWith) => verifyDelivery(secrets[secretKindFor(eventKey)], body, sign(secrets[signedWith], body));
  assert.equal(accepted('provenance:diff', 'pipelines'), true);
  assert.equal(accepted('pullrequest:approved', 'webhook'), true);
  assert.equal(accepted('pullrequest:approved', 'pipelines'), false); // a leaked Pipelines secret can't approve
  assert.equal(accepted('provenance:diff', 'webhook'), false);
});

test('webhook.js picks the secret by event kind before verifying', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../webhook.js', import.meta.url), 'utf8');
  assert.match(src, /kvs\.getSecret\(keyFor\[kind\]\(repo\)\)/);
  assert.ok(src.indexOf('secretKindFor(eventKey)') < src.indexOf('verifyDelivery('));
});
