const { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { isSyncDue, parseSyncTime, syncVault } = require('./vault-sync');
const core = require('./cude-core');

let mainWindow = null;
let cudeProcess = null;
let vaultSyncRunning = false;
let vaultSyncTimer = null;
let vaultSyncRetryAt = 0;
let lastVaultSyncStatus = null;

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', '.next', 'dist', 'build', 'out', 'target',
  '__pycache__', '.venv', 'venv', '.idea', '.vscode', 'Pods', 'DerivedData'
]);
const TEXT_EXTENSIONS = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.json', '.html', '.css', '.scss',
  '.py', '.lua', '.luau', '.md', '.txt', '.yml', '.yaml', '.toml', '.xml', '.svg',
  '.sh', '.zsh', '.bash', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.h',
  '.cpp', '.hpp', '.cs', '.php', '.sql', '.env', '.gitignore', '.rbxlx'
]);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TREE_ENTRIES = 4000;

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

const DEFAULT_SETTINGS = {
  engine: 'opencode',
  opencodeModel: core.DEFAULT_OPENCODE_MODEL,
  claudeModel: '',
  providerKeysEncrypted: {},
  vaultSyncEnabled: true,
  vaultPath: '',
  vaultDrivePath: '',
  vaultSyncTime: '23:00',
  lastVaultSyncAt: '',
  lastVaultSyncZipMtimeMs: 0,
  lastVaultSyncResult: '',
  lastVaultSyncBackupPath: ''
};

function normalizeSettings(raw = {}) {
  const settings = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  settings.engine = core.normalizeEngine(settings.engine);
  settings.opencodeModel = String(settings.opencodeModel || core.DEFAULT_OPENCODE_MODEL);
  settings.claudeModel = String(settings.claudeModel || '');
  settings.providerKeysEncrypted = (settings.providerKeysEncrypted && typeof settings.providerKeysEncrypted === 'object')
    ? settings.providerKeysEncrypted : {};
  // Migración v1: fuera el motor anterior y su clave; no se conserva nada de eso.
  delete settings.model; delete settings.effort; delete settings.contributorMode; delete settings.apiKeyEncrypted;
  settings.vaultSyncEnabled = settings.vaultSyncEnabled !== false;
  settings.vaultPath = String(settings.vaultPath || '');
  settings.vaultDrivePath = String(settings.vaultDrivePath || '');
  settings.vaultSyncTime = parseSyncTime(settings.vaultSyncTime).label;
  settings.lastVaultSyncAt = String(settings.lastVaultSyncAt || '');
  settings.lastVaultSyncZipMtimeMs = Number(settings.lastVaultSyncZipMtimeMs || 0);
  settings.lastVaultSyncResult = String(settings.lastVaultSyncResult || '');
  settings.lastVaultSyncBackupPath = String(settings.lastVaultSyncBackupPath || '');
  return settings;
}

function readSettings() {
  try {
    return normalizeSettings(JSON.parse(fs.readFileSync(settingsPath(), 'utf8')));
  } catch {
    return normalizeSettings();
  }
}

function writeSettings(settings) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(normalizeSettings(settings), null, 2), { mode: 0o600 });
}

function decryptProviderKeys(settings) {
  const keys = {};
  for (const provider of core.PROVIDERS) {
    const encrypted = settings.providerKeysEncrypted && settings.providerKeysEncrypted[provider];
    if (!encrypted) continue;
    try {
      if (safeStorage.isEncryptionAvailable()) {
        keys[provider] = safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
      }
    } catch { /* clave no legible: se ignora, los modelos gratuitos siguen */ }
  }
  return keys;
}

function assertInsideWorkspace(root, target) {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new Error('Ruta fuera de la carpeta del proyecto.');
  }
  return resolvedTarget;
}

async function buildTree(root, dir, depth, counter) {
  if (depth > 8 || counter.count >= MAX_TREE_ENTRIES) return [];
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  entries.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name, 'es');
  });
  const nodes = [];
  for (const entry of entries) {
    if (counter.count >= MAX_TREE_ENTRIES) break;
    if (entry.name.startsWith('.') && entry.name !== '.env' && entry.name !== '.gitignore') continue;
    if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    counter.count += 1;
    if (entry.isDirectory()) {
      nodes.push({
        name: entry.name, path: full, type: 'dir',
        children: await buildTree(root, full, depth + 1, counter)
      });
    } else if (entry.isFile()) {
      nodes.push({ name: entry.name, path: full, type: 'file' });
    }
  }
  return nodes;
}

function binaryCandidates(name) {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const knownWin = {
      opencode: [
        process.env.OPENCODE_BIN,
        path.join(home, '.opencode', 'bin', 'opencode.exe'),
        path.join(appData, 'npm', 'opencode.cmd'),
        path.join(localAppData, 'Programs', 'opencode', 'opencode.exe'),
        path.join(home, 'scoop', 'shims', 'opencode.exe')
      ],
      claude: [
        process.env.CLAUDE_BIN,
        path.join(home, '.local', 'bin', 'claude.exe'),
        path.join(appData, 'npm', 'claude.cmd'),
        path.join(home, 'scoop', 'shims', 'claude.exe')
      ]
    }[name] || [];
    return knownWin.filter(Boolean);
  }
  const known = {
    opencode: [process.env.OPENCODE_BIN, path.join(home, '.opencode', 'bin', 'opencode')],
    claude: [process.env.CLAUDE_BIN, path.join(home, '.local', 'bin', 'claude'), path.join(home, '.claude', 'local', 'claude')]
  }[name] || [];
  return [...known, `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`].filter(Boolean);
}

/* En Windows, los lanzadores .cmd/.bat de npm no se pueden ejecutar
   directamente con spawn: hay que pasar por cmd.exe con los argumentos
   entrecomillados. */
function quoteWinArg(arg) {
  const text = String(arg);
  if (!/[\s"&|<>^%]/.test(text)) return text;
  return '"' + text.replace(/"/g, '\\"') + '"';
}

function spawnBinary(binary, args, options = {}) {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(binary)) {
    const line = [quoteWinArg(binary), ...args.map(quoteWinArg)].join(' ');
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line], options);
  }
  if (process.platform === 'win32' && !/[\\/]/.test(binary)) {
    // Nombre suelto (opencode, claude, git): que lo resuelva el PATH de Windows.
    const line = [binary, ...args.map(quoteWinArg)].join(' ');
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line], options);
  }
  return spawn(binary, args, options);
}

function findBinary(name) {
  for (const candidate of binaryCandidates(name)) {
    try { fs.accessSync(candidate, fs.constants.X_OK); return candidate; } catch { /* sigue */ }
  }
  return name; // último recurso: que lo resuelva el PATH
}

async function detectEngine(engine) {
  const id = core.normalizeEngine(engine);
  const binary = findBinary(id === 'claude-code' ? 'claude' : 'opencode');
  const result = await execFilePromise(binary, ['--version'], { timeout: 8000 });
  return core.engineState(id, {
    installed: result.ok,
    binary,
    version: (result.stdout || result.stderr).trim().split('\n')[0] || ''
  });
}

function execFilePromise(file, args, options = {}) {
  return new Promise((resolve) => {
    const needsShell = process.platform === 'win32' && (/\.(cmd|bat)$/i.test(file) || !/[\\/]/.test(file));
    const run = needsShell
      ? (cb) => {
          const line = [quoteWinArg(file), ...args.map(quoteWinArg)].join(' ');
          execFile(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line],
            { timeout: 15000, maxBuffer: 4 * 1024 * 1024, ...options }, cb);
        }
      : (cb) => execFile(file, args, { timeout: 15000, maxBuffer: 4 * 1024 * 1024, ...options }, cb);
    run((error, stdout, stderr) => {
      resolve({
        ok: !error,
        code: error && typeof error.code === 'number' ? error.code : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
        error: error ? error.message : ''
      });
    });
  });
}

function publicVaultSettings(settings = readSettings()) {
  return {
    vaultSyncEnabled: settings.vaultSyncEnabled,
    vaultPath: settings.vaultPath,
    vaultDrivePath: settings.vaultDrivePath,
    vaultSyncTime: settings.vaultSyncTime,
    lastVaultSyncAt: settings.lastVaultSyncAt,
    lastVaultSyncResult: settings.lastVaultSyncResult,
    lastVaultSyncBackupPath: settings.lastVaultSyncBackupPath,
    vaultSyncRunning
  };
}

function emitVaultSyncStatus(status) {
  lastVaultSyncStatus = { ...status, at: new Date().toISOString() };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('vault:syncStatus', lastVaultSyncStatus);
  }
}

async function runVaultSync({ force = false, reason = 'manual' } = {}) {
  if (vaultSyncRunning) {
    return { ok: false, skipped: true, message: 'La sincronización de la bóveda ya está en marcha.' };
  }
  const settings = readSettings();
  if (!settings.vaultPath || !settings.vaultDrivePath) {
    const message = 'Configura en Ajustes la carpeta de tu bóveda y la carpeta de Google Drive.';
    emitVaultSyncStatus({ ok: false, reason, message, ...publicVaultSettings(settings) });
    return { ok: false, skipped: true, message };
  }

  vaultSyncRunning = true;
  emitVaultSyncStatus({
    ok: true,
    running: true,
    reason,
    message: reason === 'manual' ? 'Sincronizando la bóveda ahora…' : 'Es la hora: recogiendo la bóveda actualizada de Drive…',
    ...publicVaultSettings(settings)
  });
  try {
    const result = await syncVault({
      vaultPath: settings.vaultPath,
      drivePath: settings.vaultDrivePath,
      force,
      lastZipMtimeMs: settings.lastVaultSyncZipMtimeMs
    });
    const next = readSettings();
    if (!result.skipped) {
      next.lastVaultSyncAt = result.syncedAt;
      next.lastVaultSyncZipMtimeMs = result.zipMtimeMs;
      next.lastVaultSyncBackupPath = result.backupPath || '';
    }
    next.lastVaultSyncResult = result.message;
    writeSettings(next);
    vaultSyncRetryAt = 0;
    const payload = { ...result, reason, ...publicVaultSettings(next) };
    emitVaultSyncStatus(payload);
    return payload;
  } catch (error) {
    const next = readSettings();
    next.lastVaultSyncResult = `Error: ${error.message || error}`;
    writeSettings(next);
    // Si Drive aún no ha descargado el zip, reintentamos en 10 minutos
    // sin machacar el disco cada medio minuto.
    vaultSyncRetryAt = Date.now() + 10 * 60 * 1000;
    const payload = { ok: false, reason, message: next.lastVaultSyncResult, ...publicVaultSettings(next) };
    emitVaultSyncStatus(payload);
    return payload;
  } finally {
    vaultSyncRunning = false;
  }
}

async function checkVaultSyncSchedule(reason = 'temporizador') {
  const settings = readSettings();
  if (!settings.vaultSyncEnabled || !settings.vaultPath || !settings.vaultDrivePath) return;
  if (vaultSyncRunning || Date.now() < vaultSyncRetryAt) return;
  if (!isSyncDue(new Date(), settings.vaultSyncTime, settings.lastVaultSyncAt)) return;
  await runVaultSync({ force: false, reason });
}

function startVaultSyncTimer() {
  if (vaultSyncTimer) clearInterval(vaultSyncTimer);
  // Al abrir: si ya pasó la hora y hoy aún no se sincronizó, se recoge ahora.
  setTimeout(() => { checkVaultSyncSchedule('al-abrir'); }, 2500);
  vaultSyncTimer = setInterval(() => { checkVaultSyncSchedule('temporizador'); }, 30000);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: 'Muse Desktop — Cude',
    backgroundColor: '#101014',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: true
    }
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  createWindow();
  startVaultSyncTimer();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('folder:open', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Elige la carpeta de tu proyecto',
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('tree:list', async (_event, root) => {
  if (!root) return [];
  const counter = { count: 0 };
  return buildTree(root, root, 0, counter);
});

ipcMain.handle('file:read', async (_event, root, file) => {
  const target = assertInsideWorkspace(root, file);
  const stat = await fsp.stat(target);
  if (!stat.isFile()) throw new Error('Eso no es un archivo.');
  if (stat.size > MAX_FILE_BYTES) throw new Error('Archivo demasiado grande para el editor (máx. 2 MB).');
  const ext = path.extname(target).toLowerCase();
  const base = path.basename(target);
  if (!TEXT_EXTENSIONS.has(ext) && !['Dockerfile', 'Makefile', 'LICENSE', 'README'].includes(base)) {
    throw new Error('Este tipo de archivo no se puede editar aquí, pero Cude sí puede trabajar con él.');
  }
  return { path: target, content: await fsp.readFile(target, 'utf8') };
});

ipcMain.handle('file:write', async (_event, root, file, content) => {
  const target = assertInsideWorkspace(root, file);
  await fsp.writeFile(target, String(content), 'utf8');
  return { ok: true, path: target };
});


ipcMain.handle('engines:status', async () => ({
  opencode: await detectEngine('opencode'),
  claudeCode: await detectEngine('claude-code')
}));

let installProcess = null;
ipcMain.handle('opencode:install', async (event) => {
  if (installProcess) return { ok: false, message: 'La instalación de OpenCode ya está en marcha.' };
  const isWin = process.platform === 'win32';
  const command = isWin ? 'npm install -g @opencode/cli' : 'curl -fsSL https://opencode.ai/v2/install | bash';
  return new Promise((resolve) => {
    const send = (text) => {
      if (!event.sender.isDestroyed()) event.sender.send('opencode:installOutput', { text });
    };
    send(`$ ${command}
`);
    installProcess = isWin
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command], { env: process.env })
      : spawn('/bin/bash', ['-lc', command], { env: process.env });
    installProcess.stdout.on('data', (chunk) => send(chunk.toString()));
    installProcess.stderr.on('data', (chunk) => send(chunk.toString()));
    installProcess.on('error', (error) => {
      installProcess = null;
      resolve({ ok: false, message: `No se pudo instalar OpenCode: ${error.message}` });
    });
    installProcess.on('close', async (code) => {
      installProcess = null;
      const status = await detectEngine('opencode');
      resolve({
        ok: code === 0 && status.installed,
        code,
        status,
        message: status.installed
          ? 'OpenCode instalado y listo. Ya puedes pedirle cosas en Cude, con modelos gratuitos y sin clave.'
          : 'La instalación terminó pero aún no se detecta OpenCode. Cierra y abre Cude, o instala desde la Terminal con el comando de Ajustes.'
      });
    });
  });
});

async function changedFiles(root) {
  const result = await execFilePromise('git', ['-C', root, 'status', '--porcelain'], { timeout: 8000 });
  if (!result.ok) return [];
  return result.stdout.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 200);
}

ipcMain.handle('cude:run', async (event, options) => {
  if (cudeProcess) throw new Error('Cude ya está trabajando. Espera a que termine o pulsa Detener.');
  const { root, prompt, allowWrite } = options || {};
  if (!root) throw new Error('Primero abre la carpeta de un proyecto.');
  if (!prompt || !String(prompt).trim()) throw new Error('Escribe qué quieres que haga Cude.');

  const settings = readSettings();
  const engine = core.normalizeEngine(options.engine || settings.engine);
  const model = engine === 'claude-code'
    ? String(options.model != null ? options.model : settings.claudeModel || '').trim()
    : String(options.model || settings.opencodeModel || core.DEFAULT_OPENCODE_MODEL).trim();
  const status = await detectEngine(engine);
  if (!status.installed) {
    throw new Error(engine === 'claude-code'
      ? 'Claude Code no está instalado o no tienes licencia todavía. Es opcional: cambia el motor a OpenCode y sigue trabajando.'
      : 'OpenCode no está instalado todavía. Ve a Ajustes y pulsa «Instalar OpenCode» (instalador oficial), luego vuelve aquí.');
  }
  const keys = decryptProviderKeys(settings);
  const args = core.buildEngineArgs({ engine, prompt, model, allowWrite: Boolean(allowWrite) });
  const env = { ...process.env, ...core.providerEnv(keys) };
  const startedAt = new Date();

  return new Promise((resolve) => {
    let output = '';
    const send = (kind, text) => {
      output += text;
      if (!event.sender.isDestroyed()) event.sender.send('cude:output', { kind, text });
    };
    const shownArgs = args.slice(0, -1).join(' ');
    send('system', `$ ${engine === 'claude-code' ? 'claude' : 'opencode'} ${shownArgs} "<tu petición>"
`);
    cudeProcess = spawnBinary(status.binary, args, { cwd: root, env });
    cudeProcess.stdout.on('data', (chunk) => send('stdout', chunk.toString()));
    cudeProcess.stderr.on('data', (chunk) => send('stderr', chunk.toString()));
    let finished = false;
    const finish = async (code, spawnError) => {
      if (finished) return;
      finished = true;
      cudeProcess = null;
      if (spawnError) {
        send('stderr', `
No se pudo arrancar ${status.label}: ${spawnError.message}
`);
      }
      send('system', `
— Cude terminó (código ${code}) —
`);
      let note = { ok: false, skipped: true, message: '' };
      try {
        note = await core.writeSessionNote({
          vaultPath: settings.vaultPath,
          date: startedAt,
          engine,
          model: model || '(por defecto del motor)',
          project: root,
          prompt: String(prompt),
          output,
          exitCode: code,
          changedFiles: await changedFiles(root),
          secretValues: Object.values(keys)
        });
      } catch (error) {
        note = { ok: false, message: `No se pudo guardar la sesión en Obsidian: ${error.message || error}` };
      }
      if (note.message) send('system', `${note.message}\n`);
      resolve({ ok: code === 0, code, output, engine, model, notePath: note.path || '', noteMessage: note.message || '' });
    };
    cudeProcess.on('error', (error) => finish(-1, error));
    cudeProcess.on('close', (code) => finish(code == null ? -1 : code));
  });
});

ipcMain.handle('cude:stop', async () => {
  if (!cudeProcess) return { ok: false };
  cudeProcess.kill('SIGTERM');
  return { ok: true };
});

ipcMain.handle('shell:run', async (_event, root, command) => {
  if (!root) throw new Error('Primero abre la carpeta de un proyecto.');
  if (!command || !String(command).trim()) throw new Error('Escribe un comando.');
  return new Promise((resolve) => {
    const child = spawn(String(command), { cwd: root, shell: true, env: process.env });
    let output = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), 120000);
    child.stdout.on('data', (chunk) => { output += chunk.toString(); });
    child.stderr.on('data', (chunk) => { output += chunk.toString(); });
    child.on('error', (error) => { clearTimeout(timer); resolve({ ok: false, code: -1, output: error.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, code, output }); });
  });
});

ipcMain.handle('git:info', async (_event, root) => {
  if (!root) return { ok: false, output: 'Abre primero una carpeta.' };
  const status = await execFilePromise('git', ['-C', root, 'status', '--short', '--branch']);
  if (!status.ok) return { ok: false, output: 'Esta carpeta no es un repositorio git (o git no está instalado).' };
  const diff = await execFilePromise('git', ['-C', root, 'diff', '--stat']);
  return { ok: true, output: `${status.stdout}\n${diff.stdout}`.trim() };
});

ipcMain.handle('settings:get', async () => {
  const settings = readSettings();
  const savedKeys = {};
  for (const provider of core.PROVIDERS) {
    savedKeys[provider] = Boolean(settings.providerKeysEncrypted && settings.providerKeysEncrypted[provider]);
  }
  return {
    engine: settings.engine,
    opencodeModel: settings.opencodeModel,
    claudeModel: settings.claudeModel,
    freeModels: core.FREE_OPENCODE_MODELS,
    savedKeys,
    ...publicVaultSettings(settings),
    lastVaultSyncStatus
  };
});

ipcMain.handle('settings:save', async (_event, incoming = {}) => {
  const current = readSettings();
  const next = {
    ...current,
    engine: incoming.engine ? core.normalizeEngine(incoming.engine) : current.engine,
    opencodeModel: typeof incoming.opencodeModel === 'string' && incoming.opencodeModel.trim()
      ? incoming.opencodeModel.trim() : current.opencodeModel,
    claudeModel: typeof incoming.claudeModel === 'string' ? incoming.claudeModel.trim() : current.claudeModel,
    providerKeysEncrypted: { ...(current.providerKeysEncrypted || {}) },
    vaultSyncEnabled: typeof incoming.vaultSyncEnabled === 'boolean' ? incoming.vaultSyncEnabled : current.vaultSyncEnabled,
    vaultPath: typeof incoming.vaultPath === 'string' ? incoming.vaultPath.trim() : current.vaultPath,
    vaultDrivePath: typeof incoming.vaultDrivePath === 'string' ? incoming.vaultDrivePath.trim() : current.vaultDrivePath,
    vaultSyncTime: typeof incoming.vaultSyncTime === 'string' ? parseSyncTime(incoming.vaultSyncTime).label : current.vaultSyncTime
  };
  if (incoming.providerKeys && typeof incoming.providerKeys === 'object') {
    for (const provider of core.PROVIDERS) {
      const value = incoming.providerKeys[provider];
      if (typeof value === 'string' && value.trim()) {
        if (!safeStorage.isEncryptionAvailable()) {
          throw new Error('El sistema no dejó cifrar la clave en este equipo. Puedes seguir con los modelos gratuitos de OpenCode, sin clave.');
        }
        next.providerKeysEncrypted[provider] = safeStorage.encryptString(value.trim()).toString('base64');
      }
    }
  }
  if (Array.isArray(incoming.clearProviderKeys)) {
    for (const provider of incoming.clearProviderKeys) {
      if (core.PROVIDERS.includes(provider)) delete next.providerKeysEncrypted[provider];
    }
  }
  writeSettings(next);
  vaultSyncRetryAt = 0;
  setTimeout(() => { checkVaultSyncSchedule('ajustes'); }, 500);
  const savedKeys = {};
  for (const provider of core.PROVIDERS) savedKeys[provider] = Boolean(next.providerKeysEncrypted[provider]);
  return {
    ok: true, engine: next.engine, opencodeModel: next.opencodeModel,
    claudeModel: next.claudeModel, savedKeys, ...publicVaultSettings(next)
  };
});

ipcMain.handle('obsidian:quickNote', async (_event, note = {}) => {
  const settings = readSettings();
  const keys = decryptProviderKeys(settings);
  try {
    return await core.writeQuickNote({
      vaultPath: settings.vaultPath,
      source: ['Muse', 'Gemini', 'Claude', 'Cude'].includes(note.source) ? note.source : 'Muse',
      title: note.title,
      text: note.text,
      secretValues: Object.values(keys)
    });
  } catch (error) {
    return { ok: false, message: `No se pudo guardar la nota en Obsidian: ${error.message || error}` };
  }
});

ipcMain.handle('vault:pickFolder', async (_event, kind) => {
  const titles = {
    vault: 'Elige la carpeta de tu bóveda local de Obsidian',
    drive: 'Elige la carpeta Muse-Boveda-Sync de Google Drive'
  };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: titles[kind] || 'Elige una carpeta',
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('vault:pickZip', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Elige Muse-boveda-actualizada.zip en Google Drive',
    properties: ['openFile'],
    filters: [{ name: 'Zip de la bóveda', extensions: ['zip'] }]
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('vault:syncNow', async () => runVaultSync({ force: true, reason: 'manual' }));

ipcMain.handle('vault:status', async () => ({
  ...publicVaultSettings(),
  lastVaultSyncStatus
}));

ipcMain.handle('shell:openExternal', async (_event, url) => {
  if (!/^https:\/\//.test(String(url))) throw new Error('Enlace no permitido.');
  await shell.openExternal(String(url));
  return { ok: true };
});
