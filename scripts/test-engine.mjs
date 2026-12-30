// Tests for the desktop engine modules that do not need a GPU:
// model download checksum handling, resume after cancel, disk verification and request validation.
// Run: npm run test:engine
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { ModelDownloader } = require(path.join(root, 'electron', 'model-download.cjs'));
const { MODEL_CATALOG } = require(path.join(root, 'electron', 'model-catalog.cjs'));
const { validateRequest, normalizeHello } = require(path.join(root, 'electron', 'engine.cjs'));

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function waitForEvent(emitter, predicate, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      emitter.off('event', handler);
      reject(new Error('Timed out waiting for a downloader event.'));
    }, timeoutMs);
    const handler = (event) => {
      if (!predicate(event)) return;
      clearTimeout(timer);
      emitter.off('event', handler);
      resolve(event);
    };
    emitter.on('event', handler);
  });
}

// A tiny HTTP server with Range support and optional slow streaming.
async function startServer(files, { chunkDelayMs = 0, chunkSize = 64 * 1024 } = {}) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const name = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    const content = files[name];
    requests.push({ name, range: req.headers.range || null });
    if (!content) {
      res.writeHead(404).end('not found');
      return;
    }
    let start = 0;
    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d+)-$/.exec(range);
      if (match) start = Number(match[1]);
      if (start >= content.length) {
        res.writeHead(416, { 'Content-Range': `bytes */${content.length}` }).end();
        return;
      }
      res.writeHead(206, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': content.length - start,
        'Content-Range': `bytes ${start}-${content.length - 1}/${content.length}`,
      });
    } else {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': content.length });
    }
    for (let offset = start; offset < content.length; offset += chunkSize) {
      if (res.destroyed) return;
      res.write(content.subarray(offset, Math.min(content.length, offset + chunkSize)));
      if (chunkDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, chunkDelayMs));
    }
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}/`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function testCatalog(baseUrl, files) {
  const entries = Object.entries(files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([filePath, content]) => ({ path: filePath, size: content.length, sha256: sha256(content) }));
  return {
    'test-model': {
      id: 'test-model',
      name: 'Test Model',
      task: 'Image',
      adapter: 'sdxl',
      repo: 'local/test',
      revision: 'main',
      baseUrl,
      license: { name: 'MIT', url: 'https://example.com/license' },
      totalBytes: entries.reduce((sum, entry) => sum + entry.size, 0),
      files: entries,
    },
  };
}

test('catalogue checksums are well formed and sizes add up', () => {
  for (const model of Object.values(MODEL_CATALOG)) {
    assert.ok(model.files.length > 0, `${model.id} has files`);
    let total = 0;
    for (const file of model.files) {
      assert.match(file.sha256, /^[a-f0-9]{64}$/, `${model.id}:${file.path} digest`);
      assert.ok(file.size > 0, `${model.id}:${file.path} size`);
      total += file.size;
    }
    assert.equal(total, model.totalBytes, `${model.id} total byte count`);
  }
  const sdxl = MODEL_CATALOG['sdxl-base-1.0'];
  assert.equal(sdxl.files.length, 18);
  assert.ok(sdxl.totalBytes > 6_900_000_000 && sdxl.totalBytes < 7_000_000_000, 'SDXL fp16 size is about 6.9 GB');
});

test('download verifies every SHA-256 and marks the model installed', async () => {
  const files = {
    'a/config.json': Buffer.from('{"hello":"config"}\n'),
    'b/weights.bin': Buffer.alloc(300_000, 7),
  };
  const server = await startServer(files);
  const modelsDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cp-dl-'));
  try {
    const downloader = new ModelDownloader({ modelsDir, catalog: testCatalog(server.baseUrl, files) });
    const done = waitForEvent(downloader, (event) => event.type === 'done' || event.type === 'error');
    await downloader.start('test-model');
    const result = await done;
    assert.equal(result.type, 'done', result.message || 'download finished');
    const state = await downloader.getInstallState('test-model');
    assert.equal(state.installed, true);
    assert.equal(state.files.length, 2);
    const onDisk = await fsp.readFile(path.join(modelsDir, 'test-model', 'b', 'weights.bin'));
    assert.equal(sha256(onDisk), sha256(files['b/weights.bin']));
    const record = JSON.parse(await fsp.readFile(path.join(modelsDir, 'test-model', 'creatorpilot-model.json'), 'utf8'));
    assert.equal(record.files.length, 2);
    assert.ok(record.installedAt);
    const verify = await downloader.verify('test-model');
    assert.equal(verify.ok, true);
  } finally {
    await server.close();
    await fsp.rm(modelsDir, { recursive: true, force: true });
  }
});

test('a file with the wrong SHA-256 is rejected and deleted', async () => {
  const good = { 'weights.bin': Buffer.alloc(200_000, 3) };
  const server = await startServer(good);
  const catalog = testCatalog(server.baseUrl, good);
  // The catalogue promises a different digest than the server sends.
  catalog['test-model'].files[0].sha256 = 'f'.repeat(64);
  const modelsDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cp-dl-'));
  try {
    const downloader = new ModelDownloader({ modelsDir, catalog });
    const result = await new Promise(async (resolve) => {
      downloader.on('event', (event) => {
        if (event.type === 'done' || event.type === 'error') resolve(event);
      });
      await downloader.start('test-model');
    });
    assert.equal(result.type, 'error');
    assert.match(result.message, /SHA-256 check failed/);
    const state = await downloader.getInstallState('test-model');
    assert.equal(state.installed, false);
    const leftovers = await fsp.readdir(path.join(modelsDir, 'test-model')).catch(() => []);
    assert.equal(leftovers.includes('weights.bin'), false);
    assert.equal(leftovers.includes('weights.bin.part'), false);
  } finally {
    await server.close();
    await fsp.rm(modelsDir, { recursive: true, force: true });
  }
});

test('cancel keeps partial bytes and the next start resumes with a range request', async () => {
  const big = Buffer.alloc(900_000);
  for (let index = 0; index < big.length; index += 1) big[index] = index % 251;
  const files = { 'weights.bin': big };
  const slow = await startServer(files, { chunkDelayMs: 25, chunkSize: 30_000 });
  const modelsDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cp-dl-'));
  try {
    const catalog = testCatalog(slow.baseUrl, files);
    const downloader = new ModelDownloader({ modelsDir, catalog });
    const firstProgress = waitForEvent(downloader, (event) => event.type === 'progress' && (event.overallBytes ?? 0) > 0);
    const cancelled = waitForEvent(downloader, (event) => event.type === 'cancelled' || event.type === 'done');
    await downloader.start('test-model');
    await firstProgress;
    assert.equal(downloader.cancel('test-model'), true);
    const stopEvent = await cancelled;
    assert.equal(stopEvent.type, 'cancelled');
    const part = await fsp.stat(path.join(modelsDir, 'test-model', 'weights.bin.part'));
    assert.ok(part.size > 0 && part.size < big.length, 'partial file is kept');
    const before = await downloader.getInstallState('test-model');
    assert.equal(before.installed, false);
    assert.equal(before.state, 'incomplete');

    const fast = await startServer(files);
    try {
      const resumed = new ModelDownloader({ modelsDir, catalog: testCatalog(fast.baseUrl, files) });
      const done = waitForEvent(resumed, (event) => event.type === 'done' || event.type === 'error');
      await resumed.start('test-model');
      const result = await done;
      assert.equal(result.type, 'done', result.message || 'resumed download finished');
      assert.ok(fast.requests.some((request) => request.range && request.range.startsWith('bytes=')), 'resume used a Range header');
      const onDisk = await fsp.readFile(path.join(modelsDir, 'test-model', 'weights.bin'));
      assert.equal(sha256(onDisk), sha256(big));
    } finally {
      await fast.close();
    }
  } finally {
    await slow.close();
    await fsp.rm(modelsDir, { recursive: true, force: true });
  }
});

test('disk verification detects a changed file and removal deletes the folder', async () => {
  const files = { 'weights.bin': Buffer.alloc(120_000, 9) };
  const server = await startServer(files);
  const modelsDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cp-dl-'));
  try {
    const downloader = new ModelDownloader({ modelsDir, catalog: testCatalog(server.baseUrl, files) });
    const done = waitForEvent(downloader, (event) => event.type === 'done' || event.type === 'error');
    await downloader.start('test-model');
    assert.equal((await done).type, 'done');

    // Change one byte but keep the same size, so only a real hash check can find it.
    const target = path.join(modelsDir, 'test-model', 'weights.bin');
    const tampered = Buffer.from(files['weights.bin']);
    tampered[10] = 42;
    await fsp.writeFile(target, tampered);
    const verify = await downloader.verify('test-model');
    assert.equal(verify.ok, false);
    assert.deepEqual(verify.problems, [{ path: 'weights.bin', reason: 'sha256' }]);
    assert.equal(fs.existsSync(target), false, 'corrupt file is removed so Repair can download it again');

    await downloader.remove('test-model');
    const state = await downloader.getInstallState('test-model');
    assert.equal(state.installed, false);
    assert.equal(fs.existsSync(path.join(modelsDir, 'test-model')), false);
  } finally {
    await server.close();
    await fsp.rm(modelsDir, { recursive: true, force: true });
  }
});

test('start rejects an unknown model and request validation rejects bad values', async () => {
  const modelsDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cp-dl-'));
  try {
    const downloader = new ModelDownloader({ modelsDir, catalog: {} });
    await assert.rejects(() => downloader.start('missing-model'), /Unknown model/);

    const valid = {
      prompt: '  a quiet harbour at dusk  ',
      negativePrompt: '',
      width: 1024,
      height: 1024,
      steps: 20,
      guidance: 6.5,
      seed: 42,
      batch: 1,
    };
    const parsed = validateRequest(valid);
    assert.equal(parsed.prompt, 'a quiet harbour at dusk');
    assert.throws(() => validateRequest({ ...valid, prompt: '   ' }), /prompt is required/);
    assert.throws(() => validateRequest({ ...valid, width: 1001 }), /divisible by 8/);
    assert.throws(() => validateRequest({ ...valid, steps: 0 }), /Steps/);
    assert.throws(() => validateRequest({ ...valid, batch: 9 }), /Batch/);
    assert.throws(() => validateRequest({ ...valid, guidance: 50 }), /Guidance/);
  } finally {
    await fsp.rm(modelsDir, { recursive: true, force: true });
  }
});

test('engine service forwards worker states and only completes on a checked PNG', async () => {
  const { EngineService } = require(path.join(root, 'electron', 'engine.cjs'));
  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cp-engine-'));
  const outputsDir = path.join(workDir, 'outputs');
  await fsp.mkdir(outputsDir, { recursive: true });
  const fakeWorker = path.join(workDir, 'fake_worker.py');
  await fsp.writeFile(
    fakeWorker,
    `import json, os, sys

def emit(obj):
    print(json.dumps(obj), flush=True)

info = {"python": "3.12", "torch": "test", "diffusers": "test", "backend": "cuda", "cuda": True, "cudaVersion": "12.8", "gpu": "Test GPU", "vramGb": 8.0, "ok": True}
if "--hello" in sys.argv:
    print(json.dumps(info))
    sys.exit(0)
emit({"type": "hello", **info})
for line in sys.stdin:
    msg = json.loads(line)
    if msg.get("type") == "shutdown":
        break
    if msg.get("type") != "generate":
        continue
    job = msg["job_id"]
    req = msg["request"]
    emit({"type": "state", "job_id": job, "state": "loading_model"})
    emit({"type": "state", "job_id": job, "state": "running"})
    emit({"type": "progress", "job_id": job, "step": 1, "total": 2, "overall_step": 1, "overall_total": 2})
    emit({"type": "progress", "job_id": job, "step": 2, "total": 2, "overall_step": 2, "overall_total": 2})
    emit({"type": "state", "job_id": job, "state": "postprocessing"})
    out = os.path.join(req["output_dir"], req["output_prefix"] + "-0.png")
    with open(out, "wb") as handle:
        if "bad-output" in req["prompt"]:
            handle.write(b"not a png file at all")
        else:
            handle.write(b"\\x89PNG\\r\\n\\x1a\\n" + b"\\x00" * 64)
    emit({"type": "result", "job_id": job, "outputs": [{"path": out, "width": 64, "height": 64, "bytes": os.path.getsize(out), "seed": req["seed"]}]})
`,
    'utf8',
  );
  const catalog = {
    'sdxl-base-1.0': { id: 'sdxl-base-1.0', name: 'SDXL Base 1.0', task: 'Image', adapter: 'sdxl' },
  };
  const engine = new EngineService({
    workerPath: fakeWorker,
    outputsDir,
    catalog,
    modelDownloader: { getInstallState: async () => ({ installed: true }), modelDir: () => path.join(workDir, 'model') },
  });
  try {
    const events = [];
    engine.on('event', (event) => events.push(event));
    const request = { prompt: 'a quiet harbour', negativePrompt: '', width: 512, height: 512, steps: 2, guidance: 5, seed: 7, batch: 1 };
    await engine.generate({ jobId: 'job-one', modelId: 'sdxl-base-1.0', request });
    await new Promise((resolve) => setTimeout(resolve, 600));
    const types = events.map((event) => event.type);
    assert.ok(types.includes('state'), 'state events forwarded');
    assert.equal(types.filter((type) => type === 'progress').length, 2, 'two progress events');
    const result = events.find((event) => event.type === 'result');
    assert.ok(result, 'result event received');
    assert.equal(result.jobId, 'job-one');
    assert.equal(result.outputs.length, 1);
    assert.equal(result.outputs[0].url, 'cp-asset://outputs/job-one-0.png');
    assert.equal(result.outputs[0].width, 64);
    assert.equal(result.outputs[0].seed, 7);
    assert.deepEqual(
      events.filter((event) => event.type === 'state').map((event) => event.state),
      ['loading_model', 'running', 'postprocessing'],
    );

    // A worker result that is not a real PNG must not complete the job.
    events.length = 0;
    await engine.generate({ jobId: 'job-two', modelId: 'sdxl-base-1.0', request: { ...request, prompt: 'bad-output' } });
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(events.some((event) => event.type === 'result'), false);
    const failure = events.find((event) => event.type === 'error');
    assert.ok(failure, 'error event received');
    assert.match(failure.message, /not a valid PNG/);

    // A model without an engine adapter is blocked before the worker is started.
    await assert.rejects(
      () => engine.generate({ jobId: 'job-three', modelId: 'unknown-model', request }),
      (error) => error.blocked === true && /adapter/.test(error.message),
    );
  } finally {
    engine.dispose();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await fsp.rm(workDir, { recursive: true, force: true });
  }
});

test('engine check tries every Python candidate and keeps one with PyTorch', async () => {
  const { EngineService } = require(path.join(root, 'electron', 'engine.cjs'));
  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cp-pick-'));
  const worker = path.join(workDir, 'worker.py');
  const plainPython = path.join(workDir, 'python-plain.sh');
  const torchPython = path.join(workDir, 'python-torch.sh');
  const missingPython = path.join(workDir, 'python-missing');
  await fsp.writeFile(worker, '# placeholder\n', 'utf8');
  await fsp.writeFile(
    plainPython,
    '#!/bin/sh\nprintf \'%s\\n\' \'{"python":"3.12.1","executable":"/plain/python","missing":["torch"],"cuda":false,"ok":false,"error":"PyTorch is not installed for this Python."}\'\n',
    'utf8',
  );
  await fsp.writeFile(
    torchPython,
    '#!/bin/sh\nprintf \'%s\\n\' \'{"python":"3.12.4","executable":"/good/python","torch":"2.9.0","diffusers":"0.35","cuda":true,"cudaVersion":"12.8","gpu":"Test GPU","vramGb":12,"ok":true}\'\n',
    'utf8',
  );
  await fsp.chmod(plainPython, 0o755);
  await fsp.chmod(torchPython, 0o755);
  const engine = new EngineService({ workerPath: worker, outputsDir: workDir, modelDownloader: {}, catalog: {} });
  try {
    // `python` has no PyTorch, `python3` does not exist, `py -3.12` has PyTorch.
    engine.candidatePythons = () => [
      { command: plainPython, args: [] },
      { command: missingPython, args: [] },
      { command: torchPython, args: [] },
    ];
    const status = await engine.runHello();
    assert.equal(status.available, true);
    assert.equal(status.python, torchPython);
    assert.equal(status.pythonPath, '/good/python');
    assert.equal(status.pythonVersion, '3.12.4');

    // No candidate has PyTorch: keep the Python that answered, with its path and reason.
    engine.candidatePythons = () => [{ command: plainPython, args: [] }, { command: missingPython, args: [] }];
    const fallback = await engine.runHello();
    assert.equal(fallback.available, false);
    assert.equal(fallback.pythonPath, '/plain/python');
    assert.match(fallback.error, /PyTorch is not installed/);

    // No candidate starts at all: report that Python was not found.
    engine.candidatePythons = () => [{ command: missingPython, args: [] }];
    const none = await engine.runHello();
    assert.equal(none.available, false);
    assert.match(none.error, /was not found/);
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true });
  }
});

test('engine status accepts NVIDIA CUDA, Intel XPU and CPU, and needs PyTorch', () => {
  const cuda = normalizeHello({ ok: true, cuda: true, torch: '2.7.0', python: '3.12.0' }, null);
  assert.equal(cuda.available, true);
  assert.equal(cuda.backend, 'cuda');
  assert.equal(cuda.cuda, true);
  assert.equal(normalizeHello({ ok: true, cuda: true, torch: '2.7.0', python: '3.12.0', executable: '/x/python' }, null).pythonPath, '/x/python');

  // Intel GPU (XPU) and CPU-only machines are valid engines too.
  const xpu = normalizeHello({ ok: true, backend: 'xpu', xpu: true, cuda: false, torch: '2.9.0+xpu', gpu: 'Intel Arc', vramGb: 8 }, null);
  assert.equal(xpu.available, true);
  assert.equal(xpu.backend, 'xpu');
  assert.equal(xpu.cuda, false);
  assert.equal(xpu.gpuName, 'Intel Arc');
  const cpu = normalizeHello({ ok: true, backend: 'cpu', cuda: false, xpu: false, torch: '2.9.0+cpu', gpu: 'CPU' }, null);
  assert.equal(cpu.available, true);
  assert.equal(cpu.backend, 'cpu');
  // An older worker that reports ok=true with a CUDA build but no GPU falls back to the CPU.
  const oldHello = normalizeHello({ ok: true, cuda: false, torch: '2.11.0+cu128' }, null);
  assert.equal(oldHello.available, true);
  assert.equal(oldHello.backend, 'cpu');

  const noTorch = normalizeHello({ ok: false, cuda: false, missing: ['torch'], error: 'PyTorch is not installed.' }, null);
  assert.equal(noTorch.available, false);
  assert.equal(noTorch.backend, null);
  const failing = normalizeHello({ ok: false, cuda: false, torch: '2.7.0', error: 'PyTorch cannot see a CUDA GPU.' }, null);
  assert.equal(failing.available, false);
  assert.match(failing.error, /CUDA/);
});
