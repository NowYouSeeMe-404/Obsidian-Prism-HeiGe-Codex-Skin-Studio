({ root = window, host, service, config = {}, onConfig = () => {} } = {}) => {
  if (!host || typeof service !== 'function') throw new TypeError('Studio requires host and service adapters');
  const doc = root.document, key = '__codexPrismStudio';
  root[key]?.dispose?.();
  let cfg = { studio: true, promptHelper: true, translationMode: 'off', theme: 'fanren', locale: 'en', motion: true, mascot: true, mascotSpec: 'quad', habitat: true,
    habitatMode: 'auto', modelPicker: '2d', glowIntensity: .78, ...config };
  let collectLabels = true, disposed = false, opened = false, revision = 0, selectedPartition = '', error = null;
  let partitions = { items: [], assignments: {} }, history = [], telemetry = {}, model = {}, fileGeneration = 0;
  let wall = null, wallpaperURL = null, fileURL = null, reader = null, unsubscribe = null, selectedText = '';
  const localized = [], translationSources = new Map();
  const listeners = [], threadListeners = [], fonts = new Set(), fields = new Map();
  const languageOptions = [['en', 'English'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['ja', '日本語'], ['ko', '한국어'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['tr', 'Türkçe']];
  const en = (a, b) => { const text = /^zh/.test(cfg.locale) ? b : a; translationSources.set(text, [a, b]); return text; };
  const node = (tag, text, parent, cls) => {
    const el = doc.createElement(tag); if (text != null) { el.textContent = text; if (collectLabels && translationSources.has(text)) localized.push([el, ...translationSources.get(text)]); }
    if (cls) el.className = cls; if (parent) parent.appendChild(el); return el;
  };
  const listen = (el, event, fn) => {
    el.addEventListener(event, fn); listeners.push(() => el.removeEventListener(event, fn)); return el;
  };
  const action = (label, fn, parent) => {
    const el = node('button', label, parent); el.type = 'button';
    listen(el, 'click', () => { if (disposed) return; Promise.resolve().then(fn).catch(fail); }); return el;
  };
  const fail = e => { if (!disposed) { error = String(e?.message || e); notice.textContent = error; } };
  const invoke = async (name, params = {}) => { if (disposed) throw new Error('Studio disposed'); return service(name, params); };
  const launch = node('button', 'Prism', doc.body, 'cp-studio-launch'); launch.type = 'button';
  launch.id = 'codex-prism-studio-button'; launch.setAttribute('data-codex-prism-owned', '');
  launch.setAttribute('aria-haspopup', 'dialog'); launch.setAttribute('aria-expanded', 'false');
  const panel = node('section', null, doc.body, 'cp-studio'); panel.id = 'codex-prism-studio'; panel.hidden = true;
  panel.setAttribute('data-codex-prism-owned', ''); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Prism Studio');
  const heading = node('header', null, panel), title = node('h2', 'Prism Studio', heading);
  const close = action('×', () => setOpen(false), heading); close.setAttribute('aria-label', 'Close Studio');
  const notice = node('p', '', panel, 'cp-studio-notice'); notice.setAttribute('role', 'status'); notice.setAttribute('tabindex', '0');
  const content = node('div', null, panel, 'cp-studio-content');
  function section(a, b) { const s = node('section', null, content, 'cp-studio-card'); node('h3', en(a, b), s); return s; }
  function label(a, b, parent) { const row = node('label', null, parent, 'cp-studio-field'); node('span', en(a, b), row); return row; }
  function setting(keyName, a, b, values, parent, type = 'select') {
    const row = label(a, b, parent), control = node(type === 'select' ? 'select' : 'input', null, row);
    control.setAttribute('aria-label', en(a, b)); control.setAttribute('data-setting', keyName);
    if (type === 'select') for (const [value, text] of values) { const o = node('option', text, control); o.value = value; }
    else { control.type = type; if (type === 'range') { control.min = '0'; control.max = '1'; control.step = '.05'; } }
    fields.set(keyName, control); control.value = String(cfg[keyName] ?? ''); control.checked = cfg[keyName] === true;
    listen(control, 'change', async () => {
      const value = type === 'checkbox' ? control.checked : type === 'range' ? Number(control.value) : control.value;
      control.disabled = true;
      try {
        const scenes = { default: { motion: true, glow: true, glowIntensity: .5, habitat: true }, focus: { motion: false, glow: false, glowIntensity: 0, habitat: false }, calm: { motion: false, glow: true, glowIntensity: .2, habitat: true }, creative: { motion: true, glow: true, glowIntensity: .8, habitat: true } };
        await patch(keyName === 'scene' ? { scene: value, ...scenes[value] } : keyName === 'locale' ? { locale: value, language: value } : { [keyName]: value });
      } catch (e) { fail(e); syncFields(); } finally { control.disabled = false; }
    }); return control;
  }
  function syncFields() { for (const [el, a, b] of localized) if (!el.children.length) el.textContent = en(a, b);
    panel.setAttribute('lang', cfg.locale); panel.setAttribute('data-studio-theme', cfg.theme === 'system' ? (root.matchMedia?.('(prefers-color-scheme: light)').matches ? 'alabaster' : 'obsidian') : cfg.theme); panel.style.borderRadius = cfg.cornerRadius === 'sharp' ? '3px' : cfg.cornerRadius === 'soft' ? '24px' : '18px';
    if (typeof prompts !== 'undefined') { prompts.hidden = cfg.promptHelper === false; promptAppend.disabled = cfg.promptHelper === false; }
    if (typeof translateButton !== 'undefined') { translateButton.disabled = cfg.translationMode === 'off'; selectionPreview.hidden = cfg.translationMode === 'immersive'; }
    for (const [k, el] of fields) { el.value = String(cfg[k] ?? ''); el.checked = cfg[k] === true; } }
  let saveQueue = Promise.resolve();
  function patch(value) {
    const next = saveQueue.then(async () => { const saved = await invoke('config.patch', value); if (!disposed) { cfg = { ...cfg, ...saved }; syncFields(); onConfig({ ...cfg }); } return saved; });
    saveQueue = next.catch(() => {}); return next;
  }
  const appearance = section('Appearance', '外观');
  setting('theme', 'Theme', '主题', [['system', 'System / 跟随系统'], ['obsidian', 'Obsidian / 黑曜石'], ['warm', 'Warm / 暖色'], ['crystal', 'Crystal / 水晶'], ['alabaster', 'Alabaster / 雪花石'], ['fanren', 'FanRen 4K / 凡人修仙传·韩立']], appearance);
  setting('locale', 'Language', '语言', languageOptions, appearance);
  setting('scene', 'Scene', '场景', [['default', 'Default / 默认'], ['focus', 'Focus / 专注'], ['calm', 'Calm / 宁静'], ['creative', 'Creative / 创意']], appearance);
  setting('motion', 'Motion', '动画', [], appearance, 'checkbox');
  setting('glow', 'Glow', '光效', [], appearance, 'checkbox');
  setting('glowIntensity', 'Glow intensity', '光效强度', [], appearance, 'range');
  setting('modelPicker', 'Model display', '模型菜单', [['2d', '2D'], ['3d', '3D'], ['off', 'Native / 原生']], appearance);
  setting('effortSlider', 'Reasoning slider', '推理滑块', [], appearance, 'checkbox');
  setting('telemetry', 'Usage display', '用量显示', [], appearance, 'checkbox');
  setting('promptHelper', 'Prompt helper', '提示助手', [], appearance, 'checkbox');
  setting('codeFont', 'Code font', '代码字体', ['default','jetbrains','cascadia','sfmono'].map(v => [v, v]), appearance);
  setting('cornerRadius', 'Corners', '圆角', [['sharp', 'Sharp / 直角'], ['balanced', 'Balanced / 标准'], ['soft', 'Soft / 柔和']], appearance);
  const creatures = section('Companions & habitat', '伙伴与栖息地');
  setting('mascot', 'Companions', '伙伴', [], creatures, 'checkbox');
  const spec = setting('mascotSpec', 'Rig specification', '伙伴配置', [], creatures, 'text');
  spec.placeholder = 'crab · r:c1,k1,d1,w1';
  setting('habitat', 'Habitat props', '栖息地道具', [], creatures, 'checkbox');
  setting('habitatMode', 'Habitat', '栖息地', ['auto','lamp','lantern','candle','campfire','crystal','starjar','cactus','hourglass','coffee','books','vinyl'].map(v => [v, v]), creatures);
  const stats = section('Live usage', '实时用量'), statsBody = node('div', null, stats), chart = node('div', null, stats, 'cp-studio-chart');
  chart.setAttribute('role', 'img'); chart.setAttribute('aria-label', 'Usage history');
  action(en('Refresh', '刷新'), () => refresh(), stats);
  function finite(value) { return typeof value === 'number' && Number.isFinite(value) && value >= 0; }
  function format(value) { return finite(value) ? Math.round(value).toLocaleString() : en('Unavailable', '不可用'); }
  function quota(value) {
    if (!finite(value?.usedPercent)) return en('Unavailable', '不可用');
    let text = `${value.usedPercent.toFixed(1)}% ${en('used', '已用')}`;
    if (finite(value.windowDurationMins)) text += ` · ${value.windowDurationMins} min`;
    if (finite(value.resetsAt)) text += ` · ${en('resets', '重置')} ${new Date(value.resetsAt * 1000).toLocaleString()}`;
    return text;
  }
  function renderStats() {
    statsBody.textContent = '';
    const usage = telemetry.tokenUsage, used = usage?.last?.totalTokens, limit = usage?.modelContextWindow;
    node('p', `${en('Context', '上下文')}: ${format(used)} / ${format(limit)}`, statsBody);
    if (finite(used) && finite(limit) && limit > 0) {
      const meter = node('progress', null, statsBody); meter.max = limit; meter.value = Math.min(used, limit); meter.setAttribute('aria-label', 'Context tokens');
    }
    node('p', `${en('Session total', '会话累计')}: ${format(usage?.total?.totalTokens)}`, statsBody);
    node('p', `${en('Primary quota', '主要配额')}: ${quota(telemetry.rateLimits?.primary)}`, statsBody);
    node('p', `${en('Secondary quota', '次要配额')}: ${quota(telemetry.rateLimits?.secondary)}`, statsBody);
    node('p', `${en('Reasoning effort', '推理强度')}: ${model.effort || en('Unavailable', '不可用')}`, statsBody);
    chart.textContent = '';
    if (!history.length) node('p', en('No recorded samples', '暂无记录'), chart);
    for (const item of history.slice(-32)) {
      const bar = node('span', null, chart, 'cp-studio-bar');
      const context = item.context;
      const percent = finite(context?.used) && finite(context?.limit) && context.limit > 0 ? Math.min(100, 100 * context.used / context.limit) : null;
      bar.style.height = `${percent === null ? 2 : Math.max(2, percent)}%`;
      bar.setAttribute('title', `${item.time}: ${format(context?.used)} / ${format(context?.limit)}`);
      if (percent === null) bar.setAttribute('data-unknown', '');
    }
  }
  const chats = section('Chat workspace', '聊天工作区'), partitionControls = node('div', null, chats, 'cp-studio-row');
  const partitionName = node('input', null, partitionControls); partitionName.placeholder = en('New partition', '新分区'); partitionName.setAttribute('aria-label', 'Partition name');
  action(en('Create', '创建'), async () => { await invoke('partitions.create', { name: partitionName.value }); partitionName.value = ''; await loadPartitions(); }, partitionControls);
  const filter = node('select', null, chats); filter.setAttribute('aria-label', 'Filter partition');
  listen(filter, 'change', () => { selectedPartition = filter.value; renderThreads(); });
  const threadList = node('div', null, chats, 'cp-studio-threads');
  const assignmentId = thread => String(thread.hostId || 'local') + ':' + thread.id;
  function assigned(thread) { return partitions.assignments[assignmentId(thread)] ?? partitions.assignments[thread.id]; }
  async function loadPartitions() {
    const result = await invoke('partitions.list'); if (disposed) return;
    partitions = result; filter.textContent = '';
    for (const item of [{ id: '', name: en('All chats', '全部聊天') }, ...partitions.items]) { const option = node('option', item.name, filter); option.value = item.id; }
    filter.value = selectedPartition; renderThreads();
  }
  function renderThreads() {
    if (disposed) return;
    for (const off of threadListeners.splice(0)) off();
    const threads = host.getThreads?.() || []; threadList.textContent = '';
    const filtered = threads.filter(t => !selectedPartition || assigned(t) === selectedPartition);
    host.filterThreads?.(selectedPartition ? filtered.map(t => t.id) : null);
    for (const thread of filtered) {
      if (!thread.id) continue;
      const row = node('div', null, threadList, 'cp-studio-row'), listenerStart = listeners.length;
      const go = action(thread.title || thread.id, () => host.navigateThread?.(thread.id, thread.hostId), row); go.disabled = !host.navigateThread;
      const select = node('select', null, row); select.setAttribute('aria-label', `Partition: ${thread.title || thread.id}`);
      for (const item of [{ id: '', name: en('Unassigned', '未分区') }, ...partitions.items]) { const o = node('option', item.name, select); o.value = item.id; }
      select.value = assigned(thread) || '';
      listen(select, 'change', async () => {
        try { const result = await invoke('partitions.assign', { threadId: assignmentId(thread), partitionId: select.value || null }); if (!disposed) { partitions = result; renderThreads(); } } catch (e) { fail(e); }
      });
      threadListeners.push(...listeners.splice(listenerStart));
    }
    if (!filtered.length) node('p', en('No visible chats in this partition', '此分区暂无可见聊天'), threadList);
  }
  const translation = section('Translate selected visible text', '翻译选中的可见文本');
  node('p', en('Select text in a visible message, then capture it. Only the captured text is sent when you press Translate.', '选中可见消息中的文本，再捕获。仅点击翻译时发送所捕获的文本。'), translation);
  setting('translationMode', 'Translation display', '翻译显示', [['off', 'Off / 关闭'], ['bilingual', 'Bilingual / 双语'], ['immersive', 'Translation only / 仅译文']], translation);
  const endpoint = node('input', null, label('Translation endpoint', '翻译接口地址', translation)); endpoint.type = 'url'; endpoint.placeholder = 'https://…'; endpoint.setAttribute('aria-label', 'Translation endpoint');
  const apiKey = node('input', null, label('API key', 'API 密钥', translation)); apiKey.type = 'password'; apiKey.autocomplete = 'off'; apiKey.setAttribute('aria-label', 'Translation API key');
  const protocolRow = label('Translation protocol', '翻译协议', translation), protocol = node('select', null, protocolRow); protocol.setAttribute('aria-label', 'Translation protocol');
  for (const [value, text] of [['simple', 'Simple JSON'], ['openai', 'OpenAI compatible']]) { const option = node('option', text, protocol); option.value = value; }
  protocol.value = 'simple';
  const translationModelRow = label('Translation model', '翻译模型', translation), translationModel = node('input', null, translationModelRow);
  translationModel.type = 'text'; translationModel.placeholder = en('Provider model ID', '服务商模型 ID'); translationModel.setAttribute('aria-label', 'Translation model'); translationModel.autocomplete = 'off';
  function syncProtocol() { const active = protocol.value === 'openai'; translationModelRow.hidden = !active; translationModel.disabled = !active; }
  listen(protocol, 'change', syncProtocol); syncProtocol();
  action(en('Configure endpoint', '配置接口'), async () => {
    const selectedEndpoint = endpoint.value.trim();
    const params = selectedEndpoint ? { endpoint: selectedEndpoint, protocol: protocol.value, apiKey: apiKey.value || null } : { endpoint: null };
    if (selectedEndpoint && protocol.value === 'openai') {
      if (!translationModel.value.trim()) throw new Error(en('Enter a translation model ID', '请输入翻译模型 ID'));
      params.model = translationModel.value.trim();
    }
    await invoke('translation.configure', params); if (disposed) return; apiKey.value = '';
    notice.textContent = selectedEndpoint ? en('Settings held in memory. Connection has not been tested.', '设置仅保存在内存。尚未测试连接。') : en('Translation disabled', '翻译已关闭');
  }, translation);
  const selectionPreview = node('pre', '', translation, 'cp-studio-selection'); selectionPreview.setAttribute('tabindex', '0');
  function capture() {
    const selection = root.getSelection?.(), anchor = selection?.anchorNode;
    const element = anchor?.nodeType === 1 ? anchor : anchor?.parentElement;
    const visibleMessage = element?.closest?.('[class*="MarkdownRoot"],.rich-text-user-turn,[data-message-author-role]');
    if (!visibleMessage || panel.contains?.(visibleMessage) || !visibleMessage.getClientRects?.().length || (() => { for (let el = visibleMessage; el; el = el.parentElement) { const style = root.getComputedStyle?.(el); if (el.hidden || el.getAttribute?.('aria-hidden') === 'true' || style?.visibility === 'hidden' || style?.display === 'none') return true; } return false; })()) throw new Error('Select text in a visible message first');
    const focus = selection.focusNode?.nodeType === 1 ? selection.focusNode : selection.focusNode?.parentElement;
    if (!focus || !visibleMessage.contains(focus)) throw new Error('Select text within one visible message');
    selectedText = String(selection.toString()).trim();
    if (!selectedText || selectedText.length > 20000) throw new Error('Select between 1 and 20000 characters');
    selectionPreview.textContent = selectedText; return selectedText;
  }
  action(en('Capture selection', '捕获选区'), capture, translation);
  const targetLanguage = node('select', null, translation); targetLanguage.setAttribute('aria-label', 'Translation target language');
  for (const [value, text] of languageOptions) { const option = node('option', text, targetLanguage); option.value = value; }
  targetLanguage.value = cfg.locale || 'en';
  const translated = node('pre', '', translation, 'cp-studio-selection'); translated.setAttribute('tabindex', '0');
  const translateButton = action(en('Translate captured text', '翻译捕获文本'), async () => {
    if (cfg.translationMode === 'off') throw new Error(en('Enable translation display first', '请先启用翻译显示'));
    if (!selectedText) throw new Error('Capture a visible selection first');
    const result = await invoke('translation.translate', { text: selectedText, targetLanguage: targetLanguage.value });
    if (!disposed) translated.textContent = result.translatedText;
  }, translation);
  const prompts = section('Prompt helper', '提示助手');
  const prompt = node('textarea', null, prompts); prompt.setAttribute('aria-label', 'Local prompt helper');
  prompt.value = en('Goal:\nContext:\nConstraints:\nAcceptance criteria:', '目标：\n背景：\n约束：\n验收标准：');
  const promptAppend = action(en('Append to composer', '追加到输入框'), () => {
    if (cfg.promptHelper === false) return;
    if (!prompt.value.trim() || prompt.value.length > 20000) throw new Error('Enter 1–20000 characters');
    if (!host.insertDraft) throw new Error('Native draft insertion unavailable');
    host.insertDraft('\n' + prompt.value);
    setOpen(false);
  }, prompts);
  const files = section('File preview', '文件预览');
  node('p', en('Choose a local text, image, video or PDF. Files stay in this window.', '选择本地文本、图片、视频或 PDF。文件仅在本窗口显示。'), files);
  const fileInput = node('input', null, files); fileInput.type = 'file'; fileInput.setAttribute('aria-label', 'Choose file for preview');
  const preview = node('div', null, files, 'cp-studio-preview'); preview.setAttribute('tabindex', '0');
  const deny = name => /(^|[\\/])(?:\.env(?:[.\w-]*)?|\.secrets|\.ssh|id_(?:rsa|ed25519)(?:\.pub)?|(?:token|tokens|auth|credentials|oauth).*\.json|config\.ya?ml|\.(?:bash|zsh|profile).*|(?:login data|cookies|web data|local state|preferences|secure preferences|keychain))$/i.test(name) || /\.(?:db|sqlite|sqlite3|pem|key|p12|pfx)$/i.test(name);
  const mediaType = file => /\.(?:png|jpe?g|webp|gif|avif)$/i.test(file.name) ? 'image' : /\.(?:mp4|webm|mov)$/i.test(file.name) ? 'video' : null;
  function releaseFile() { for (const font of fonts) doc.fonts?.delete(font); fonts.clear(); fileGeneration++; reader?.cancel?.().catch?.(() => {}); reader = null; if (fileURL) root.URL.revokeObjectURL(fileURL); fileURL = null; preview.textContent = ''; }
  async function viewFile(file) {
    releaseFile(); if (!file) return false;
    if (deny(file.name)) throw new Error('Credential and database files cannot be previewed');
    if (file.size > 64 * 1024 * 1024) throw new Error('Preview limit is 64 MiB');
    const generation = fileGeneration, kind = mediaType(file) || (/\.svg$/i.test(file.name) ? 'image' : /\.(?:mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name) ? 'audio' : null), pdf = /\.pdf$/i.test(file.name);
    if (kind || pdf) {
      fileURL = root.URL.createObjectURL(file);
      const el = node(kind === 'image' ? 'img' : kind === 'video' ? 'video' : kind === 'audio' ? 'audio' : 'iframe', null, preview);
      if (kind === 'image') el.alt = file.name;
      if (kind === 'video' || kind === 'audio') { el.controls = true; el.preload = 'metadata'; }
      if (pdf) { el.setAttribute('sandbox', ''); el.setAttribute('title', file.name); }
      el.src = fileURL; return true;
    }
    if (/\.(?:woff2?|ttf|otf)$/i.test(file.name)) {
      if (!root.FontFace || !doc.fonts) throw new Error('Font preview unavailable');
      if (file.size > 8 * 1024 * 1024) throw new Error('Font preview limit is 8 MiB');
      const face = new root.FontFace('PrismSelectedFont', await file.arrayBuffer());
      await face.load(); if (disposed || generation !== fileGeneration) return false;
      doc.fonts.add(face); fonts.add(face); const sample = node('p', 'Aa Bb Cc · 0123456789 · 你好世界', preview); sample.style.fontFamily = 'PrismSelectedFont'; sample.style.fontSize = '28px'; return true;
    }
    if (/\.html?$/i.test(file.name)) {
      if (file.size > 2 * 1024 * 1024) throw new Error('HTML preview limit is 2 MiB');
      const text = await file.text(); if (disposed || generation !== fileGeneration) return false;
      const frame = node('iframe', null, preview); frame.setAttribute('sandbox', ''); frame.setAttribute('referrerpolicy', 'no-referrer'); frame.setAttribute('title', file.name);
      if (!root.DOMParser) throw new Error('Safe HTML preview unavailable');
      const parsed = new root.DOMParser().parseFromString(text, 'text/html');
      for (const el of parsed.querySelectorAll('script,iframe,frame,object,embed,base,link,meta,form')) el.remove();
      for (const el of parsed.querySelectorAll('*')) for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || ['href','src','srcset','action','formaction','poster','background','data','ping','xlink:href'].includes(name)) el.removeAttribute(attr.name);
      }
      frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; img-src data:; font-src &#39;none&#39;; form-action &#39;none&#39;; base-uri &#39;none&#39;">' + parsed.documentElement.outerHTML; return true;
    }
    if (/\.(?:csv|tsv|jsonl)$/i.test(file.name)) {
      if (file.size > 2 * 1024 * 1024) throw new Error('Table preview limit is 2 MiB');
      const text = await file.text(); if (disposed || generation !== fileGeneration) return false;
      const lines = text.split(/\r?\n/).filter(Boolean).slice(0, 500), table = node('table', null, preview);
      let rows;
      if (/\.jsonl$/i.test(file.name)) {
        const values = lines.map(line => JSON.parse(line)); const columns = [...new Set(values.flatMap(value => value && typeof value === 'object' ? Object.keys(value) : ['value']))].slice(0, 40);
        rows = [columns, ...values.map(value => columns.map(column => typeof value?.[column] === 'object' ? JSON.stringify(value[column]) : value?.[column] ?? (column === 'value' ? value : '')))];
      } else {
        const separator = /\.tsv$/i.test(file.name) ? '\t' : ',';
        rows = lines.map(line => { const cells = []; let cell = '', quoted = false;
          for (let i = 0; i < line.length; i++) { if (line[i] === '"') { if (quoted && line[i+1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
            else if (line[i] === separator && !quoted) { cells.push(cell); cell = ''; } else cell += line[i]; }
          return [...cells, cell].slice(0, 40); });
      }
      rows.forEach((cells, index) => { const row = node('tr', null, table); cells.forEach(cell => node(index ? 'td' : 'th', String(cell ?? ''), row)); });
      node('p', en('Preview: up to 500 lines and 40 columns', '预览最多 500 行、40 列'), preview); return true;
    }
    if (!/\.(?:txt|md|markdown|csv|json|jsonl|log|js|mjs|cjs|ts|tsx|jsx|css|html?|xml|svg|yaml|yml|toml|py|rs|go|java|c|cpp|h|sh|diff|patch)$/i.test(file.name)) throw new Error('Unsupported file type');
    const output = node('pre', '', preview); let bytes = 0;
    const decoder = new root.TextDecoder(); reader = file.stream().getReader();
    try { while (true) {
      const chunk = await reader.read(); if (disposed || generation !== fileGeneration) return false;
      if (chunk.done) { output.textContent += decoder.decode(); break; }
      bytes += chunk.value.byteLength;
      if (bytes > 2 * 1024 * 1024) { output.textContent += '\n[Preview truncated at 2 MiB]'; await reader.cancel(); break; }
      output.textContent += decoder.decode(chunk.value, { stream: true });
    } } finally { if (generation === fileGeneration) reader = null; }
    return true;
  }
  listen(fileInput, 'change', () => viewFile(fileInput.files?.[0]).catch(fail));
  const wallpaper = section('Optional wallpaper · off by default', '可选壁纸 · 默认关闭');
  const wallInput = node('input', null, wallpaper); wallInput.type = 'file'; wallInput.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime'; wallInput.setAttribute('aria-label', 'Choose wallpaper');
  function clearWallpaper() { wall?.remove(); wall = null; if (wallpaperURL) root.URL.revokeObjectURL(wallpaperURL); wallpaperURL = null; }
  function presetWallpaperActive() {
    if (cfg.theme !== 'fanren') return false;
    const value = root.getComputedStyle?.(doc.documentElement)?.getPropertyValue('--cpv-fanren-bg') || '';
    return value.trim().startsWith('url(');
  }
  listen(wallInput, 'change', () => {
    try {
      const file = wallInput.files?.[0]; if (!file) return;
      if (deny(file.name) || !mediaType(file) || file.size > 64 * 1024 * 1024) throw new Error('Choose an image or video up to 64 MiB');
      clearWallpaper(); wallpaperURL = root.URL.createObjectURL(file); wall = node(mediaType(file) === 'image' ? 'img' : 'video', null, doc.body, 'cp-studio-wallpaper');
      wall.setAttribute('data-codex-prism-owned', ''); wall.setAttribute('aria-hidden', 'true'); wall.src = wallpaperURL;
      if (mediaType(file) === 'video') { wall.muted = true; wall.loop = true; wall.autoplay = cfg.motion !== false; wall.playsInline = true; }
    } catch (e) { fail(e); }
  });
  action(en('Disable wallpaper', '关闭壁纸'), async () => {
    clearWallpaper();
    if (cfg.theme === 'fanren') await patch({ theme: 'obsidian' });
  }, wallpaper);
  const portable = section('Settings transfer', '设置迁移');
  action(en('Export settings', '导出设置'), async () => {
    const data = await invoke('config.export'); if (disposed) return;
    const url = root.URL.createObjectURL(new root.Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = node('a', '', doc.body); link.href = url; link.download = 'prism-settings.json'; link.click(); link.remove(); root.URL.revokeObjectURL(url);
  }, portable);
  const importInput = node('input', null, portable); importInput.type = 'file'; importInput.accept = '.json'; importInput.setAttribute('aria-label', 'Import Prism settings');
  listen(importInput, 'change', async () => {
    try { const file = importInput.files?.[0]; if (!file) return;
      if (deny(file.name) || file.size > 1024 * 1024) throw new Error('Invalid settings file');
      const result = await invoke('config.import', JSON.parse(await file.text()));
      if (disposed) return; cfg = { ...cfg, ...result.config }; syncFields(); onConfig({ ...cfg }); await loadPartitions();
    } catch (e) { fail(e); }
  });
  function setOpen(value) {
    if (disposed || value && cfg.studio === false) return; opened = !!value; panel.hidden = !opened; launch.setAttribute('aria-expanded', String(opened));
    if (opened) { close.focus?.(); refresh().catch(fail); } else launch.focus?.();
  }
  listen(launch, 'click', () => setOpen(!opened));
  listen(panel, 'keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    if (e.key === 'Tab') {
      const all = [...panel.querySelectorAll('button,input,select,textarea,a,[tabindex="0"]')].filter(el => !el.disabled && !el.hidden);
      if (e.shiftKey && doc.activeElement === all[0]) { e.preventDefault(); all.at(-1)?.focus?.(); }
      else if (!e.shiftKey && doc.activeElement === all.at(-1)) { e.preventDefault(); all[0]?.focus?.(); }
    }
  });
  async function refresh() {
    if (disposed || cfg.studio === false) return false;
    const current = ++revision;
    const results = await Promise.allSettled([Promise.resolve(host.getTelemetry?.() || {}), Promise.resolve(host.getModelState?.() || {}), invoke('usage.history', { limit: 32 })]);
    if (disposed || cfg.studio === false || current !== revision) return false;
    telemetry = results[0].status === 'fulfilled' ? results[0].value : {};
    model = results[1].status === 'fulfilled' ? results[1].value : {};
    history = results[2].status === 'fulfilled' ? results[2].value.items : [];
    renderStats(); if (opened) await loadPartitions(); return true;
  }
  let hostRevision = 0;
  function onHost() {
    if (disposed || cfg.studio === false) return;
    const current = ++hostRevision;
    Promise.all([Promise.resolve(host.getTelemetry?.() || {}), Promise.resolve(host.getModelState?.() || {})]).then(([t, m]) => {
      if (disposed || cfg.studio === false || current !== hostRevision) return; telemetry = t; model = m; if (opened) renderStats();
    }).catch(fail);
  }
  function resume() { if (!disposed && cfg.studio !== false && !unsubscribe) unsubscribe = host.subscribe?.(onHost) || null; }
  function pause() { revision++; hostRevision++; unsubscribe?.(); unsubscribe = null; host.filterThreads?.(null); }
  resume();
  const api = {
    open: () => setOpen(true), close: () => setOpen(false), refresh, viewFile,
    update(next = {}) { if (disposed) return; const wasEnabled = cfg.studio !== false; cfg = { ...cfg, ...next }; syncFields(); renderStats();
      if (cfg.studio === false) { setOpen(false); pause(); } else { resume(); if (!wasEnabled) refresh().catch(fail); } launch.hidden = cfg.studio === false; },
    status: () => ({ disposed, open: opened, error, wallpaper: !!wall || presetWallpaperActive(), selectedPartition, samples: history.length,
      contextUsed: telemetry.tokenUsage?.last?.totalTokens ?? null, contextLimit: telemetry.tokenUsage?.modelContextWindow ?? null }),
    dispose() { if (disposed) return; disposed = true; revision++; unsubscribe?.(); for (const off of [...listeners.splice(0), ...threadListeners.splice(0)]) off(); releaseFile(); clearWallpaper();
      host.filterThreads?.(null); panel.remove(); launch.remove(); selectedText = ''; apiKey.value = ''; if (root[key] === api) delete root[key]; },
  };
  collectLabels = false; root[key] = api; syncFields(); launch.hidden = cfg.studio === false; refresh().catch(fail); return api;
}
