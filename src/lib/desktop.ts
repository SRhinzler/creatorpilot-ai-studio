// Bridge to the CreatorPilot desktop app (Electron preload). Returns null in the web and
// Android builds, where no local engine or model downloader exists.
import type { ModelRecord } from '../types';

export type EngineBackend = 'cuda' | 'xpu' | 'cpu';

export interface EngineStatus {
  available: boolean;
  python: string | null;
  pythonPath?: string | null;
  pythonVersion?: string | null;
  torch?: string | null;
  diffusers?: string | null;
  backend?: EngineBackend | null;
  cuda: boolean;
  xpu?: boolean;
  cudaVersion?: string | null;
  gpuName?: string | null;
  vramGb?: number | null;
  missing?: string[];
  error?: string | null;
}

// Short name of the device the engine uses. The engine runs on NVIDIA CUDA, Intel XPU or the CPU.
export function engineBackendName(status: EngineStatus | null | undefined): string {
  switch (status?.backend) {
    case 'cuda':
      return 'CUDA';
    case 'xpu':
      return 'Intel GPU';
    case 'cpu':
      return 'CPU';
    default:
      return status?.cuda ? 'CUDA' : 'Local';
  }
}

// One line that says where the engine runs. The CPU is slow and RAM-heavy, so say that clearly.
export function engineDeviceLine(status: EngineStatus | null | undefined): string {
  if (!status) return 'Checking the local engine…';
  if (status.backend === 'cpu' || (!status.backend && !status.cuda)) {
    return 'CPU mode · generation is slow and needs a lot of RAM';
  }
  const name = engineBackendName(status);
  const device = status.gpuName ?? (name === 'Intel GPU' ? 'Intel GPU' : 'GPU');
  return `${name} ready · ${device}${status.vramGb ? ` · ${status.vramGb} GB VRAM` : ''}`;
}

export interface DesktopModelFile {
  path: string;
  size: number;
  sha256: string;
}

export interface DesktopModelInfo {
  id: string;
  name: string;
  task: string;
  adapter: string | null;
  totalBytes: number;
  license: { name: string; url: string };
  repo?: string;
  installed: boolean;
  installedAt?: string | null;
  state: 'not-installed' | 'installed' | 'incomplete';
  presentBytes: number;
  path: string;
  files: DesktopModelFile[];
}

export interface DesktopCatalog {
  modelsDir: string;
  models: DesktopModelInfo[];
}

export interface ModelDownloadEvent {
  type: 'started' | 'progress' | 'verifying' | 'file-complete' | 'done' | 'error' | 'cancelled';
  modelId: string;
  percent?: number;
  overallBytes?: number;
  overallTotal?: number;
  bytesPerSecond?: number;
  etaSeconds?: number | null;
  file?: string;
  fileIndex?: number;
  fileCount?: number;
  filePercent?: number;
  message?: string;
  installed?: DesktopModelInfo;
}

export interface EngineOutput {
  name: string;
  url: string;
  width: number;
  height: number;
  bytes: number;
  seed: number;
}

export type EngineJobState = 'preparing' | 'loading_model' | 'running' | 'postprocessing';

export interface EngineEvent {
  jobId: string;
  type: 'state' | 'progress' | 'result' | 'error' | 'cancelled';
  state?: EngineJobState;
  note?: string;
  step?: number;
  total?: number;
  overallStep?: number;
  overallTotal?: number;
  imageIndex?: number;
  imageTotal?: number;
  outputs?: EngineOutput[];
  message?: string;
}

export interface GenerateJobPayload {
  jobId: string;
  modelId: string;
  request: {
    prompt: string;
    negativePrompt: string;
    width: number;
    height: number;
    steps: number;
    guidance: number;
    seed: number;
    batch: number;
  };
}

export interface ModelVerifyResult {
  ok: boolean;
  modelId: string;
  problems: Array<{ path: string; reason: 'missing' | 'size' | 'sha256' }>;
  files: Array<{ path: string; size: number; sha256: string; sha256Verified: boolean; state: 'verified' }>;
  message?: string;
}

export interface DesktopBridge {
  desktop: true;
  platform: string;
  engine: {
    status: () => Promise<EngineStatus>;
    refresh: () => Promise<EngineStatus>;
    generate: (job: GenerateJobPayload) => Promise<{ ok: boolean; blocked?: boolean; message?: string }>;
    cancel: (jobId: string) => Promise<{ ok: boolean }>;
    onEvent: (callback: (event: EngineEvent) => void) => () => void;
    onStatus: (callback: (status: EngineStatus) => void) => () => void;
  };
  models: {
    catalog: () => Promise<DesktopCatalog>;
    download: (modelId: string) => Promise<{ ok: boolean; message?: string }>;
    cancelDownload: (modelId: string) => Promise<{ ok: boolean }>;
    remove: (modelId: string) => Promise<{ ok: boolean; message?: string }>;
    verify: (modelId: string) => Promise<ModelVerifyResult>;
    onEvent: (callback: (event: ModelDownloadEvent) => void) => () => void;
  };
}

declare global {
  interface Window {
    creatorpilot?: DesktopBridge;
  }
}

export function getDesktop(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.creatorpilot;
  return bridge && bridge.desktop === true ? bridge : null;
}

// Builds the registry entry for a model whose files were downloaded and hash-checked by the
// desktop engine. The catalogue metadata stays the source of truth.
export function downloadedModelRecord(base: ModelRecord, info: DesktopModelInfo): ModelRecord {
  return {
    ...base,
    requirements: { ...base.requirements },
    license: { ...base.license },
    sizeGb: info.totalBytes / 1_000_000_000,
    hashStatus: 'verified',
    compatibility: 'unchecked',
    active: false,
    importedAt: info.installedAt ?? new Date().toISOString(),
    importedFileName: 'Downloaded from Hugging Face',
    installSource: 'download',
    files: info.files.map((file) => ({
      path: file.path,
      size: file.size,
      sha256: file.sha256,
      sha256Verified: true,
      state: 'verified' as const,
    })),
    compatibilityNote:
      'Every file matched its SHA-256 checksum during download. The engine checks memory and loads the weights when you generate.',
  };
}
