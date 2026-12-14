const { execFile } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const ZIP_NAME = 'Muse-boveda-actualizada.zip';
const VAULT_MARKERS = ['00_obsidian', '01-Roblox', '02-Museiavideosmaker', '03-Herramientas-IA', '04-Archivo'];

function pad(number) {
  return String(number).padStart(2, '0');
}

function backupStamp(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function parseSyncTime(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
  if (!match) return { hours: 23, minutes: 0, label: '23:00' };
  return { hours: Number(match[1]), minutes: Number(match[2]), label: `${match[1]}:${match[2]}` };
}

function mostRecentScheduledInstant(now, syncTime) {
  const { hours, minutes } = parseSyncTime(syncTime);
  const scheduled = new Date(now);
  scheduled.setHours(hours, minutes, 0, 0);
  if (scheduled > now) scheduled.setDate(scheduled.getDate() - 1);
  return scheduled;
}

function isSyncDue(now, syncTime, lastSuccessAt) {
  const scheduled = mostRecentScheduledInstant(now, syncTime);
  const last = lastSuccessAt ? new Date(lastSuccessAt) : null;
  return !last || Number.isNaN(last.getTime()) || last < scheduled;
}

function execFilePromise(file, args, options = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 10 * 60 * 1000, maxBuffer: 16 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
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

async function pathStat(target) {
  try {
    return await fsp.stat(target);
  } catch {
    return null;
  }
}

async function resolveZipPath(drivePath) {
  if (!drivePath || !String(drivePath).trim()) {
    throw new Error('Elige primero la carpeta de Google Drive donde llega el zip de la bóveda.');
  }
  const selected = path.resolve(String(drivePath).trim());
  const stat = await pathStat(selected);
  if (!stat) throw new Error(`No se encuentra la ruta de Google Drive: ${selected}`);
  if (stat.isDirectory()) return path.join(selected, ZIP_NAME);
  if (stat.isFile()) {
    if (path.extname(selected).toLowerCase() !== '.zip') {
      throw new Error('La ruta de Drive debe ser la carpeta Muse-Boveda-Sync o el archivo Muse-boveda-actualizada.zip.');
    }
    return selected;
  }
  throw new Error('La ruta de Drive no es ni una carpeta ni un zip.');
}

function assertSafeVaultPath(vaultPath) {
  if (!vaultPath || !String(vaultPath).trim()) {
    throw new Error('Elige primero la carpeta de tu bóveda local de Obsidian.');
  }
  const resolved = path.resolve(String(vaultPath).trim());
  const home = path.resolve(os.homedir());
  if (resolved === path.parse(resolved).root || resolved === home) {
    throw new Error('Por seguridad, la bóveda no puede ser la raíz del disco ni tu carpeta de usuario entera.');
  }
  return resolved;
}

async function listZipEntries(zipPath) {
  if (process.platform === 'win32') {
    const script = 'Add-Type -AssemblyName System.IO.Compression.FileSystem; ' +
      '$zip = [System.IO.Compression.ZipFile]::OpenRead($env:CUDE_ZIP_PATH); ' +
      'try { $zip.Entries | ForEach-Object { $_.FullName } } finally { $zip.Dispose() }';
    return execFilePromise('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 120000, env: { ...process.env, CUDE_ZIP_PATH: zipPath } });
  }
  return execFilePromise('unzip', ['-Z1', zipPath], { timeout: 60000 });
}

async function assertZipEntriesSafe(zipPath) {
  // Revisamos los nombres antes de extraer para que ningún archivo del
  // zip pueda escribir fuera de la carpeta temporal.
  const listing = await listZipEntries(zipPath);
  if (!listing.ok) {
    throw new Error('El zip de la bóveda no se pudo leer. Puede que Google Drive aún lo esté descargando.');
  }
  const entries = listing.stdout.split(/\r?\n/).filter(Boolean);
  if (!entries.length) throw new Error('El zip de la bóveda está vacío.');
  for (const entry of entries) {
    const normalized = entry.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized) || normalized.split('/').includes('..')) {
      throw new Error('El zip contiene rutas no seguras y no se ha tocado tu bóveda.');
    }
  }
  return entries;
}

async function extractZip(zipPath, destination) {
  await fsp.mkdir(destination, { recursive: true });
  const attempts = process.platform === 'darwin'
    ? [['ditto', ['-x', '-k', zipPath, destination], {}], ['unzip', ['-q', '-o', zipPath, '-d', destination], {}]]
    : process.platform === 'win32'
      ? [['powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command',
           'Expand-Archive -LiteralPath $env:CUDE_ZIP_PATH -DestinationPath $env:CUDE_ZIP_DEST -Force'],
          { env: { ...process.env, CUDE_ZIP_PATH: zipPath, CUDE_ZIP_DEST: destination } }]]
      : [['unzip', ['-q', '-o', zipPath, '-d', destination], {}]];
  let lastError = '';
  for (const [command, args, extraOptions] of attempts) {
    const result = await execFilePromise(command, args, extraOptions);
    if (result.ok) return;
    lastError = (result.stderr || result.error || '').trim();
    await fsp.rm(destination, { recursive: true, force: true });
    await fsp.mkdir(destination, { recursive: true });
  }
  throw new Error(`No se pudo descomprimir la bóveda${lastError ? `: ${lastError.split('\n')[0]}` : '.'}`);
}

async function isDirectory(target) {
  const stat = await pathStat(target);
  return Boolean(stat && stat.isDirectory());
}

async function countMarkdownFiles(dir, depth = 0) {
  if (depth > 4) return 0;
  let total = 0;
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) total += 1;
    else if (entry.isDirectory() && entry.name !== '.obsidian') {
      total += await countMarkdownFiles(path.join(dir, entry.name), depth + 1);
    }
    if (total >= 5) return total;
  }
  return total;
}

async function looksLikeVault(dir) {
  if (!(await isDirectory(dir))) return false;
  const hasObsidian = await isDirectory(path.join(dir, '.obsidian'));
  let markers = 0;
  for (const marker of VAULT_MARKERS) {
    if (await isDirectory(path.join(dir, marker))) markers += 1;
  }
  const markdown = await countMarkdownFiles(dir);
  return markdown > 0 && (hasObsidian || markers >= 2);
}

async function findVaultRoot(extractedDir) {
  if (await looksLikeVault(extractedDir)) return extractedDir;
  const entries = await fsp.readdir(extractedDir, { withFileTypes: true });
  const dirs = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('__MACOSX'));
  // El zip habitual trae una única carpeta Muse/ con la bóveda dentro.
  const museDir = dirs.find((entry) => entry.name === 'Muse');
  if (museDir && await looksLikeVault(path.join(extractedDir, museDir.name))) {
    return path.join(extractedDir, museDir.name);
  }
  if (dirs.length === 1 && await looksLikeVault(path.join(extractedDir, dirs[0].name))) {
    return path.join(extractedDir, dirs[0].name);
  }
  throw new Error('El zip no contiene una bóveda de Obsidian reconocible; no se ha tocado tu bóveda.');
}

async function copyContents(source, destination) {
  await fsp.mkdir(destination, { recursive: true });
  const entries = await fsp.readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    await fsp.cp(path.join(source, entry.name), path.join(destination, entry.name), {
      recursive: true,
      dereference: false,
      preserveTimestamps: true,
      force: true,
      errorOnExist: false
    });
  }
}

async function clearContents(dir) {
  const entries = await fsp.readdir(dir);
  for (const entry of entries) {
    await fsp.rm(path.join(dir, entry), { recursive: true, force: true });
  }
}

async function uniqueBackupPath(vaultPath, now) {
  const parent = path.dirname(vaultPath);
  const base = `${path.basename(vaultPath)}-copia-${backupStamp(now)}`;
  let candidate = path.join(parent, base);
  let suffix = 2;
  while (await pathStat(candidate)) {
    candidate = path.join(parent, `${base}-${suffix}`);
    suffix += 1;
  }
  return candidate;
}

async function pruneBackups(vaultPath, keepPath, keepCount = 3) {
  const parent = path.dirname(vaultPath);
  const prefix = `${path.basename(vaultPath)}-copia-`;
  const pattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\d{4}-\\d{2}-\\d{2}-\\d{4}(?:-\\d+)?$`);
  let entries;
  try {
    entries = await fsp.readdir(parent, { withFileTypes: true });
  } catch {
    return [];
  }
  const backups = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !pattern.test(entry.name)) continue;
    const full = path.join(parent, entry.name);
    const stat = await pathStat(full);
    backups.push({ path: full, mtimeMs: stat ? stat.mtimeMs : 0, name: entry.name });
  }
  backups.sort((a, b) => (b.mtimeMs - a.mtimeMs) || b.name.localeCompare(a.name));
  const removed = [];
  let kept = 0;
  for (const backup of backups) {
    const isTonight = path.resolve(backup.path) === path.resolve(keepPath);
    if (isTonight || kept < keepCount) {
      kept += 1;
      continue;
    }
    await fsp.rm(backup.path, { recursive: true, force: true });
    removed.push(backup.path);
  }
  return removed;
}

async function syncVault(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const vaultPath = assertSafeVaultPath(options.vaultPath);
  const vaultStat = await pathStat(vaultPath);
  if (!vaultStat || !vaultStat.isDirectory()) {
    throw new Error(`No se encuentra la carpeta de tu bóveda local: ${vaultPath}`);
  }

  const zipPath = await resolveZipPath(options.drivePath);
  const zipStat = await pathStat(zipPath);
  if (!zipStat || !zipStat.isFile()) {
    throw new Error(`Todavía no ha llegado el zip a Drive: ${zipPath}`);
  }
  if (zipStat.size <= 0) throw new Error('El zip de la bóveda está vacío; no se ha tocado tu bóveda.');

  const lastZipMtimeMs = Number(options.lastZipMtimeMs || 0);
  if (!options.force && lastZipMtimeMs && zipStat.mtimeMs <= lastZipMtimeMs) {
    return {
      ok: true,
      skipped: true,
      reason: 'sin-novedades',
      zipPath,
      zipMtimeMs: zipStat.mtimeMs,
      message: 'El zip de Drive no es más nuevo que la última sincronización.'
    };
  }

  await assertZipEntriesSafe(zipPath);

  const parent = path.dirname(vaultPath);
  const tempDir = path.join(parent, `.${path.basename(vaultPath)}-sync-tmp-${now.getTime()}`);
  let backupPath = null;
  try {
    await extractZip(zipPath, tempDir);
    const newVaultRoot = await findVaultRoot(tempDir);

    backupPath = await uniqueBackupPath(vaultPath, now);
    await copyContents(vaultPath, backupPath);

    try {
      await clearContents(vaultPath);
      await copyContents(newVaultRoot, vaultPath);
    } catch (replaceError) {
      // Si la sustitución falla a medias, restauramos desde la copia de esta noche.
      try {
        await clearContents(vaultPath);
        await copyContents(backupPath, vaultPath);
      } catch {
        throw new Error(`La sustitución falló y tampoco se pudo restaurar automáticamente. Tu copia está en ${backupPath}. Error: ${replaceError.message}`);
      }
      throw new Error(`La sustitución falló; tu bóveda se restauró desde la copia de seguridad. Error: ${replaceError.message}`);
    }

    const removedBackups = await pruneBackups(vaultPath, backupPath, 3);
    return {
      ok: true,
      skipped: false,
      vaultPath,
      zipPath,
      zipMtimeMs: zipStat.mtimeMs,
      backupPath,
      removedBackups,
      syncedAt: now.toISOString(),
      message: 'Bóveda actualizada desde Drive. Copia de seguridad guardada junto a la bóveda.'
    };
  } finally {
    await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = {
  ZIP_NAME,
  parseSyncTime,
  mostRecentScheduledInstant,
  isSyncDue,
  resolveZipPath,
  syncVault,
  // Exportados para las pruebas locales.
  _private: { findVaultRoot, pruneBackups, backupStamp }
};
