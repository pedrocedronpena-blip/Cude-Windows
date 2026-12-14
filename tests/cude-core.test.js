const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../cude-core');

async function main() {
  // Motor por defecto: OpenCode. Claude Code solo si se elige expresamente.
  assert.strictEqual(core.normalizeEngine(undefined), 'opencode');
  assert.strictEqual(core.normalizeEngine('claude-code'), 'claude-code');
  assert.strictEqual(core.normalizeEngine('otra-cosa'), 'opencode');

  // OpenCode en modo plan (solo lectura) y con cambios permitidos.
  const plan = core.buildEngineArgs({ engine: 'opencode', prompt: 'analiza esto', allowWrite: false });
  assert.deepStrictEqual(plan.slice(0, 2), ['run', '--model']);
  assert.ok(plan.includes('--agent') && plan.includes('plan'));
  assert.ok(!plan.includes('--auto'), 'sin permitir cambios no se usa --auto');
  assert.strictEqual(plan[2], core.DEFAULT_OPENCODE_MODEL);
  const write = core.buildEngineArgs({ engine: 'opencode', prompt: 'hazlo', model: 'opencode/big-pickle', allowWrite: true });
  assert.ok(write.includes('build') && write.includes('--auto'));
  assert.strictEqual(write[2], 'opencode/big-pickle');

  // Claude Code: modo plan / acceptEdits, modelo opcional.
  const ccPlan = core.buildEngineArgs({ engine: 'claude-code', prompt: 'mira', allowWrite: false });
  assert.deepStrictEqual(ccPlan, ['-p', '--permission-mode', 'plan', 'mira']);
  const ccWrite = core.buildEngineArgs({ engine: 'claude-code', prompt: 'hazlo', model: 'sonnet', allowWrite: true });
  assert.deepStrictEqual(ccWrite, ['-p', '--permission-mode', 'acceptEdits', '--model', 'sonnet', 'hazlo']);

  // Estado: Claude Code ausente es opcional y no bloquea; OpenCode ausente pide instalar.
  const ccMissing = core.engineState('claude-code', { installed: false });
  assert.strictEqual(ccMissing.ready, false);
  assert.strictEqual(ccMissing.optional, true);
  assert.match(ccMissing.message, /opcional/i);
  const ocMissing = core.engineState('opencode', { installed: false });
  assert.strictEqual(ocMissing.ready, false);
  assert.match(ocMissing.message, /Instalar OpenCode/);
  assert.strictEqual(core.engineState('opencode', { installed: true, version: '2.4.5' }).ready, true);

  // Claves por proveedor -> variables de entorno de OpenCode.
  const env = core.providerEnv({ gemini: 'g1', anthropic: 'a1', groq: '', openrouter: 'o1' });
  assert.strictEqual(env.GEMINI_API_KEY, 'g1');
  assert.strictEqual(env.GOOGLE_GENERATIVE_AI_API_KEY, 'g1');
  assert.strictEqual(env.ANTHROPIC_API_KEY, 'a1');
  assert.strictEqual(env.OPENROUTER_API_KEY, 'o1');
  assert.ok(!('GROQ_API_KEY' in env));

  // Registro en Obsidian: nota de sesión con motor/modelo/petición y sin secretos.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cude-core-test-'));
  try {
    const vault = path.join(root, 'Muse');
    fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
    const secret = 'sk-ant-secreto-que-no-debe-salir';
    const result = await core.writeSessionNote({
      vaultPath: vault,
      date: new Date('2026-12-14T01:30:00'),
      engine: 'opencode',
      model: 'opencode/deepseek-v4.1-flash-free',
      project: '/Users/senor/proyecto',
      prompt: `arregla el menú usando ${secret}`,
      output: `hecho. api_key=${secret}`,
      exitCode: 0,
      changedFiles: [' M main.js', '?? nuevo.lua'],
      secretValues: [secret]
    });
    assert.strictEqual(result.ok, true);
    assert.ok(result.path.includes(path.join('03-Herramientas-IA', 'Cude', 'Sesiones')));
    assert.ok(path.basename(result.path).startsWith('2026-12-14-0130-opencode'));
    const note = fs.readFileSync(result.path, 'utf8');
    assert.match(note, /Motor:\*\* OpenCode/);
    assert.match(note, /deepseek-v4\.1-flash-free/);
    assert.match(note, /arregla el menú/);
    assert.match(note, /Código de salida:\*\* 0/);
    assert.match(note, /nuevo\.lua/);
    assert.ok(!note.includes(secret), 'la nota no debe contener la clave');
    assert.ok(!note.includes('sk-ant-'), 'ningún resto de clave en la nota');

    // Nota rápida desde una pestaña de IA.
    const quick = await core.writeQuickNote({
      vaultPath: vault,
      source: 'Gemini',
      title: 'Idea para la bolsa',
      text: 'Tarjetas con giro 3D.',
      date: new Date('2026-12-14T01:35:00')
    });
    assert.strictEqual(quick.ok, true);
    assert.ok(quick.path.includes(path.join('03-Herramientas-IA', 'Cude', 'Notas')));
    const quickNote = fs.readFileSync(quick.path, 'utf8');
    assert.match(quickNote, /origen: Gemini/);
    assert.match(quickNote, /Tarjetas con giro 3D/);

    // Sin bóveda configurada: avisa, no falla.
    const noVault = await core.writeSessionNote({ vaultPath: '', engine: 'opencode', prompt: 'x' });
    assert.strictEqual(noVault.ok, false);
    assert.match(noVault.message, /Bóveda no configurada/);
    const noVaultQuick = await core.writeQuickNote({ vaultPath: '', source: 'Muse', title: 't', text: 'x' });
    assert.strictEqual(noVaultQuick.ok, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  console.log('cude-core: todas las pruebas pasan');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
