# Reversible native renderer runtime

The runtime uses Node.js 22 or newer and built-in modules only. It does not modify app.asar, install an extension, read host databases or account files, or change global model defaults. The original visual installation remains on disk and its launcher can be used after stopping this installation.

`src/core/loader.mjs` exports `buildInjection({bindingName, nonce, config, rootDir?})`. It reads the immutable vendored scripts, wraps them with absent CommonJS arguments so their browser exports are used, disables the original effort slider auto-boot, and supplies the actual exports to the independent browser factories. Both original stream substitutions must occur exactly once; an unrecognized upstream source fails before installation. The native host selector metadata is checked before running that compiled script.

The renderer receives the original stylesheet, the independent Codex palette stylesheet, studio stylesheet and workbench stylesheet. The original host-wide scripts are never installed. The four independently mapped palettes are obsidian, warm, crystal and alabaster. Configuration controls motion, selected code font, corner radius and glow intensity. Browser factories remain responsible for their respective reduced-motion and canvas policies.

An install disposes previous full/visual instances and temporary host probes, then creates `window.__codexPrismFull`. Its API includes `update(config)`, `status()`, `dispose()`, `service(action, params)`, and the mounted `host`, `engines`, `controls`, `studio`, `workbench` and `telemetry` instances. Disposal runs in reverse dependency order, removes owned styles, rejects pending calls, restores prior root attributes and inline properties, and restores vendor global descriptors. A synchronous factory failure performs the same rollback. The previous visual runtime is not automatically reinstalled following rollback; its existing launcher remains the explicit recovery path.

The studio persists its own validated changes through `service('config.patch', ...)` and calls `onConfig(savedConfig)` to update all mounted components. The loader does not write the same change twice.

`src/core/daemon.mjs` exports `startDaemon({port=9341,stateDir,pollMs=1500})`, returning `{status(),stop()}`. Discovery accepts only exact `app://-/index.html` pages and loopback page debugging URLs. Each renderer gets a random binding name and nonce. Requests require the default execution context of the top frame, the expected app origin, the exact top-level URL and that nonce. Navigation clears context authorization; native reloads reinject on the next pass. Closed connections are discarded and rediscovered. A failed renderer does not remove other attached windows.

The renderer bridge limits payloads to 350,000 characters, replies to 1,600,000 characters, and concurrent calls to 32 per renderer. Browser calls time out after 20 seconds. An explicit action allowlist excludes `files.register` and `usage.record`; raw service exceptions are replaced with a fixed rejection message. File grants are not offered: a future trusted native picker must create them. The workbench can instead inspect user-selected browser `File` objects without server filesystem access.

Only the daemon records native usage history. It checks persisted telemetry configuration before sampling; `telemetry:false` prevents CDP usage evaluation and history writes. The host receives initial configuration and configuration updates so disabling telemetry also releases its native telemetry subscriptions. When enabled, the daemon evaluates a narrow sanitizer returning actual last-turn context counts, context capacity, quota percentages, reset timestamps and opaque thread/host IDs. Unknown data remains null. Unchanged snapshots are not recorded again. It reads no chat content or hidden reasoning. Translation remains unconfigured until the user supplies an endpoint.

The private state directory contains configuration, partition assignments, bounded usage history, `daemon.lock`, `status.json` and transient `stop.request`. A lock permits one daemon per state directory. Live locks and stale locks both fail closed. After an interrupted daemon, confirm the recorded PID is no longer a Prism daemon before removing its stale lock. No automatic PID-based process kill occurs. Windows launch restricts the state directory ACL to the current user and LocalSystem. An operator-provided state path on other platforms needs equivalent user protection.

## Windows staging and lifecycle

Create an empty portable stage on the build host:

```sh
node tools/stage.mjs /absolute/path/to/empty-stage
```

Staging compiles the complete expression before copying `src`, `vendor`, `tools`, `docs`, `test`, license and package metadata. It refuses existing nonempty outputs and symlinks, and writes a SHA-256 manifest. It never modifies or deploys to the existing visual installation.

Copy the stage to a private Windows directory. Node.js 22+ must be available on PATH, supplied with `-NodePath`, or placed at `tools/runtime/node.exe`. The original GPL sources and notices are included under `vendor/obsidian-prism`.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\launch.ps1 -NodePath C:\path\to\node.exe
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\stop.ps1 -NodePath C:\path\to\node.exe
```

Use `-CodexPath` when Store package discovery cannot find the installed executable, and `-Foreground` when diagnosing startup. The Store build can use `app/ChatGPT.exe`; both executable names are supported. When the existing HeiGe common helper is installed under the user's `.codex` directory, launch reuses its app resolution, ownership verification, Node resolution and established debugging startup procedure. Otherwise it verifies every listener is loopback-only and its owning executable matches the selected app before reading any CDP target inventory, then starts that executable with loopback remote debugging flags if needed. It never kills an existing Codex process. A Codex instance already running without debugging may need to be exited before launching with these flags. Stop and restore also verify endpoint ownership. Direct Node CLI use assumes the caller already verified that loopback port belongs to Codex.

A repeated Windows launch checks the recorded PID and daemon command line before opening logs. An already running daemon returns successfully without starting a duplicate or truncating its logs. A lock whose owner cannot be verified fails closed.

Stop requests graceful daemon shutdown and renderer disposal. `restore.ps1` aliases this behavior. The CLI also supports `node tools/run.mjs status --state DIR` and `restore --state DIR --port 9341`. Restore attempts a direct renderer cleanup even when the daemon is no longer running. An update means stop, stage a fresh directory, then launch the replacement; private configuration remains outside the package. Restore the prior visual launcher if desired after stopping the full port.

## Verification scope

`node --test test/runtime.test.mjs` checks stream-source guards, browser-branch exports, global/style/attribute rollback, reinjection, failed factory cleanup, bridge nonces, context authorization, denied privileged actions, redacted errors, singleton locks, navigation reinjection, usage deduplication and graceful restoration using an isolated controlled renderer and fake CDP connection. These tests establish integration contracts; native Windows, Chromium layout, GPU teardown, file ACLs and the installed Codex build require the separate staged smoke checks. No chat messages are sent by these tests.
