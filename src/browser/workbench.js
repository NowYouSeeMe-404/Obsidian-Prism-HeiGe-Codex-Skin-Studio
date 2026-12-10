({ root = window, host, service = null, config = {} } = {}) => {
  const doc = root.document, owned = 'data-codex-prism-owned';
  let cfg = { ...config }, disposed = false, enabled = false, subscription = null, frame = 0;
  let panel = null, launcher = null, outline = null, feedback = null, diffView = null, contextMenu = null;
  let selectedIndex = -1, responses = [], lastError = null, fileGeneration = 0, previousFocus = null;
  const blocks = new Map(), cleanup = [];
  const languages = {
    en: ['Workbench', 'Response outline', 'Latest response', 'Compare files', 'Close', 'Copy', 'Collapse', 'Expand', 'Before file', 'After file', 'Patch file', 'Select two text files or one unified patch. Files stay in this window.', 'No visible responses', 'Copied', 'Copy failed', 'Native commands unavailable; copy only', 'Local diff'],
    'zh-CN': ['工作台', '回复大纲', '最新回复', '比较文件', '关闭', '复制', '折叠', '展开', '修改前文件', '修改后文件', '补丁文件', '选择两个文本文件或一个统一补丁。文件仅在此窗口处理。', '没有可见回复', '已复制', '复制失败', '原生命令不可用；仅复制', '本地差异'],
    'zh-TW': ['工作台', '回覆大綱', '最新回覆', '比較檔案', '關閉', '複製', '摺疊', '展開', '修改前檔案', '修改後檔案', '修補檔案', '選擇兩個文字檔案或一個統一修補檔。檔案僅在此視窗處理。', '沒有可見回覆', '已複製', '複製失敗', '原生命令無法使用；僅複製', '本機差異'],
    ja: ['ワークベンチ', '応答の目次', '最新の応答', 'ファイル比較', '閉じる', 'コピー', '折りたたむ', '展開', '変更前', '変更後', 'パッチ', 'テキスト2件または統一パッチ1件を選択。処理はこのウィンドウ内のみ。', '応答なし', 'コピー済み', 'コピー失敗', 'ネイティブコマンド未対応・コピーのみ', 'ローカル差分'],
    ko: ['작업대', '응답 목차', '최근 응답', '파일 비교', '닫기', '복사', '접기', '펼치기', '변경 전', '변경 후', '패치 파일', '텍스트 두 개 또는 통합 패치 하나를 선택하세요. 이 창에서만 처리합니다.', '응답 없음', '복사됨', '복사 실패', '기본 명령 사용 불가; 복사만', '로컬 차이'],
    es: ['Herramientas', 'Índice de respuestas', 'Última respuesta', 'Comparar archivos', 'Cerrar', 'Copiar', 'Contraer', 'Expandir', 'Archivo anterior', 'Archivo posterior', 'Parche', 'Seleccione dos textos o un parche unificado. Los archivos quedan en esta ventana.', 'Sin respuestas visibles', 'Copiado', 'Error al copiar', 'Comandos nativos no disponibles; solo copiar', 'Diferencias locales'],
    fr: ['Atelier', 'Plan des réponses', 'Dernière réponse', 'Comparer les fichiers', 'Fermer', 'Copier', 'Réduire', 'Développer', 'Fichier avant', 'Fichier après', 'Correctif', 'Choisissez deux textes ou un correctif unifié. Les fichiers restent dans cette fenêtre.', 'Aucune réponse visible', 'Copié', 'Échec de copie', 'Commandes natives indisponibles ; copie seule', 'Différences locales'],
    de: ['Werkbank', 'Antwortübersicht', 'Letzte Antwort', 'Dateien vergleichen', 'Schließen', 'Kopieren', 'Einklappen', 'Ausklappen', 'Datei vorher', 'Datei nachher', 'Patchdatei', 'Zwei Texte oder einen Unified-Patch auswählen. Dateien bleiben in diesem Fenster.', 'Keine sichtbaren Antworten', 'Kopiert', 'Kopieren fehlgeschlagen', 'Native Befehle nicht verfügbar; nur kopieren', 'Lokaler Vergleich'],
    tr: ['Çalışma alanı', 'Yanıt taslağı', 'Son yanıt', 'Dosyaları karşılaştır', 'Kapat', 'Kopyala', 'Daralt', 'Genişlet', 'Önceki dosya', 'Sonraki dosya', 'Yama dosyası', 'İki metin veya bir birleşik yama seçin. Dosyalar bu pencerede kalır.', 'Görünür yanıt yok', 'Kopyalandı', 'Kopyalama başarısız', 'Yerel komutlar kullanılamıyor; yalnızca kopyala', 'Yerel fark'],
  };
  const words = () => languages[cfg.language || cfg.locale] || languages.en;
  const t = index => words()[index];
  const motion = () => cfg.motion !== false && cfg.motion !== 'off' && !root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function el(tag, text, parent, className) {
    const element = doc.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    if (parent) parent.appendChild(element);
    return element;
  }
  function button(text, parent, fn) {
    const element = el('button', text, parent); element.type = 'button'; element.addEventListener('click', fn); return element;
  }
  function say(message) { lastError = null; if (feedback) feedback.textContent = message; }
  function fail(error) { lastError = error?.message || 'Unavailable'; if (feedback) feedback.textContent = lastError; }
  async function copy(text, target) {
    try { await root.navigator.clipboard.writeText(text); if (!disposed) { say(t(13)); if (target?.isConnected) target.title = t(13); } return true; }
    catch { if (!disposed) { say(t(14)); if (target?.isConnected) target.title = t(14); } return false; }
  }
  function checkText(text) {
    if (typeof text !== 'string' || text.length > 131072 || text.includes('\0')) throw new Error('Text must be at most 128K characters without binary NUL bytes');
    return text ? text.replace(/\r\n?/g, '\n').split('\n') : [];
  }
  function compareTexts(before, after) {
    const a = checkText(before), b = checkText(after);
    if (a.length > 1500 || b.length > 1500 || (a.length + 1) * (b.length + 1) > 1000000) throw new Error('Diff exceeds 1500 lines or one million comparison cells');
    const width = b.length + 1, table = new Uint16Array((a.length + 1) * width);
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    const rows = []; let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) { rows.push({ type: 'same', text: a[i], oldLine: ++i, newLine: ++j }); }
      else if (i < a.length && (j === b.length || table[(i + 1) * width + j] >= table[i * width + j + 1])) { rows.push({ type: 'delete', text: a[i], oldLine: ++i, newLine: null }); }
      else rows.push({ type: 'add', text: b[j], oldLine: null, newLine: ++j });
    }
    return rows;
  }
  function parsePatch(text) {
    const lines = checkText(text); if (lines.length > 3000) throw new Error('Patch exceeds 3000 lines');
    let oldLine = 0, newLine = 0, oldRemaining = 0, newRemaining = 0;
    return lines.map(line => {
      const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (match) { oldLine = Number(match[1]); newLine = Number(match[3]); oldRemaining = Number(match[2] ?? 1); newRemaining = Number(match[4] ?? 1); return { type: 'meta', text: line }; }
      if ((!oldRemaining && !newRemaining) || line.startsWith('\\')) return { type: 'meta', text: line };
      if (line.startsWith('+') && newRemaining > 0) { newRemaining--; return { type: 'add', text: line.slice(1), oldLine: null, newLine: newLine++ }; }
      if (line.startsWith('-') && oldRemaining > 0) { oldRemaining--; return { type: 'delete', text: line.slice(1), oldLine: oldLine++, newLine: null }; }
      if (line.startsWith(' ') && oldRemaining > 0 && newRemaining > 0) { oldRemaining--; newRemaining--; return { type: 'same', text: line.slice(1), oldLine: oldLine++, newLine: newLine++ }; }
      return { type: 'meta', text: line };
    });
  }
  function renderDiff(rows) {
    diffView.replaceChildren();
    const summary = { add: 0, delete: 0 };
    const fragment = doc.createDocumentFragment();
    for (const row of rows) {
      if (row.type in summary) summary[row.type]++;
      const line = el('div', undefined, fragment, `cp-wb-line cp-wb-${row.type}`);
      el('span', row.oldLine == null ? '' : String(row.oldLine), line, 'cp-wb-number');
      el('span', row.newLine == null ? '' : String(row.newLine), line, 'cp-wb-number');
      el('span', `${row.type === 'add' ? '+' : row.type === 'delete' ? '−' : ' '} ${row.text}`, line, 'cp-wb-code');
    }
    diffView.appendChild(fragment); say(`+${summary.add} / −${summary.delete}`);
  }
  async function readSelected(file, patch = false) {
    if (!file || file.size > 262144 || /^(?:\.env.*|config\.ya?ml|(?:auth|oauth|tokens?|credentials|secrets).*\.json|\.(?:bashrc|zshrc|profile)|id_(?:rsa|ed25519))$/i.test(file.name) || /\.(?:db|sqlite\d*|pem|key)$/i.test(file.name)) throw new Error('Select a noncredential text file up to 256KiB');
    if (patch && !/\.(?:patch|diff)$/i.test(file.name)) throw new Error('Select a .diff or .patch file');
    const text = await file.text(); checkText(text); return text;
  }
  function field(labelText, parent, accept) {
    const label = el('label', labelText, parent), input = el('input', undefined, label);
    input.type = 'file'; if (accept) input.accept = accept; return input;
  }
  function closePanel() { if (!panel) return; panel.hidden = true; fileGeneration++; contextMenu?.remove(); contextMenu = null; previousFocus?.focus?.(); }
  function buildPanel() {
    panel = el('section', undefined, doc.body, 'cp-workbench'); panel.id = 'codex-prism-workbench'; panel.setAttribute(owned, 'workbench'); panel.hidden = true;
    panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', t(0));
    const bar = el('header', undefined, panel, 'cp-wb-bar'); el('strong', t(0), bar); button(t(4), bar, closePanel);
    const nav = el('nav', undefined, panel); nav.setAttribute('aria-label', t(1));
    outline = el('div', undefined, nav, 'cp-wb-outline');
    button(t(2), nav, () => jump(responses.length - 1, 'end'));
    const details = el('details', undefined, panel); details.open = true; el('summary', t(16), details);
    el('p', t(11), details, 'cp-wb-hint');
    const inputs = el('div', undefined, details, 'cp-wb-inputs');
    const before = field(t(8), inputs), after = field(t(9), inputs), patch = field(t(10), inputs, '.diff,.patch');
    button(t(3), details, async () => {
      const epoch = ++fileGeneration;
      try { const texts = await Promise.all([readSelected(before.files?.[0]), readSelected(after.files?.[0])]); if (!disposed && epoch === fileGeneration) renderDiff(compareTexts(...texts)); }
      catch (error) { if (!disposed && epoch === fileGeneration) fail(error); }
    });
    patch.addEventListener('change', async () => {
      const epoch = ++fileGeneration;
      try { const text = await readSelected(patch.files?.[0], true); if (!disposed && epoch === fileGeneration) renderDiff(parsePatch(text)); }
      catch (error) { if (!disposed && epoch === fileGeneration) fail(error); }
    });
    feedback = el('p', '', panel, 'cp-wb-feedback'); feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite');
    diffView = el('div', undefined, panel, 'cp-wb-diff'); diffView.tabIndex = 0; diffView.setAttribute('aria-label', t(16));
  }
  function openDiff() {
    if (disposed || !enabled) return false;
    previousFocus = doc.activeElement; panel.hidden = false; panel.querySelector('button')?.focus(); refresh(); return true;
  }
  function jump(index, block = 'start') {
    if (!responses.length) return false;
    selectedIndex = Math.max(0, Math.min(responses.length - 1, index));
    responses[selectedIndex].scrollIntoView({ behavior: motion() ? 'smooth' : 'auto', block });
    outline?.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-current', String(i === selectedIndex)));
    return true;
  }
  function restoreBlock(pre, entry) {
    entry.header.remove(); pre.hidden = entry.originalHidden;
    if (!entry.hadClass) pre.classList.remove('cp-wb-pre');
    if (!entry.hadClassAttribute && !pre.className) pre.removeAttribute('class');
    blocks.delete(pre);
  }
  function enhance(pre) {
    if (blocks.has(pre) || pre.closest(`[${owned}]`)) return;
    const header = el('div', undefined, undefined, 'cp-wb-codebar'); header.setAttribute(owned, 'workbench');
    const code = pre.querySelector('code');
    const language = code?.className?.match(/(?:^|\s)language-([\w+-]+)/)?.[1] || 'code'; el('span', language, header);
    const entry = { header, originalHidden: pre.hidden, hadClass: pre.classList.contains('cp-wb-pre'), hadClassAttribute: pre.hasAttribute('class'), collapsed: false };
    const fold = button(t(6), header, () => { entry.collapsed = !entry.collapsed; pre.hidden = entry.collapsed || entry.originalHidden; fold.textContent = t(entry.collapsed ? 7 : 6); fold.setAttribute('aria-expanded', String(!entry.collapsed)); });
    fold.setAttribute('aria-expanded', 'true');
    let copying; copying = button(t(5), header, () => void copy(pre.querySelector('code')?.textContent ?? pre.textContent, copying));
    pre.before(header); pre.classList.add('cp-wb-pre'); blocks.set(pre, entry);
  }
  function refresh() {
    if (!enabled || disposed) return;
    responses = [...(host?.getVisibleSummaryNodes?.() || [])].filter(node => node?.isConnected && !node.closest(`[${owned}]`)).slice(-200);
    const activeBlocks = new Set();
    for (const response of responses) for (const pre of response.querySelectorAll('pre')) { activeBlocks.add(pre); enhance(pre); }
    for (const [pre, entry] of blocks) if (!activeBlocks.has(pre) || !pre.isConnected) restoreBlock(pre, entry);
    if (selectedIndex >= responses.length) selectedIndex = responses.length - 1;
    outline.replaceChildren();
    if (!responses.length) el('p', t(12), outline);
    responses.forEach((response, i) => {
      // Clone only visible response DOM, stripping our controls before deriving its label.
      const clone = response.cloneNode(true); clone.querySelectorAll(`[${owned}],pre`).forEach(node => node.remove());
      const title = (clone.querySelector('h1,h2,h3')?.textContent || clone.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 90);
      button(`${i + 1}. ${title || '…'}`, outline, () => jump(i));
    });
  }
  function schedule() { if (!frame && enabled && !disposed) frame = root.requestAnimationFrame(() => { frame = 0; refresh(); }); }
  function keydown(event) {
    if (event.key === 'Escape') { if (contextMenu) { contextMenu.remove(); contextMenu = null; } else if (!panel.hidden) closePanel(); return; }
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowUp', 'ArrowDown'].includes(event.key) || event.target?.closest?.('input,textarea,select,[contenteditable=true]')) return;
    refresh(); if (!responses.length) return;
    const nearest = selectedIndex < 0 ? responses.reduce((best, node, i) => Math.abs(node.getBoundingClientRect().top) < Math.abs(responses[best].getBoundingClientRect().top) ? i : best, 0) : selectedIndex;
    event.preventDefault(); jump(nearest + (event.key === 'ArrowDown' ? 1 : -1));
  }
  function menu(event) {
    const composer = host?.getComposer?.();
    if (!composer?.contains(event.target)) return;
    event.preventDefault(); contextMenu?.remove();
    contextMenu = el('div', undefined, doc.body, 'cp-wb-menu'); contextMenu.setAttribute(owned, 'workbench'); contextMenu.setAttribute('role', 'group'); contextMenu.setAttribute('aria-label', t(15));
    contextMenu.style.left = `${Math.max(8, Math.min(event.clientX, root.innerWidth - 260))}px`;
    contextMenu.style.top = `${Math.max(8, Math.min(event.clientY, root.innerHeight - 200))}px`;
    el('small', t(15), contextMenu);
    const selection = String(root.getSelection?.() || '').slice(0, 4000);
    for (const [label, template] of [['Copy question template', `Explain this visible text:\n\n${selection || '[paste text here]'}`], ['Copy review template', `Review this text for errors and explain your findings:\n\n${selection || '[paste text here]'}`]]) button(label, contextMenu, () => { void copy(template); contextMenu?.remove(); contextMenu = null; });
    contextMenu.querySelector('button')?.focus();
  }
  function pointer(event) { if (contextMenu && !contextMenu.contains(event.target)) { contextMenu.remove(); contextMenu = null; } }
  function unmount() {
    enabled = false; subscription?.(); subscription = null;
    if (frame) root.cancelAnimationFrame(frame); frame = 0; fileGeneration++;
    for (const [pre, entry] of blocks) restoreBlock(pre, entry);
    for (const fn of cleanup.splice(0)) fn();
    panel?.remove(); launcher?.remove(); contextMenu?.remove(); panel = launcher = contextMenu = null; responses = []; selectedIndex = -1;
  }
  function mount() {
    enabled = true; buildPanel(); launcher = button(t(0), doc.body, openDiff); launcher.id = 'codex-prism-workbench-button'; launcher.className = 'cp-wb-launcher'; launcher.setAttribute(owned, 'workbench');
    doc.addEventListener('keydown', keydown); doc.addEventListener('contextmenu', menu); doc.addEventListener('pointerdown', pointer);
    cleanup.push(() => doc.removeEventListener('keydown', keydown), () => doc.removeEventListener('contextmenu', menu), () => doc.removeEventListener('pointerdown', pointer));
    subscription = host?.subscribe?.(schedule) || null; refresh();
  }
  function update(patch = {}) {
    if (disposed) return; cfg = { ...cfg, ...patch };
    const wanted = cfg.enabled !== false;
    if (enabled) unmount(); if (wanted) mount();
  }
  update();
  return {
    update, openDiff, compareTexts, parsePatch, refresh,
    status: () => ({ disposed, enabled, open: !!panel && !panel.hidden, responses: responses.length, codeBlocks: blocks.size, selectedIndex, language: cfg.language || cfg.locale || 'en', error: lastError, nativeCommands: 'unavailable-copy-only', fileMode: 'explicit-browser-selection' }),
    dispose() { if (disposed) return; disposed = true; unmount(); },
  };
}
