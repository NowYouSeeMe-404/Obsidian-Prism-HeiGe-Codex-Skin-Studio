// Manual browser verification using the VPS pinned Playwright and axe runtimes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
const require = createRequire('/root/.local/share/codex-capabilities/browser-tools-20261002/package.json');
const { chromium } = require('playwright');
const source = await readFile(new URL('../src/browser/studio.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/browser/studio.css', import.meta.url), 'utf8');
const fixtureHTML = '<!doctype html><html lang="en"><head><title>Studio verification</title></head><body><main><h1>Host fixture</h1><div class="rich-text-user-turn">Visible response for explicit translation</div></main></body></html>';
const server = createServer((_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(fixtureHTML); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [], requests = [];
page.on('pageerror', e => errors.push(e.message)); page.on('request', r => requests.push(r.url()));
try {
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.addStyleTag({ content: css });
  await page.evaluate(({source}) => {
    const factory = (0, eval)('(' + source + ')');
    let subscriber, saved = { translationMode: 'bilingual', theme: 'obsidian', locale: 'en', motion: true, glow: true, mascot: true, habitat: true, mascotSpec: 'crab', habitatMode: 'auto', glowIntensity: .5, modelPicker: '2d', scene: 'default' };
    window.calls = []; window.configEvents = []; window.drafts = [];
    window.studio = factory({ root: window, config: saved,
      host: { getTelemetry: () => ({ tokenUsage: { total: { totalTokens: 59000000 }, last: { totalTokens: 73054 }, modelContextWindow: 475000 }, rateLimits: { primary: { usedPercent: 28 }, secondary: { usedPercent: 80 } } }),
        getModelState: () => ({ model: 'native-model', effort: 'high' }), getThreads: () => [{ id: 'real-thread', hostId: 'local', title: 'Real visible thread' }],
        subscribe(fn) { subscriber = fn; return () => { subscriber = null; }; }, insertDraft: text => { window.drafts.push(text); }, navigateThread() {}, filterThreads() {}, },
      service: async (action, params) => { window.calls.push({ action, params });
        if (action === 'config.patch') { saved = { ...saved, ...params }; return saved; }
        if (action === 'usage.history') return { items: [{ time: '2026-12-01T00:00:00Z', context: { used: 1000, limit: 475000 } }] };
        if (action === 'partitions.list') return { items: [], assignments: {} };
        if (action === 'translation.translate') return { translatedText: '翻译内容' };
        return {};
      }, onConfig: value => window.configEvents.push(value) });
    window.emitHost = () => subscriber?.(); window.studio.open();
  }, { source });
  await page.waitForSelector('.cp-studio:not([hidden])');
  assert.match(await page.locator('.cp-studio').innerText(), /73,054 \/ 475,000/);
  const beforeCalls = await page.evaluate(() => calls.length);
  await page.evaluate(() => { for (let i = 0; i < 100; i++) emitHost(); });
  await page.waitForTimeout(40);
  assert.equal(await page.evaluate(() => calls.length), beforeCalls, 'host bursts must not invoke the RPC bridge');
  await page.locator('[data-setting=scene]').selectOption('focus');
  await page.waitForTimeout(30);
  assert.equal(await page.locator('[data-setting=motion]').isChecked(), false);
  assert.equal(await page.locator('[data-setting=glow]').isChecked(), false);
  assert.equal(await page.locator('[aria-label="Translation target language"] option').count(), 9);
  await page.getByLabel('Translation protocol', {exact:true}).selectOption('openai');
  await page.getByLabel('Translation endpoint', {exact:true}).fill('https://translate.example/v1/chat/completions');
  await page.getByLabel('Translation model', {exact:true}).fill('provider/translator-1');
  await page.getByRole('button', {name:'Configure endpoint',exact:true}).click(); await page.waitForTimeout(20);
  assert.equal(await page.evaluate(() => calls.find(c=>c.action==='translation.configure').params.model), 'provider/translator-1');
  assert.match(await page.locator('.cp-studio-notice').innerText(), /Connection has not been tested/);
  await page.evaluate(async () => {
    await studio.viewFile(new File(['<meta http-equiv="refresh" content="0;url=https://example.test"><script>parent.hacked=1</script><iframe src="https://example.test"></iframe><img src="https://example.test/a.png"><a href="https://example.test">link</a><p>Safe HTML preview</p>'], 'unsafe.html', {type:'text/html'}));
  });
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  const frame = page.locator('.cp-studio-preview iframe');
  const srcdoc = await frame.getAttribute('srcdoc');
  assert.equal(/http-equiv="refresh"|<script|<iframe|src="https|href="https/i.test(srcdoc), false);
  assert.equal(requests.some(url => url.startsWith('https://example.test')), false);
  const hostText = page.locator('.rich-text-user-turn');
  await hostText.evaluate(el => { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  await page.getByRole('button', { name: 'Capture selection', exact: true }).click();
  assert.equal(await page.evaluate(() => calls.some(c => c.action === 'translation.translate')), false);
  await page.getByRole('button', { name: 'Translate captured text', exact: true }).click();
  await page.waitForTimeout(20);
  assert.equal(await page.evaluate(() => calls.find(c => c.action === 'translation.translate').params.text), 'Visible response for explicit translation');
  await page.addScriptTag({ path: '/root/.local/share/codex-capabilities/accessibility-20261002/node_modules/axe-core/axe.min.js' });
  const colors = [];
  for (const theme of ['obsidian', 'warm', 'crystal', 'alabaster']) {
    await page.evaluate(theme => studio.update({theme}), theme);
    colors.push(await page.locator('.cp-studio').evaluate(el => getComputedStyle(el).backgroundColor));
    const violations = await page.evaluate(async () => (await axe.run('.cp-studio', {runOnly:{type:'tag',values:['wcag2a','wcag2aa']}})).violations.map(v => ({id:v.id,targets:v.nodes.map(n=>n.target)})));
    assert.deepEqual(violations, [], theme + ' axe checks');
  }
  assert.equal(new Set(colors).size, 4, 'all four themes must have distinct rendered palettes');
  await page.evaluate(() => studio.update({theme:'obsidian'}));
  for (const [name, width, height] of [['desktop',1280,900],['mobile',390,844]]) {
    await page.setViewportSize({width,height});
    const audit = await page.evaluate(async () => { const result = await axe.run('.cp-studio', {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}); return {violations: result.violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target)})), incomplete: result.incomplete.map(v=>v.id)}; });
    console.log(JSON.stringify({viewport:name,...audit})); assert.deepEqual(audit.violations, []);
    const box = await page.locator('.cp-studio').boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= width);
    await page.screenshot({path:`/tmp/prism-studio-${name}.png`});
  }
  await page.locator('[data-setting=locale]').selectOption('zh-CN'); await page.waitForTimeout(20);
  assert.equal(await page.getByRole('heading', { name:'外观', exact:true }).count(), 1);
  await page.getByRole('button', { name:'追加到输入框', exact:true }).click(); await page.waitForTimeout(20);
  assert.equal(await page.evaluate(() => drafts.length), 1);
  assert.equal(await page.evaluate(() => studio.status().open), false);
  await page.evaluate(() => studio.dispose());
  assert.equal(await page.locator('.cp-studio').count(), 0);
  assert.deepEqual(errors, []); console.log('Studio browser flows passed: desktop/mobile, CSP HTML, explicit translation, draft append, host burst, scene, a11y, disposal');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
