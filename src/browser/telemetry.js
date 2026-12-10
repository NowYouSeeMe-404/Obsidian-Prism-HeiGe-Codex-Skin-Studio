({ root = window, host, upstream = {}, config = {} } = {}) => {
  if (!host) throw new TypeError('Native telemetry adapter required');
  const doc = root.document;
  let cfg = { telemetry: true, motion: true, ...config }, disposed = false, opened = false;
  let telemetry = {}, mounted = null, frame = 0, until = 0, previous = 0, stateKey = '';
  let model = {}, generation = 0, quotaIdentity = '', unsubscribe = null;
  const listeners = [], samples = { primary: [], secondary: [] };
  const make = (tag, text, parent) => { const el = doc.createElement(tag); if (text != null) el.textContent = text; parent?.appendChild(el); return el; };
  const on = (target, name, callback) => { target.addEventListener(name, callback); listeners.push(() => target.removeEventListener(name, callback)); };
  const style = make('style', `
    .cp-telemetry-trigger{position:fixed;z-index:71;max-width:min(290px,70vw);height:26px;border:1px solid var(--cpv-border,#444);border-radius:8px;padding:0 9px;color:var(--cpv-muted,#aaa);background:var(--cpv-card,#17171b);font:11px ui-monospace,monospace;cursor:pointer;box-shadow:inset 0 1px 0 #ffffff0a}
    .cp-telemetry-panel{position:fixed;z-index:500;width:min(350px,calc(100vw - 24px));border:1px solid var(--cpv-border,#444);border-radius:16px;background:var(--cpv-card,#17171b);color:var(--cpv-text,#eee);padding:16px;box-shadow:0 18px 70px #0006;font:12px system-ui;box-sizing:border-box}
    .cp-telemetry-panel[hidden],.cp-telemetry-trigger[hidden]{display:none!important}.cp-telemetry-panel h3{font:600 13px system-ui;margin:0 0 12px}.cp-telemetry-panel .cp-telemetry-body{display:flex;gap:12px}.cp-telemetry-panel canvas{width:76px;height:174px;max-width:30%;flex:none;touch-action:none}.cp-telemetry-panel .cp-telemetry-values{flex:1;min-width:0}.cp-telemetry-panel p{margin:5px 0;line-height:1.5}.cp-telemetry-panel .cp-telemetry-quota-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}.cp-telemetry-panel small{font-size:10px;color:var(--cpv-muted,#aaa)}.cp-telemetry-panel progress{width:100%;height:5px;accent-color:var(--cpv-accent,#669df6)}.cp-telemetry-panel button{font:inherit;border:1px solid var(--cpv-border,#444);border-radius:6px;color:inherit;background:transparent;padding:4px 7px;cursor:pointer}.cp-telemetry-panel .cp-telemetry-actions{display:flex;justify-content:space-between;margin-top:10px}.cp-telemetry-panel [role=status]{color:var(--cpv-muted,#aaa);font-size:10px}
  `, doc.head);
  style.setAttribute('data-codex-prism-owned', 'telemetry-style');
  const trigger = make('button', 'CTX —', doc.body); trigger.type = 'button'; trigger.className = 'cp-telemetry-trigger';
  trigger.id = 'codex-prism-telemetry-button'; trigger.setAttribute('data-codex-prism-owned', 'telemetry'); trigger.setAttribute('aria-expanded', 'false'); trigger.setAttribute('aria-haspopup', 'dialog');
  const panel = make('section', null, doc.body); panel.className = 'cp-telemetry-panel'; panel.id = 'codex-prism-telemetry';
  panel.setAttribute('data-codex-prism-owned', 'telemetry'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Prism context and quotas'); panel.hidden = true;
  const title = make('h3', 'PRISM / CONTEXT', panel), body = make('div', null, panel); body.className = 'cp-telemetry-body';
  const canvas = make('canvas', null, body); canvas.setAttribute('aria-hidden', 'true'); canvas.hidden = true;
  const values = make('div', null, body); values.className = 'cp-telemetry-values';
  const actions = make('div', null, panel); actions.className = 'cp-telemetry-actions';
  const refreshButton = make('button', 'Refresh', actions), close = make('button', '×', actions);
  refreshButton.type = close.type = 'button'; close.setAttribute('aria-label', 'Close telemetry');
  const note = make('p', '', panel); note.setAttribute('role', 'status');
  const media = root.matchMedia('(prefers-reduced-motion: reduce)');
  const reduce = () => cfg.motion === false || media.matches;
  const valid = n => Number.isFinite(n) && n >= 0;
  const zh = () => /^zh/.test(cfg.locale);
  const label = (en, cn) => zh() ? cn : en;
  function context() {
    const used = telemetry.tokenUsage?.last?.totalTokens, limit = telemetry.tokenUsage?.modelContextWindow;
    return { used: valid(used) ? used : null, limit: valid(limit) && limit > 0 ? limit : null };
  }
  const fmt = n => valid(n) ? Math.round(n).toLocaleString() : '—';
  const percent = value => valid(value?.usedPercent) && value.usedPercent <= 100 ? value.usedPercent : null;
  function windowLabel(value, fallback) {
    const minutes = value?.windowDurationMins;
    if (!valid(minutes) || minutes <= 0) return fallback;
    if (minutes === 10080) return label('Weekly', '每周');
    return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
  }
  const dark = () => !['crystal', 'alabaster', 'light', 'dawn'].includes(doc.documentElement.getAttribute('data-cpv') || cfg.theme);
  function stopFrame() { if (frame) root.cancelAnimationFrame(frame); frame = 0; previous = until = 0; }
  function destroyVial() { stopFrame(); mounted?.dispose(); mounted = null; canvas.hidden = true; }
  function draw(time) {
    frame = 0; if (disposed || !opened || doc.hidden || !mounted) return;
    if (!until) until = time + 3000;
    mounted.step(previous ? Math.min(.05, (time - previous) / 1000) : .016); previous = time;
    if (!reduce() && time < until && !mounted.isSettled()) frame = root.requestAnimationFrame(draw);
    else previous = until = 0;
  }
  function wake() { if (!disposed && opened && mounted && !doc.hidden && !frame) frame = root.requestAnimationFrame(draw); }
  function mountVial() {
    const { used, limit } = context();
    if (!opened || used === null || limit === null || !upstream.vialCore?.mountPhysicalWaterVial) { destroyVial(); return; }
    if (!mounted) {
      canvas.hidden = false;
      mounted = upstream.vialCore.mountPhysicalWaterVial(canvas, { reduceMotion: reduce(), onWake: wake,
        getState: () => { const current = context(); return { fill: current.used / current.limit, maxTokens: current.limit,
          isDark: dark(), streaming: !reduce() && model.running === true, critical: current.used / current.limit >= .85,
          hoveredSlice: -1, ratios: [0, 0, 0], palette: doc.documentElement.getAttribute('data-cpv') || 'obsidian' }; } });
    }
    wake();
  }
  function position() {
    const composer = host.getComposer?.(), r = composer?.getBoundingClientRect();
    trigger.hidden = cfg.telemetry === false || !r || r.width < 160 || r.top < 30 || r.top > root.innerHeight;
    if (!r) return;
    const right = Math.max(12, root.innerWidth - r.right + 8);
    trigger.style.right = `${right}px`; trigger.style.top = `${Math.max(4, r.top - 31)}px`;
    panel.style.right = `${Math.min(right, Math.max(12, root.innerWidth - 365))}px`;
    panel.style.bottom = `${Math.max(12, Math.min(root.innerHeight - 300, root.innerHeight - r.top + 8))}px`;
  }
  function quotaRow(key, name) {
    const value = telemetry.rateLimits?.[key], used = percent(value);
    const row = make('p', null, values); row.className = 'cp-telemetry-quota-row';
    make('span', `${name} · ${used === null ? '—' : `${Math.round(100 - used)}% ${label('remaining', '剩余')}`}`, row);
    if (valid(value?.resetsAt)) make('small', `${label('Resets', '重置')} ${new Date(value.resetsAt * 1000).toLocaleString()}`, row);
    if (used !== null) { const meter = make('progress', null, values); meter.max = 100; meter.value = 100 - used; meter.setAttribute('aria-label', `${name} remaining`); }
    const entries = samples[key], now = Date.now();
    if (used === null || entries.length && used < entries.at(-1).used) entries.length = 0;
    if (used !== null && (!entries.length || entries.at(-1).used !== used)) { entries.push({ time: now, used }); if (entries.length > 30) entries.shift(); }
    const first = entries[0], last = entries.at(-1);
    if (first && last && last.time - first.time >= 60000 && last.used > first.used) {
      const minutes = (100 - last.used) * (last.time - first.time) / (last.used - first.used) / 60000;
      make('small', `${label('At observed pace ≈', '按已观察速率约')} ${Math.round(minutes)} min`, values);
    }
  }
  function render() {
    const { used, limit } = context(), ratio = used !== null && limit !== null ? used / limit : null;
    const primary = percent(telemetry.rateLimits?.primary);
    const identity = JSON.stringify([model.hostId ?? host.getThread?.().hostId ?? null,
      ...['primary', 'secondary'].flatMap(key => [telemetry.rateLimits?.[key]?.resetsAt ?? null, telemetry.rateLimits?.[key]?.windowDurationMins ?? null])]);
    if (identity !== quotaIdentity) { quotaIdentity = identity; samples.primary.length = samples.secondary.length = 0; }
    const primaryName = windowLabel(telemetry.rateLimits?.primary, label('Primary', '主要'));
    const secondaryName = windowLabel(telemetry.rateLimits?.secondary, label('Secondary', '次要'));
    trigger.textContent = `CTX ${ratio === null ? '—' : `${Math.round(ratio * 100)}%`} · ${primaryName} ${primary === null ? '—' : `${Math.round(100 - primary)}%`}`;
    trigger.title = label('Context usage and real quota windows', '上下文用量与真实双窗口配额');
    values.textContent = ''; title.textContent = label('PRISM / CONTEXT', '棱镜 / 上下文'); refreshButton.textContent = label('Refresh', '刷新');
    make('p', `${fmt(used)} / ${fmt(limit)}`, values);
    if (ratio !== null) make('p', `${(ratio * 100).toFixed(1)}% ${label('context used', '上下文已用')}`, values);
    quotaRow('primary', primaryName); quotaRow('secondary', secondaryName);
    note.textContent = label('Native measurements · forecast needs ≥ 1 minute of observed consumption', '原生测量 · 预测需至少 1 分钟的实际消耗样本');
    position();
    const key = JSON.stringify([used, limit, model.running, dark()]);
    if (key !== stateKey) { stateKey = key; mountVial(); }
  }
  async function refresh() {
    if (disposed || cfg.telemetry === false) return;
    const epoch = ++generation;
    telemetry = host.getTelemetry?.() || {};
    try { const current = await host.getModelState?.(); if (!disposed && epoch === generation) model = current || {}; } catch {}
    if (!disposed && epoch === generation) render();
  }
  function open(value = true) {
    if (disposed || cfg.telemetry === false && value) return;
    opened = value; panel.hidden = !value; trigger.setAttribute('aria-expanded', String(value));
    if (value) { render(); mountVial(); close.focus?.(); } else { destroyVial(); trigger.focus?.(); }
  }
  on(trigger, 'click', () => open(!opened)); on(close, 'click', () => open(false));
  on(refreshButton, 'click', async () => { refreshButton.disabled = true; try { await host.refreshTelemetry?.(); await refresh(); } catch { note.textContent = label('Native telemetry unavailable', '原生遥测暂不可用'); } finally { refreshButton.disabled = false; } });
  on(panel, 'keydown', event => { if (event.key === 'Escape') { event.preventDefault(); open(false); } });
  on(canvas, 'pointermove', event => { if (!mounted || reduce()) return; mounted.tilt(Math.max(-.25, Math.min(.25, (event.movementX || 0) / 50))); wake(); });
  on(root, 'resize', position); on(root, 'scroll', position); on(doc, 'visibilitychange', () => { if (doc.hidden) stopFrame(); else wake(); });
  const reducedChanged = () => { destroyVial(); mountVial(); };
  media.addEventListener('change', reducedChanged); listeners.push(() => media.removeEventListener('change', reducedChanged));
  function syncSubscription() {
    if (cfg.telemetry === false) { unsubscribe?.(); unsubscribe = null; }
    else if (!unsubscribe) unsubscribe = host.subscribe?.(() => { void refresh(); });
  }
  const api = { open: () => open(true), close: () => open(false), refresh,
    update(next = {}) { cfg = { ...cfg, ...next }; generation++; syncSubscription(); destroyVial(); if (cfg.telemetry === false) { open(false); telemetry = {}; } render(); mountVial(); if (cfg.telemetry !== false) void refresh(); },
    status: () => ({ disposed, opened, context: context(), vial: mounted?.getDebugState?.() ?? null, animating: !!frame }),
    dispose() { if (disposed) return; disposed = true; generation++; unsubscribe?.(); listeners.forEach(fn => fn()); destroyVial(); trigger.remove(); panel.remove(); style.remove(); },
  };
  syncSubscription(); void refresh(); return api;
}
