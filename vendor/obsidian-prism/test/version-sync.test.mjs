import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkChangelogHygiene, checkVersionSync } from '../scripts/bump-version.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('checkChangelogHygiene enforces English-before-Chinese bilingual summaries and bullet presence for expectedVersion only', () => {
  const validMd = [
    '# Changelog',
    '',
    '## [1.0.9-beta.9] - 2026-12-07',
    '',
    '### English Summary',
    '- Fixed layout drift.',
    '',
    '---',
    '',
    '### 中文更新摘要',
    '- 修复布局错位。',
    '',
    '## [0.9.0] - 2025-01-01',
    '- Legacy entry without bilingual subheadings.',
    '',
  ].join('\n');
  assert.deepEqual(checkChangelogHygiene(validMd, '1.0.9-beta.9'), []);

  const validAltZhHeading = validMd.replace('### 中文更新摘要', '### 中文更新日志');
  assert.deepEqual(checkChangelogHygiene(validAltZhHeading, '1.0.9-beta.9'), []);

  const missingChinese = [
    '## [1.0.9-beta.9] - 2026-12-07',
    '### English Summary',
    '- Fixed layout drift.',
    '',
  ].join('\n');
  const missingIssues = checkChangelogHygiene(missingChinese, '1.0.9-beta.9');
  assert.ok(missingIssues.some((msg) => msg.includes('中文更新摘要')), `Expected missing Chinese summary error, got: ${missingIssues}`);

  const chineseFirst = [
    '## [1.0.9-beta.9] - 2026-12-07',
    '### 中文更新日志',
    '- 修复布局错位。',
    '',
    '### English Summary',
    '- Fixed layout drift.',
    '',
  ].join('\n');
  const orderIssues = checkChangelogHygiene(chineseFirst, '1.0.9-beta.9');
  assert.ok(orderIssues.some((msg) => msg.includes('must precede')), `Expected enIdx < zhIdx error, got: ${orderIssues}`);

  const emptyBullets = [
    '## [1.0.9-beta.9] - 2026-12-07',
    '### English Summary',
    'No bullet here.',
    '',
    '### 中文更新摘要',
    '- 修复布局错位。',
    '',
  ].join('\n');
  const bulletIssues = checkChangelogHygiene(emptyBullets, '1.0.9-beta.9');
  assert.ok(bulletIssues.some((msg) => msg.includes('at least 1 "- " item')), `Expected missing bullet error, got: ${bulletIssues}`);
});

test('repo CHANGELOG.md and version SSOT pass checkVersionSync and run-tests.mjs recognizes --all', () => {
  const res = checkVersionSync(ROOT);
  assert.equal(res.ok, true, `checkVersionSync failed: ${res.errors.join('; ')}`);

  const runnerSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'run-tests.mjs'), 'utf8');
  assert.ok(runnerSrc.includes("'--all'"), 'scripts/run-tests.mjs must explicitly recognize --all');
});
