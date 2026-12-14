# Cude para Windows

El Cude actual (v2.1.0) adaptado a Windows: **Muse** como IA principal, **OpenCode** como agente de código gratuito, **Gemini** segunda IA, **Claude** tercera, **Claude Code** opcional y todo guardado en tu bóveda de **Obsidian**, con la sincronización nocturna de las 23:00.

## Puesta en marcha (una sola vez)

1. **Ruta corta, importante:** descomprime el zip en `C:\Cude`, no dentro de Descargas ni de carpetas profundas. Windows corta las rutas demasiado largas y la bóveda tiene carpetas muy hondas.
2. Instala **Node.js LTS** desde https://nodejs.org si no lo tienes.
3. Haz doble clic en **`INICIAR-CUDE.bat`**. La primera vez instala lo que necesita y luego abre Cude. Las siguientes veces abre directamente.
   - Si Windows SmartScreen avisa de que no reconoce el archivo: **Más información → Ejecutar de todas formas**. Es un archivo de texto, puedes abrirlo con el Bloc de notas y ver qué hace.
4. Dentro de Cude, en **Ajustes**, pulsa **Instalar OpenCode**. En Windows se instala con `npm install -g @opencode/cli`, sin cuenta ni clave: trae modelos gratuitos.
5. Entra en las pestañas **Muse**, **Gemini** y **Claude** con tus cuentas; las sesiones quedan guardadas en la app.

## Bóveda de Obsidian en Windows

- Pon tu bóveda también en ruta corta, por ejemplo `C:\Muse\Muse`, y ábrela en Obsidian desde ahí.
- Instala **Google Drive para escritorio** con la cuenta donde tu Muse sube el zip; la carpeta `Muse-Boveda-Sync` aparecerá como una unidad más, tipo `G:\Mi unidad\Muse-Boveda-Sync`.
- En la pestaña **Obsidian** de Cude elige tu carpeta de bóveda y esa carpeta de Drive, deja la hora en **23:00** y prueba con **Sincronizar bóveda ahora**. Antes de sustituir nada, Cude comprueba el zip y deja copia de seguridad fechada junto a tu bóveda (conserva las 3 últimas). Deja Cude abierto o minimizado por la noche.

## Uso

- **Cude (código):** abre la carpeta de un proyecto, edita archivos (guardar con **Ctrl+S**), usa la terminal del proyecto y pídele cosas a OpenCode en español. Sin marcar «Permitir que edite archivos», solo lee y responde.
- Cada sesión y nota se guarda en tu bóveda, en `03-Herramientas-IA\Cude\`.
- Las claves opcionales (Gemini, Anthropic, Groq, OpenRouter) se guardan cifradas en tu Windows y nunca se escriben en la bóveda.

## Crear el instalador .exe (opcional)

En PowerShell, dentro de `C:\Cude`:

```powershell
npm run dist
```

Genera en `dist\` un instalador NSIS y un zip con la app. Como no va firmado, SmartScreen puede avisar la primera vez (**Más información → Ejecutar de todas formas**).
