// CreatorPilot AI Studio desktop shell.
// The renderer is the same static build used on the web and Android. It has no Node access.
// Model downloads and CUDA inference run in the main process and the Python worker.
const { app, BrowserWindow, Menu, ipcMain, net, protocol, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { MODEL_CATALOG } = require('./model-catalog.cjs');
const { ModelDownloader } = require('./model-download.cjs');
const { EngineService } = require('./engine.cjs');

const APP_NAME = 'CreatorPilot AI Studio';
const ICON_PATH = path.join(__dirname, '..', 'build', 'icon.png');

app.setName(APP_NAME);

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'cp-asset',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

let mainWindow = null;
let engine = null;

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#0b0d0b',
    title: APP_NAME,
    icon: ICON_PATH,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const indexPath = path.join(__dirname, '..', 'dist', 'index.html');
  mainWindow.loadURL(pathToFileURL(indexPath).toString());

  // This build does not use external links. If a future page adds one, open it in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) event.preventDefault();
  });
}

// Serves generated PNG files from the app output folder only. The renderer cannot use this
// scheme to read any other file.
function registerAssetProtocol(outputsDir) {
  const root = path.resolve(outputsDir);
  protocol.handle('cp-asset', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== 'outputs') return new Response('Not found', { status: 404 });
      const name = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) {
        return new Response('Not found', { status: 404 });
      }
      const filePath = path.join(root, name);
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile() || !name.toLowerCase().endsWith('.png')) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(filePath).toString());
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

function registerIpc({ downloader, modelsDir }) {
  ipcMain.handle('cp:engine-status', () => engine.getStatus());
  ipcMain.handle('cp:engine-refresh', () => engine.refreshStatus());
  ipcMain.handle('cp:generate', async (_event, job) => {
    try {
      await engine.generate(job);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        blocked: Boolean(error && error.blocked),
        message: (error && error.message) || 'The engine could not start this job.',
      };
    }
  });
  ipcMain.handle('cp:cancel', (_event, jobId) => engine.cancel(jobId));

  ipcMain.handle('cp:models-catalog', async () => ({ modelsDir, models: await downloader.listModels() }));
  ipcMain.handle('cp:model-download', async (_event, modelId) => {
    try {
      await downloader.start(modelId);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: (error && error.message) || 'The download could not start.' };
    }
  });
  ipcMain.handle('cp:model-download-cancel', (_event, modelId) => ({ ok: downloader.cancel(modelId) }));
  ipcMain.handle('cp:model-remove', async (_event, modelId) => {
    try {
      await downloader.remove(modelId);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: (error && error.message) || 'The model folder could not be removed.' };
    }
  });
  ipcMain.handle('cp:model-verify', async (_event, modelId) => {
    try {
      return await downloader.verify(modelId);
    } catch (error) {
      return { ok: false, modelId, problems: [], files: [], message: (error && error.message) || 'The model files could not be verified.' };
    }
  });
}

Menu.setApplicationMenu(null);

app.whenReady().then(() => {
  const userData = app.getPath('userData');
  const modelsDir = path.join(userData, 'models');
  const outputsDir = path.join(userData, 'outputs');
  fs.mkdirSync(outputsDir, { recursive: true });
  fs.mkdirSync(modelsDir, { recursive: true });

  const downloader = new ModelDownloader({ modelsDir, catalog: MODEL_CATALOG });
  downloader.on('event', (event) => send('cp:model-event', event));

  engine = new EngineService({
    workerPath: path.join(__dirname, '..', 'engine', 'worker.py'),
    outputsDir,
    modelDownloader: downloader,
    catalog: MODEL_CATALOG,
  });
  engine.on('event', (event) => send('cp:engine-event', event));
  engine.on('status', (status) => send('cp:engine-status-event', status));

  registerAssetProtocol(outputsDir);
  registerIpc({ downloader, modelsDir });
  createWindow();

  // Warm up the engine check so the first status request is fast.
  engine.refreshStatus().catch(() => {});

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  engine?.dispose();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
