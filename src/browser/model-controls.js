({ host, upstream = {}, config = {}, root = window }) => {
  const doc = root.document;
  let cfg = { ...config }, disposed = false, enabled = false, busy = false;
  let models = [], state = { model: null, effort: null }, error = null;
  let generation = 0, refreshId = 0, subscription = null, panel = null, button = null;
  let view = null, slider = null, keyboard = null, style = null, vendorStyle = null;
  let message = null, choices = null, effortBox = null, graphics = null, canvas = null;
  let sliderStyle = null, renderedSignature = null;
  let renderer = 'unmounted', hovered = null, slots = [], resizeObserver = null;
  const seatListeners = new Set();
  const media = root.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduced = () => cfg.motion === false || cfg.motion === 'off' || Boolean(media?.matches);
  const active = () => models.find(m => m.id === state.model);
  const allowedEfforts = () => active()?.supportedReasoningEfforts || [];
  const create = (tag, text, parent) => {
    const el = doc.createElement(tag);
    el.setAttribute('data-codex-prism-owned', 'model-controls');
    if (text !== undefined) el.textContent = text;
    if (parent) parent.appendChild(el);
    return el;
  };
  const clear = el => { while (el?.firstChild) el.removeChild(el.firstChild); };
  const remove = el => el?.parentNode?.removeChild(el);
  const normalize = raw => {
    if (!Array.isArray(raw)) throw new Error('Native model list is unavailable');
    const seen = new Set();
    return raw.filter(m => m && typeof m.id === 'string' && m.id && !seen.has(m.id) && seen.add(m.id))
      .map(m => {
        const efforts = new Set();
        return { id: m.id, label: typeof m.label === 'string' && m.label ? m.label : m.id,
          description: typeof m.description === 'string' ? m.description : '',
          supportedReasoningEfforts: (Array.isArray(m.supportedReasoningEfforts) ? m.supportedReasoningEfforts : [])
            .filter(e => e && typeof e.reasoningEffort === 'string' && e.reasoningEffort &&
              !efforts.has(e.reasoningEffort) && efforts.add(e.reasoningEffort))
            .map(e => ({ reasoningEffort: e.reasoningEffort, description: e.description || '' })) };
      });
  };
  const readState = raw => {
    if (!raw || typeof raw.model !== 'string') throw new Error('Native selection could not be verified');
    return { model: raw.model, effort: typeof raw.effort === 'string' ? raw.effort : null };
  };
  function notice() {
    if (!message) return;
    message.textContent = busy ? 'Applying native selection…' : error ||
      (models.length ? `${active()?.label || state.model || 'Unknown model'} · ${state.effort || 'No reasoning tiers'}` : 'No native models available');
    panel.setAttribute('aria-busy', String(busy));
    choices.querySelectorAll('button').forEach(b => { b.disabled = busy; });
    effortBox.querySelectorAll('input,select').forEach(e => { e.disabled = busy || allowedEfforts().length < 2; });
    seatListeners.forEach(fn => fn());
  }
  function destroyGraphics() {
    resizeObserver?.disconnect(); resizeObserver = null;
    keyboard?.dispose(); keyboard = null;
    view?.destroy(); view = null;
    slider?.unmount(); slider = null;
    clear(graphics); clear(effortBox); canvas = null;
  }
  function snapshot2d() {
    const av = new Map(slots.map((s, i) => [s.z, { ...s, baseName: models[i].label,
      levels: models[i].supportedReasoningEfforts.map(e => ({ effort: e.reasoningEffort, label: e.reasoningEffort })) }]));
    return { lang: cfg.locale || 'en', availableByZ: av, fullAvailableByZ: av,
      selectedZ: slots[models.findIndex(m => m.id === state.model)]?.z ?? null,
      selectedAuxIndex: null, hoveredZ: hovered, hoveredAuxIndex: null,
      effectiveAuxAll: [], orchLatched: false, motionTier: reduced() ? 'off' : 'standard',
      // Supplying explicit unknown text avoids upstream's unsupported 512K fallback.
      telemetry: { available: true, usedLabel: 'Context', maxLabel: 'unknown' },
      getEffortForZ: () => state.effort, getEffortForAux: () => state.effort,
      profile: upstream.periodic2dStyle?.resolvePrismThemeProfile?.(doc, root) };
  }
  function syncGraphics() {
    if (view) {
      view.sync(snapshot2d());
      // Upstream well descriptions contain element lore for z=1,6,10,18; our keys start at 1000.
      view.rootEl.querySelectorAll('.ag-pp2d-well-sub').forEach(e => {
        e.textContent = (models[slots.findIndex(s => s.z === hovered)] || active())?.description || 'Context capacity unknown';
      });
      view.rootEl.querySelectorAll('.ag-pp2d-well-title').forEach(e => { e.textContent = (models[slots.findIndex(s => s.z === hovered)] || active())?.label || 'Codex'; });
    }
    if (keyboard) {
      const selected = slots[models.findIndex(m => m.id === state.model)];
      keyboard.setState({ ...snapshot2d(), reducedMotion: reduced(), paused: panel.hidden,
        deckInfo: { z: selected?.z || 0, symbol: active()?.label || 'Codex',
          numLabel: '', groupCode: '', mass: '', title: active()?.label || 'Native model unavailable',
          subtitle: active()?.description || 'Context capacity unknown', chemLabel: '',
          isAvailable: Boolean(selected), effortTitle: 'Reasoning effort', activeEffort: state.effort,
          levels: allowedEfforts().map(e => ({ effort: e.reasoningEffort, label: e.reasoningEffort,
            active: e.reasoningEffort === state.effort })) } });
    }
    slider?.refresh();
  }
  function buildEffort() {
    const label = create('label', 'Reasoning effort ', effortBox);
    const levels = allowedEfforts();
    const select = create('select', undefined, label);
    select.setAttribute('aria-label', 'Reasoning effort');
    levels.forEach(e => {
      const option = create('option', e.reasoningEffort, select);
      option.value = e.reasoningEffort; option.title = e.description;
    });
    select.value = state.effort || ''; select.disabled = busy || levels.length < 2;
    select.addEventListener('change', () => { void selectEffort(select.value); });
    if (cfg.effortSlider !== false && levels.length > 1 && upstream.effortSlider?.mountCodexEffortSlider) {
      const box = create('div', undefined, effortBox);
      const existingStyle = doc.getElementById('ag-codex-effort-slider-styles');
      try {
        slider = upstream.effortSlider.mountCodexEffortSlider({ container: box, document: doc, window: root,
          seat: { _read: () => ({ baseName: active()?.label, currentEffort: state.effort,
            locked: busy || !levels.some(e => e.reasoningEffort === state.effort),
            effortLevels: levels.map(e => ({ effort: e.reasoningEffort, label: e.reasoningEffort })) }),
            selectEffort: item => { void selectEffort(typeof item === 'string' ? item : item.effort); },
            subscribe: fn => { seatListeners.add(fn); return () => seatListeners.delete(fn); } } });
      } catch { remove(box); slider = null; }
      if (!existingStyle) sliderStyle = doc.getElementById('ag-codex-effort-slider-styles');
    }
  }
  function buildGraphics() {
    destroyGraphics();
    slots = models.map((m, i) => ({ z: i + 1000, slotZ: i + 1000, numLabel: String(i + 1),
      symbol: m.label, name: m.description || m.label, row: Math.floor(i / 6) + 3, col: i % 6 + 7,
      group: 'native', modelId: m.id }));
    renderer = 'native-list';
    if (upstream.periodic2dView?.createPeriodic2dView && upstream.periodic2dStyle && models.length) {
      try {
        if (!doc.getElementById(upstream.periodic2dStyle.STYLE_ID)) vendorStyle = upstream.periodic2dStyle.ensureStyles(doc);
        const columns = models.length < 4 ? models.length : 5;
        const cells = slots.map((slot, index) => ({ ...slot, row: Math.floor(index / columns) + 2, col: index % columns + 1 }));
        view = upstream.periodic2dView.createPeriodic2dView({ doc, root,
          catalog: { ELEMENTS_90: cells, SLOT_BY_Z: new Map(cells.map(s => [s.z, s])) },
          styleApi: upstream.periodic2dStyle,
          callbacks: { onElementClick: z => { void selectModel(slots.find(s => s.z === z)?.modelId); },
            onElementHover: z => { hovered = z; syncGraphics(); },
            onHoverClear: () => { hovered = null; syncGraphics(); },
            onEffortClick: e => { void selectEffort(e); }, onClose: close } });
        graphics.appendChild(view.rootEl);
        // Embed upstream drawer in our nonmodal panel without its host-wide controller.
        Object.assign(view.rootEl.style, { position: 'relative', inset: 'auto', width: '100%', pointerEvents: 'auto' });
        Object.assign(view.gridEl.style, { gridTemplateColumns: `repeat(${columns},minmax(0,1fr))`, gridTemplateRows: `86px repeat(${Math.ceil(models.length / columns)},56px)`, gap: '6px' });
        Object.assign(view.shellEl.style, { maxHeight: 'none', minHeight: '0' });
        Object.assign(view.wellEl.style, { gridColumn: '1 / -1', gridRow: '1', padding: '4px 12px' });
        view.rootEl.setAttribute('data-open', '1');
        renderer = 'upstream-2d';
      } catch { view?.destroy(); view = null; }
    }
    if (cfg.modelPicker === '3d' && upstream.keyboard3d?.createKeyboard3DRenderer && slots.length && slots.length <= 30) {
      const candidate = create('canvas', undefined, graphics); candidate.hidden = true;
      candidate.setAttribute('aria-label', 'Native models on Prism 3D keyboard; use model buttons for keyboard access');
      candidate.style.width = '100%'; candidate.style.height = '320px';
      try {
        keyboard = upstream.keyboard3d.createKeyboard3DRenderer({ canvas: candidate, doc, root, slots,
          enableAuxPad: false, paused: true, reducedMotion: reduced(), targetFps: 30 });
        canvas = candidate; syncGraphics(); candidate.hidden = false;
        if (view) view.rootEl.hidden = true;
        renderer = 'upstream-3d';
        candidate.addEventListener('click', ev => {
          const hit = keyboard?.pick(ev.clientX, ev.clientY);
          if (hit?.kind === 'key') void selectModel(slots.find(s => s.z === (hit.slotZ ?? hit.z))?.modelId);
          if (hit?.kind === 'effort') void selectEffort(hit.effort);
        });
        candidate.addEventListener('pointermove', ev => keyboard?.setPointerClient(ev.clientX, ev.clientY, true));
        candidate.addEventListener('pointerleave', () => keyboard?.setPointerNorm(0, 0, false));
        if (root.ResizeObserver) {
          resizeObserver = new root.ResizeObserver(() => {
            const box = candidate.getBoundingClientRect();
            keyboard?.resize(box.width, box.height, root.devicePixelRatio || 1);
          });
          resizeObserver.observe(candidate);
        }
      } catch { keyboard?.dispose(); keyboard = null; remove(candidate); canvas = null; }
    }
    choices.hidden = renderer === 'upstream-2d'; buildEffort(); syncGraphics();
  }
  function render() {
    if (!panel || disposed) return;
    const signature = JSON.stringify([models, state, cfg, reduced(), panel.hidden]);
    if (signature === renderedSignature) { notice(); return; }
    renderedSignature = signature;
    clear(choices);
    models.forEach(m => {
      const b = create('button', m.label, choices); b.type = 'button'; b.title = m.description;
      b.setAttribute('aria-pressed', String(state.model === m.id)); b.dataset.modelId = m.id;
      b.addEventListener('click', () => { void selectModel(m.id); });
    });
    if (panel.hidden) { destroyGraphics(); renderer = 'native-list'; } else buildGraphics();
    notice();
  }
  async function refresh() {
    if (disposed || !enabled) return status();
    const id = ++refreshId, epoch = generation;
    try {
      const [raw, current] = await Promise.all([host.listModels(), host.getModelState()]);
      if (disposed || !enabled || id !== refreshId || epoch !== generation) return status();
      models = normalize(raw); state = readState(current); error = null; render();
    } catch {
      if (!disposed && enabled && id === refreshId && epoch === generation) {
        error = 'Native model controls unavailable. Use the native selector or retry.'; notice();
      }
    }
    return status();
  }
  async function select(kind, value) {
    if (disposed || !enabled || busy) return false;
    if (kind === 'model' ? !models.some(m => m.id === value) : !allowedEfforts().some(e => e.reasoningEffort === value)) return false;
    busy = true; error = null; ++refreshId; const epoch = ++generation; notice();
    try {
      const verified = readState(await (kind === 'model' ? host.selectModel(value) : host.selectEffort(value)));
      if (disposed || !enabled || epoch !== generation) return false;
      state = verified;
      if (verified[kind] !== value) throw new Error('Selection mismatch');
      return true;
    } catch {
      if (!disposed && enabled && epoch === generation) {
        try { const recovered = readState(await host.getModelState()); if (!disposed && enabled && epoch === generation) state = recovered; } catch { /* Keep last verified state. */ }
        if (!disposed && enabled && epoch === generation) error = 'Selection was not verified. Native state restored; retry or use the native selector.';
      }
      return false;
    } finally {
      if (!disposed && enabled && epoch === generation) { busy = false; render(); }
    }
  }
  const selectModel = id => select('model', id);
  const selectEffort = effort => select('effort', effort);
  function close() {
    if (!panel) return;
    panel.hidden = true; button.setAttribute('aria-expanded', 'false');
    renderedSignature = null;
    destroyGraphics(); renderer = 'native-list'; button.focus?.();
  }
  async function open() {
    if (!panel || !enabled) return;
    panel.hidden = false; button.setAttribute('aria-expanded', 'true');
    await refresh(); if (!disposed && enabled && !panel.hidden) { syncGraphics(); panel.focus?.(); }
  }
  function mount() {
    if (!doc?.body || panel) return;
    style = create('style', '#codex-prism-model-panel{position:fixed;right:20px;bottom:68px;z-index:10000;width:min(760px,calc(100vw - 40px));max-height:75vh;overflow:auto;padding:16px;border:1px solid #8886;border-radius:18px;background:var(--cpv-card,#181a20);color:var(--cpv-text,#eee);box-shadow:0 14px 60px #0006}#codex-prism-model-panel[hidden]{display:none}#codex-prism-model-button{position:fixed;right:110px;bottom:20px;z-index:9999;border:1px solid var(--cpv-border,#8886);border-radius:99px;padding:9px 12px;background:var(--cpv-card,#181a20);color:var(--cpv-text,#eee);font:600 12px system-ui}#codex-prism-model-panel button,#codex-prism-model-panel select{font:inherit;padding:8px;margin:3px;border:1px solid #8886;border-radius:8px;background:transparent;color:inherit}#codex-prism-model-panel button[aria-pressed=true]{outline:2px solid #82b2ff}#codex-prism-model-panel .ag-pp2d-sym{font-size:11px;white-space:normal;overflow-wrap:anywhere}#codex-prism-model-panel .ag-pp2d-well{grid-column:1 / -1;grid-row:1 / 3}#codex-prism-model-panel :focus-visible{outline:2px solid #82b2ff}@media(prefers-reduced-motion:reduce){#codex-prism-model-panel *,#codex-prism-model-panel *:before,#codex-prism-model-panel *:after{animation:none!important;transition:none!important}}', doc.head);
    button = create('button', 'Prism models', doc.body); button.id = 'codex-prism-model-button'; button.type = 'button';
    button.setAttribute('aria-controls', 'codex-prism-model-panel'); button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => { if (panel.hidden) void open(); else close(); });
    panel = create('section', undefined, doc.body); panel.id = 'codex-prism-model-panel'; panel.hidden = true; panel.tabIndex = -1;
    panel.setAttribute('aria-label', 'Model and reasoning controls');
    const native = create('button', 'Native selector', panel); native.type = 'button';
    native.addEventListener('click', () => { close(); host.getModelTrigger()?.click(); });
    const modeToggle = create('button', cfg.modelPicker === '3d' ? '2D Grid' : '3D Keyboard', panel); modeToggle.type = 'button';
    modeToggle.addEventListener('click', () => {
      cfg.modelPicker = cfg.modelPicker === '3d' ? '2d' : '3d';
      modeToggle.textContent = cfg.modelPicker === '3d' ? '2D Grid' : '3D Keyboard';
      renderedSignature = null;
      render();
    });
    const retry = create('button', 'Refresh', panel); retry.type = 'button'; retry.addEventListener('click', () => { void refresh(); });
    const dismiss = create('button', 'Close', panel); dismiss.type = 'button'; dismiss.addEventListener('click', close);
    message = create('p', 'Loading native models…', panel); message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite');
    graphics = create('div', undefined, panel); choices = create('div', undefined, panel);
    choices.setAttribute('role', 'group'); choices.setAttribute('aria-label', 'Native models'); effortBox = create('div', undefined, panel);
    panel.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); close(); } });
  }
  function unmount() {
    renderedSignature = null;
    ++generation; ++refreshId; busy = false;
    subscription?.(); subscription = null;
    media?.removeEventListener?.('change', motionChanged);
    destroyGraphics(); seatListeners.clear();
    remove(panel); remove(button); remove(style); remove(vendorStyle); remove(sliderStyle); sliderStyle = null;
    panel = button = style = vendorStyle = message = choices = effortBox = graphics = null;
    renderer = 'unmounted'; models = []; state = { model: null, effort: null }; error = null;
  }
  function update(next = {}) {
    if (disposed) return status();
    cfg = { ...cfg, ...next };
    const shouldEnable = cfg.enabled !== false && cfg.modelControls !== false;
    if (shouldEnable && !enabled) {
      enabled = true; mount(); media?.addEventListener?.('change', motionChanged); subscription = host.subscribe?.(() => { if (!busy) void refresh(); }); void refresh();
    } else if (!shouldEnable && enabled) { enabled = false; unmount(); }
    else if (enabled) render();
    return status();
  }
  function status() { return { enabled, disposed, busy, open: Boolean(panel && !panel.hidden),
    renderer, model: state.model, effort: state.effort, modelIds: models.map(m => m.id),
    efforts: allowedEfforts().map(e => e.reasoningEffort), error,
    requested3d: cfg.modelPicker === '3d', originalEffortSlider: Boolean(slider) }; }
  const motionChanged = () => { if (enabled) { syncGraphics(); slider?.refresh(); } };
  update(cfg);
  return { update, status, refresh, open, close, selectModel, selectEffort,
    dispose() { if (disposed) return; enabled = false; disposed = true; unmount(); media?.removeEventListener?.('change', motionChanged); } };
}
