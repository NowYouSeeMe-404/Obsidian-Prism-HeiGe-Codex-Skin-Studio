({ root = window, nativeServices = null, config = {} } = {}) => {
  const doc = root.document;
  const callbacks = new Set(), telemetry = { tokenUsage: null, rateLimits: null, updatedAt: null };
  const selections = []; let disposed = false, raf = 0, generation = 0;
  let nativeKey = null, nativeGeneration = 0, nativeHandles = [], managerHandles = [], manager = null, nativeError = null;
  let servicesPromise = null, observedComposer = null;
  const markedComposers = new Map(), filteredRows = new Map();
  let nativeEnabled = config.telemetry !== false;
  const visible = el => el && el.getBoundingClientRect().width > 0;
  const getDraftEditor = () => [...doc.querySelectorAll('[data-codex-composer][contenteditable=true]')].find(visible) || null;
  const getComposer = () => getDraftEditor()?.closest('[data-composer-surface-variant]') || null;
  const getModelTrigger = () => [...doc.querySelectorAll('[data-composer-navigation-target=reasoning]')].find(visible) || null;
  const ancestors = element => {
    const key = element && Object.keys(element).find(k => k.startsWith('__reactFiber'));
    const result = []; let fiber = key ? element[key] : null;
    for (let i = 0; fiber && i < 120; i++, fiber = fiber.return) if (fiber.memoizedProps) result.push(fiber.memoizedProps);
    return result;
  };
  function nativeState() {
    const chain = ancestors(getModelTrigger());
    const props = chain.find(p => Array.isArray(p.models) && typeof p.onSelectModel === 'function');
    const power = chain.find(p => typeof p.onSelectPower === 'function' && Array.isArray(p.powerSelections));
    const thread = chain.find(p => typeof p.conversationId === 'string');
    const row = doc.querySelector('[data-app-action-sidebar-thread-selected=true]');
    return { props, power, threadId: thread?.conversationId ?? row?.getAttribute('data-app-action-sidebar-thread-id') ?? null,
      hostId: row?.getAttribute('data-app-action-sidebar-thread-host-id') ?? 'local' };
  }
  function modelState() {
    const { props, threadId, hostId } = nativeState();
    return { model: typeof props?.model === 'string' ? props.model : null,
      effort: typeof props?.reasoningEffort === 'string' ? props.reasoningEffort : null,
      running: doc.querySelector('[data-app-action-sidebar-thread-selected=true]')?.getAttribute('data-sidebar-indicator') === 'working', threadId, hostId };
  }
  function listModels() {
    const { props } = nativeState();
    if (!props) throw new Error('Codex model selector is not available in this window');
    const options = new Map((props.modelOptions ?? []).map(o => [o.model?.model ?? o.model?.id, o]));
    return props.models.filter(m => !m.hidden && !options.get(m.model ?? m.id)?.disabledReason).map(m => ({
      id: m.model ?? m.id, label: m.displayName ?? m.model ?? m.id, description: m.description ?? '',
      supportedReasoningEfforts: (m.supportedReasoningEfforts ?? []).map(e => ({ reasoningEffort: e.reasoningEffort, description: e.description ?? '' })),
      defaultReasoningEffort: m.defaultReasoningEffort ?? null,
    }));
  }
  function notify() { if (disposed) return; generation++; connectNative(); observeComposer(); for (const callback of callbacks) { try { callback(); } catch {} } }
  function schedule() { if (!raf && !disposed) raf = root.requestAnimationFrame(() => { raf = 0; notify(); }); }
  async function applySelection(id, effort) {
    const before = nativeState(); if (!before.props || !before.power) throw new Error('Native selection callbacks are unavailable');
    const choice = listModels().find(m => m.id === id); if (!choice) throw new Error('Model is not available in the active Codex catalog');
    if (!choice.supportedReasoningEfforts.some(e => e.reasoningEffort === effort)) throw new Error('Reasoning tier is not supported by this model');
    if (before.props.disabled || before.props.modelOptionsDisabled || before.props.reasoningEffortDisabled) throw new Error('Codex has temporarily disabled model selection');
    // The verified native callback accepts the same power-selection record as its own menu.
    const selection = before.power.powerSelections.find(s => s.model === id && s.reasoningEffort === effort) ??
      { id: `${id}:${effort}`, model: id, modelLabel: choice.label, reasoningEffort: effort, isLocked: false };
    before.power.onSelectPower(selection);
    const deadline = Date.now() + 4000;
    while (!disposed && Date.now() < deadline) {
      const current = modelState();
      if (current.threadId !== before.threadId || current.hostId !== before.hostId) throw new Error('Active thread changed during selection');
      if (current.model === id && current.effort === effort) { selections.push({ before: { model: before.props.model, effort: before.props.reasoningEffort }, after: current }); notify(); return current; }
      await new Promise(resolve => root.setTimeout(resolve, 40));
    }
    throw new Error('Codex did not confirm the requested model and reasoning tier');
  }
  let queue = Promise.resolve();
  function serial(fn) { const next = queue.then(() => { if (disposed) throw new Error('Codex adapter was disposed'); return fn(); }); queue = next.catch(() => {}); return next; }
  const observer = new root.MutationObserver(records => {
    if (records.every(r => r.target.closest?.('[data-codex-prism-owned]') ||
      r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].length && [...r.addedNodes, ...r.removedNodes].every(n => n.nodeType === 1 && n.matches?.('[data-codex-prism-owned]')))) return;
    schedule();
  });
  const anchor = doc.querySelector('.app-shell-left-panel');
  if (anchor) observer.observe(anchor, { subtree: true, attributes: true, attributeFilter: ['data-app-action-sidebar-thread-selected', 'data-sidebar-indicator'] });
  function observeComposer() {
    const composer = getComposer(); if (!composer || composer === observedComposer) return;
    observedComposer = composer;
    if (!markedComposers.has(composer)) markedComposers.set(composer, composer.getAttribute('data-cpv-composer'));
    composer.setAttribute('data-cpv-composer', 'true');
    observer.observe(composer, { subtree: true, attributes: true, attributeFilter: ['data-selected-reasoning-effort', 'data-state'] });
  }
  observeComposer();
  const content = doc.body || doc.querySelector('main');
  if (content) observer.observe(content, { subtree: true, childList: true });
  function clean(handle) { try { if (typeof handle === 'function' && !handle[Symbol.dispose]) handle(); else handle?.[Symbol.dispose]?.(); } catch {} }
  function releaseNative() {
    nativeGeneration++; for (const handle of nativeHandles) clean(handle);
    for (const handle of managerHandles) clean(handle);
    nativeHandles = []; managerHandles = []; manager = null;
  }
  function retain(handle, epoch, group = nativeHandles) {
    if (!handle) return;
    if (disposed || epoch !== nativeGeneration) { clean(handle); return; }
    group.push(handle);
    // Native RPC calls are leases: the pending call and resolved subscription both need release.
    if (typeof handle.then === 'function') handle.then(value => {
      if (disposed || epoch !== nativeGeneration || group !== nativeHandles && group !== managerHandles) clean(value); else group.push(value);
    }, () => { if (!disposed && epoch === nativeGeneration) nativeError = 'Native subscription unavailable'; });
  }
  const number = value => Number.isFinite(value) && value >= 0 ? value : null;
  const counts = value => value && typeof value === 'object' ? Object.fromEntries(
    ['totalTokens', 'inputTokens', 'cachedInputTokens', 'outputTokens', 'reasoningOutputTokens'].map(key => [key, number(value[key])])) : null;
  function tokenUsage(value) {
    return value && typeof value === 'object' ? { total: counts(value.total), last: counts(value.last), modelContextWindow: number(value.modelContextWindow) } : null;
  }
  function rateLimits(value) {
    if (!value || typeof value !== 'object') return null;
    const window = value => value && typeof value === 'object' ? {
      usedPercent: number(value.usedPercent) <= 100 ? number(value.usedPercent) : null,
      windowDurationMins: number(value.windowDurationMins), resetsAt: number(value.resetsAt),
    } : null;
    return { primary: window(value.primary), secondary: window(value.secondary) };
  }
  async function loadServices() {
    if (nativeServices) return nativeServices;
    if (!servicesPromise) servicesPromise = (async () => {
      const entries = [...doc.scripts].map(s => s.src).filter(src => {
        try { const u = new URL(src); return u.protocol === 'app:' && u.hostname === '-' && /^\/assets\/[\w.-]+\.js$/.test(u.pathname); } catch { return false; }
      });
      const entry = entries.at(-1); if (!entry) throw new Error('Native entry unavailable');
      const exports = await import(entry);
      if (typeof exports.__webpack_require__ !== 'function') throw new Error('Native service contract changed');
      return exports.__webpack_require__('GaA7').appServices;
    })();
    return servicesPromise;
  }
  async function refreshTelemetry() {
    if (!manager || !nativeEnabled) return false;
    const epoch = nativeGeneration, currentManager = manager;
    try {
      const result = await currentManager.sendRequest('account/rateLimits/read', undefined);
      if (disposed || epoch !== nativeGeneration || manager !== currentManager) return false;
      telemetry.rateLimits = rateLimits(result?.rateLimits); telemetry.updatedAt = Date.now(); nativeError = null; schedule(); return true;
    } catch { if (!disposed && epoch === nativeGeneration) nativeError = 'Native quota request unavailable'; return false; }
  }
  async function connectNative() {
    if (disposed || !nativeEnabled) return;
    const { hostId, threadId } = nativeState(), key = `${hostId}/${threadId ?? ''}`;
    if (key === nativeKey) return;
    nativeKey = key; releaseNative();
    telemetry.tokenUsage = null; telemetry.rateLimits = null; telemetry.updatedAt = null;
    const epoch = nativeGeneration;
    try {
      const services = await loadServices(); if (disposed || epoch !== nativeGeneration) return;
      let attached = false, portGeneration;
      retain(services.appServerManagers.subscribe(hostId, state => {
        if (disposed || epoch !== nativeGeneration) return;
        if (state.status !== 'ready') {
          for (const handle of managerHandles) clean(handle);
          managerHandles = []; manager = null; attached = false; nativeError = 'Native host is reconnecting'; schedule(); return;
        }
        if (attached && state.directPortGeneration === portGeneration) return;
        for (const handle of managerHandles) clean(handle);
        managerHandles = []; attached = true; portGeneration = state.directPortGeneration;
        manager = state.manager.dup(); const currentManager = manager; retain(manager, epoch, managerHandles);
        // Confirmed native fields and methods only. No account/auth data is retained.
        if (threadId) retain(manager.subscribe({ type: 'thread', key: { hostId, threadId }, field: 'tokenUsageInfo', listener: value => {
          if (disposed || epoch !== nativeGeneration || manager !== currentManager) return;
          telemetry.tokenUsage = tokenUsage(value); telemetry.updatedAt = Date.now(); schedule();
        } }), epoch, managerHandles);
        retain(manager.subscribe({ type: 'notification', key: { hostId },
          methods: ['thread/tokenUsage/updated', 'account/rateLimits/updated', 'turn/started', 'turn/completed'], listener: value => {
            if (disposed || epoch !== nativeGeneration || manager !== currentManager) return;
            receiveNotification({ ...value, hostId });
          } }), epoch, managerHandles);
        void refreshTelemetry();
      }), epoch);
    } catch { if (!disposed && epoch === nativeGeneration) nativeError = 'Codex native service unavailable'; }
  }
  function onMessage(event) {
    if (event.source !== root || event.origin && event.origin !== root.location.origin) return;
    const data = event.data; if (data?.type !== 'mcp-notification') return;
    receiveNotification(data);
  }
  function receiveNotification(data) {
    if (!nativeEnabled) return;
    const current = nativeState(); if (data.hostId && data.hostId !== current.hostId) return;
    if (data.method === 'thread/tokenUsage/updated' && (data.params?.threadId === current.threadId || `local:${data.params?.threadId}` === current.threadId)) {
      telemetry.tokenUsage = tokenUsage(data.params?.tokenUsage); telemetry.updatedAt = Date.now(); schedule();
    } else if (data.method === 'account/rateLimits/updated') {
      telemetry.rateLimits = rateLimits(data.params?.rateLimits ?? data.params); telemetry.updatedAt = Date.now(); schedule();
    } else if (['turn/started', 'turn/completed', 'thread/started'].includes(data.method)) schedule();
  }
  root.addEventListener('message', onMessage);
  const api = {
    update(next = {}) {
      if (disposed || typeof next.telemetry !== 'boolean' || nativeEnabled === next.telemetry) return;
      nativeEnabled = next.telemetry; nativeKey = null; releaseNative();
      telemetry.tokenUsage = telemetry.rateLimits = telemetry.updatedAt = null;
      notify();
    },
    getComposer, getDraftEditor, getModelTrigger, refreshTelemetry,
    getCommands: () => [],
    insertDraft(text) {
      if (disposed || typeof text !== 'string' || !text.trim() || text.length > 20000) throw new Error('Invalid draft insertion');
      const editor = getDraftEditor(); if (!editor) throw new Error('Native draft editor is unavailable');
      editor.focus();
      const selection = root.getSelection();
      if (!selection?.anchorNode || !editor.contains(selection.anchorNode)) {
        const range = doc.createRange(); range.selectNodeContents(editor); range.collapse(false);
        selection?.removeAllRanges(); selection?.addRange(range);
      }
      // Browser editing command follows the native editor's normal input path. Never submits.
      if (!doc.execCommand('insertText', false, text)) throw new Error('Codex rejected draft insertion');
      return true;
    },
    streamSelectors: { prose: '[class*="MarkdownRoot"]:not(.rich-text-user-turn)', conversation: 'main' },
    listModels: async () => listModels(), getModelState: async () => modelState(),
    selectModel: id => serial(() => { const choice = listModels().find(m => m.id === id); if (!choice) throw new Error('Unavailable model'); const current = modelState(); const effort = choice.supportedReasoningEfforts.some(e => e.reasoningEffort === current.effort) ? current.effort : choice.defaultReasoningEffort; return applySelection(id, effort); }),
    selectEffort: effort => serial(() => applySelection(modelState().model, effort)),
    getVisibleSummaryNodes: () => [...doc.querySelectorAll('[class*="MarkdownRoot"]:not(.rich-text-user-turn)')].filter(visible),
    getTelemetry: () => structuredClone(telemetry),
    getThread: () => { const { threadId, hostId } = nativeState(); return { threadId, hostId }; },
    getThreads: () => [...doc.querySelectorAll('[data-app-action-sidebar-thread-id]')].map(row => ({ id: row.getAttribute('data-app-action-sidebar-thread-id'), hostId: row.getAttribute('data-app-action-sidebar-thread-host-id'), title: row.getAttribute('data-app-action-sidebar-thread-title'), selected: row.getAttribute('data-app-action-sidebar-thread-selected') === 'true' })),
    navigateThread(id, hostId) {
      if (disposed) return false;
      const row = [...doc.querySelectorAll('[data-app-action-sidebar-thread-id]')].find(r => r.getAttribute('data-app-action-sidebar-thread-id') === id && (!hostId || r.getAttribute('data-app-action-sidebar-thread-host-id') === hostId));
      row?.click(); return !!row;
    },
    filterThreads(ids) {
      for (const [row, hidden] of filteredRows) row.hidden = hidden;
      filteredRows.clear(); if (ids === null || disposed) return;
      const allowed = new Set(ids);
      for (const row of doc.querySelectorAll('[data-app-action-sidebar-thread-id]')) {
        filteredRows.set(row, row.hidden); row.hidden = !allowed.has(row.getAttribute('data-app-action-sidebar-thread-id'));
      }
    },
    subscribe(callback) { callbacks.add(callback); return () => callbacks.delete(callback); },
    status: () => ({ disposed, generation, nativeModelCatalog: !!nativeState().props, verifiedSelections: selections.length, hasComposer: !!getComposer(), nativeConnected: !!manager, nativeError }),
    dispose() { if (disposed) return; disposed = true; releaseNative(); observer.disconnect(); callbacks.clear(); root.removeEventListener('message', onMessage); if (raf) root.cancelAnimationFrame(raf);
      for (const [node, value] of markedComposers) value === null ? node.removeAttribute('data-cpv-composer') : node.setAttribute('data-cpv-composer', value);
      for (const [row, hidden] of filteredRows) row.hidden = hidden;
      markedComposers.clear(); filteredRows.clear();
    },
  };
  void connectNative();
  return api;
}
