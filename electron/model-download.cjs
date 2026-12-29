// Model downloader for the CreatorPilot desktop engine.
// Streams each file to <model folder>/<path>.part, hashes it while writing, and only renames it to
// its final name after the byte size and SHA-256 digest match the catalogue entry.
'use strict';

const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { fileUrl } = require('./model-catalog.cjs');

const RECORD_NAME = 'creatorpilot-model.json';
const DISK_MARGIN_BYTES = 256 * 1024 * 1024;
const PROGRESS_INTERVAL_MS = 250;

function isSafeRelativePath(value) {
  if (!value || value.startsWith('/') || value.startsWith('\\') || /^[a-zA-Z]:[\\/]/.test(value)) return false;
  if (value.includes('\0')) return false;
  return !value.replace(/\\/g, '/').split('/').some((part) => part === '..' || part === '.');
}

function safeJoin(baseDir, relativePath) {
  if (!isSafeRelativePath(relativePath)) throw new Error(`Unsafe file path in model catalogue: ${relativePath}`);
  const target = path.resolve(baseDir, relativePath);
  const base = path.resolve(baseDir) + path.sep;
  if (!target.startsWith(base)) throw new Error(`File path leaves the model folder: ${relativePath}`);
  return target;
}

function hashOfFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function statOrNull(filePath) {
  try {
    const info = await fsp.stat(filePath);
    return info.isFile() ? info : null;
  } catch {
    return null;
  }
}

async function writeJsonAtomic(filePath, value) {
  const tempPath = `${filePath}.tmp`;
  await fsp.writeFile(tempPath, JSON.stringify(value, null, 2) + '\n', 'utf8');
  await fsp.rename(tempPath, filePath);
}

function formatGb(bytes) {
  return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
}

class ModelDownloader extends EventEmitter {
  constructor({ modelsDir, catalog }) {
    super();
    this.modelsDir = modelsDir;
    this.catalog = catalog;
    this.active = new Map();
  }

  getModel(modelId) {
    const model = Object.prototype.hasOwnProperty.call(this.catalog, modelId) ? this.catalog[modelId] : null;
    if (!model) throw new Error(`Unknown model: ${modelId}`);
    return model;
  }

  modelDir(modelId) {
    return path.join(this.modelsDir, modelId);
  }

  recordPath(modelId) {
    return path.join(this.modelDir(modelId), RECORD_NAME);
  }

  async readRecord(modelId) {
    try {
      const record = JSON.parse(await fsp.readFile(this.recordPath(modelId), 'utf8'));
      if (record && record.modelId === modelId && Array.isArray(record.files)) return record;
    } catch {
      // No record yet.
    }
    return null;
  }

  installedInfo(model, record) {
    return {
      id: model.id,
      name: model.name,
      task: model.task,
      adapter: model.adapter ?? null,
      license: model.license,
      totalBytes: model.totalBytes,
      files: model.files.map((file) => ({ path: file.path, size: file.size, sha256: file.sha256 })),
      installedAt: record?.installedAt ?? null,
      state: 'installed',
    };
  }

  async getInstallState(modelId) {
    const model = this.getModel(modelId);
    const dir = this.modelDir(modelId);
    const record = await this.readRecord(modelId);
    let presentBytes = 0;
    let presentFiles = 0;
    for (const file of model.files) {
      const finalPath = safeJoin(dir, file.path);
      const info = await statOrNull(finalPath);
      if (info && info.size === file.size) {
        presentBytes += file.size;
        presentFiles += 1;
        continue;
      }
      // Bytes saved in a partial file still count as progress for a resumed install.
      const partInfo = await statOrNull(`${finalPath}.part`);
      if (partInfo) presentBytes += Math.min(partInfo.size, file.size);
    }
    const recordedAll =
      Boolean(record) &&
      Boolean(record.installedAt) &&
      model.files.every((file) =>
        record.files.some((entry) => entry.path === file.path && entry.sha256 === file.sha256 && entry.size === file.size),
      );
    if (recordedAll && presentFiles === model.files.length) {
      return { ...this.installedInfo(model, record), installed: true, verified: true, presentBytes, path: dir };
    }
    return {
      ...this.installedInfo(model, record),
      installed: false,
      verified: false,
      presentBytes,
      state: presentBytes > 0 ? 'incomplete' : 'not-installed',
      path: dir,
    };
  }

  async listModels() {
    const models = [];
    for (const model of Object.values(this.catalog)) {
      const state = await this.getInstallState(model.id);
      models.push({
        id: model.id,
        name: model.name,
        task: model.task,
        adapter: model.adapter ?? null,
        totalBytes: model.totalBytes,
        license: model.license,
        repo: model.repo,
        rev: model.revision,
        installed: state.installed,
        installedAt: state.installedAt,
        state: state.state,
        presentBytes: state.presentBytes,
        path: state.path,
        files: state.installed ? state.files : [],
      });
    }
    return models;
  }

  async start(modelId) {
    const model = this.getModel(modelId);
    if (this.active.has(modelId)) throw new Error('This model is already downloading.');
    const dir = this.modelDir(modelId);
    await fsp.mkdir(dir, { recursive: true });

    // Check free disk space before any network traffic.
    const existingRecord = await this.readRecord(modelId);
    let alreadyOnDisk = 0;
    for (const file of model.files) {
      const info = await statOrNull(safeJoin(dir, file.path));
      if (info && info.size === file.size) alreadyOnDisk += file.size;
    }
    let freeBytes = null;
    try {
      const stats = await fsp.statfs(this.modelsDir);
      freeBytes = Number(stats.bavail) * Number(stats.bsize);
    } catch {
      freeBytes = null;
    }
    const needed = Math.max(0, model.totalBytes - alreadyOnDisk) + DISK_MARGIN_BYTES;
    if (freeBytes !== null && freeBytes < needed) {
      throw new Error(
        `Not enough free disk space. This download needs ${formatGb(needed)} in ${this.modelsDir}, but only ${formatGb(freeBytes)} is free.`,
      );
    }

    const state = { controller: new AbortController(), cancelled: false };
    this.active.set(modelId, state);
    this.emit('event', { type: 'started', modelId, overallTotal: model.totalBytes, overallBytes: 0, percent: 0 });
    // Run in the background. Progress and the final result arrive through events.
    this.#run(model, dir, state, existingRecord).catch((error) => {
      if (state.cancelled || error?.name === 'AbortError') {
        this.emit('event', { type: 'cancelled', modelId });
      } else {
        this.emit('event', { type: 'error', modelId, message: error?.message || 'The download failed.' });
      }
    }).finally(() => {
      if (this.active.get(modelId) === state) this.active.delete(modelId);
    });
    return { ok: true };
  }

  cancel(modelId) {
    const state = this.active.get(modelId);
    if (!state) return false;
    state.cancelled = true;
    state.controller.abort();
    return true;
  }

  async remove(modelId) {
    this.getModel(modelId);
    const state = this.active.get(modelId);
    if (state) {
      this.cancel(modelId);
      for (let attempt = 0; attempt < 20 && this.active.has(modelId); attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    await fsp.rm(this.modelDir(modelId), { recursive: true, force: true });
    return { ok: true };
  }

  async verify(modelId) {
    const model = this.getModel(modelId);
    const dir = this.modelDir(modelId);
    const problems = [];
    const files = [];
    for (const file of model.files) {
      const finalPath = safeJoin(dir, file.path);
      const info = await statOrNull(finalPath);
      if (!info) {
        problems.push({ path: file.path, reason: 'missing' });
        continue;
      }
      if (info.size !== file.size) {
        problems.push({ path: file.path, reason: 'size' });
        continue;
      }
      const digest = await hashOfFile(finalPath);
      if (digest !== file.sha256) {
        problems.push({ path: file.path, reason: 'sha256' });
        continue;
      }
      files.push({ path: file.path, size: file.size, sha256: file.sha256, sha256Verified: true, state: 'verified' });
    }
    const ok = problems.length === 0;
    if (!ok) {
      // Keep the record so the UI can show partial progress. Try to move corrupt files out of the way.
      for (const problem of problems) {
        if (problem.reason !== 'missing') {
          await fsp.rm(safeJoin(dir, problem.path), { force: true }).catch(() => {});
        }
      }
    }
    return { ok, modelId, problems, files, checkedAt: new Date().toISOString() };
  }

  async #run(model, dir, state, existingRecord) {
    const signal = state.controller.signal;
    const record = existingRecord ?? {
      schema: 1,
      modelId: model.id,
      name: model.name,
      repo: model.repo,
      revision: model.revision,
      license: model.license,
      files: [],
      installedAt: null,
    };
    if (!record.license) record.license = model.license;
    if (!record.repo) record.repo = model.repo;

    const recorded = new Map(record.files.map((entry) => [entry.path, entry]));
    let completedBytes = 0;
    for (const file of model.files) {
      if (recorded.has(file.path)) {
        const info = await statOrNull(safeJoin(dir, file.path));
        if (info && info.size === file.size) completedBytes += file.size;
      }
    }

    let speedSamples = [{ at: Date.now(), bytes: completedBytes }];

    const emitProgress = (payload) => {
      const now = Date.now();
      let speed = 0;
      if (payload.phase === 'downloading') {
        speedSamples.push({ at: now, bytes: payload.overallBytes });
        if (speedSamples.length > 12) speedSamples = speedSamples.slice(-12);
        const first = speedSamples[0];
        const elapsed = (now - first.at) / 1000;
        if (elapsed > 0.5) speed = Math.max(0, (payload.overallBytes - first.bytes) / elapsed);
      }
      const remaining = Math.max(0, model.totalBytes - payload.overallBytes);
      const etaSeconds = speed > 0 && payload.phase === 'downloading' ? Math.round(remaining / speed) : null;
      this.emit('event', {
        type: payload.phase === 'verifying' ? 'verifying' : 'progress',
        modelId: model.id,
        percent: Math.min(100, Math.round((payload.overallBytes / model.totalBytes) * 100)),
        overallBytes: payload.overallBytes,
        overallTotal: model.totalBytes,
        bytesPerSecond: Math.round(speed),
        etaSeconds,
        file: payload.file,
        fileIndex: payload.fileIndex,
        fileCount: model.files.length,
        filePercent: payload.filePercent,
      });
    };

    const fileCount = model.files.length;
    for (let index = 0; index < fileCount; index += 1) {
      if (state.cancelled) return this.emit('event', { type: 'cancelled', modelId: model.id });
      const file = model.files[index];
      const finalPath = safeJoin(dir, file.path);
      const partPath = `${finalPath}.part`;
      await fsp.mkdir(path.dirname(finalPath), { recursive: true });

      const base = completedBytes;

      // 1. An existing final file: keep it only if it really matches.
      const existing = await statOrNull(finalPath);
      if (existing) {
        const entry = recorded.get(file.path);
        if (existing.size === file.size && entry && entry.sha256 === file.sha256 && entry.size === file.size) {
          completedBytes += file.size;
          this.emit('event', { type: 'file-complete', modelId: model.id, file: file.path, fileIndex: index + 1, fileCount });
          continue;
        }
        if (existing.size === file.size) {
          emitProgress({ phase: 'verifying', file: file.path, fileIndex: index + 1, filePercent: 0, overallBytes: base });
          const digest = await hashOfFile(finalPath);
          if (state.cancelled) return this.emit('event', { type: 'cancelled', modelId: model.id });
          if (digest === file.sha256) {
            recorded.set(file.path, { path: file.path, size: file.size, sha256: file.sha256 });
            record.files = [...recorded.values()];
            await writeJsonAtomic(this.recordPath(model.id), record);
            completedBytes += file.size;
            this.emit('event', { type: 'file-complete', modelId: model.id, file: file.path, fileIndex: index + 1, fileCount });
            continue;
          }
        }
        // Wrong size or wrong checksum: discard and download again.
        await fsp.rm(finalPath, { force: true });
        recorded.delete(file.path);
      }

      // 2. Prepare the partial file: resume when possible.
      let have = 0;
      const partInfo = await statOrNull(partPath);
      if (partInfo) {
        if (partInfo.size > file.size) await fsp.rm(partPath, { force: true });
        else if (partInfo.size === file.size) {
          emitProgress({ phase: 'verifying', file: file.path, fileIndex: index + 1, filePercent: 100, overallBytes: base });
          const digest = await hashOfFile(partPath);
          if (state.cancelled) return this.emit('event', { type: 'cancelled', modelId: model.id });
          if (digest === file.sha256) {
            await fsp.rename(partPath, finalPath);
            recorded.set(file.path, { path: file.path, size: file.size, sha256: file.sha256 });
            record.files = [...recorded.values()];
            await writeJsonAtomic(this.recordPath(model.id), record);
            completedBytes += file.size;
            this.emit('event', { type: 'file-complete', modelId: model.id, file: file.path, fileIndex: index + 1, fileCount });
            continue;
          }
          await fsp.rm(partPath, { force: true });
        } else {
          have = partInfo.size;
        }
      }

      const hash = createHash('sha256');
      if (have > 0) {
        emitProgress({ phase: 'verifying', file: file.path, fileIndex: index + 1, filePercent: Math.round((have / file.size) * 100), overallBytes: base + have });
        const partialStream = fs.createReadStream(partPath);
        for await (const chunk of partialStream) {
          if (state.cancelled) return this.emit('event', { type: 'cancelled', modelId: model.id });
          hash.update(chunk);
        }
      }

      const url = fileUrl(model, file.path);
      const headers = { 'User-Agent': 'CreatorPilot-AI-Studio/0.3 (local model downloader)' };
      if (have > 0) headers.Range = `bytes=${have}-`;

      let response;
      try {
        response = await fetch(url, { redirect: 'follow', signal, headers });
      } catch (error) {
        if (state.cancelled || error?.name === 'AbortError') return this.emit('event', { type: 'cancelled', modelId: model.id });
        throw new Error(`Could not reach ${model.repo} for ${file.path}: ${error?.message || 'network error'}`);
      }

      if (have > 0 && response.status === 416) {
        // The server rejected the resume range. Start this file again from zero.
        await response.body?.cancel().catch(() => {});
        await fsp.rm(partPath, { force: true });
        have = 0;
        response = await fetch(url, { redirect: 'follow', signal, headers: { 'User-Agent': headers['User-Agent'] } });
      }

      if (!response.ok && response.status !== 206) {
        await response.body?.cancel().catch(() => {});
        const hint = response.status === 404 ? ' The file is not at the expected address.' : '';
        throw new Error(`Download failed for ${file.path} (HTTP ${response.status}).${hint}`);
      }
      if (!response.body) throw new Error(`Download failed for ${file.path}: the server sent no data.`);

      if (have > 0 && response.status === 200) {
        // The server ignored the Range header. Restart the file.
        have = 0;
        hash.digest();
        // Re-create the hash because digest() finalizes it.
        // eslint-disable-next-line no-param-reassign
      }
      const useHash = have > 0 && response.status === 206 ? hash : createHash('sha256');
      const startAt = have;

      const writeStream = fs.createWriteStream(partPath, { flags: startAt > 0 ? 'a' : 'w' });
      let received = startAt;
      let lastEmit = 0;
      try {
        for await (const chunk of response.body) {
          if (state.cancelled) throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
          const buffer = Buffer.from(chunk);
          useHash.update(buffer);
          received += buffer.length;
          if (received > file.size) {
            throw new Error(`${file.path} is larger than the size listed in the model catalogue.`);
          }
          if (!writeStream.write(buffer)) {
            await new Promise((resolve, reject) => {
              writeStream.once('drain', resolve);
              writeStream.once('error', reject);
            });
          }
          const now = Date.now();
          if (now - lastEmit >= PROGRESS_INTERVAL_MS) {
            lastEmit = now;
            emitProgress({
              phase: 'downloading',
              file: file.path,
              fileIndex: index + 1,
              filePercent: Math.round((received / file.size) * 100),
              overallBytes: base + received,
            });
          }
        }
      } catch (error) {
        await new Promise((resolve) => writeStream.end(resolve)).catch(() => {});
        if (state.cancelled || error?.name === 'AbortError') return this.emit('event', { type: 'cancelled', modelId: model.id });
        throw error;
      }
      await new Promise((resolve, reject) => {
        writeStream.end(() => resolve());
        writeStream.once('error', reject);
      });

      if (state.cancelled) return this.emit('event', { type: 'cancelled', modelId: model.id });

      if (received !== file.size) {
        // Keep the partial file for resume, but report the error.
        throw new Error(`Download of ${file.path} stopped early (${received} of ${file.size} bytes). Start the download again to resume.`);
      }

      emitProgress({ phase: 'verifying', file: file.path, fileIndex: index + 1, filePercent: 100, overallBytes: base + received });
      const digest = useHash.digest('hex');
      if (digest !== file.sha256) {
        await fsp.rm(partPath, { force: true });
        throw new Error(`SHA-256 check failed for ${file.path}. The downloaded file did not match the catalogue and was deleted.`);
      }
      await fsp.rename(partPath, finalPath);
      recorded.set(file.path, { path: file.path, size: file.size, sha256: file.sha256 });
      record.files = [...recorded.values()];
      await writeJsonAtomic(this.recordPath(model.id), record);
      completedBytes += file.size;
      speedSamples = [{ at: Date.now(), bytes: completedBytes }];
      this.emit('event', { type: 'file-complete', modelId: model.id, file: file.path, fileIndex: index + 1, fileCount });
    }

    // Final check: every file is present with the right size and a recorded checksum.
    record.installedAt = new Date().toISOString();
    record.completedAt = record.installedAt;
    await writeJsonAtomic(this.recordPath(model.id), record);
    const installed = await this.getInstallState(model.id);
    if (!installed.installed) {
      throw new Error('The download finished, but some model files are missing. Run Install again to repair them.');
    }
    this.emit('event', {
      type: 'done',
      modelId: model.id,
      percent: 100,
      overallBytes: model.totalBytes,
      overallTotal: model.totalBytes,
      installed: {
        id: model.id,
        name: model.name,
        task: model.task,
        adapter: model.adapter ?? null,
        license: model.license,
        totalBytes: model.totalBytes,
        files: installed.files,
        installedAt: installed.installedAt,
        state: 'installed',
      },
    });
  }
}

module.exports = { ModelDownloader, isSafeRelativePath, RECORD_NAME };
