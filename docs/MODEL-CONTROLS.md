# Native model controls

`src/browser/model-controls.js` is a factory expression, with zero runtime npm dependencies:

```js
const controls = modelControlsFactory({ host, upstream, config, root: window });
controls.update({ modelPicker: '3d' }); // optional; default uses 2D
await controls.open();
console.log(controls.status());
controls.dispose();
```

The loader supplies the factory and evaluated vendor exports; the browser factory does not evaluate source or fetch scripts. Vendor files remain unchanged. Upstream is GPL-3.0; retain its LICENSE and provenance when distributing.

## Required host contract

```js
const host = {
  async listModels() { /* [{id,label,description?,supportedReasoningEfforts:[{reasoningEffort,description?}]}] */ },
  async getModelState() { /* {model,effort} for the active thread */ },
  async selectModel(id) { /* verified {model,effort} */ },
  async selectEffort(effort) { /* verified {model,effort} */ },
  getModelTrigger() { /* native HTMLElement or null */ },
  subscribe(callback) { /* return unsubscribe function */ },
};
```

Only host-returned IDs and exact supported tiers can reach a mutation. The UI never sets global configuration or sends a chat message. Missing current state stays unknown; a model's default effort is not treated as verified current effort. Mutation results must match the requested field. Failure re-reads actual native state and provides a retry message. The host must serialize changes against active-thread changes and resolve only after the native state is verified.

## Optional original exports

All paths below are relative to `vendor/obsidian-prism/`.

| `upstream` key | File | Export/global |
| --- | --- | --- |
| `periodic2dStyle` | `vendor/periodic-picker/periodic-2d-style.js` | `__agPeriodic2dStyle` |
| `periodic2dView` | `vendor/periodic-picker/periodic-2d-view.js` | `__agPeriodic2dView.createPeriodic2dView` |
| `effortSlider` | `vendor/effort-slider/upstream-client.js` | `AntigravityCodexEffortSlider.mountCodexEffortSlider` |
| `keyboard3d` | `vendor/periodic-picker/keyboard-3d-gl.js` | `__agPrismKeyboard3D.createKeyboard3DRenderer` |

These files are UMD modules. The trusted loader should evaluate each once and collect the named export objects before invoking the factory. Avoid the slider's auto-boot flag and do not invoke its `installCodexEffortSlider`, menu observer, memory guard, or Antigravity observer. This adapter calls only the standalone `mountCodexEffortSlider`, supplying a native seat.

```js
const upstream = {
  periodic2dStyle: window.__agPeriodic2dStyle,
  periodic2dView: window.__agPeriodic2dView,
  effortSlider: window.AntigravityCodexEffortSlider,
  keyboard3d: window.__agPrismKeyboard3D,
};
```

The original 2D view accepts an injected catalog. Its keys represent the native list in host order; they are decorative model tiles, without an invented element/model catalog. Internal numeric keys start at 1000 to avoid upstream's element-specific descriptions for keys 1/6/10/18. Explicit unknown context data prevents the renderer's built-in `512K` fallback; the visible description comes from the native model. The original effort renderer receives exact native tiers, including future tiers, with a regular labeled select available alongside it.

The optional 3D renderer accepts injected slots, with its fixed auxiliary/orchestrator pad disabled. Explicit `deckInfo` replaces its built-in Gemini fallback before the canvas becomes visible. Model picking and effort picking route through the same verified host methods. Accessible model buttons and the effort select remain available. The physical renderer's layout has seven rows; this adapter currently limits 3D to 30 models and otherwise keeps 2D/list fallback. It does not claim upstream's fixed-catalog orchestrator or benchmarking features.

## Lifecycle and access

`update(config)`, `status()`, and idempotent `dispose()` implement the integration contract. Additional methods are `refresh()`, `open()`, `close()`, `selectModel(id)`, and `selectEffort(effort)`. `enabled:false` or `modelControls:false` removes UI and subscriptions; late asynchronous completions cannot recreate them. Closing releases the original views, animation handlers and GPU renderer. Reopening refreshes native choices. Original styles created by this instance are removed on disable/dispose; pre-existing styles are retained.

The separate “Prism models” button leaves native pointer/menu behavior untouched. “Native selector” opens the real selector. Escape closes the panel, and close restores focus. Status messages are announced. Reduced motion is passed to original graphics, reinforced by CSS, and tracked with a media-query listener.

## Verification and remaining evidence

`node --test test/model-controls.test.mjs` exercises native mapping, unsupported-choice rejection, verified mutation/mismatch recovery, disposal races, subscription teardown, native fallback, actual unchanged upstream 2D rendering, actual upstream effort mount/disposal, and 3D contract mapping through a renderer fake. `node --check src/browser/model-controls.js` verifies syntax.

The tests do **not** prove Windows native-thread selection, rendered Chromium layout, full starfield animation, WebGL rendering/picking, GPU teardown or all four theme appearances. Those require the staged browser/native checks. A `renderer:'upstream-3d'` status reports a mounted renderer, not completed live visual acceptance. Closed panels report `native-list` because original renderers have been released.
