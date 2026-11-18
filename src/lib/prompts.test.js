// Rovo made up Bitbucket links for sample rows (#7, #48). This only checks that the prompt and the
// skill both still state the rule; whether the model follows it is checked on the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const RULES = [/copying its `link` from the result exactly/, /Never build or guess a URL/, /inline code \(for example `PR-112`\)/];

for (const file of ['prompts/agent.txt', 'skills/trace-regulated-changes/SKILL.md']) {
  test(`${file} states the link rule`, () => {
    for (const rule of RULES) assert.match(read(file), rule);
  });
}

test('Auditor mode uses the same link rule', () => {
  assert.match(read('prompts/agent.txt'), /Auditor mode:[^\n]*its `links`, each copied exactly/);
});
