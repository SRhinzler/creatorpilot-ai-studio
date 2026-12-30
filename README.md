# CreatorPilot AI Studio

A local-first creative workspace. Version **0.3.4** is the current source version of the 0.3 desktop engine preview on Windows: real model download with SHA-256 checks and local image generation through a local PyTorch worker. The engine uses an NVIDIA GPU (CUDA), an Intel GPU (XPU) or the CPU. Version 0.3.2 fixed Python selection, the setup script and engine status updates; 0.3.3 removes the CUDA-only requirement.

It is packaged as a **Windows desktop app** (Electron + a local Python engine) and an **Android app** (Capacitor WebView), and it also runs as a normal web app. The workspace, projects, job history and model registry work everywhere. The local engine and automatic model download run only in the Windows desktop app. There is no account, no cloud inference and no telemetry.

**Published build:** GitHub release `v0.3.2` has the Windows installer and portable ZIP (engine preview). Models are not bundled: install SDXL Base 1.0 from **Models** in the app (section 3). The Android APK on the release page is still the `v0.2.0` build and has no engine.

---

## 1. What you need for local image generation

| Item | Requirement |
| --- | --- |
| OS | Windows 10/11 (x64) |
| GPU | Optional. NVIDIA GPU with a current driver (CUDA), Intel Arc / Core Ultra GPU (XPU), or no GPU at all (CPU). On the CPU, SDXL generation is slow and needs a lot of RAM. With an NVIDIA GPU, SDXL needs about 8 GB VRAM; below 12 GB the worker keeps only the active sub-model on the GPU (CPU offload). |
| Python | Python 3.11 or 3.12 (64-bit) from python.org, with `Add python.exe to PATH` ticked. |
| Disk | About 8 GB free for SDXL Base 1.0. The model is stored in the app data folder, not in the install folder. |
| Network | Only for the model download. After the install, generation works offline. |

The app itself does not bundle Python, PyTorch or model weights. `engine\setup-windows.ps1` installs the Python packages once.

## 2. Install the Windows app and the engine

### From the built installer or portable ZIP

1. Run `CreatorPilot-AI-Studio-0.3.2-win-x64-setup.exe` (per-user install, no admin rights) or unzip `CreatorPilot-AI-Studio-0.3.2-win-x64.zip` and run `CreatorPilot AI Studio.exe`.
   The build is not code-signed, so Windows SmartScreen may warn. Choose **More info → Run anyway** only if you trust the file.
2. Open PowerShell and run the engine setup once:

   ```powershell
   powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\Programs\CreatorPilot AI Studio\engine\setup-windows.ps1"
   ```

   For the portable ZIP, use the `engine\setup-windows.ps1` inside the unzipped folder instead.
   By default the script picks the PyTorch build for your computer: CUDA when it finds an NVIDIA GPU, the CPU wheel otherwise. Use `-Backend XPU` for an Intel Arc or Core Ultra GPU, `-Backend CPU` to force the CPU, or `-Backend CUDA` to force CUDA. It then installs `diffusers`, `transformers`, `accelerate`, `safetensors` and `Pillow`, and runs the engine self-check. The script stops with an error if the self-check does not pass, and it prints the full path of the Python it used and the backend that the engine will use.
3. Start the app. The sidebar shows **CUDA engine ready**, **Intel GPU engine ready** or **CPU engine ready** when the engine check passes. If it does not, the sidebar and **Settings → Inference engine** show the exact reason.

The app checks these Python commands on Windows: `python`, `py -3.12`, `py -3.11`, `py -3` and `python3`. It uses the first one that reports a working engine (PyTorch and the engine packages). If PyTorch is missing for one Python, the app error shows the full path of that Python. Run the setup again for that interpreter, or set `CP_PYTHON` to the full path of the Python that has PyTorch, before starting the app. The setup script accepts the `-Python`, `-Backend`, `-CudaIndex`, `-XpuIndex` and `-CpuIndex` parameters. After you install packages while the app is open, click **Refresh check** on Models or **Check engine** in Settings, or send the job again.

## 3. Install a model and generate an image

1. Open **Models** and expand **SDXL Base 1.0**. Click **Install**.
   - The app downloads 18 files (6.94 GB) from `stabilityai/stable-diffusion-xl-base-1.0` on Hugging Face into `%APPDATA%\CreatorPilot AI Studio\models\sdxl-base-1.0`.
   - Each file is streamed to a `.part` file, hashed while it downloads, and renamed only when its byte size and SHA-256 digest match the catalogue. A mismatch deletes the file and stops the install.
   - The panel shows bytes, percentage, speed, time left and the current file. **Cancel** stops the download; the saved bytes stay and **Install** resumes from them.
   - Free disk space is checked before the download starts. Nothing is downloaded without your click.
2. When the install finishes, the model shows **Verified** and **Activate** becomes enabled. Click **Activate**.
   - **Verify files on disk** re-hashes every installed file. A changed or missing file blocks activation until you click **Repair**.
   - The trash button removes the model from the registry and deletes its files.
3. Open **Image Studio**, write a prompt, choose style, aspect ratio, quality, steps, guidance, seed and batch, then click **Generate image**.
   - The job moves through `queued → validating → preparing → loading_model → running → postprocessing → completed` (or `failed` / `cancelled` with the exact reason). Activity shows the full state history and live progress.
   - The first job loads SDXL onto the GPU, which can take up to a minute. Later jobs reuse the loaded model and start faster.
   - On completion the PNG is written to `%APPDATA%\CreatorPilot AI Studio\outputs\`, checked in the main process (real PNG signature, inside the output folder) and added to the project as **Generated locally**. The project cover switches to it.
   - **Cancel** asks the worker to stop at the next step; if it does not answer in 20 seconds the worker process is stopped. A crashed worker fails the job with its exit code and is restarted for the next job.

Model licence: CreativeML OpenRAIL++-M (use-based restrictions apply). Read the licence before redistribution. The model catalogue with file sizes and SHA-256 digests is in `electron/model-catalog.cjs`; digests come from the official Hugging Face LFS objects or were computed from the downloaded files.

### Where data is stored

| Data | Windows | Browser / Android |
| --- | --- | --- |
| Workspace (projects, jobs, registry) | Chromium profile `%APPDATA%\CreatorPilot AI Studio` (localStorage key `creatorpilot.workspace.v1`) | localStorage key `creatorpilot.workspace.v1` |
| Model files | `%APPDATA%\CreatorPilot AI Studio\models\<model-id>\` with `creatorpilot-model.json` | Not stored (offline pack metadata only) |
| Generated PNGs | `%APPDATA%\CreatorPilot AI Studio\outputs\` | Not available |

Nothing is uploaded. Prompts, seeds and images stay on the device.

## 4. What works in this version

- **Model install (Windows desktop)** — SDXL Base 1.0 download from Hugging Face, per-file SHA-256 check, resume, cancel, disk-space check, verify on disk, remove.
- **Local image generation (Windows desktop)** — SDXL Base 1.0 through `engine/worker.py` (diffusers, PyTorch, NVIDIA CUDA / Intel XPU / CPU, fp16 on GPUs and float32 on the CPU, CPU offload below 12 GB VRAM, VAE tiling, attention slicing). Negative prompt, style, aspect ratio, quality presets, steps, guidance, seed and batch (1, 2, 4).
- **Job queue** — explicit states, live step progress, cancel, retry, honest blocked and failed states. A job only reports `completed` after the output PNG is validated.
- **Model Manager** — capability check (GPU and VRAM from the engine once available), catalogue, offline pack import with manifest checks, SHA-256 verification, activation and removal.
- **Overview, Image Studio, Settings, project assets, module blueprints** — as in v0.2.0.

### Not in this version

- No automatic download or engine adapter for the other catalogue entries (LTX-Video, Real-ESRGAN, Piper). They still need an offline pack, and the engine has no adapter for them yet.
- No automatic download or local engine on Android or in the web build. Those builds keep the honest blocked state.
- No persistent pack weight storage for offline packs (metadata only); installed models keep their files in the model library.
- No video, voice, audio, timeline or MP4 export. No code signing, auto-update or cloud sync.

## 5. Build the Windows packages

The packaging scripts run on Linux, macOS or Windows and use the official Electron runtime and pure JavaScript tools; Wine is not needed.

```bash
npm ci
npm run package:win
```

`npm run package:win` runs `npm run icons`, `npm run build`, downloads `electron-v45.8.2-win32-x64.zip` (cached in `build-cache/`), brands the EXE, and writes `release/CreatorPilot-AI-Studio-0.3.2-win-x64.zip`. The app folder includes `dist/`, `electron/` (main, preload, model downloader, engine service) and `engine/` (Python worker, requirements, setup script).

To build the installer `.exe`, install **NSIS 3** (`apt install nsis` on Debian/Ubuntu, or the NSIS package on Windows) and run:

```bash
npm run package:win:installer
```

This calls `makensis -INPUTCHARSET UTF8 electron/installer.nsi` and writes `release/CreatorPilot-AI-Studio-0.3.2-win-x64-setup.exe`. The installer is per-user, needs no admin rights, installs the contents of `build-cache/win-unpacked` (including `engine/`), adds shortcuts and includes an uninstaller. It is not code-signed.

The desktop shell is `electron/main.cjs`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, navigation blocked, and a preload bridge (`electron/preload.cjs`) that exposes only the model and engine functions. Generated images are served through the `cp-asset://outputs/<file>.png` protocol, which reads only PNG files inside the output folder.

## 6. Run from source and test the engine modules

Requirements: **Node.js 24 or newer** and npm.

```bash
npm ci
npm run dev          # http://localhost:3000
npm run build        # production web build
npm run typecheck
npm run test:engine  # downloader, checksums, resume, request validation, engine service with a fake worker
```

`npm run test:engine` needs no GPU and no network. It starts a local HTTP server, downloads test files through `electron/model-download.cjs`, and checks checksum rejection, cancel/resume with `Range`, disk verification and the engine service flow (including rejection of a non-PNG output).

To run the engine worker directly (shows Python, PyTorch and CUDA status):

```bash
python engine/worker.py --hello
```

Worker protocol: JSON lines on stdin (commands `generate`, `cancel`, `unload`, `shutdown`) and stdout (events `hello`, `state`, `progress`, `result`, `cancelled`, `error`). It binds no network port. In CLI mode the engine runs on the GPU; `engine/worker.py` accepts SDXL requests with width and height from 256 to 1536 in steps of 8, 1 to 100 steps, guidance 0 to 20, seed 0 to 4294967295 and batch 1 to 4. Those limits are also enforced in `electron/engine.cjs`.

## 7. Offline model packs

Offline packs still work on every platform and do not need a network connection.

1. In **Models**, choose **Import model pack**.
2. Download **Test pack (.zip)**, then unzip it.
3. Select `manifest.json` and `config.json` together.
4. Choose **Verify pack**, then **Register model**.
5. Use **Activate** in the registry, then open **Image Studio** and choose **Generate image**.

The test pack contains no weights, so the engine blocks the job with “No engine adapter exists for this model.” That is expected for a test pack.

Manifest shape:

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

## 8. Build the Android APK

Requirements:

- **JDK 21** (Capacitor 9 compiles with Java 21; JDK 17 fails).
- **Android SDK Platform 37** (`platforms;android-37.0`) and **Build-Tools 37.0.0**.
- `ANDROID_HOME` set, or `android/local.properties` with `sdk.dir=/absolute/path/to/android-sdk`.
- The Gradle wrapper downloads Gradle 9.8.2 on the first run.

Copy the latest web build into the native project:

```bash
npm run android:sync
```

Debug APK: `cd android && ./gradlew assembleDebug`. Output: `android/app/build/outputs/apk/debug/app-debug.apk`.

Release APK (minified, signed with your own key):

```bash
keytool -genkeypair -v -keystore creatorpilot-release.keystore \
  -alias creatorpilot -keyalg RSA -keysize 4096 -validity 10000
export CP_ANDROID_KEYSTORE=/absolute/path/creatorpilot-release.keystore
export CP_ANDROID_KEYSTORE_PASSWORD='your-store-password'
export CP_ANDROID_KEY_ALIAS=creatorpilot
export CP_ANDROID_KEY_PASSWORD='your-key-password'
cd android && ./gradlew assembleRelease
```

Output: `android/app/build/outputs/apk/release/app-release.apk`. Without the `CP_ANDROID_*` variables the release APK is left unsigned.

The Android project keeps version `0.2.0` (code `2`), app ID `com.creatorpilot.aistudio`, min SDK `26`, compile/target SDK `37`. The Android build shares the web UI, so it shows the local engine as unavailable and has no model download. Android on-device inference is separate work.

## 9. Project structure

```text
electron/
  main.cjs             Desktop shell, IPC handlers, cp-asset output protocol
  preload.cjs          Sandboxed bridge: engine and model functions only
  model-catalog.cjs    SDXL Base 1.0 file list with real sizes and SHA-256 digests
  model-download.cjs   Streaming downloader: hash while writing, resume, disk check, verify, remove
  engine.cjs           Python discovery, worker process, job events, PNG output validation
  installer.nsi        Windows installer script (NSIS 3)
engine/
  worker.py            Local SDXL worker (diffusers + PyTorch CUDA / XPU / CPU), JSON-lines protocol
  requirements.txt     diffusers, transformers, accelerate, safetensors, Pillow
  setup-windows.ps1    One-time Windows setup (matching PyTorch wheel + packages + self-check)
android/               Capacitor 9 native Android project
scripts/
  make-icons.mjs       App icon, ICO and Android launcher/splash generator
  package-windows.mjs  Electron runtime download, EXE branding, portable ZIP
  test-engine.mjs      Node tests for the engine modules that do not need a GPU
src/
  components/          Sidebar, Topbar, job drawer, project and import dialogs
  context/             Workspace state, engine events, job state machine, persistence
  data/                Sample projects, templates, model catalogue, module blueprints
  lib/                 desktop bridge types, manifest checks, pack hashing, hardware hints
  pages/               Overview, Image Studio, Models, Settings, module blueprints
  styles/              Responsive interface styles
public/                Sample artwork and the tiny offline test pack
build/                 Generated app icons (committed)
release/               Built installers and packages (ignored by git)
```

## 10. Roadmap mapping

| Plan milestone | Status in this repository |
| --- | --- |
| Phase 0 — Foundation hardening | Typed web workspace, persistent state, error handling, Windows and Android shells |
| Phase 1 — Hardware and model manager | Engine GPU/VRAM report, catalogue download with SHA-256 checks, manifest checks, pack verification, activation, disk verify |
| Phase 2 — Image Engine | SDXL Base 1.0 generation through a local PyTorch worker (NVIDIA CUDA, Intel XPU or CPU), honest job states, cancellation and validated PNG output (Windows desktop) |
| Phase 3+ | Module blueprints only, with entry gates from the plan. No adapters for video, upscaling or speech yet. |

## 11. Build verification and limits

What was checked in the Linux cloud build environment (no NVIDIA GPU, no Windows machine):

- **Type check and web build** — `npm run typecheck` and `npm run build` pass.
- **Engine module tests** — `npm run test:engine` passes 9 tests: catalogue digest format, verified download, wrong-digest rejection and deletion, cancel + resume with a `Range` request, disk verification detecting a one-byte change, removal, request validation, and `EngineService` forwarding worker states and rejecting a non-PNG output (using a fake worker process).
- **Live download check** — `model-download.cjs` downloaded the real `model_index.json` from `stabilityai/stable-diffusion-xl-base-1.0` on Hugging Face and accepted it after checking its SHA-256. The four weight files (6.9 GB) were not downloaded in full here.
- **UI flows** — a headless Chromium test drove the built UI in web mode and in desktop mode with a mocked preload bridge: install with progress and per-file display, the verified state, activation, generation progress, completed PNG shown as a project asset, cancel, retry, verify files on disk, remove, blocked state when the engine is unavailable, and the Activity drawer. The mock proves the UI wiring, not the real engine.
- **Worker** — `python3 engine/worker.py --hello` runs and reports the real status (here: “PyTorch is not installed”, because it is not installed in this container). `py_compile` passes. The CUDA, XPU and CPU generation paths have **not** run on real hardware, because this environment has no GPU, no Windows machine and no PyTorch.
- **Windows packages** — built with `npm run package:win` and NSIS; contents were inspected, including `engine/` and `electron/preload.cjs`. The app and the engine were **not** launched on Windows, and the Electron shell was **not** started here (no display).

Before you rely on local generation, run the app on your Windows RTX machine, run `engine\setup-windows.ps1`, install SDXL Base 1.0, and generate one test image. Treat this as an engine preview: the first job's speed and VRAM use depend on your GPU, driver and PyTorch build, and they have not been measured here.
