<div align="center">

<img src="assets/icon.svg" width="96" alt="Cude">

# Cude para Windows

**Todas tus IAs juntas en una app de escritorio, con un agente de código gratuito.**

![Versión](https://img.shields.io/badge/versión-2.1.0-blue)
![Sistema](https://img.shields.io/badge/sistema-Windows-0078d4)
![Licencia](https://img.shields.io/badge/licencia-MIT-green)
![Electron](https://img.shields.io/badge/Electron-app-47848f)

¿Tienes Mac? Tu versión es **[Cude para Mac](https://github.com/pedrocedronpena-blip/Cude-Mac)**.

</div>

## Qué es Cude

| Pestaña | Para qué |
|---|---|
| **Muse** | Tu agente personal de Muse, con tu cuenta y tu memoria |
| **Cude** | Código con **OpenCode**, agente gratuito con modelos incluidos, sin clave |
| **Gemini** | La segunda IA |
| **Claude** | La tercera IA |
| **Obsidian** | Todo lo hecho se guarda en tu bóveda, con sincronización nocturna |
| **Ajustes** | Motores, modelos y claves opcionales cifradas |

Claude Code es opcional: si tienes licencia, también puedes usarlo como motor; si no, Cude funciona igual con OpenCode. Sin Ollama y sin pagar nada para programar.

## Instalación en Windows

1. **Ruta corta, importante:** descomprime en `C:\Cude`, no dentro de Descargas ni de carpetas profundas. Windows corta las rutas demasiado largas.
2. Si descargas la app ya hecha, doble clic en **`Muse Desktop.exe`**. Si SmartScreen avisa porque no va firmada: **Más información → Ejecutar de todas formas**.
3. Si descargas el código: instala **Node.js LTS** desde https://nodejs.org y haz doble clic en **`INICIAR-CUDE.bat`**.
4. En **Ajustes**, pulsa **Instalar OpenCode**. En Windows se instala con `npm install -g @opencode/cli`, sin cuenta ni clave.
5. Entra en Muse, Gemini y Claude con tus cuentas; las sesiones quedan guardadas en la app.

Guía completa en [README-WINDOWS.md](README-WINDOWS.md).

## Código con Cude

Abre la carpeta de un proyecto, edita archivos (guardar con **Ctrl+S**), usa la terminal del proyecto y pídele cosas a OpenCode en español: crear, arreglar, probar, mejorar. Sin marcar «Permitir que edite archivos», solo lee y responde.

## Bóveda de Obsidian

Pon tu bóveda también en ruta corta, por ejemplo `C:\Muse\Muse`. Cada sesión y nota se guarda en `03-Herramientas-IA\Cude\`. Además, Cude puede recoger cada noche a las **23:00** la bóveda actualizada desde la carpeta privada `Muse-Boveda-Sync` de Google Drive: comprueba el zip, guarda copia de seguridad fechada (conserva las 3 últimas) y sustituye el contenido sin cambiar la carpeta que Obsidian tiene abierta. Déjalo abierto o minimizado por la noche.

## Privacidad

Las claves opcionales (Gemini, Anthropic, Groq, OpenRouter) se guardan **cifradas en tu Windows** y nunca se escriben en la bóveda ni en este repositorio. Sin claves, mandan los modelos gratuitos de OpenCode.

## Vídeos

- [Cude actualizado: Muse, OpenCode, Gemini, Claude y Obsidian](https://youtu.be/7N18T_LP1hg)
- [El Cude original](https://youtu.be/zUrk621HmJg)

## Crear el instalador

En PowerShell, dentro de `C:\Cude`:

```powershell
npm run dist
```

Genera en `dist\` un instalador NSIS y un zip con la app.

---

Proyecto personal de [MuseIAvideosMaker](https://www.youtube.com/@MuseIAvideosMaker). No es un producto oficial de Meta. Licencia MIT.
