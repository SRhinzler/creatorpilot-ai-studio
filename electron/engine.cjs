// Local engine service for the CreatorPilot desktop app (NVIDIA CUDA, Intel XPU or CPU).
// The UI never runs inference itself. This module starts the Python worker (engine/worker.py),
// forwards JSON-line events to the renderer and checks every output file before a job can complete.
'use strict';

const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const HELLO_TIMEOUT_MS = 30000;
const WORKER_START_TIMEOUT_MS = 60000;
const CANCEL_GRACE_MS = 20000;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ALLOWED_STATES = new Set(['preparing', 'loading_model', 'running', 'postprocessing']);

function blockedError(message) {
  const error = new Error(message);
  error.blocked = true;
  return error;
}

function normalizeHello(info, candidate) {
  // backend: 'cuda' (NVIDIA GPU), 'xpu' (Intel GPU) or 'cpu'. The CPU always works.
  const backend =
    info?.backend === 'cuda' || info?.backend === 'xpu' || info?.backend === 'cpu'
      ? info.backend
      : info?.cuda
        ? 'cuda'
        : info?.ok && info?.torch
          ? 'cpu'
          : null;
  const available = Boolean(info && info.ok && info.torch && backend);
  return {
    available,
    backend,
    python: candidate ? candidate.command : null,
    pythonArgs: candidate ? candidate.args : [],
    pythonPath: info?.executable ?? null,
    pythonVersion: info?.python ?? null,
    torch: info?.torch ?? null,
    diffusers: info?.diffusers ?? null,
    cuda: backend === 'cuda',
    xpu: backend === 'xpu',
    cudaVersion: info?.cudaVersion ?? null,
    gpuName: info?.gpu ?? null,
    vramGb: info?.vramGb ?? null,
    missing: Array.isArray(info?.missing) ? info.missing : [],
    error: available
      ? null
      : info?.error ||
        'The local engine is not available. Install Python 3.11 or 3.12 and run engine\\setup-windows.ps1.',
  };
}

function validateRequest(request) {
  if (!request || typeof request !== 'object') throw new Error('The generation request is missing.');
  const prompt = request.prompt;
  if (typeof prompt !== 'string' || prompt.trim().length === 0) throw new Error('A prompt is required.');
  if (prompt.length > 2000) throw new Error('The prompt is longer than 2000 characters.');
  if (typeof request.negativePrompt !== 'string' || request.negativePrompt.length > 2000) {
    throw new Error('The negative prompt must be text of 2000 characters or fewer.');
  }
  const width = Number(request.width);
  const height = Number(request.height);
  for (const [name, value] of [
    ['width', width],
    ['height', height],
  ]) {
    if (!Number.isInteger(value) || value < 256 || value > 1536 || value % 8 !== 0) {
      throw new Error(`${name} must be a whole number from 256 to 1536 that is divisible by 8.`);
    }
  }
  const steps = Number(request.steps);
  if (!Number.isInteger(steps) || steps < 1 || steps > 100) throw new Error('Steps must be a whole number from 1 to 100.');
  const guidance = Number(request.guidance);
  if (!Number.isFinite(guidance) || guidance < 0 || guidance > 20) throw new Error('Guidance must be between 0 and 20.');
  const seed = Number(request.seed);
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) throw new Error('Seed must be a whole number from 0 to 4294967295.');
  const batch = Number(request.batch);
  if (!Number.isInteger(batch) || batch < 1 || batch > 4) throw new Error('Batch must be a whole number from 1 to 4.');
  return { prompt: prompt.trim(), negativePrompt: request.negativePrompt, width, height, steps, guidance, seed, batch };
}

class EngineService extends EventEmitter {
  constructor({ workerPath, outputsDir, modelDownloader, catalog }) {
    super();
    this.workerPath = workerPath;
    this.outputsDir = outputsDir;
    this.modelDownloader = modelDownloader;
    this.catalog = catalog;
    this.worker = null;
    this.workerInfo = null;
    this.starting = null;
    this.job = null;
    this.statusCache = null;
    this.cancelTimer = null;
    this.stderrTail = '';
  }

  candidatePythons() {
    const list = [];
    if (process.env.CP_PYTHON) list.push({ command: process.env.CP_PYTHON, args: [] });
    if (process.platform === 'win32') {
      list.push(
        { command: 'python', args: [] },
        { command: 'py', args: ['-3.12'] },
        { command: 'py', args: ['-3.11'] },
        { command: 'py', args: ['-3'] },
        { command: 'python3', args: [] },
      );
    } else {
      list.push({ command: 'python3', args: [] }, { command: 'python', args: [] });
    }
    return list;
  }

  pythonEnv() {
    return { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' };
  }

  // Runs `worker.py --hello` for one Python candidate. Resolves with the normalized status and
  // whether the candidate could be started at all.
  probePython(candidate) {
    return new Promise((resolve) => {
      let child;
      try {
        child = spawn(candidate.command, [...candidate.args, this.workerPath, '--hello'], {
          env: this.pythonEnv(),
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch {
        resolve({
          started: false,
          status: normalizeHello({ ok: false, cuda: false, error: `${candidate.command} was not found.` }, candidate),
        });
        return;
      }
      let stdout = '';
      let stderr = '';
      let settled = false;
      const finish = (status, started = true) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          child.kill();
        } catch {
          // The process already ended.
        }
        resolve({ started, status });
      };
      const timer = setTimeout(() => {
        finish(normalizeHello({ ok: false, cuda: false, error: 'The Python engine check timed out.' }, candidate));
      }, HELLO_TIMEOUT_MS);
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
        if (stderr.length > 4000) stderr = stderr.slice(-4000);
      });
      child.on('error', (error) => {
        const message =
          error?.code === 'ENOENT' ? `${candidate.command} was not found.` : error?.message || 'Python could not start.';
        finish(normalizeHello({ ok: false, cuda: false, error: message }, candidate), false);
      });
      child.on('close', () => {
        if (settled) return;
        const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop();
        let info = null;
        try {
          info = line ? JSON.parse(line) : null;
        } catch {
          info = null;
        }
        if (info) {
          finish(normalizeHello(info, candidate));
        } else {
          const detail = (stderr.trim() || 'The Python engine did not answer.').slice(0, 800);
          finish(normalizeHello({ ok: false, cuda: false, error: `The Python engine did not answer: ${detail}` }, candidate));
        }
      });
    });
  }

  // Checks every Python candidate and keeps the best answer: a ready engine first, then a Python
  // with PyTorch, then any Python that answered. Stops as soon as one candidate is fully ready.
  // This matters on Windows, where `python` and `py -3` can be different interpreters.
  async runHello() {
    const candidates = this.candidatePythons();
    let best = null;
    let bestRank = -1;
    let lastStartError = '';
    const rank = (status) => (status.available ? 3 : status.torch ? 2 : status.pythonVersion ? 1 : 0);
    for (const candidate of candidates) {
      const { started, status } = await this.probePython(candidate);
      if (!started) {
        lastStartError = status.error || lastStartError;
        continue;
      }
      if (status.available) return status;
      const score = rank(status);
      if (score > bestRank) {
        best = status;
        bestRank = score;
      }
    }
    if (best) return best;
    return normalizeHello(
      {
        ok: false,
        cuda: false,
        error: `Python 3.11 or 3.12 was not found.${lastStartError ? ` (${lastStartError})` : ''} Install Python from python.org, then run engine\\setup-windows.ps1 to add PyTorch and the engine packages.`,
      },
      null,
    );
  }

  async refreshStatus() {
    const status = await this.runHello();
    this.statusCache = status;
    this.emit('status', status);
    return status;
  }

  async getStatus() {
    if (this.statusCache) return this.statusCache;
    return this.refreshStatus();
  }

  #pythonCommand() {
    const status = this.statusCache;
    if (!status?.python) return null;
    return { command: status.python, args: Array.isArray(status.pythonArgs) ? status.pythonArgs : [] };
  }

  #startWorker() {
    if (this.starting) return this.starting;
    if (this.worker) return Promise.resolve(this.workerInfo);
    const python = this.#pythonCommand();
    if (!python) return Promise.reject(new Error('The Python engine was not found. Run the engine check first.'));

    let child;
    try {
      child = spawn(python.command, [...python.args, this.workerPath], {
        env: this.pythonEnv(),
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      return Promise.reject(new Error(`The engine worker could not start: ${error?.message || 'spawn failed'}`));
    }

    this.stderrTail = '';
    this.worker = child;
    this.starting = new Promise((resolve, reject) => {
      let buffer = '';
      let ready = false;
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          child.kill();
        } catch {
          // Already gone.
        }
        reject(new Error('The engine worker did not start in time.'));
      }, WORKER_START_TIMEOUT_MS);

      const handleLines = (text) => {
        buffer += text;
        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (line) {
            let message = null;
            try {
              message = JSON.parse(line);
            } catch {
              message = null;
            }
            if (message) this.#handleWorkerLine(child, message, ready, (firstMessage) => {
              ready = true;
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              const info = normalizeHello(firstMessage, python);
              this.statusCache = info;
              this.workerInfo = info;
              resolve(info);
            });
          }
          newline = buffer.indexOf('\n');
        }
      };

      child.stdout.on('data', (chunk) => handleLines(chunk.toString('utf8')));
      child.stderr.on('data', (chunk) => {
        this.stderrTail = `${this.stderrTail}${chunk.toString('utf8')}`.slice(-4000);
      });
      child.on('error', (error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`The engine worker could not start: ${error?.message || 'spawn failed'}`));
        }
      });
      child.on('close', (code, signal) => {
        this.#onWorkerExit(child, code, signal);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          const tail = this.stderrTail.trim().split(/\r?\n/).slice(-3).join(' ').slice(-400);
          reject(new Error(`The engine worker stopped before it was ready (${code ?? signal ?? 'unknown'}).${tail ? ` ${tail}` : ''}`));
        }
      });
    }).finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  #handleWorkerLine(child, message, ready, onHello) {
    if (!ready) {
      if (message.type === 'hello') {
        onHello(message);
      } else {
        // Events before the hello line are not tied to a job yet.
        return;
      }
      return;
    }
    if (message.type === 'hello') return;
    const job = this.job;
    if (!job || message.job_id !== job.jobId) {
      if (message.type === 'error' && !message.job_id) {
        this.emit('event', { jobId: '', type: 'error', message: message.message || 'The engine reported an error.' });
      }
      return;
    }
    if (message.type === 'state' && ALLOWED_STATES.has(message.state)) {
      this.emit('event', {
        jobId: job.jobId,
        type: 'state',
        state: message.state,
        note: typeof message.note === 'string' ? message.note : undefined,
      });
      return;
    }
    if (message.type === 'progress') {
      this.emit('event', {
        jobId: job.jobId,
        type: 'progress',
        step: Number(message.step) || 0,
        total: Number(message.total) || 0,
        overallStep: Number(message.overall_step) || 0,
        overallTotal: Number(message.overall_total) || 0,
        imageIndex: Number(message.image_index) || 0,
        imageTotal: Number(message.image_total) || 0,
      });
      return;
    }
    if (message.type === 'result') {
      void this.#completeJob(job, message);
      return;
    }
    if (message.type === 'error') {
      this.#settleJob(job.jobId, {
        type: 'error',
        message: typeof message.message === 'string' && message.message ? message.message : 'The engine reported an error.',
      });
      return;
    }
    if (message.type === 'cancelled') {
      this.#settleJob(job.jobId, { type: 'cancelled' });
    }
  }

  async #completeJob(job, message) {
    try {
      if (job.settled) return;
      const outputs = Array.isArray(message.outputs) ? message.outputs : [];
      if (outputs.length === 0) throw new Error('The engine finished without returning an image file.');
      const root = path.resolve(this.outputsDir);
      const verified = [];
      for (const output of outputs) {
        const filePath = typeof output?.path === 'string' ? path.resolve(output.path) : '';
        if (!filePath || path.dirname(filePath) !== root) {
          throw new Error('The engine returned an output path outside the app output folder.');
        }
        const stat = await fsp.stat(filePath);
        if (!stat.isFile() || stat.size <= PNG_SIGNATURE.length) throw new Error('The output file is empty or missing.');
        const handle = await fsp.open(filePath, 'r');
        let header;
        try {
          header = Buffer.alloc(PNG_SIGNATURE.length);
          await handle.read(header, 0, PNG_SIGNATURE.length, 0);
        } finally {
          await handle.close();
        }
        if (!header.equals(PNG_SIGNATURE)) throw new Error('The output file is not a valid PNG image.');
        const name = path.basename(filePath);
        verified.push({
          name,
          url: `cp-asset://outputs/${encodeURIComponent(name)}`,
          width: Number(output.width) || 0,
          height: Number(output.height) || 0,
          bytes: stat.size,
          seed: Number.isFinite(Number(output.seed)) ? Number(output.seed) : job.request.seed,
        });
      }
      if (job.settled) return;
      this.#settleJob(job.jobId, { type: 'result', outputs: verified });
    } catch (error) {
      this.#settleJob(job.jobId, {
        type: 'error',
        message: error?.message || 'The engine output could not be validated. No image was saved to the project.',
      });
    }
  }

  #settleJob(jobId, event) {
    const job = this.job;
    if (!job || job.jobId !== jobId || job.settled) return;
    job.settled = true;
    this.job = null;
    if (this.cancelTimer) {
      clearTimeout(this.cancelTimer);
      this.cancelTimer = null;
    }
    this.emit('event', { jobId, ...event });
  }

  #onWorkerExit(child, code, signal) {
    if (this.worker === child) {
      this.worker = null;
      this.workerInfo = null;
    }
    const job = this.job;
    if (job && !job.settled) {
      job.settled = true;
      this.job = null;
      if (this.cancelTimer) {
        clearTimeout(this.cancelTimer);
        this.cancelTimer = null;
      }
      if (job.cancelled) {
        this.emit('event', { jobId: job.jobId, type: 'cancelled' });
      } else {
        const tail = this.stderrTail.trim().split(/\r?\n/).slice(-3).join(' ').slice(-400);
        const reason = code !== null && code !== undefined ? `exit code ${code}` : `signal ${signal ?? 'unknown'}`;
        this.emit('event', {
          jobId: job.jobId,
          type: 'error',
          message: `The engine worker stopped unexpectedly (${reason}).${tail ? ` ${tail}` : ''}`,
        });
      }
    }
    // The next request must check the engine again.
    this.statusCache = null;
  }

  #send(message) {
    if (!this.worker || !this.worker.stdin.writable) throw new Error('The engine worker is not running.');
    this.worker.stdin.write(`${JSON.stringify(message)}\n`);
  }

  async generate(job) {
    if (!job || typeof job.jobId !== 'string' || !job.jobId) throw new Error('Missing job id.');
    const model = Object.prototype.hasOwnProperty.call(this.catalog, job.modelId) ? this.catalog[job.modelId] : null;
    if (!model || !model.adapter) throw blockedError('No engine adapter exists for this model.');
    const request = validateRequest(job.request);
    let status = await this.getStatus();
    // The packages may have been installed after the last check. Check again before blocking.
    if (!status.available && this.statusCache) status = await this.refreshStatus();
    if (!status.available) throw blockedError(status.error || 'The local engine is not available.');
    if (!fs.existsSync(this.workerPath)) throw blockedError('The engine worker file is missing from this installation.');
    const install = await this.modelDownloader.getInstallState(model.id);
    if (!install.installed) {
      throw blockedError(`${model.name} files are not installed. Install the model in Model Manager, then try again.`);
    }
    if (this.job) throw new Error('The engine is busy with another job. Wait for it to finish or cancel it.');

    await fsp.mkdir(this.outputsDir, { recursive: true });
    await this.#startWorker();
    if (this.job) throw new Error('The engine is busy with another job. Wait for it to finish or cancel it.');

    const prefix = job.jobId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const entry = { jobId: job.jobId, modelId: model.id, request, prefix, cancelled: false, settled: false };
    this.job = entry;
    try {
      this.#send({
        type: 'generate',
        job_id: job.jobId,
        adapter: model.adapter,
        model_dir: this.modelDownloader.modelDir(model.id),
        request: { ...request, output_dir: this.outputsDir, output_prefix: prefix },
      });
    } catch (error) {
      if (this.job === entry) this.job = null;
      throw error;
    }
    return { ok: true };
  }

  cancel(jobId) {
    const job = this.job;
    if (!job || job.jobId !== jobId) return { ok: false };
    job.cancelled = true;
    try {
      this.#send({ type: 'cancel', job_id: jobId });
    } catch {
      // The worker is gone; the close handler settles the job.
    }
    if (!this.cancelTimer) {
      this.cancelTimer = setTimeout(() => {
        this.cancelTimer = null;
        if (this.job && this.job.jobId === jobId && !this.job.settled) {
          try {
            this.worker?.kill();
          } catch {
            // Already gone.
          }
        }
      }, CANCEL_GRACE_MS);
    }
    return { ok: true };
  }

  dispose() {
    if (this.cancelTimer) {
      clearTimeout(this.cancelTimer);
      this.cancelTimer = null;
    }
    const worker = this.worker;
    this.worker = null;
    this.workerInfo = null;
    if (worker) {
      try {
        worker.stdin.write(`${JSON.stringify({ type: 'shutdown' })}\n`);
      } catch {
        // The worker already stopped.
      }
      setTimeout(() => {
        try {
          worker.kill();
        } catch {
          // Already gone.
        }
      }, 1500);
    }
  }
}

module.exports = { EngineService, validateRequest, normalizeHello };
