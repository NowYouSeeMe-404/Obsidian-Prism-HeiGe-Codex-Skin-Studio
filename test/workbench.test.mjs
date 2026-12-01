import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const source = await readFile(new URL('../src/browser/workbench.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/browser/workbench.css', import.meta.url), 'utf8');
const axeSource = await readFile('/root/.local/share/codex-capabilities/accessibility-20261002/node_modules/axe-core/axe.min.js', 'utf8').catch(() => null);
const factory = new vm.Script(`(${source})`).runInNewContext();
const pure = () => factory({ root: { document: {} }, config: { enabled: false } });
const plain = value => JSON.parse(JSON.stringify(value));

test('bounded LCS produces minimal real insertions and deletions with stable line numbers', () => {
  const api = pure();
  assert.deepEqual(plain(api.compareTexts('a\nb\nc', 'a\nx\nc')), [
    { type: 'same', text: 'a', oldLine: 1, newLine: 1 }, { type: 'delete', text: 'b', oldLine: 2, newLine: null },
    { type: 'add', text: 'x', oldLine: null, newLine: 2 }, { type: 'same', text: 'c', oldLine: 3, newLine: 3 },
  ]);
  assert.deepEqual(plain(api.compareTexts('', 'new')), [{ type: 'add', text: 'new', oldLine: null, newLine: 1 }]);
  const before = 'alpha\nbeta\nalpha\ngamma', after = 'beta\nalpha\ndelta\ngamma';
  const rows = api.compareTexts(before, after);
  assert.equal(rows.filter(r => r.type === 'add').length, 1); assert.equal(rows.filter(r => r.type === 'delete').length, 1);
  assert.equal(rows.filter(r => r.type !== 'add').map(r => r.text).join('\n'), before);
  assert.equal(rows.filter(r => r.type !== 'delete').map(r => r.text).join('\n'), after);
  assert.equal(api.compareTexts('a\r\nb', 'a\nb').every(row => row.type === 'same'), true);
  for (const pair of [['x'.repeat(131073), ''], ['a\n'.repeat(1500), ''], ['a\n'.repeat(1000), 'b\n'.repeat(1000)], ['binary\0', '']]) assert.throws(() => api.compareTexts(...pair));
  api.dispose();
});

test('unified patch parsing distinguishes file headers from removed content and counts hunks', () => {
  const api = pure();
  const rows = api.parsePatch('--- a/test.txt\n+++ b/test.txt\n@@ -1,2 +1,2 @@\n--- content\n+++ content\n same\n--- a/next.txt\n+++ b/next.txt\n@@ -0,0 +1 @@\n+new');
  assert.equal(rows[3].type, 'delete'); assert.equal(rows[3].text, '-- content');
  assert.equal(rows[4].type, 'add'); assert.equal(rows[5].oldLine, 2); assert.equal(rows[5].newLine, 2);
  assert.equal(rows[6].type, 'meta'); assert.equal(rows.at(-1).newLine, 1);
  assert.throws(() => api.parsePatch('a\n'.repeat(3001))); api.dispose();
});

let chromium;
try {
  const require = createRequire(import.meta.url);
  ({ chromium } = require(process.env.PRISM_PLAYWRIGHT || '/root/.local/share/codex-capabilities/browser-tools-20261002/node_modules/playwright'));
} catch {}

test('real browser: reversible folding, copying, outline navigation, local diff and disposal', { skip: !chromium }, async t => {
  const browser = await chromium.launch({ executablePath: process.env.PRISM_CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<!doctype html><html lang="en"><head><title>Workbench fixture</title></head><body><main><article class="response"><h2>Start here</h2><p>Visible reply</p><pre><code class="language-js">const value = 1;</code></pre></article><article class="response" style="margin-top:900px"><h2>Next response</h2><p>Second reply</p></article><div id="composer" contenteditable="true" role="textbox" aria-label="Message draft">Existing draft</div></main></body></html>');
  const originalMarkup = await page.locator('.response').evaluateAll(nodes => nodes.map(node => node.outerHTML));
  await page.addStyleTag({ content: css });
  await page.evaluate(source => {
    window.copies = []; window.subscriptionCount = 0; window.draftWrites = 0;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => window.copies.push(text) } });
    window.host = { getVisibleSummaryNodes: () => [...document.querySelectorAll('.response')], getComposer: () => document.querySelector('#composer'),
      insertDraft: () => window.draftWrites++, getCommands: () => [], subscribe: fn => { window.notify = fn; window.subscriptionCount++; return () => { window.notify = null; window.subscriptionCount--; }; } };
    window.workbench = (0, eval)(`(${source})`)({ root: window, host: window.host, config: { motion: false } });
  }, source);
  assert.equal(await page.locator('.cp-wb-codebar').count(), 1);
  await page.getByRole('button', { name: 'Collapse', exact: true }).click();
  assert.equal(await page.locator('pre').evaluate(node => node.hidden), true);
  await page.evaluate(() => { window.workbench.refresh(); window.workbench.refresh(); });
  assert.equal(await page.locator('.cp-wb-codebar').count(), 1);
  assert.equal(await page.locator('pre').evaluate(node => node.hidden), true);
  await page.getByRole('button', { name: 'Expand', exact: true }).click();
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  assert.deepEqual(await page.evaluate(() => window.copies), ['const value = 1;']);
  await page.evaluate(() => { document.querySelector('pre').innerHTML = '<code class="language-js">updated stream</code>'; window.workbench.refresh(); });
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  assert.equal(await page.evaluate(() => window.copies.at(-1)), 'updated stream');
  await page.evaluate(() => { document.querySelector('pre').innerHTML = '<code class="language-js">const value = 1;</code>'; });
  await page.getByRole('button', { name: 'Workbench', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Workbench', exact: true });
  assert.equal(await panel.isVisible(), true);
  await panel.getByRole('button', { name: '2. Next response', exact: true }).click();
  assert.equal(await page.evaluate(() => window.workbench.status().selectedIndex), 1);
  await page.keyboard.press('Alt+ArrowUp');
  assert.equal(await page.evaluate(() => window.workbench.status().selectedIndex), 0);
  await panel.getByRole('button', { name: 'Latest response', exact: true }).click();
  assert.equal(await page.evaluate(() => window.workbench.status().selectedIndex), 1);
  await page.getByLabel('Before file', { exact: true }).setInputFiles({ name: 'before.txt', mimeType: 'text/plain', buffer: Buffer.from('hello\nold') });
  await page.getByLabel('After file', { exact: true }).setInputFiles({ name: 'after.txt', mimeType: 'text/plain', buffer: Buffer.from('hello\n<img src=x onerror=alert(1)>') });
  await panel.getByRole('button', { name: 'Compare files', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.cp-wb-add').length === 1);
  assert.equal(await panel.locator('.cp-wb-add').textContent(), '2+ <img src=x onerror=alert(1)>');
  assert.equal(await panel.locator('img').count(), 0);
  if (axeSource) {
    await page.addScriptTag({ content: axeSource });
    const findings = await page.evaluate(async () => (await window.axe.run({ include: [['#codex-prism-workbench'], ['#codex-prism-workbench-button'], ['.cp-wb-codebar']] }, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })));
    assert.deepEqual(findings, []);
  }
  await page.screenshot({ path: '/tmp/codex-prism-workbench-desktop.png' });
  await page.getByLabel('Patch file', { exact: true }).setInputFiles({ name: '.env.local', mimeType: 'text/plain', buffer: Buffer.from('PRIVATE') });
  await page.waitForFunction(() => document.querySelector('.cp-wb-feedback').textContent.includes('noncredential'));
  assert.equal(await panel.textContent().then(text => text.includes('PRIVATE')), false);
  await page.keyboard.press('Escape'); assert.equal(await panel.isVisible(), false);
  await page.locator('#composer').click({ button: 'right' });
  assert.equal(await page.locator('.cp-wb-menu').count(), 1);
  assert.equal(await page.locator('.cp-wb-menu').textContent().then(text => /\/btw|\/plan|\/compact/.test(text)), false);
  await page.getByRole('button', { name: 'Copy question template', exact: true }).click();
  assert.equal(await page.locator('#composer').textContent(), 'Existing draft');
  assert.equal(await page.evaluate(() => window.draftWrites), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.workbench.openDiff());
  const box = await panel.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390);
  if (axeSource) {
    const findings = await page.evaluate(async () => (await window.axe.run({ include: [['#codex-prism-workbench'], ['#codex-prism-workbench-button'], ['.cp-wb-codebar']] }, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })));
    assert.deepEqual(findings, []);
  }
  await page.screenshot({ path: '/tmp/codex-prism-workbench-mobile.png' });
  await page.evaluate(() => { window.workbench.update({ language: 'ja' }); });
  assert.equal(await page.getByRole('button', { name: 'ワークベンチ', exact: true }).count(), 1);
  await page.evaluate(() => { window.workbench.dispose(); window.workbench.dispose(); window.notify?.(); });
  assert.equal(await page.locator('[data-codex-prism-owned]').count(), 0);
  assert.equal(await page.locator('pre').evaluate(node => node.hidden || node.classList.contains('cp-wb-pre')), false);
  assert.deepEqual(await page.locator('.response').evaluateAll(nodes => nodes.map(node => node.outerHTML)), originalMarkup);
  assert.equal(await page.evaluate(() => window.subscriptionCount), 0); assert.deepEqual(errors, []);
});
