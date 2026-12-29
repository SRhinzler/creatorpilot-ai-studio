// Builds the Windows x64 portable app from the official Electron runtime and ./dist.
// Usage: npm run package:win
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import * as PELibrary from 'pe-library';
import * as ResEdit from 'resedit';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const ELECTRON_VERSION = '45.8.2';
const APP_NAME = 'CreatorPilot AI Studio';
const EXE_NAME = `${APP_NAME}.exe`;
const stageName = `CreatorPilot-AI-Studio-${pkg.version}-win-x64`;
const cacheDir = path.join(root, 'build-cache');
const electronZip = path.join(cacheDir, `electron-v${ELECTRON_VERSION}-win32-x64.zip`);
const stageDir = path.join(cacheDir, 'win-unpacked');
const releaseDir = path.join(root, 'release');
const outputZip = path.join(releaseDir, `${stageName}.zip`);

async function download(url, file) {
  console.log(`Downloading ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}): ${url}`);
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(file));
}

function copyDir(source, target) {
  fs.cpSync(source, target, {
    recursive: true,
    dereference: true,
    filter: (item) => !item.includes('__pycache__') && !item.endsWith('.pyc'),
  });
}

function patchExecutable(exePath) {
  const exe = PELibrary.NtExecutable.from(fs.readFileSync(exePath));
  const resources = PELibrary.NtExecutableResource.from(exe);
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, 'build', 'icon.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(resources.entries);
  if (groups.length === 0) throw new Error('The Electron executable has no icon group to replace.');
  for (const group of groups) {
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
      resources.entries,
      group.id,
      group.lang,
      iconFile.icons.map((item) => item.data),
    );
  }

  const versions = ResEdit.Resource.VersionInfo.fromEntries(resources.entries);
  if (versions.length === 0) throw new Error('The Electron executable has no version resource.');
  const version = versions[0];
  const language = { lang: 1033, codepage: 1200 };
  version.setFileVersion(pkg.version, 1033);
  version.setProductVersion(pkg.version, 1033);
  version.setStringValues(language, {
    CompanyName: 'CreatorPilot',
    FileDescription: APP_NAME,
    FileVersion: pkg.version,
    InternalName: EXE_NAME,
    LegalCopyright: 'Copyright (C) 2026 CreatorPilot',
    OriginalFilename: EXE_NAME,
    ProductName: APP_NAME,
    ProductVersion: pkg.version,
  });
  version.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
}

async function main() {
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
    throw new Error('dist/index.html is missing. Run "npm run build" first.');
  }
  await fsp.mkdir(cacheDir, { recursive: true });
  await fsp.mkdir(releaseDir, { recursive: true });

  if (!fs.existsSync(electronZip)) {
    const url = `https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/electron-v${ELECTRON_VERSION}-win32-x64.zip`;
    await download(url, electronZip);
  }

  await fsp.rm(stageDir, { recursive: true, force: true });
  await fsp.mkdir(stageDir, { recursive: true });
  console.log('Extracting Electron runtime');
  new AdmZip(electronZip).extractAllTo(stageDir, true);

  // Keep English Chromium locale packs only; this app has one UI language.
  for (const name of await fsp.readdir(path.join(stageDir, 'locales'))) {
    if (!['en-US.pak', 'en-GB.pak'].includes(name)) {
      await fsp.rm(path.join(stageDir, 'locales', name), { force: true });
    }
  }

  await fsp.rm(path.join(stageDir, 'resources', 'default_app.asar'), { force: true });
  const appDir = path.join(stageDir, 'resources', 'app');
  await fsp.mkdir(appDir, { recursive: true });
  copyDir(path.join(root, 'dist'), path.join(appDir, 'dist'));
  copyDir(path.join(root, 'electron'), path.join(appDir, 'electron'));
  // Python worker and its setup files. Python and PyTorch are installed on the machine separately.
  copyDir(path.join(root, 'engine'), path.join(appDir, 'engine'));
  await fsp.mkdir(path.join(appDir, 'build'), { recursive: true });
  fs.copyFileSync(path.join(root, 'build', 'icon.png'), path.join(appDir, 'build', 'icon.png'));
  await fsp.writeFile(
    path.join(appDir, 'package.json'),
    JSON.stringify(
      {
        name: 'creatorpilot-ai-studio',
        productName: APP_NAME,
        version: pkg.version,
        private: true,
        description: 'Local-first creative workspace',
        main: 'electron/main.cjs',
        author: 'CreatorPilot',
      },
      null,
      2,
    ) + '\n',
  );

  const sourceExe = path.join(stageDir, 'electron.exe');
  const targetExe = path.join(stageDir, EXE_NAME);
  console.log('Branding the executable');
  patchExecutable(sourceExe);
  await fsp.rename(sourceExe, targetExe);

  console.log('Creating portable zip');
  await fsp.rm(outputZip, { force: true });
  const zip = new AdmZip();
  zip.addLocalFolder(stageDir, stageName);
  zip.writeZip(outputZip);
  const sizeMb = (fs.statSync(outputZip).size / 1024 / 1024).toFixed(1);
  console.log(`Built ${path.relative(root, outputZip)} (${sizeMb} MB)`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
