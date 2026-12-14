const $ = (selector) => document.querySelector(selector);

const PROVIDERS = [
  { id: 'gemini', label: 'Gemini (Google)', placeholder: 'Clave de Gemini…' },
  { id: 'anthropic', label: 'Claude (Anthropic)', placeholder: 'Clave de Anthropic…' },
  { id: 'groq', label: 'Groq', placeholder: 'Clave de Groq…' },
  { id: 'openrouter', label: 'OpenRouter', placeholder: 'Clave de OpenRouter…' }
];

const state = {
  root: null,
  currentFile: null,
  dirty: false,
  running: false,
  engines: { opencode: null, claudeCode: null },
  settings: {
    engine: 'opencode', opencodeModel: 'opencode/deepseek-v4.1-flash-free', claudeModel: '',
    freeModels: [], savedKeys: {}, vaultSyncEnabled: true, vaultPath: '', vaultDrivePath: '',
    vaultSyncTime: '23:00', lastVaultSyncAt: '', lastVaultSyncResult: ''
  }
};

/* ---------- Navegación ---------- */
function showView(name) {
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  document.querySelectorAll('.view').forEach((view) => {
    view.classList.toggle('active', view.id === `view-${name}`);
  });
}
document.querySelectorAll('.nav-btn').forEach((button) => {
  button.addEventListener('click', () => showView(button.dataset.view));
});

/* ---------- Pestañas de IA (Muse, Gemini, Claude) ---------- */
$('#muse-reload').addEventListener('click', () => {
  const webview = $('#muse-webview');
  if (webview.reload) webview.reload();
});
$('#muse-external').addEventListener('click', () => window.cude.openExternal('https://muse.ai'));
document.querySelectorAll('.reload-btn').forEach((button) => {
  button.addEventListener('click', () => {
    const webview = document.getElementById(button.dataset.target);
    if (webview && webview.reload) webview.reload();
  });
});
document.querySelectorAll('.external-btn').forEach((button) => {
  button.addEventListener('click', () => window.cude.openExternal(button.dataset.url));
});
document.querySelectorAll('.note-btn').forEach((button) => {
  button.addEventListener('click', () => {
    $('#note-source').value = button.dataset.source;
    showView('obsidian');
    $('#note-title').focus();
  });
});

/* ---------- Estado de los motores ---------- */
function currentEngine() {
  return $('#engine-select').value === 'claude-code' ? 'claude-code' : 'opencode';
}

function refreshEngineNote() {
  const engine = currentEngine();
  const status = engine === 'claude-code' ? state.engines.claudeCode : state.engines.opencode;
  const note = $('#engine-note');
  if (status) {
    note.textContent = status.message;
    note.className = `tiny${status.ready ? ' ok' : ' bad'}`;
  }
  const modelInput = $('#model-input');
  if (engine === 'claude-code') {
    modelInput.value = state.settings.claudeModel || '';
    modelInput.placeholder = 'Vacío = modelo por defecto de Claude Code';
    $('#model-note').textContent = 'Claude Code es opcional y necesita tu licencia de Claude. Sin licencia, usa OpenCode.';
  } else {
    modelInput.value = state.settings.opencodeModel || '';
    modelInput.placeholder = 'opencode/deepseek-v4.1-flash-free';
    $('#model-note').textContent = 'Modelos gratuitos de OpenCode incluidos, sin clave (con límites diarios). La lista cambia: escribe el que quieras o elige uno.';
  }
}

async function refreshEngines() {
  const pill = $('#engine-status');
  try {
    state.engines = await window.cude.enginesStatus();
    const oc = state.engines.opencode;
    const cc = state.engines.claudeCode;
    pill.textContent = oc.ready
      ? `OpenCode listo${oc.version ? ` · ${oc.version}` : ''}${cc.ready ? ' · Claude Code detectado' : ''}`
      : 'Falta OpenCode: instálalo en Ajustes';
    pill.className = `status-pill ${oc.ready ? 'ok' : 'bad'}`;
    $('#opencode-status').textContent = `${oc.message}${oc.binary ? ` (${oc.binary})` : ''}`;
    $('#opencode-status').className = `tiny${oc.ready ? ' ok' : ' bad'}`;
    $('#claude-code-status').textContent = `${cc.message}${cc.binary ? ` (${cc.binary})` : ''}`;
    $('#claude-code-status').className = `tiny${cc.ready ? ' ok' : ''}`;
    $('#install-opencode').hidden = oc.ready;
  } catch (error) {
    pill.textContent = 'No se pudieron comprobar los motores';
    pill.className = 'status-pill bad';
  }
  refreshEngineNote();
}
$('#check-again').addEventListener('click', refreshEngines);
$('#engine-select').addEventListener('change', () => {
  refreshEngineNote();
  persistSettings();
});

/* ---------- Instalación de OpenCode ---------- */
window.cude.onInstallOutput(({ text }) => {
  const out = $('#install-out');
  out.hidden = false;
  out.textContent += text;
  out.scrollTop = out.scrollHeight;
});
const IS_WINDOWS = /Win/i.test(navigator.platform || navigator.userAgent || '');
const OPENCODE_INSTALL_CMD = IS_WINDOWS ? 'npm install -g @opencode/cli' : 'curl -fsSL https://opencode.ai/v2/install | bash';
(function adaptPlatformTexts() {
  const cmd = document.querySelector('#opencode-install-cmd');
  if (cmd) cmd.textContent = OPENCODE_INSTALL_CMD;
  const copyBtn = document.querySelector('#copy-opencode-cmd');
  if (copyBtn) copyBtn.dataset.copy = OPENCODE_INSTALL_CMD;
  if (IS_WINDOWS) {
    const vault = document.querySelector('#vault-path');
    if (vault) vault.placeholder = 'C:\\Muse\\Muse';
    const drive = document.querySelector('#vault-drive-path');
    if (drive) drive.placeholder = 'G:\\Mi unidad\\Muse-Boveda-Sync';
    document.querySelectorAll('.platform-name').forEach((el) => { el.textContent = 'Windows'; });
  }
})();

$('#install-opencode').addEventListener('click', async () => {
  const ok = confirm(`Se ejecutará el instalador oficial de OpenCode en tu ordenador:\n\n${OPENCODE_INSTALL_CMD}\n\n¿Seguimos?`);
  if (!ok) return;
  const button = $('#install-opencode');
  button.disabled = true;
  button.textContent = 'Instalando OpenCode…';
  $('#install-out').hidden = false;
  $('#install-out').textContent = '';
  try {
    const result = await window.cude.installOpenCode();
    $('#opencode-status').textContent = result.message;
    $('#opencode-status').className = `tiny${result.ok ? ' ok' : ' bad'}`;
  } catch (error) {
    $('#opencode-status').textContent = String(error.message || error);
    $('#opencode-status').className = 'tiny bad';
  } finally {
    button.disabled = false;
    button.textContent = 'Instalar OpenCode';
    await refreshEngines();
  }
});

/* ---------- Explorador de archivos ---------- */
function renderTree(nodes, container) {
  const ul = document.createElement('ul');
  for (const node of nodes) {
    const li = document.createElement('li');
    const row = document.createElement('div');
    row.className = `node ${node.type}`;
    row.textContent = node.type === 'dir' ? `▸ ${node.name}` : node.name;
    row.title = node.path;
    li.appendChild(row);
    if (node.type === 'dir') {
      const childBox = document.createElement('div');
      childBox.hidden = true;
      renderTree(node.children || [], childBox);
      li.appendChild(childBox);
      row.addEventListener('click', () => {
        childBox.hidden = !childBox.hidden;
        row.textContent = `${childBox.hidden ? '▸' : '▾'} ${node.name}`;
      });
    } else {
      row.addEventListener('click', () => openFile(node.path, row));
    }
    ul.appendChild(li);
  }
  container.appendChild(ul);
}

async function refreshTree() {
  const tree = $('#tree');
  tree.innerHTML = '';
  if (!state.root) {
    tree.innerHTML = '<p class="empty">Todavía no hay carpeta abierta.</p>';
    return;
  }
  const nodes = await window.cude.listTree(state.root);
  if (!nodes.length) {
    tree.innerHTML = '<p class="empty">Carpeta vacía. Pídele a Cude que cree el primer archivo.</p>';
    return;
  }
  renderTree(nodes, tree);
}

$('#open-folder').addEventListener('click', async () => {
  const folder = await window.cude.openFolder();
  if (!folder) return;
  state.root = folder;
  $('#project-label').textContent = folder;
  await refreshTree();
  logAgent('system', `Proyecto abierto: ${folder}\n`);
});

/* ---------- Editor ---------- */
async function openFile(file, row) {
  if (state.dirty && !confirm('Tienes cambios sin guardar. ¿Descartarlos?')) return;
  try {
    const result = await window.cude.readFile(state.root, file);
    state.currentFile = result.path;
    state.dirty = false;
    $('#editor').value = result.content;
    $('#editor-file').textContent = result.path.split(/[\\/]/).pop();
    $('#editor-dirty').hidden = true;
    $('#save-file').disabled = false;
    document.querySelectorAll('.tree .node.selected').forEach((n) => n.classList.remove('selected'));
    if (row) row.classList.add('selected');
  } catch (error) {
    alert(error.message || error);
  }
}

$('#editor').addEventListener('input', () => {
  if (!state.currentFile) return;
  state.dirty = true;
  $('#editor-dirty').hidden = false;
});

async function saveFile() {
  if (!state.currentFile) return;
  await window.cude.writeFile(state.root, state.currentFile, $('#editor').value);
  state.dirty = false;
  $('#editor-dirty').hidden = true;
}
$('#save-file').addEventListener('click', saveFile);
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    saveFile();
  }
});

/* ---------- Terminal del proyecto ---------- */
function printTerminal(text) {
  const out = $('#terminal-out');
  out.textContent += text;
  out.scrollTop = out.scrollHeight;
}
$('#terminal-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#terminal-input');
  const command = input.value.trim();
  if (!command) return;
  if (!state.root) { printTerminal('Abre primero la carpeta de un proyecto.\n'); return; }
  input.value = '';
  printTerminal(`$ ${command}\n`);
  const result = await window.cude.runShell(state.root, command);
  printTerminal(`${result.output || ''}${result.output && result.output.endsWith('\n') ? '' : '\n'}`);
});

$('#git-info').addEventListener('click', async () => {
  if (!state.root) { alert('Abre primero la carpeta de un proyecto.'); return; }
  const result = await window.cude.gitInfo(state.root);
  printTerminal(`$ git status\n${result.output}\n`);
});

/* ---------- Cude: OpenCode / Claude Code ---------- */
function logAgent(kind, text) {
  const log = $('#agent-log');
  const empty = log.querySelector('.empty');
  if (empty) empty.remove();
  const last = log.lastElementChild;
  if (last && last.dataset.kind === kind && kind !== 'user') {
    last.textContent += text;
  } else {
    const div = document.createElement('div');
    div.className = `msg ${kind}`;
    div.dataset.kind = kind;
    div.textContent = text;
    log.appendChild(div);
  }
  log.scrollTop = log.scrollHeight;
}

window.cude.onCudeOutput(({ kind, text }) => logAgent(kind, text));

async function runCude() {
  if (state.running) return;
  const prompt = $('#agent-prompt').value.trim();
  if (!state.root) { alert('Primero abre la carpeta de un proyecto.'); return; }
  if (!prompt) { alert('Escribe qué quieres que haga Cude.'); return; }
  const engine = currentEngine();
  const model = $('#model-input').value.trim();
  if (engine === 'opencode' && model) state.settings.opencodeModel = model;
  if (engine === 'claude-code') state.settings.claudeModel = model;
  state.running = true;
  $('#run-cude').hidden = true;
  $('#stop-cude').hidden = false;
  logAgent('user', prompt);
  try {
    await persistSettings();
    const result = await window.cude.runCude({
      root: state.root,
      prompt,
      engine,
      model,
      allowWrite: $('#allow-write').checked
    });
    if (result.ok) $('#agent-prompt').value = '';
    await refreshTree();
    if (state.currentFile && !state.dirty) {
      try {
        const fresh = await window.cude.readFile(state.root, state.currentFile);
        $('#editor').value = fresh.content;
      } catch { /* el archivo pudo desaparecer */ }
    }
  } catch (error) {
    logAgent('stderr', `\n${error.message || error}\n`);
  } finally {
    state.running = false;
    $('#run-cude').hidden = false;
    $('#stop-cude').hidden = true;
  }
}
$('#run-cude').addEventListener('click', runCude);
$('#stop-cude').addEventListener('click', () => window.cude.stopCude());
$('#agent-prompt').addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') runCude();
});
document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    $('#agent-prompt').value = chip.dataset.prompt;
    $('#agent-prompt').focus();
  });
});

/* ---------- Obsidian: nota rápida ---------- */
$('#save-note').addEventListener('click', async () => {
  const status = $('#note-status');
  const result = await window.cude.saveQuickNote({
    source: $('#note-source').value,
    title: $('#note-title').value.trim(),
    text: $('#note-text').value.trim()
  });
  status.textContent = result.message;
  status.className = `tiny${result.ok ? ' ok' : ' bad'}`;
  if (result.ok) {
    $('#note-title').value = '';
    $('#note-text').value = '';
  }
});

/* ---------- Ajustes y bóveda ---------- */
function formatVaultDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function showVaultStatus(payload = {}) {
  const status = $('#vault-status');
  if (!status) return;
  const last = formatVaultDate(payload.lastVaultSyncAt || state.settings.lastVaultSyncAt);
  const message = payload.message || payload.lastVaultSyncResult || state.settings.lastVaultSyncResult || '';
  const parts = [];
  if (last) parts.push(`Última sincronización correcta: ${last}.`);
  if (message) parts.push(message);
  if (payload.lastVaultSyncBackupPath || state.settings.lastVaultSyncBackupPath) {
    parts.push(`Copia de seguridad: ${payload.lastVaultSyncBackupPath || state.settings.lastVaultSyncBackupPath}`);
  }
  status.textContent = parts.join(' ') || 'Todavía no se ha sincronizado desde Cude.';
  status.className = `tiny${payload.ok === false ? ' bad' : (last || payload.ok ? ' ok' : '')}`;
  const button = $('#sync-vault-now');
  if (button) button.disabled = Boolean(payload.running || payload.vaultSyncRunning);
}

function renderKeyGrid() {
  const grid = $('#key-grid');
  grid.innerHTML = '';
  for (const provider of PROVIDERS) {
    const row = document.createElement('div');
    row.className = 'key-row';
    const saved = Boolean(state.settings.savedKeys && state.settings.savedKeys[provider.id]);
    row.innerHTML = `
      <span class="key-label">${provider.label}</span>
      <input type="password" id="key-${provider.id}" placeholder="${saved ? 'Clave guardada (cifrada). Escribe otra para cambiarla' : provider.placeholder}" autocomplete="off">
      <button class="btn ghost" data-clear-key="${provider.id}" ${saved ? '' : 'disabled'}>Borrar</button>`;
    grid.appendChild(row);
  }
  grid.querySelectorAll('[data-clear-key]').forEach((button) => {
    button.addEventListener('click', async () => {
      const result = await persistSettings({ clearProviderKeys: [button.dataset.clearKey] });
      state.settings.savedKeys = result.savedKeys || state.settings.savedKeys;
      renderKeyGrid();
      $('#key-status').textContent = 'Clave borrada. OpenCode seguirá con los modelos gratuitos o con las demás claves.';
    });
  });
}

function applySettings(settings) {
  state.settings = { ...state.settings, ...settings };
  $('#engine-select').value = settings.engine || 'opencode';
  $('#default-model').value = settings.opencodeModel || '';
  $('#claude-model').value = settings.claudeModel || '';
  const list = $('#model-list');
  list.innerHTML = '';
  const models = [...(settings.freeModels || []),
    'google/gemini-2.5-flash', 'anthropic/claude-sonnet-4-5',
    'groq/llama-3.3-70b-versatile', 'openrouter/auto'];
  for (const model of models) {
    const option = document.createElement('option');
    option.value = model;
    list.appendChild(option);
  }
  $('#vault-sync-enabled').checked = settings.vaultSyncEnabled !== false;
  $('#vault-path').value = settings.vaultPath || '';
  $('#vault-drive-path').value = settings.vaultDrivePath || '';
  $('#vault-sync-time').value = settings.vaultSyncTime || '23:00';
  renderKeyGrid();
  showVaultStatus(settings.lastVaultSyncStatus || settings);
  refreshEngineNote();
}

async function loadSettings() {
  applySettings(await window.cude.getSettings());
}

async function persistSettings(extra = {}) {
  const providerKeys = {};
  for (const provider of PROVIDERS) {
    const input = document.getElementById(`key-${provider.id}`);
    if (input && input.value.trim()) providerKeys[provider.id] = input.value.trim();
  }
  const result = await window.cude.saveSettings({
    engine: currentEngine(),
    opencodeModel: ($('#default-model').value.trim() || state.settings.opencodeModel),
    claudeModel: $('#claude-model').value.trim(),
    providerKeys,
    vaultSyncEnabled: $('#vault-sync-enabled').checked,
    vaultPath: $('#vault-path').value.trim(),
    vaultDrivePath: $('#vault-drive-path').value.trim(),
    vaultSyncTime: $('#vault-sync-time').value || '23:00',
    ...extra
  });
  state.settings = { ...state.settings, ...result };
  for (const provider of PROVIDERS) {
    const input = document.getElementById(`key-${provider.id}`);
    if (input) input.value = '';
  }
  return result;
}

$('#save-settings').addEventListener('click', async () => {
  try {
    const result = await persistSettings();
    state.settings.savedKeys = result.savedKeys || state.settings.savedKeys;
    renderKeyGrid();
    $('#save-status').textContent = 'Ajustes guardados. Las claves quedan cifradas en tu ordenador.';
    $('#save-status').className = 'tiny ok';
  } catch (error) {
    $('#save-status').textContent = String(error.message || error);
    $('#save-status').className = 'tiny bad';
  }
});
$('#pick-vault-path').addEventListener('click', async () => {
  const folder = await window.cude.pickVaultFolder('vault');
  if (folder) $('#vault-path').value = folder;
});
$('#pick-drive-folder').addEventListener('click', async () => {
  const folder = await window.cude.pickVaultFolder('drive');
  if (folder) $('#vault-drive-path').value = folder;
});
$('#pick-drive-zip').addEventListener('click', async () => {
  const zip = await window.cude.pickVaultZip();
  if (zip) $('#vault-drive-path').value = zip;
});
$('#save-vault-settings').addEventListener('click', async () => {
  await persistSettings();
  showVaultStatus({ ok: true, message: 'Ajustes de la bóveda guardados. Las sesiones y notas de Cude se guardarán en esta bóveda.' });
});
$('#sync-vault-now').addEventListener('click', async () => {
  await persistSettings();
  showVaultStatus({ ok: true, running: true, message: 'Sincronizando la bóveda ahora…' });
  const result = await window.cude.syncVaultNow();
  state.settings = { ...state.settings, ...result };
  showVaultStatus(result);
});
window.cude.onVaultSyncStatus((payload) => {
  state.settings = { ...state.settings, ...payload };
  showVaultStatus(payload);
});

document.querySelectorAll('[data-copy]').forEach((button) => {
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(button.dataset.copy);
    const original = button.textContent;
    button.textContent = '¡Copiado!';
    setTimeout(() => { button.textContent = original; }, 1500);
  });
});

loadSettings();
refreshEngines();
