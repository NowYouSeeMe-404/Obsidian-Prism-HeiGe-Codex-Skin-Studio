import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire('/root/.local/share/codex-capabilities/browser-tools-20261002/package.json');
const { chromium } = require('playwright');
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const [hostSource, controlsSource, sliderSource] = await Promise.all([
  read('src/browser/host-adapter.js'), read('src/browser/model-controls.js'),
  read('vendor/obsidian-prism/vendor/effort-slider/upstream-client.js'),
]);

test('real Chrome: native adapter and model controls settle at idle; reasoning slider toggles release the vendor mount', async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<!doctype html><html lang="en"><head><title>Idle integration fixture</title></head><body><main><button data-composer-navigation-target="reasoning">Native model</button></main></body></html>');
    await page.evaluate(({ hostSource, controlsSource, sliderSource }) => {
      const trigger = document.querySelector('button');
      const props = {
        model: 'native-model', reasoningEffort: 'low', onSelectModel() {},
        models: [{ model: 'native-model', displayName: 'Native model',
          supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }], defaultReasoningEffort: 'low' }],
      };
      trigger.__reactFiberTest = { memoizedProps: props, return: { memoizedProps: {
        powerSelections: [], onSelectPower(value) { props.model = value.model; props.reasoningEffort = value.reasoningEffort; },
      } } };
      window.__agCodexEffortSliderDisableAutoBoot = true;
      (0, eval)(`(function(module,exports,require){${sliderSource}\n})(undefined,undefined,undefined)`);
      window.host = (0, eval)(`(${hostSource})`)({ root: window, config: { telemetry: false } });
      window.notifications = 0;
      host.subscribe(() => notifications++);
      window.controls = (0, eval)(`(${controlsSource})`)({ root: window, host,
        upstream: { effortSlider: window.AntigravityCodexEffortSlider }, config: { effortSlider: true, modelControls: true } });
    }, { hostSource, controlsSource, sliderSource });
    await page.waitForFunction(() => controls.status().model === 'native-model');
    const idle = async () => {
      await page.waitForTimeout(100);
      const before = await page.evaluate(() => notifications);
      await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => notifications), before, 'Prism DOM writes must not perpetually notify the native adapter');
    };
    await idle();
    await page.evaluate(() => controls.open());
    assert.equal(await page.locator('#codex-prism-model-panel .ces-root').count(), 1);
    await idle();
    // A real native DOM update must still be observed, without rebuilding an unchanged mount.
    await page.evaluate(() => {
      window.originalSlider = document.querySelector('.ces-root');
      window.beforeNativeChange = notifications;
      document.querySelector('main').appendChild(document.createElement('span'));
    });
    await page.waitForFunction(() => notifications > beforeNativeChange);
    await idle();
    assert.equal(await page.evaluate(() => document.querySelector('.ces-root') === originalSlider), true);
    await page.evaluate(() => controls.update({ effortSlider: false }));
    assert.equal(await page.locator('.ces-root').count(), 0);
    assert.equal(await page.evaluate(() => controls.status().originalEffortSlider), false);
    await page.evaluate(() => controls.update({ effortSlider: true }));
    assert.equal(await page.locator('.ces-root').count(), 1);
    await page.evaluate(() => controls.close());
    assert.equal(await page.locator('.ces-root').count(), 0);
    await idle();
    // Re-enable with the same native catalog/state; a previous mount's render cache is stale.
    await page.evaluate(() => controls.refresh());
    await page.evaluate(() => controls.update({ modelControls: false }));
    await page.evaluate(() => controls.update({ modelControls: true }));
    await page.waitForFunction(() => controls.status().model === 'native-model');
    assert.equal(await page.locator('#codex-prism-model-panel [data-model-id="native-model"]').count(), 1);
    await page.evaluate(() => { controls.dispose(); host.dispose(); });
    assert.equal(await page.locator('#codex-prism-model-panel,#codex-prism-model-button').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
