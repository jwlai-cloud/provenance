// Rovo made up Bitbucket links for sample rows when the skill only said "link rows that have a url"
// (site check, #7). The prompt and the skill must both keep the rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const file of ['prompts/agent.txt', 'skills/trace-regulated-changes/SKILL.md']) {
  test(`${file} forbids made-up links`, () => {
    assert.match(readFileSync(file, 'utf8'), /Never build or guess a URL.*cited as inline code/s);
  });
}
