# CreatorPilot AI Studio

A local-first creative workspace. This repository is the **v0.2 Image Engine and Model Manager preview** from the CreatorPilot AI Studio development plan.

It is packaged as a **Windows desktop app** (Electron) and an **Android app** (Capacitor WebView), and it also runs as a normal web app. The workspace, sample projects, image import, job history and verified model packs work without an account or a network connection. Real AI inference is not part of this milestone build.

**Downloads:** [Latest release](https://github.com/SRhinzler/creatorpilot-ai-studio/releases/latest)

---

## 1. Install the release

| Platform | File | Size | Notes |
| --- | --- | --- | --- |
| Windows 10/11 (x64) | `CreatorPilot-AI-Studio-0.2.0-win-x64-setup.exe` | about 107 MB | Per-user installer. No admin rights needed. Unsigned. |
| Windows 10/11 (x64) | `CreatorPilot-AI-Studio-0.2.0-win-x64.zip` | about 149 MB | Portable folder. Unzip, then run the `.exe` inside. |
| Android 8.0+ | `CreatorPilot-AI-Studio-0.2.0-android.apk` | about 7.4 MB | Sideload with a preview signing key. No Play Store build. |

SHA-256 checksums are in `SHA256SUMS.txt` on the release page.

### Windows — installer

1. Open the [release page](https://github.com/SRhinzler/creatorpilot-ai-studio/releases/latest) and download `CreatorPilot-AI-Studio-0.2.0-win-x64-setup.exe`.
2. Run the file. This build is not code-signed, so Windows SmartScreen may show a warning. Choose **More info → Run anyway** only if you trust the file and its checksum.
3. Choose an install folder, or keep the default `%LOCALAPPDATA%\Programs\CreatorPilot AI Studio`.
4. Setup adds desktop and Start menu shortcuts. Leave **Launch CreatorPilot AI Studio** checked to open the app.
5. To remove it, use **Settings → Apps → Installed apps**, or the **Uninstall CreatorPilot AI Studio** shortcut in the Start menu folder.

### Windows — portable ZIP

1. Download `CreatorPilot-AI-Studio-0.2.0-win-x64.zip`.
2. Unzip the whole folder. Keep all files together; the `.exe` needs the `resources`, `locales` and DLL files next to it.
3. Run `CreatorPilot AI Studio.exe`.
4. Remove the folder to remove the app. Workspace data is stored separately in the app data folder.

### Android

1. Download `CreatorPilot-AI-Studio-0.2.0-android.apk` on the phone, or copy it to the phone.
2. Open the file. If Android blocks it, allow **Install unknown apps** for the browser or file manager you used, then return and install.
3. Open **CreatorPilot AI Studio** from the app drawer.
4. Requirements: Android 8.0 (API 26) or newer.

The APK is signed for preview distribution with a one-off key that is not stored in this repository. If another build of this app is already installed with a different key, uninstall it first. Your local workspace is removed when you uninstall.

### First steps in the app

1. **Overview** — open a sample project or create a new project from a template.
2. **Image Studio** — edit the prompt and settings, import a reference image, set a cover or choose **Generate image**. The job moves `queued → validating → blocked` because the local inference engine is not connected. This is expected and is not a failure.
3. **Models → Import model pack** — download the test pack, unzip it, select `manifest.json` and `config.json`, then **Verify pack** and **Register model**. A verified pack can be activated; it still cannot produce images without the desktop engine.
4. **Settings** — export the workspace as JSON, clear jobs or reset the workspace.

### Where local data is stored

- **Browser:** `localStorage` key `creatorpilot.workspace.v1`.
- **Windows:** Electron's Chromium profile for this app (`%APPDATA%\CreatorPilot AI Studio`).
- **Android:** the app's WebView storage. Data stays on the device and is removed on uninstall or with **Reset workspace**.

Nothing is uploaded. No account, analytics, cloud inference or auto-update service is included.

---

## 2. What works in this version

- **Overview** — sample projects, project search and filters, template starts, new projects and project deletion.
- **Image Studio** — prompt, negative prompt, style direction, aspect ratio, quality, steps, guidance, seed, batch count and VRAM estimates.
- **Job queue** — explicit state history (`queued → validating → blocked`), retry, cancel for active states, remove, clear finished and a blocked message that names the missing engine. A job never reports `completed` without a validated output file.
- **Project assets** — import PNG, JPEG or WebP files, preview them, set a cover and remove local imports. Limits: 1.4 MB per image and 3 MB per project.
- **Model Manager** — browser capability hints, catalogue candidates, manifest schema checks, safe-path checks, SHA-256 verification, mismatch/incomplete states, activation and removal.
- **Settings** — auto-open jobs preference, workspace export, job history clearing, reset, privacy notes and build status.
- **Module blueprints** — the remaining studios show planned scope and the entry gate from the development plan. They do not simulate generation.

### What is not in this version

- No local AI inference, CUDA worker, PyTorch runtime or real image generation.
- No exact GPU, VRAM, system RAM or free disk check. The app shows only what the browser/WebView exposes.
- No persistent weight storage. Pack verification reads the selected files, then stores metadata only.
- No video, voice, audio, timeline or MP4 export.
- No Windows code signing, Play Store signing, auto-update or cloud sync.

The interface labels these limits. Sample artwork is bundled for layout preview and is marked **Curated sample**, not AI output.

---

## 3. Run from source

Requirements: **Node.js 24 or newer** and npm.

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`.

Production web build:

```bash
npm run build
npm run preview
```

Type check only:

```bash
npm run typecheck
```

The Vite build uses relative paths (`base: './'`), so the same `dist/` works on a web server, from Electron (`file://`) and inside Capacitor.

---

## 4. Build the Windows packages

The packaging scripts run on Linux, macOS or Windows. They use only the official Electron runtime and pure JavaScript tools; Wine is not needed.

```bash
npm ci
npm run package:win
```

`npm run package:win` does three things:

1. Runs `npm run icons` to draw `build/icon.png`, `build/icon.ico` and the Android launcher/splash images.
2. Runs `npm run build` to make `dist/`.
3. Downloads `electron-v45.8.2-win32-x64.zip` from the official Electron GitHub release (cached in `build-cache/`), extracts it, replaces the app icon and version strings in `CreatorPilot AI Studio.exe`, adds `resources/app` and writes `release/CreatorPilot-AI-Studio-0.2.0-win-x64.zip`.

To build the installer `.exe`, install **NSIS 3** (`apt install nsis` on Debian/Ubuntu, or the NSIS package on Windows) and run this from the project root after `npm run package:win`:

```bash
npm run package:win:installer
```

This calls `makensis -INPUTCHARSET UTF8 electron/installer.nsi` and writes `release/CreatorPilot-AI-Studio-0.2.0-win-x64-setup.exe`. The installer is per-user, needs no admin rights, installs the contents of `build-cache/win-unpacked`, adds shortcuts and includes an uninstaller. It is not code-signed.

The desktop shell is `electron/main.cjs`. It loads `dist/index.html` with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` and navigation blocked.

---

## 5. Build the Android APK

Requirements:

- **JDK 21** (Capacitor 9 compiles with Java 21; JDK 17 fails).
- **Android SDK Platform 37** (`platforms;android-37.0`) and **Build-Tools 37.0.0**.
- `ANDROID_HOME` set, or create `android/local.properties` with `sdk.dir=/absolute/path/to/android-sdk`.
- The Gradle wrapper downloads Gradle 9.8.2 on the first run.

Copy the latest web build into the native project:

```bash
npm ci
npm run android:sync
```

Debug APK:

```bash
cd android
./gradlew assembleDebug        # Windows: gradlew.bat assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`.

Release APK (minified, signed with your own key):

```bash
# 1. Make a keystore. Keep it and its passwords out of git.
keytool -genkeypair -v -keystore creatorpilot-release.keystore \
  -alias creatorpilot -keyalg RSA -keysize 4096 -validity 10000

# 2. Tell Gradle which key to use. android/app/build.gradle reads these variables.
export CP_ANDROID_KEYSTORE=/absolute/path/creatorpilot-release.keystore
export CP_ANDROID_KEYSTORE_PASSWORD='your-store-password'
export CP_ANDROID_KEY_ALIAS=creatorpilot
export CP_ANDROID_KEY_PASSWORD='your-key-password'

# 3. Build.
cd android
./gradlew assembleRelease       # Windows: gradlew.bat assembleRelease
```

Output: `android/app/build/outputs/apk/release/app-release.apk`. If the `CP_ANDROID_*` variables are missing, the release APK is left unsigned.

Native settings:

- App ID: `com.creatorpilot.aistudio`
- App name: `CreatorPilot AI Studio`
- Version: `0.2.0` (version code `2`)
- Min SDK: `26` (Android 8.0)
- Compile/target SDK: `37`
- Capacitor config: `capacitor.config.ts` (`webDir: 'dist'`, `androidScheme: 'https'`)

---

## 6. Test a model pack

1. In **Models**, choose **Import model pack**.
2. Download **Test pack (.zip)**, then unzip it.
3. Select `manifest.json` and `config.json` together.
4. Choose **Verify pack**, then **Register model**.
5. Use **Activate** in the registry, then open **Image Studio** and choose **Generate image**.

The job is blocked with “Local inference engine is offline”. This is expected: the test pack contains no weights and the packaged app has no inference engine.

To test a bad pack, change `config.json` after selecting the original manifest. Verification reports a checksum mismatch and registration is allowed only as a non-activatable entry.

### Manifest shape

```json
{
  "schema_version": "1.0",
  "model": {
    "id": "my-model",
    "name": "My Model",
    "family": "SDXL",
    "task": "Image",
    "version": "1.0",
    "source": "Model author",
    "runtime": "PyTorch · CUDA",
    "requirements": { "vram_gb": 10, "ram_gb": 16, "disk_gb": 8 },
    "license": {
      "name": "Licence name",
      "url": "https://example.com/licence",
      "commercial_use": "review",
      "redistribution": "review",
      "modification": "review"
    }
  },
  "files": [
    { "path": "model.safetensors", "sha256": "<64 hex characters>", "size": 123 }
  ]
}
```

Paths must be relative and must not contain `..`. Only files matching both size and SHA-256 are marked verified. A checksum match does not prove a file is safe or that its licence allows use.

---

## 7. Project structure

```text
electron/
  main.cjs             Desktop shell (sandboxed window, local dist/index.html)
  installer.nsi        Windows installer script (NSIS 3)
android/               Capacitor 9 native Android project
scripts/
  make-icons.mjs       Pure-JS app icon, ICO and Android launcher/splash generator
  package-windows.mjs  Electron runtime download, EXE branding, portable ZIP
src/
  components/          Sidebar, Topbar, job drawer, project and import dialogs
  context/             Workspace state, persistence and job state machine
  data/                Sample projects, templates, model catalogue, module blueprints
  lib/                 Manifest validation, pack hashing, browser hardware hints
  pages/               Home, Image Studio, Models, Settings, module blueprints
  styles/              Responsive interface styles
public/
  assets/              Curated sample artwork
  sample-model-pack/   Tiny test pack for the import flow
build/                 Generated app icons (committed)
release/               Built installers and packages (ignored by git)
```

---

## 8. Roadmap mapping

| Plan milestone | Status in this repository |
| --- | --- |
| Phase 0 — Foundation hardening | Typed web workspace, persistent state, error handling, Windows and Android shells |
| Phase 1 — Hardware and model manager | Capability hints, manifest checks, checksum verification, activation states |
| Phase 2 — Image Engine | Prompt controls, presets, queue states, cancellation and honest blocked output |
| Phase 3+ | Module blueprints only, with entry gates from the plan |

Real GPU inference remains separate work. It needs a desktop inference engine, CUDA/PyTorch worker processes, model licence review, hardware benchmarks and the acceptance tests listed in the development plan. The Electron and Capacitor shells are ready to host that UI, but they do not contain that engine.

---

## 9. Build verification and limits

The release artifacts are produced in a Linux cloud build environment:

- **Windows portable ZIP:** verified to contain the branded `CreatorPilot AI Studio.exe`, the Electron runtime, `resources/app` and all web assets. Executable icon and version resources were patched with `resedit`. The build was **not** launched on a Windows machine.
- **Windows installer EXE:** compiled with native NSIS 3.09. The installer contents were inspected after compilation. It was **not** run on Windows.
- **Android APK:** `apksigner verify` passes (APK Signature Scheme v2, 4096-bit RSA preview key), `zipalign -c 4` passes, and `aapt2 dump badging` reports package `com.creatorpilot.aistudio`, version `0.2.0` (code `2`), min SDK 26 and target SDK 37. The APK was **not** installed on a physical device or emulator.

Because the Windows and Android packages were not run on their target systems, treat this as a preview build. Test it on your own hardware before relying on it.
