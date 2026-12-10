({ upstream = {}, config = {}, host, root = window }) => {
  if (!host || typeof host.getComposer !== 'function') throw new TypeError('A Codex host adapter is required');
  const key = '__codexPrismOriginalEngines';
  root[key]?.dispose?.();
  const doc = root.document;
  let cfg = { mascots: 'c1k1d1w1', habitat: 'auto', glow: true, ...config };
  let disposed = false, composer = null, stageEl = null, stage = null, rim = null;
  let micro = null, stream = null, smoothCaret = null, convAura = null, unsub = null, resizeObs = null, streamObs = null;
  let field = null, horizon = null, waves = null, layer = null, frame = 0, lastFrame = 0, wakeUntil = 0, lastMoveWave = 0;
  let cols = 0, rows = 0, generation = 0, modelState = null, mounting = false;
  let lastThreadId = null, wasRunning = false, runStartedAt = 0, routeTimer = 0;
  const restore = [], listeners = [], failures = {};
  let observedRoots = [];
  const streamSelectors = host.streamSelectors;
  const mappedStream = !!streamSelectors?.prose && !!streamSelectors?.conversation &&
    upstream.streamSelectors?.prose === streamSelectors.prose && upstream.streamSelectors?.conversation === streamSelectors.conversation;
  const rig = upstream.mascotRig, motion = upstream.motionEngine, ripple = upstream.rippleCore;
  const call = (name, fn) => { try { return fn(); } catch (error) { failures[name] = String(error?.message || error); return null; } };
  const reduced = () => cfg.motion === false || cfg.motion?.reduced === true || cfg.reducedMotion === true || cfg.motion === 'off' ||
    (cfg.motion?.reduced !== false && cfg.reducedMotion !== false && !!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const dark = () => cfg.theme !== 'light' && !doc.documentElement.classList?.contains('light');
  const glowOn = () => cfg.glow !== false && cfg.glow?.enabled !== false;
  const ambientBreathing = () => cfg.ambientBreathing === true;
  const intensity = () => Math.max(0, Math.min(1, Number.isFinite(cfg.glowIntensity) ? cfg.glowIntensity : .5));
  const setAttr = (el, name, value) => { if (el?.getAttribute(name) !== String(value)) el?.setAttribute(name, String(value)); };
  const saveAttr = (el, name, value) => {
    const previous = el.getAttribute(name); setAttr(el, name, value);
    restore.push(() => { if (el.getAttribute(name) === String(value)) previous === null ? el.removeAttribute(name) : el.setAttribute(name, previous); });
  };
  const listen = (el, event, fn, options) => {
    el?.addEventListener?.(event, fn, options);
    listeners.push(() => el?.removeEventListener?.(event, fn, options));
  };
  const mascotSpec = () => {
    const raw = cfg.mascots === false ? 'off' : cfg.mascots;
    const value = typeof raw === 'string' && /^(?:[ckdw][01]){1,4}$/.test(raw) ? `r:${raw.match(/[ckdw][01]/g).join(',')}` : raw;
    if (!rig?.isValidMascotValue?.(value)) {
      if (rig?.parseMascotSpec?.(value)) return value;
      if (value === 'off') return value;
      failures.mascots = 'Invalid mascot specification'; return 'off';
    }
    delete failures.mascots; return value;
  };
  const camp = () => {
    const name = String(modelState?.model || modelState?.modelId || modelState?.selectedModel || '').toLowerCase();
    return /claude/.test(name) ? 'claude' : /gemini/.test(name) ? 'gemini' : /deepseek/.test(name) ? 'deepseek' : 'gpt';
  };
  const stageState = () => ({ mascot: mascotSpec(), camp: camp(), reducedMotion: reduced(),
    streaming: modelState?.running === true || modelState?.streaming === true, hasError: modelState?.hasError === true });
  const applyHabitat = () => {
    const value = cfg.habitat, mode = typeof value === 'object' ? value.mode : value;
    const off = value === false || mode === 'off' || value?.enabled === false;
    stage?.setHabitatPreview?.(off ? 'auto' : (mode || 'auto'));
    if (stageEl) for (const el of stageEl.querySelectorAll('.ag-v2-habitat-prop')) el.style.display = off ? 'none' : '';
  };
  const stopFrame = () => { if (frame) root.cancelAnimationFrame(frame); frame = 0; lastFrame = 0; wakeUntil = 0; };
  const destroyRipple = () => {
    stopFrame(); call('ripple-dispose', () => { field?.dispose?.(); horizon?.dispose?.(); });
    field = horizon = waves = null; layer?.remove(); layer = null;
  };
  const palette = () => ({ dark: dark(), ink: dark() ? [168,186,214] : [104,114,134],
    wave: dark() ? [226,236,255] : [37,99,235], fontFamily: 'ui-monospace, Consolas, monospace',
    spectrum: cfg.accent || 'default', ambientIntensity: intensity() * 1.65, alphaScale: intensity() * 1.65, prismStrength: intensity() * 1.85 });
  const horizonPalette = () => ({ dark: dark(), strength: Math.min(1.15, intensity() * 1.15), spectrum: cfg.accent || 'default',
    ambientIntensity: intensity() * 1.65, prism: 0.78, reach: 0.68, speed: 1.15, continuous: ambientBreathing() });
  const draw = (now) => {
    frame = 0;
    if (disposed || !layer || doc.hidden || reduced() || !glowOn()) return;
    if (!ambientBreathing() && !wakeUntil) wakeUntil = now + 6000;
    if (!lastFrame || now - lastFrame >= 32) {
      const dt = lastFrame ? Math.min(0.08, (now - lastFrame) / 1000) : 0;
      lastFrame = now;
      call('ripple-draw', () => { waves?.advance(dt); field?.draw(now, palette(), false);
        horizon?.draw(now, horizonPalette()); });
      if (!ambientBreathing()) {
        const busy = field?.busy?.() || waves?.active?.();
        if (!busy || now >= wakeUntil) {
          call('ripple-snapshot', () => { field?.draw(now, palette(), true); horizon?.drawStaticSnapshot(now, horizonPalette()); });
          lastFrame = wakeUntil = 0; return;
        }
      }
    }
    if (!disposed && layer) frame = root.requestAnimationFrame(draw);
  };
  const wake = () => {
    if (!layer || disposed || doc.hidden || reduced() || !glowOn()) return;
    wakeUntil = 0;
    if (!frame) frame = root.requestAnimationFrame(draw);
  };
  const syncStreamRoots = () => {
    if (!stream || !mappedStream || !root.MutationObserver) return;
    const roots = Array.from(host.getVisibleSummaryNodes?.() || []).filter((el) =>
      el.isConnected !== false && el.matches?.(streamSelectors.prose) && el.closest?.(streamSelectors.conversation));
    if (roots.length === observedRoots.length && roots.every((el, i) => el === observedRoots[i])) return;
    streamObs?.disconnect(); streamObs = null; observedRoots = roots;
    if (!roots.length) return;
    streamObs = new root.MutationObserver((records) => {
      if (!disposed && !doc.hidden) stream?.onStreamMutations?.(records);
    });
    for (const el of roots) streamObs.observe(el, { childList: true, characterData: true, subtree: true });
  };
  const syncBounds = () => {
    if (!stageEl || !composer) return;
    const rect = composer.getBoundingClientRect();
    let perchTop = rect.top;
    for (let cur = composer.parentElement, depth = 0; cur && depth < 6; cur = cur.parentElement, depth++) {
      const ar = cur.getBoundingClientRect?.();
      if (ar && ar.width > 0 && ar.height > 0 && Math.abs(ar.width - rect.width) <= 8 && Math.abs(ar.bottom - rect.bottom) <= 8) {
        const delta = rect.top - ar.top;
        if (delta > 0 && delta <= 160 && ar.top < perchTop) perchTop = ar.top;
      }
    }
    const width = Math.max(0, Math.min(rect.width, root.innerWidth - Math.max(0, rect.left)));
    Object.assign(stageEl.style, { left: `${Math.max(0, rect.left)}px`, top: `${Math.max(0, perchTop - 84)}px`, width: `${width}px` });
    stageEl.style.display = width < 160 || rect.bottom < 0 || rect.top > root.innerHeight ? 'none' : '';
    if (layer) {
      const layerH = 240;
      const aside = doc.querySelector?.('aside.app-shell-left-panel') || doc.querySelector?.('aside');
      const asideR = aside?.getBoundingClientRect?.();
      const left = asideR && asideR.width > 0 && asideR.right < root.innerWidth - 200 ? Math.round(asideR.right) : 0;
      const layerW = Math.max(0, root.innerWidth - left);
      const top = Math.max(0, root.innerHeight - layerH);
      Object.assign(layer.style, { left: `${left}px`, top: `${top}px`, width: `${layerW}px`, height: `${layerH}px` });
      const nextCols = Math.max(1, Math.floor(layerW / ripple.RIPPLE.cellWidth));
      const nextRows = Math.max(1, Math.floor(layerH / ripple.RIPPLE.cellHeight));
      if (nextCols !== cols || nextRows !== rows) {
        cols = nextCols; rows = nextRows; waves = ripple.createWaveField(cols, rows);
        field?.resize(cols, rows, waves, Math.min(1.5, root.devicePixelRatio || 1));
      }
      horizon?.resize(layerW, layerH, Math.min(1.5, root.devicePixelRatio || 1));
      wake();
    }
    rim?.invalidateMetrics?.();
  };
  const mountRipple = () => {
    if (!ripple?.createGlyphField || !glowOn() || reduced() || !composer) return;
    layer = doc.createElement('div'); layer.className = 'codex-prism-original-ripple'; layer.setAttribute('data-codex-prism-owned', 'ripple');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:fixed;height:220px;pointer-events:none;z-index:4;overflow:hidden';
    const glyph = doc.createElement('canvas'), glow = doc.createElement('canvas');
    for (const canvas of [glow, glyph]) { canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; layer.appendChild(canvas); }
    doc.body.appendChild(layer);
    const cr = composer.getBoundingClientRect();
    const initW = Math.min(root.innerWidth, cr.width + 192);
    cols = Math.max(1, Math.floor(initW / ripple.RIPPLE.cellWidth));
    rows = Math.max(1, Math.floor(220 / ripple.RIPPLE.cellHeight));
    waves = ripple.createWaveField(cols, rows);
    field = ripple.createGlyphField(glyph, cols, rows, waves, {});
    horizon = ripple.mountBrandHorizonGlow(glow, { width: initW, height: 220, dpr: Math.min(1.5, root.devicePixelRatio || 1) });
    syncBounds(); wake();
  };
  const findMain = () => doc.querySelector?.('main') || doc.querySelectorAll?.('main')?.[0] || null;
  const clearRouteAnim = () => {
    if (routeTimer) { root.clearTimeout(routeTimer); routeTimer = 0; }
    findMain()?.classList?.remove?.('codex-prism-route-enter');
  };
  const triggerRouteChoreography = () => {
    if (disposed || reduced() || doc.hidden) return;
    const mainEl = findMain();
    if (mainEl) {
      clearRouteAnim();
      mainEl.classList.add('codex-prism-route-enter');
      routeTimer = root.setTimeout(() => { routeTimer = 0; mainEl.classList?.remove?.('codex-prism-route-enter'); }, 360);
    }
    call('route-mascot', () => stage?.notify?.('route'));
    call('route-ripple', () => { field?.triggerTideSwell?.(); wake(); });
    call('route-aura', () => convAura?.sync?.(false));
  };
  const cleanupMount = () => {
    generation++;
    clearRouteAnim();
    streamObs?.disconnect(); streamObs = null; observedRoots = [];
    resizeObs?.disconnect(); resizeObs = null;
    while (listeners.length) call('listener-dispose', listeners.pop());
    call('stream-dispose', () => { stream?.disconnectStreamObserver?.(); stream?.flushAllStreamArtifacts?.(true);
      stream?.cancelDeferredHydration?.(); stream?.clearTransientTimers?.(); stream?.clearHighlightFade?.(); }); stream = null;
    call('caret-dispose', () => smoothCaret?.teardown?.()); smoothCaret = null;
    call('aura-dispose', () => convAura?.unmount?.()); convAura = null;
    call('rim-dispose', () => rim?.teardown?.()); rim = null;
    call('motion-dispose', () => micro?.unbind?.()); micro = null;
    destroyRipple();
    call('mascot-dispose', () => stage?.dispose?.()); stage = null; stageEl?.remove(); stageEl = null;
    while (restore.length) call('attribute-restore', restore.pop());
    composer = null;
  };
  const refreshState = () => {
    const seq = ++generation;
    // No polling and no inferred usage/quota values. Stale async results cannot touch a replacement mount.
    Promise.resolve().then(() => host.getModelState?.()).then((state) => {
      if (disposed || seq !== generation) return;
      modelState = state || null; stage?.setState?.(stageState());
      const nextThread = state?.threadId ?? null;
      if (nextThread && lastThreadId && nextThread !== lastThreadId) triggerRouteChoreography();
      if (nextThread) lastThreadId = nextThread;
      const nowRunning = state?.running === true || state?.streaming === true;
      if (nowRunning && !wasRunning) {
        runStartedAt = Date.now();
        call('run-start', () => { convAura?.triggerStart?.(); field?.triggerLiftoffBurst?.(); wake(); stage?.notify?.('start'); });
      } else if (!nowRunning && wasRunning) {
        const elapsed = runStartedAt ? Date.now() - runStartedAt : 0;
        runStartedAt = 0;
        call('run-end', () => {
          if (elapsed >= 15000) convAura?.triggerLongTaskComplete?.();
          else convAura?.advancePhase?.();
          stage?.notify?.('complete');
        });
      }
      wasRunning = nowRunning;
      if (state?.hasError === true) call('run-error', () => { convAura?.triggerErrorHalted?.(); stage?.notify?.('error'); });
    }).catch(() => { if (seq === generation) modelState = null; });
  };
  const mount = () => {
    if (disposed || mounting) return;
    mounting = true;
    try {
      const next = host.getComposer();
      if (next === composer && next?.isConnected !== false) {
        stage?.setState?.(stageState()); applyHabitat(); syncBounds(); syncStreamRoots(); refreshState(); return;
      }
      cleanupMount();
      if (!next || next.isConnected === false) return;
      composer = next;
      stageEl = doc.createElement('div'); stageEl.className = 'codex-prism-original-stage';
      stageEl.style.cssText = 'position:fixed;height:84px;pointer-events:none;overflow:visible;z-index:50';
      stageEl.setAttribute('data-codex-prism-owned', 'mascot-stage'); doc.body.appendChild(stageEl);
      if (rig?.mountDualMascotStage) stage = call('mascot', () => rig.mountDualMascotStage(stageEl, stageState()));
      else failures.mascot = 'Original mascotRig export not loaded';
      applyHabitat();
      if (!reduced() && motion?.bindMicroInteractions) micro = call('motion', () => motion.bindMicroInteractions(composer, { reducedMotion: false, motionTier: 'ultra' }));
      if (!reduced() && glowOn() && upstream.prismRimCanvas?.createPrismRimCanvasController) {
        saveAttr(composer, 'data-ag-cs-prism-box', '1');
        // This compatibility class selects optical rendering; it does not impersonate a host test ID.
        if (!composer.classList.contains('surface-composer-card')) { composer.classList.add('surface-composer-card'); restore.push(() => composer?.classList.remove('surface-composer-card')); }
        rim = call('rim', () => upstream.prismRimCanvas.createPrismRimCanvasController({
          isDestroyed: () => disposed || !composer, isDarkTheme: dark, motionReduced: reduced,
          getMinFrameGapMs: () => 32, getAmbientIntensity: () => glowOn() ? intensity() * 1.4 : 0, getAccentTone: () => cfg.accent || 'follow',
          canMountRealCanvas: () => true, setAttrIfChanged: setAttr, runGuardedMut: (fn) => fn(),
          getActiveCrystalTrack: () => null, setCrystalPointerClient: () => {}, onPointerActivity: () => {},
          onComposerRimUpdate: (light) => stage?.setRimLight?.(light),
        })); rim?.rescanNow?.();
      }
      call('ripple', mountRipple);
      if (!reduced() && glowOn() && upstream.convAura?.createConvAuraController && ripple) {
        convAura = call('aura', () => upstream.convAura.createConvAuraController({
          isDestroyed: () => disposed || !composer,
          isHomeRippleEnabled: () => glowOn() && !reduced(),
          isMotionStandardOrUltra: () => !reduced(),
          isDarkTheme: dark,
          getMinFrameGapMs: () => 32,
          getAmbientIntensity: () => glowOn() ? intensity() : 0,
          getSpectrumMode: () => cfg.accent || 'default',
          isWindowFocused: () => !doc.hidden && (typeof doc.hasFocus === 'function' ? doc.hasFocus() : true),
          extPane: false,
          rippleCore: ripple,
          setAttrIfChanged: setAttr,
          runGuardedMut: (fn) => fn(),
        }));
        call('aura-sync', () => { convAura?.prime?.(); convAura?.sync?.(false); });
      }
      if (!reduced() && upstream.smoothCaret?.createSmoothCaretController) {
        smoothCaret = call('caret', () => upstream.smoothCaret.createSmoothCaretController({
          isDestroyed: () => disposed || !composer,
          isEnabled: () => !reduced(),
          setAttrIfChanged: setAttr,
          runGuardedMut: (fn) => fn(),
        }));
        call('caret-sync', () => smoothCaret?.queue?.(false, true, true, false));
        listen(doc, 'selectionchange', () => smoothCaret?.queue?.(false, false, false, false));
        listen(composer, 'keydown', () => smoothCaret?.queue?.(true, false, false, false));
        listen(composer, 'focusin', () => smoothCaret?.queue?.(false, true, true, false));
        listen(composer, 'focusout', () => smoothCaret?.queue?.(false, false, false, false));
      }
      if (upstream.streamChoreography?.createStreamChoreographyController && mappedStream && !reduced()) {
        stream = call('stream', () => upstream.streamChoreography.createStreamChoreographyController({
          motionEngine: motion, isDestroyed: () => disposed || !composer, isMotionStandardOrUltra: () => !reduced(),
          isMotionUltra: () => !reduced(), isConvRunning: () => modelState?.running === true,
          isThoughtIsolatedNode: () => false, isThoughtMutationRecord: () => false, isManagedThoughtPanel: () => false,
          setAttrIfChanged: setAttr, runGuardedMut: (fn) => fn(), cloneCachedSvgElement: () => null,
          buildBrandMarkSvg: () => '', applySingleHostIcon: () => {},
          notifyMascot: (...args) => stage?.notify?.(...args),
          convAuraCtl: convAura || undefined,
          rippleCtl: { triggerLiftoffBurst: (...args) => { const result = field?.triggerLiftoffBurst?.(...args); wake(); return result; },
            triggerTideSwell: () => { const result = field?.triggerTideSwell?.(); wake(); return result; } },
        }));
        syncStreamRoots();
      }
      listen(composer, 'input', (event) => {
        stage?.onUserType?.(event.target?.textContent || event.target?.value || '');
        smoothCaret?.queue?.(true, false, false, false);
      });
      listen(root, 'pointermove', (event) => {
        rim?.onPointerMove?.(event);
        if (stageEl && typeof doc.elementsFromPoint === 'function') {
          const dragging = !!stageEl.querySelector?.('.ag-v2-mascot-actor[data-dragging="1"]');
          if (!dragging) {
            const sr = stageEl.getBoundingClientRect();
            const inStage = sr.width > 0 && sr.height > 0 && event.clientX >= sr.left && event.clientX <= sr.right && event.clientY >= sr.top && event.clientY <= sr.bottom;
            if (inStage) {
              const stack = doc.elementsFromPoint(event.clientX, event.clientY);
              const overInteractive = stack.some((el) => !el.closest?.('[data-codex-prism-owned]') && !!el.closest?.('button, a, [role="button"], summary, input, textarea, select, [tabindex]'));
              setAttr(stageEl, 'data-prism-yield-click', overInteractive ? '1' : '0');
            } else if (stageEl.getAttribute('data-prism-yield-click') === '1') {
              setAttr(stageEl, 'data-prism-yield-click', '0');
            }
          }
        }
        if (!waves || !layer || reduced() || !glowOn()) return;
        const now = Date.now();
        if (now - lastMoveWave < 55) return;
        const r = layer.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) {
          lastMoveWave = now;
          waves.disturb((event.clientX - r.left) / r.width * cols, (event.clientY - r.top) / r.height * rows);
          wake();
        }
      }, { passive: true });
      listen(root, 'pointerdown', (event) => {
        if (!waves || !layer || reduced()) return;
        const r = layer.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) {
          waves.disturb((event.clientX-r.left)/r.width*cols, (event.clientY-r.top)/r.height*rows); wake();
        }
      }, { passive: true });
      listen(root, 'resize', () => { syncBounds(); smoothCaret?.bumpMetricsEpoch?.(); smoothCaret?.queue?.(false, false, true, false); }, { passive: true });
      listen(root, 'scroll', () => { syncBounds(); smoothCaret?.queue?.(false, false, false, true); }, { passive: true, capture: true });
      listen(doc, 'visibilitychange', () => { if (doc.hidden) stopFrame(); else { wake(); convAura?.wake?.(false); } });
      if (root.ResizeObserver) { resizeObs = new root.ResizeObserver(syncBounds); resizeObs.observe(composer); }
      syncBounds(); refreshState();
    } finally { mounting = false; }
  };
  const style = doc.createElement('style'); style.setAttribute('data-codex-prism-owned', 'original-engines');
  style.textContent = `
    .codex-prism-original-stage{pointer-events:none!important;z-index:50!important}
    .codex-prism-original-ripple,.ag-cs-conv-aura-host,.ag-cs-prism-rim-cv{pointer-events:none!important}
    .codex-prism-original-ripple{mix-blend-mode:screen;-webkit-mask-image:linear-gradient(to top, #000 0%, rgba(0,0,0,.92) 40%, rgba(0,0,0,.38) 74%, transparent 100%);mask-image:linear-gradient(to top, #000 0%, rgba(0,0,0,.92) 40%, rgba(0,0,0,.38) 74%, transparent 100%)}
    html[data-ag-cs-theme="light"] .codex-prism-original-ripple{mix-blend-mode:normal}
    .ag-cs-conv-aura-host{z-index:2!important;mix-blend-mode:screen}
    html[data-ag-cs-theme="light"] .ag-cs-conv-aura-host{mix-blend-mode:normal}
    .codex-prism-original-stage[data-prism-yield-click="1"] .ag-v2-mascot-actor,.codex-prism-original-stage[data-prism-yield-click="1"] .ag-v2-mascot-canvas{pointer-events:none!important}
    .codex-prism-original-stage .ag-v2-mascot-actor{position:absolute;inset:auto auto 0 0;width:96px;height:84px;pointer-events:auto;cursor:grab;touch-action:none;outline:0}
    .codex-prism-original-stage .ag-v2-mascot-actor[data-dragging="1"]{cursor:grabbing}
    .codex-prism-original-stage .ag-v2-mascot-canvas{position:relative;z-index:1;width:96px;height:84px;display:block;image-rendering:pixelated;pointer-events:none}
    .codex-prism-original-stage .ag-v2-mini-pile{position:absolute;left:12px;bottom:1px;height:32px;display:none;align-items:flex-end;pointer-events:none}
    .codex-prism-original-stage .ag-v2-mini-crab-canvas{position:absolute;width:40px;height:32px;image-rendering:pixelated}
    .ag-cs-prism-rim-cv{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;border-radius:inherit}
    .ag-cs-stream-chunk{animation:codex-prism-chunk .31s ease-out}.ag-cs-thought-chunk{animation:codex-prism-chunk .29s ease-out}
    .codex-prism-route-enter{animation:codex-prism-route-enter .34s cubic-bezier(.22,1,.36,1)}
    @keyframes codex-prism-chunk{from{opacity:.4;filter:blur(.4px)}to{opacity:1;filter:none}}
    @keyframes codex-prism-route-enter{from{opacity:.72;transform:translateY(5px) scale(.996)}to{opacity:1;transform:none}}
  `;
  doc.head.appendChild(style);
  const api = {
    update(next = {}) { if (disposed) return api.status(); cfg = { ...cfg, ...next }; cleanupMount(); mount(); return api.status(); },
    status() { return { disposed, mounted: !!composer, mascot: stage?.getDebugState?.() || null,
      motion: !!micro, rim: !!rim, smoothCaret: !!smoothCaret, convAura: !!convAura,
      ambientBreathing: ambientBreathing(), routeChoreography: !reduced(),
      ripple: field?.mode || null, horizon: horizon?.mode || null,
      rippleAnimating: !!frame, horizonSleeping: horizon?.isSleeping?.() ?? null,
      stream: { loaded: !!stream, observing: !!streamObs, roots: observedRoots.length,
        limitation: !mappedStream ? 'Original stream selectors require a verified Codex response mapping' :
          !streamObs ? 'No visible Codex response roots; route/sidebar choreography active' : null },
      errors: { ...failures } }; },
    debug(action, ...args) { const allowed = new Set(['triggerDemo','stackOnto','pullFromStack','poke','feed','inspectPose','stepTick','listPoses','triggerObstacle']);
      if (!disposed && allowed.has(action) && typeof stage?.[action] === 'function') return stage[action](...args); return null; },
    dispose() { if (disposed) return; disposed = true; unsub?.(); unsub = null; cleanupMount(); style.remove(); if (root[key] === api) delete root[key]; },
  };
  root[key] = api;
  try { unsub = host.subscribe?.(mount) || null; mount(); } catch (error) { api.dispose(); throw error; }
  return api;
}
