import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUnifiedDiff, diffDelivery, MAX_DIFF_LINES } from './diff.js';

const SAMPLE = `diff --git a/firmware/occlusion.c b/firmware/occlusion.c
index 1111111..2222222 100644
--- a/firmware/occlusion.c
+++ b/firmware/occlusion.c
@@ -38,4 +38,4 @@ void check_occlusion(const pressure_window_t *window) {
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
  assert.deepEqual(parseUnifiedDiff(SAMPLE), [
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
  const [f] = parseUnifiedDiff(big);
  assert.equal(f.lines.length, MAX_DIFF_LINES);
  assert.equal(f.lines[0][2].length, 200);
  assert.deepEqual(parseUnifiedDiff('not a diff'), []);
  assert.deepEqual(parseUnifiedDiff(null), []);
});

test('diffDelivery accepts only the Pipelines body shape', () => {
  const ok = { repository: { full_name: 'ws/repo' }, pullrequest: { id: 7 }, commit: 'abc1234', diff: SAMPLE };
  assert.deepEqual(diffDelivery(ok), { repo: 'ws/repo', prId: 7, commit: 'abc1234', diff: SAMPLE });
  assert.equal(diffDelivery({ ...ok, commit: 'not a sha' }).commit, null);
  for (const bad of [{ ...ok, pullrequest: { id: '7' } }, { ...ok, pullrequest: { id: 0 } }, { ...ok, diff: 3 }, { ...ok, repository: {} }, null]) assert.equal(diffDelivery(bad), null);
});
