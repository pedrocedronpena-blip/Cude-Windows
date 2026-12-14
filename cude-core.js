'use strict';
/* Lógica pura de Cude v2: motores de código y registro en Obsidian.
   Sin dependencias de Electron para poder probarla con node. */
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const DEFAULT_OPENCODE_MODEL = 'opencode/deepseek-v4.1-flash-free';
const FREE_OPENCODE_MODELS = [
  'opencode/deepseek-v4.1-flash-free',
  'opencode/hy4-flash-free',
  'opencode/mimo-v2.6-flash-free',
  'opencode/big-pickle',
  'opencode/beam-free',
  'opencode/nemotron-3.5-lightning-free'
];
const PROVIDERS = ['gemini', 'anthropic', 'groq', 'openrouter'];
const PROVIDER_ENV = {
  gemini: ['GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'],
  anthropic: ['ANTHROPIC_API_KEY'],
  groq: ['GROQ_API_KEY'],
  openrouter: ['OPENROUTER_API_KEY']
};

function normalizeEngine(engine) {
  return engine === 'claude-code' ? 'claude-code' : 'opencode';
}

function engineLabel(engine) {
  return normalizeEngine(engine) === 'claude-code' ? 'Claude Code' : 'OpenCode';
}

/* Estado de un motor a partir de si su binario se detectó. Claude Code es
   opcional: si falta (o no hay licencia) no bloquea el resto de la app. */
function engineState(engine, detection = {}) {
  const id = normalizeEngine(engine);
  const installed = Boolean(detection.installed);
  if (id === 'opencode') {
    return {
      id, label: 'OpenCode', installed, ready: installed, optional: false,
      binary: detection.binary || '', version: detection.version || '',
      message: installed
        ? `OpenCode listo${detection.version ? ` · ${detection.version}` : ''}. Modelos gratuitos incluidos, sin clave.`
        : 'OpenCode no está instalado todavía. Pulsa «Instalar OpenCode» en Ajustes (instalador oficial).'
    };
  }
  return {
    id, label: 'Claude Code', installed, ready: installed, optional: true,
    binary: detection.binary || '', version: detection.version || '',
    message: installed
      ? `Claude Code detectado${detection.version ? ` · ${detection.version}` : ''}. Necesita tu licencia/cuenta de Claude para responder.`
      : 'Claude Code no está instalado o no tienes licencia todavía. Es opcional: Cude funciona con OpenCode.'
  };
}

function buildEngineArgs({ engine, prompt, model, allowWrite } = {}) {
  const text = String(prompt || '').trim();
  if (!text) throw new Error('Escribe qué quieres que haga Cude.');
  if (normalizeEngine(engine) === 'claude-code') {
    const args = ['-p', '--permission-mode', allowWrite ? 'acceptEdits' : 'plan'];
    if (model && String(model).trim()) args.push('--model', String(model).trim());
    args.push(text);
    return args;
  }
  const args = ['run', '--model', String(model || DEFAULT_OPENCODE_MODEL).trim() || DEFAULT_OPENCODE_MODEL];
  if (allowWrite) {
    args.push('--agent', 'build', '--auto');
  } else {
    args.push('--agent', 'plan');
  }
  args.push(text);
  return args;
}

function providerEnv(keys = {}) {
  const env = {};
  for (const provider of PROVIDERS) {
    const value = keys[provider];
    if (value && String(value).trim()) {
      for (const name of PROVIDER_ENV[provider]) env[name] = String(value).trim();
    }
  }
  return env;
}

/* Borra secretos de cualquier texto antes de guardarlo en Obsidian. */
function redactSecrets(text, secretValues = []) {
  let out = String(text == null ? '' : text);
  for (const value of secretValues) {
    if (value && String(value).length >= 6) out = out.split(String(value)).join('[clave oculta]');
  }
  out = out
    .replace(/\b(sk-ant-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{10,}|gsk_[A-Za-z0-9_-]{10,}|sk-or-[A-Za-z0-9_-]{10,})\b/g, '[clave oculta]')
    .replace(/((?:api[_-]?key|clave|token|password|contraseña)\s*[:=]\s*)\S+/gi, '$1[oculto]');
  return out;
}

function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return {
    file: `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`,
    human: `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`
  };
}

function slugify(text, fallback = 'nota') {
  const slug = String(text || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return slug || fallback;
}

async function uniqueFile(dir, baseName) {
  await fsp.mkdir(dir, { recursive: true });
  let candidate = path.join(dir, baseName);
  let n = 2;
  while (fs.existsSync(candidate)) {
    const ext = path.extname(baseName);
    candidate = path.join(dir, `${baseName.slice(0, -ext.length)}-${n}${ext}`);
    n += 1;
  }
  return candidate;
}

function sessionNoteMarkdown({ date = new Date(), engine, model, project, prompt, output, exitCode, changedFiles = [], secretValues = [] } = {}) {
  const { human } = stamp(date);
  const label = engineLabel(engine);
  const cleanOutput = redactSecrets(String(output || '').slice(0, 20000), secretValues).trim();
  const lines = [
    '---',
    'tags: [cude, sesion]',
    `motor: ${label}`,
    `fecha: ${human}`,
    '---',
    `# Sesión de Cude — ${label} — ${human}`,
    '',
    `- **Motor:** ${label}`,
    `- **Modelo:** ${model || '(por defecto del motor)'}`,
    `- **Proyecto:** ${project || '(sin carpeta)'}`,
    `- **Código de salida:** ${exitCode == null ? '?' : exitCode}`,
    '',
    '## Petición',
    '',
    redactSecrets(String(prompt || '').trim(), secretValues),
    '',
    '## Salida',
    '',
    '```text',
    cleanOutput || '(sin salida)',
    '```',
    '',
    '## Archivos modificados',
    ''
  ];
  if (changedFiles.length) {
    for (const file of changedFiles) lines.push(`- \`${redactSecrets(file, secretValues)}\``);
  } else {
    lines.push('- (ninguno detectado, o la carpeta no es un repositorio git)');
  }
  lines.push('');
  return lines.join('\n');
}

async function writeSessionNote({ vaultPath, ...session } = {}) {
  if (!vaultPath || !String(vaultPath).trim()) {
    return { ok: false, skipped: true, message: 'Bóveda no configurada: la sesión no se guardó en Obsidian. Configúrala en la pestaña Obsidian.' };
  }
  const date = session.date || new Date();
  const dir = path.join(String(vaultPath).trim(), '03-Herramientas-IA', 'Cude', 'Sesiones');
  const file = await uniqueFile(dir, `${stamp(date).file}-${normalizeEngine(session.engine)}.md`);
  await fsp.writeFile(file, sessionNoteMarkdown({ ...session, date }), 'utf8');
  return { ok: true, path: file, message: `Sesión guardada en Obsidian: ${file}` };
}

async function writeQuickNote({ vaultPath, source = 'Muse', title, text, date = new Date(), secretValues = [] } = {}) {
  if (!vaultPath || !String(vaultPath).trim()) {
    return { ok: false, skipped: true, message: 'Bóveda no configurada: configura la carpeta de tu bóveda en la pestaña Obsidian y vuelve a intentarlo.' };
  }
  const cleanTitle = redactSecrets(String(title || '').trim() || `Nota desde ${source}`, secretValues);
  const cleanText = redactSecrets(String(text || '').trim(), secretValues);
  if (!cleanText) return { ok: false, skipped: true, message: 'Escribe el texto de la nota antes de guardarla.' };
  const { file: fileStamp, human } = stamp(date);
  const dir = path.join(String(vaultPath).trim(), '03-Herramientas-IA', 'Cude', 'Notas');
  const file = await uniqueFile(dir, `${fileStamp}-${slugify(cleanTitle)}.md`);
  const content = [
    '---',
    'tags: [cude, nota]',
    `origen: ${source}`,
    `fecha: ${human}`,
    '---',
    `# ${cleanTitle}`,
    '',
    `> Guardada desde la pestaña ${source} de Cude el ${human}.`,
    '',
    cleanText,
    ''
  ].join('\n');
  await fsp.writeFile(file, content, 'utf8');
  return { ok: true, path: file, message: `Nota guardada en Obsidian: ${file}` };
}

module.exports = {
  DEFAULT_OPENCODE_MODEL,
  FREE_OPENCODE_MODELS,
  PROVIDERS,
  PROVIDER_ENV,
  normalizeEngine,
  engineLabel,
  engineState,
  buildEngineArgs,
  providerEnv,
  redactSecrets,
  sessionNoteMarkdown,
  writeSessionNote,
  writeQuickNote
};
