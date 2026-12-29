export interface HardwareSnapshot {
  gpu: string;
  gpuSource: 'webgl' | 'unavailable';
  memoryClassGb: number | null;
  logicalCores: number | null;
  storageUsedGb: number | null;
  storageQuotaGb: number | null;
  storageFreeGb: number | null;
  platform: string;
  detectedAt: string;
}

type NavigatorWithExtras = Navigator & {
  deviceMemory?: number;
  userAgentData?: { platform?: string };
};

function detectGpu(): { gpu: string; gpuSource: 'webgl' | 'unavailable' } {
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) return { gpu: 'Not exposed by this browser', gpuSource: 'unavailable' };
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    return { gpu: renderer || 'Not exposed by this browser', gpuSource: 'webgl' };
  } catch {
    return { gpu: 'Not exposed by this browser', gpuSource: 'unavailable' };
  }
}

export async function detectHardware(): Promise<HardwareSnapshot> {
  const nav = navigator as NavigatorWithExtras;
  const gpu = detectGpu();
  let storageUsedGb: number | null = null;
  let storageQuotaGb: number | null = null;
  let storageFreeGb: number | null = null;

  try {
    if (navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      if (typeof estimate.usage === 'number') storageUsedGb = estimate.usage / 1_000_000_000;
      if (typeof estimate.quota === 'number') {
        storageQuotaGb = estimate.quota / 1_000_000_000;
        if (typeof estimate.usage === 'number') {
          storageFreeGb = Math.max(0, estimate.quota - estimate.usage) / 1_000_000_000;
        }
      }
    }
  } catch {
    // Storage estimates are optional browser hints.
  }

  return {
    gpu: gpu.gpu,
    gpuSource: gpu.gpuSource,
    memoryClassGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    logicalCores: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    storageUsedGb,
    storageQuotaGb,
    storageFreeGb,
    platform: nav.userAgentData?.platform ?? 'Web preview',
    detectedAt: new Date().toISOString(),
  };
}

export function formatGb(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return 'Not exposed';
  if (value < 0.01) return '< 0.01 GB';
  return `${value.toFixed(digits)} GB`;
}
