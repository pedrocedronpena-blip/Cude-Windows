# Este Cude está más actualizado

Aplicación de escritorio para Mac con todas tus IAs juntas y un agente de código gratuito. Es la versión nueva de Cude: sustituye a la anterior, que dependía de un motor con facturación. Aquí no hace falta pagar nada para programar.

## La arquitectura

- **Muse — la IA principal.** Tu agente personal (muse.ai) dentro de la app, con tu cuenta y tu memoria.
- **OpenCode — el repositorio/agente de código principal.** Código abierto (licencia MIT), gratuito, con modelos gratuitos incluidos sin cuenta ni clave (con límites diarios). Es el motor por defecto de la pestaña Cude: abre la carpeta de un proyecto, explora y edita archivos, tiene terminal y le pides cosas en español.
- **Gemini — la segunda IA.** Pestaña propia con gemini.google.com dentro de la app. Además, si tienes clave de Gemini, puedes guardarla cifrada en Ajustes y usar sus modelos dentro de OpenCode.
- **Claude — la tercera IA.** Pestaña propia con claude.ai dentro de la app. Con clave de Anthropic opcional, sus modelos también quedan disponibles dentro de OpenCode.
- **Claude Code — el segundo repositorio/agente, opcional.** Motor alternativo seleccionable en Cude para cuando tengas licencia de Claude. Si no está instalado o no tienes licencia, la app lo dice claramente y no bloquea nada: OpenCode sigue trabajando.
- **Obsidian — donde se guarda todo.** Cada sesión de código (OpenCode o Claude Code) se guarda automáticamente en tu bóveda, y desde cualquier pestaña de IA puedes guardar notas rápidas. Además, la bóveda se sincroniza sola cada noche.

Claves opcionales para OpenCode (Gemini, Anthropic/Claude, Groq, OpenRouter): se guardan cifradas en tu Mac y nunca se escriben en la bóveda. Sin ninguna clave, Cude funciona con los modelos gratuitos de OpenCode.

## Puesta en marcha en tu Mac (una sola vez)

1. Instala **Node.js LTS** desde https://nodejs.org (si no lo tienes).
2. Descarga el código (botón verde **Code → Download ZIP**) y descomprímelo donde quieras, por ejemplo en Documentos.
3. Abre la **Terminal**, entra en la carpeta y arranca:

   ```bash
   cd ~/Documents/este-cude-esta-mas-actualizado
   npm install
   npm start
   ```

4. Instala **OpenCode** (una vez). Puedes hacerlo desde la propia app, en **Ajustes → Instalar OpenCode**, o desde la Terminal:

   ```bash
   curl -fsSL https://opencode.ai/v2/install | bash
   ```

   No necesita cuenta ni clave: trae modelos gratuitos incluidos, con límites diarios. El modelo por defecto es `opencode/deepseek-v4.1-flash-free`; la lista de modelos gratuitos cambia con el tiempo, así que en Cude el modelo se puede escribir o elegir de la lista.

5. En las pestañas **Muse**, **Gemini** y **Claude**, entra con tus cuentas como en la web. Las sesiones se quedan guardadas en la app.

## Cómo se usa Cude

1. Pulsa **Abrir carpeta…** y elige tu proyecto.
2. A la izquierda ves los archivos; clic para abrirlos en el editor. Guardas con **⌘S**. Abajo tienes una terminal del proyecto y el botón **Estado git**.
3. A la derecha elige el motor (**OpenCode** por defecto; **Claude Code** opcional) y el modelo.
4. Escribe qué quieres —«crea una web de…», «busca errores y arréglalos», «añade tests»— y pulsa **Que lo haga Cude** (o ⌘+Enter). La salida se ve en directo y puedes pulsar **Detener**.
5. **Permitir cambios** desmarcado = modo plan: Cude solo lee, analiza y propone, sin tocar archivos. Marcado = puede editar y ejecutar.

## Obsidian: todo guardado

- **Sesiones automáticas:** cada ejecución de Cude guarda una nota en `03-Herramientas-IA/Cude/Sesiones/AAAA-MM-DD-HHMM-<motor>.md` de tu bóveda, con fecha, motor, modelo, proyecto, petición, salida, código de salida y archivos modificados (si la carpeta es un repositorio git). Las claves nunca se escriben en las notas.
- **Notas rápidas:** en las pestañas Muse, Gemini y Claude, el botón **Guardar nota en Obsidian** te lleva a la pestaña Obsidian para guardar título y texto en `03-Herramientas-IA/Cude/Notas/`.
- Para que el registro funcione, elige la carpeta de tu bóveda en la pestaña **Obsidian**. Si no está configurada, la app avisa y no pasa nada.

### Sincronización nocturna de la bóveda

1. **22:30** — tu Muse sube `Muse-boveda-actualizada.zip` a la carpeta privada **Muse-Boveda-Sync** de tu Google Drive.
2. **Google Drive para Mac** descarga ese zip a tu Mac automáticamente.
3. **23:00** — Cude recoge el zip, comprueba que dentro hay una bóveda válida, guarda una copia de seguridad fechada de tu bóveda actual (conserva solo las 3 últimas) y sustituye el contenido de tu carpeta de bóveda por el nuevo, sin cambiar la carpeta que Obsidian tiene abierta.

En la pestaña **Obsidian** eliges la carpeta de tu bóveda, la carpeta `Muse-Boveda-Sync` de Drive (o el zip) y la hora de recogida. Con **Sincronizar bóveda ahora** puedes probarlo al momento. Si Cude está cerrado a la hora fijada, sincroniza al abrirlo; si el zip aún no ha bajado, reintenta a los 10 minutos; si algo falla, tu bóveda queda como estaba.

## Privacidad

- Sin claves guardadas, no hay facturación de ningún tipo: mandan los modelos gratuitos de OpenCode. Ojo: algunos modelos gratuitos pueden usar los datos para mejorar el modelo durante su periodo gratuito; el modelo por defecto elegido es de retención cero según la documentación de OpenCode.
- Las claves opcionales se cifran con el llavero de macOS y solo se usan para lanzar OpenCode o Claude Code en tu Mac.
- Cude solo escribe dentro de la carpeta que abras y en tu bóveda (sesiones, notas y sincronización).

## Crear la app .app instalable (opcional)

```bash
npm run dist
```

Genera un `.dmg` y un `.zip` en `dist/`. Como no va firmado con certificado de Apple, la primera vez macOS puede pedir abrirlo con clic derecho → **Abrir**. Para uso diario basta con `npm start`. Sin instaladores `.command`.

## Estructura

- `main.js` — proceso principal: ventana, archivos, terminal, motores de código y temporizador de la bóveda.
- `cude-core.js` — lógica de motores (OpenCode/Claude Code) y registro en Obsidian, sin secretos.
- `vault-sync.js` — sincronización segura de la bóveda: validación del zip, copia de seguridad y sustitución.
- `preload.js` — puente seguro entre la interfaz y el sistema.
- `renderer/` — la interfaz (Muse, Cude, Gemini, Claude, Obsidian y Ajustes).
- `tests/` — pruebas (`npm test`) y comprobación de sintaxis (`npm run check`).

Versión 2.0.0. Hecho para Mac.
