# Original visual engines

`src/browser/original-engines.js` is a browser factory expression. Evaluate it in the same renderer realm as the vendored modules and call it with `{ upstream, host, root: window, config }`. It returns `update(config)`, `status()`, `debug(action, ...args)`, and idempotent `dispose()`. Reinjection disposes the previous `window.__codexPrismOriginalEngines` instance.

## Loader contract

Load these existing vendor sources as browser scripts in order; retain their license and provenance and leave files byte-for-byte unchanged:

| Source | `upstream` member | Actual browser export |
| --- | --- | --- |
| `dual-mascot-rig.js` | `mascotRig` | `globalThis.__agDualMascotRig` |
| `motion-engine.js` | `motionEngine` | `globalThis.__agMotionEngine` |
| `ripple-core.js` | `rippleCore` | `globalThis.__agCsRippleCore` |
| `prism-rim-canvas.js` | `prismRimCanvas` | `globalThis.__agPrismRimCanvas` |
| `stream-choreography.js` compiled variant below | `streamChoreography` | `globalThis.__agPrismStreamChoreography` |

The ripple UMD does **not** export `__agPrismRipple`. Each module must execute through its browser branch, without a CommonJS `module.exports` shim. The factory supplies its own scoped stage/rim/block-animation CSS; full upstream theme and habitat styling must be supplied by the installation stylesheet if desired.

The native selector adapter owns the verified mapping:

```js
host.streamSelectors = {
  prose: '[class*="MarkdownRoot"]:not(.rich-text-user-turn)',
  conversation: 'main',
};
```

Before evaluating the stream script, compile an in-memory variant by replacing exactly these two source fragments, once each. Abort that capability if either fragment is absent or occurs more than once; an upstream change needs review.

```js
const substitutions = [
  [`S_CV = '[data-testid="conversation-view"]'`,
   `S_CV = ${JSON.stringify(host.streamSelectors.conversation)}`],
  [`const PROSE_SEL = '[data-testid="planner-response-text"],[data-testid="agent-response"] [data-markdown-root]';`,
   `const PROSE_SEL = ${JSON.stringify(host.streamSelectors.prose)};`],
];
for (const [before, after] of substitutions) {
  if (streamSource.split(before).length !== 2) throw new Error('Stream source contract changed');
  streamSource = streamSource.replace(before, after);
}
// Evaluate streamSource through the normal renderer script loader, then:
upstream.streamSelectors = { ...host.streamSelectors };
upstream.streamChoreography = globalThis.__agPrismStreamChoreography;
```

The matching `upstream.streamSelectors` metadata is required. It records the compilation contract; passing a matching object alone does not transform source. No Antigravity test IDs are written to native Codex nodes. Other original stream selectors stay unchanged because route, sidebar and hidden-thought choreography have no verified native mapping.

## Native host schema

| Member | Contract |
| --- | --- |
| `getComposer()` | Actual connected native composer surface, or `null` while absent. |
| `subscribe(callback)` | Notify on composer/route changes and visible response-root insertion/removal; return an unsubscribe function. Avoid callbacks caused only by owned decorative DOM. |
| `getVisibleSummaryNodes()` | Array of actual visible response MarkdownRoot elements. Exclude user turns and hidden/private reasoning. |
| `streamSelectors` | Exact `prose` and `conversation` selectors used to compile the source. |
| `getModelState()` | Optional value or Promise: `{ model?: string, modelId?: string, selectedModel?: string, running?: boolean, streaming?: boolean, hasError?: boolean }`, using only actual host state. |

On each subscription notification, the adapter refreshes observed response roots even when the composer is unchanged. It filters them against `prose`, connectivity and a real `closest(conversation)` ancestor. A single owned MutationObserver forwards appended blocks and changed text to the original `onStreamMutations` implementation. It does not invoke the original broad conversation observer. `getModelState` runs on notifications with stale-result guards and no polling.

## Config and behavior

Default config is `{ mascots: 'c1k1d1w1', habitat: 'auto', glow: true }`. Compact mascot strings matching `(?:[ckdw][01]){1,4}` translate to original grammar: `c1k1d1w1` becomes `r:c1,k1,d1,w1`. `false` becomes `off`; other strings must pass the original rig parser. Actors, canvas art, drag physics, stacks, poses and habitat are supplied by the original rig. `habitat: false`, `'off'`, or `{ enabled: false }` hides habitat props; a string or `{ mode }` passes its mode to original `setHabitatPreview`.

`reducedMotion: true`, `motion.reduced: true`, or `motion: 'off'` disables optical/micro/stream motion. Otherwise the system reduce-motion preference applies unless explicitly overridden with `reducedMotion: false` or `motion.reduced: false`. `glow: false` or `{ enabled: false }` disables ripple/horizon/rim. `theme: 'light'` and `accent` affect original rendering palettes. `update` shallow-merges config and rebuilds resources.

The original glyph `mode` and horizon `mode` are reported unchanged (`2d`, `webgl2`, or `none`, depending on available contexts). Ripple uses original `waves.advance`, `waves.active` and `field.busy`; each wake animates at most six seconds, then uses original still glyph drawing and `horizon.drawStaticSnapshot`. The static horizon reports `isSleeping()` and the adapter retains no idle ripple rAF. Pointer disturbances, bounds changes and document visibility restore wake drawing; hiding/disposal cancels it. This bounded policy intentionally freezes ambient breathing between activity. Original mascot/rim modules retain their own event-driven animation behavior and teardown APIs.

`status()` reports mounted resources, original mascot debug state, actual renderer modes, `rippleAnimating`, `horizonSleeping`, stream load/observer/root counts and captured engine errors. A missing selector mapping is unavailable; an empty response list is reported explicitly. Route/sidebar choreography remains unavailable even when block feathering works. This module makes no claim of full upstream parity or Windows lifecycle verification.

Allowed `debug` actions delegate directly to the rig: `triggerDemo`, `stackOnto`, `pullFromStack`, `poke`, `feed`, `inspectPose`, `stepTick`, `listPoses`, `triggerObstacle`.

## Evidence

Run `node --test test/original-engines.test.mjs`. Tests execute the real vendor sources in a controlled DOM/canvas realm, including the guarded compiled stream variant. They cover four actors/default grammar, habitat/stack/debug APIs, actual drag geometry, replacement/stale state, real module exports/modes, native block class mutation and user-turn exclusion, dynamic observer roots, missing mapping, bounded ripple sleep/wake/visibility, marker restoration and complete tracked teardown. They do not substitute mock visual engines or send chat messages. Real renderer layout/GPU output and Windows deployment need separate integration checks.
