const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isSyncDue, syncVault } = require('../vault-sync');

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function makeZip(sourceDir, zipPath) {
  execFileSync('zip', ['-qr', zipPath, '.'], { cwd: sourceDir });
}

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cude-vault-test-'));
  try {
    const vault = path.join(root, 'Muse');
    const drive = path.join(root, 'Muse-Boveda-Sync');
    write(path.join(vault, '.obsidian', 'app.json'), '{}');
    write(path.join(vault, 'Inicio.md'), 'versión vieja');
    write(path.join(vault, 'solo-viejo.md'), 'debe desaparecer');
    fs.mkdirSync(drive, { recursive: true });

    // Copias antiguas: deben quedar solo las 3 últimas tras sincronizar.
    for (const stamp of ['2026-12-10-2300', '2026-12-11-2300', '2026-12-12-2300']) {
      write(path.join(root, `Muse-copia-${stamp}`, 'Inicio.md'), stamp);
    }

    const incoming = path.join(root, 'incoming');
    write(path.join(incoming, 'Muse', '.obsidian', 'app.json'), '{"nuevo":true}');
    write(path.join(incoming, 'Muse', '00_obsidian', 'Inicio.md'), 'versión nueva');
    write(path.join(incoming, 'Muse', '01-Roblox', 'Samurai Simulator.md'), 'juego');
    const zipPath = path.join(drive, 'Muse-boveda-actualizada.zip');
    makeZip(incoming, zipPath);

    const result = await syncVault({
      vaultPath: vault,
      drivePath: drive,
      now: new Date('2026-12-14T23:00:00')
    });
    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.skipped, false);
    assert.strictEqual(fs.readFileSync(path.join(vault, '00_obsidian', 'Inicio.md'), 'utf8'), 'versión nueva');
    assert.strictEqual(fs.existsSync(path.join(vault, 'solo-viejo.md')), false);
    assert.strictEqual(fs.readFileSync(path.join(result.backupPath, 'Inicio.md'), 'utf8'), 'versión vieja');
    const backups = fs.readdirSync(root).filter((name) => name.startsWith('Muse-copia-')).sort();
    assert.strictEqual(backups.length, 3, `copias conservadas: ${backups.join(', ')}`);
    assert.ok(backups.includes(path.basename(result.backupPath)));

    // Sin zip más nuevo, la sincronización programada se salta.
    const skipped = await syncVault({
      vaultPath: vault,
      drivePath: drive,
      lastZipMtimeMs: result.zipMtimeMs,
      now: new Date('2026-12-15T23:00:00')
    });
    assert.strictEqual(skipped.skipped, true);

    // Un zip que no es una bóveda no toca la bóveda actual.
    const badIncoming = path.join(root, 'bad');
    write(path.join(badIncoming, 'hola.txt'), 'no soy una bóveda');
    const badZip = path.join(root, 'mala.zip');
    makeZip(badIncoming, badZip);
    await assert.rejects(
      syncVault({ vaultPath: vault, drivePath: badZip, force: true }),
      /no contiene una bóveda/
    );
    assert.strictEqual(fs.readFileSync(path.join(vault, '00_obsidian', 'Inicio.md'), 'utf8'), 'versión nueva');

    // Horario: a las 23:00 toca; si ya se hizo hoy, no; al abrir por la
    // mañana tras perder la noche, también toca recogerla.
    assert.strictEqual(isSyncDue(new Date('2026-12-14T23:00:00'), '23:00', '2026-12-13T23:00:00'), true);
    assert.strictEqual(isSyncDue(new Date('2026-12-14T23:30:00'), '23:00', '2026-12-14T23:01:00'), false);
    assert.strictEqual(isSyncDue(new Date('2026-12-15T09:00:00'), '23:00', '2026-12-13T23:00:00'), true);
    assert.strictEqual(isSyncDue(new Date('2026-12-14T22:59:00'), '23:00', '2026-12-13T23:00:00'), false);

    console.log('vault-sync: todas las pruebas pasan');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
