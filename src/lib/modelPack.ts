import type { HashStatus, ModelFile, ModelRecord, ReviewAnswer } from '../types';

export interface ModelPackManifest {
  schema_version: '1.0';
  model: {
    id: string;
    name: string;
    family: string;
    task: 'Image' | 'Video' | 'Upscaling' | 'Speech';
    version: string;
    description?: string;
    source: string;
    runtime: string;
    requirements: {
      vram_gb: number;
      ram_gb: number;
      disk_gb: number;
    };
    license: {
      name: string;
      url?: string;
      commercial_use?: ReviewAnswer;
      redistribution?: ReviewAnswer;
      modification?: ReviewAnswer;
      notes?: string;
    };
  };
  files: Array<{
    path: string;
    sha256: string;
    size: number;
  }>;
}

export interface ManifestValidation {
  errors: string[];
  manifest: ModelPackManifest | null;
}

export interface FileCheck extends ModelFile {
  state: 'verified' | 'missing' | 'mismatch';
  actualSize?: number;
  actualSha256?: string;
  reason?: string;
}

export interface PackVerification {
  manifest: ModelPackManifest;
  files: FileCheck[];
  hashStatus: HashStatus;
  model: ModelRecord;
}

const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const TASKS = ['Image', 'Video', 'Upscaling', 'Speech'];
const REVIEW_VALUES = ['yes', 'no', 'review'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isSafeRelativePath(path: string): boolean {
  if (!path || path.startsWith('/') || path.startsWith('\\') || /^[a-zA-Z]:[\\/]/.test(path)) {
    return false;
  }
  if (path.includes('\0')) return false;
  const parts = path.replace(/\\/g, '/').split('/');
  return !parts.some((part) => part === '..' || part === '.');
}

export function validateManifest(raw: unknown): ManifestValidation {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { errors: ['The manifest must be a JSON object.'], manifest: null };
  }

  if (raw.schema_version !== '1.0') {
    errors.push('schema_version must be "1.0".');
  }

  const model = raw.model;
  if (!isRecord(model)) {
    errors.push('model is required.');
  } else {
    for (const field of ['id', 'name', 'family', 'version', 'source'] as const) {
      if (!nonEmptyString(model[field])) errors.push(`model.${field} is required.`);
    }
    if (typeof model.task !== 'string' || !TASKS.includes(model.task)) {
      errors.push('model.task must be Image, Video, Upscaling or Speech.');
    }
    if (!isRecord(model.requirements)) {
      errors.push('model.requirements is required.');
    } else {
      for (const field of ['vram_gb', 'ram_gb', 'disk_gb']) {
        const value = model.requirements[field];
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
          errors.push(`model.requirements.${field} must be a number of 0 or more.`);
        }
      }
    }
    if (!isRecord(model.runtime) && !nonEmptyString(model.runtime)) {
      errors.push('model.runtime is required.');
    }
    if (!isRecord(model.license)) {
      errors.push('model.license is required.');
    } else {
      if (!nonEmptyString(model.license.name)) errors.push('model.license.name is required.');
      for (const field of ['commercial_use', 'redistribution', 'modification'] as const) {
        if (model.license[field] !== undefined && !REVIEW_VALUES.includes(String(model.license[field]))) {
          errors.push(`model.license.${field} must be yes, no or review.`);
        }
      }
    }
  }

  if (!Array.isArray(raw.files) || raw.files.length === 0) {
    errors.push('files must contain at least one file entry.');
  } else {
    const seen = new Set<string>();
    raw.files.forEach((entry, index) => {
      if (!isRecord(entry)) {
        errors.push(`files[${index}] must be an object.`);
        return;
      }
      if (!nonEmptyString(entry.path) || !isSafeRelativePath(entry.path)) {
        errors.push(`files[${index}].path must be a safe relative path.`);
      } else if (seen.has(entry.path)) {
        errors.push(`files[${index}].path is duplicated.`);
      } else {
        seen.add(entry.path);
      }
      if (!nonEmptyString(entry.sha256) || !SHA256_PATTERN.test(entry.sha256)) {
        errors.push(`files[${index}].sha256 must be a 64-character hex digest.`);
      }
      if (typeof entry.size !== 'number' || !Number.isFinite(entry.size) || entry.size < 0) {
        errors.push(`files[${index}].size must be a number of 0 or more.`);
      }
    });
  }

  return {
    errors,
    manifest: errors.length === 0 ? (raw as unknown as ModelPackManifest) : null,
  };
}

export async function sha256File(file: File): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('This browser context cannot compute SHA-256. Open the app on localhost or HTTPS.');
  }
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

function baseName(path: string): string {
  return normalizePath(path).split('/').filter(Boolean).pop() ?? path;
}

export function findPackFile(files: File[], manifestPath: string): File | undefined {
  const wanted = normalizePath(manifestPath);
  const relativeMatches = files.filter((file) => {
    const relative = normalizePath(file.webkitRelativePath || '');
    return relative && (relative === wanted || relative.endsWith(`/${wanted}`));
  });
  if (relativeMatches.length === 1) return relativeMatches[0];
  const nameMatches = files.filter((file) => file.name === baseName(wanted));
  return nameMatches.length === 1 ? nameMatches[0] : undefined;
}

export async function verifyPack(
  manifest: ModelPackManifest,
  selectedFiles: File[],
  manifestFileName: string,
): Promise<PackVerification> {
  const files: FileCheck[] = [];
  for (const expected of manifest.files) {
    const file = findPackFile(selectedFiles, expected.path);
    if (!file) {
      files.push({
        path: expected.path,
        sha256: expected.sha256,
        size: expected.size,
        state: 'missing',
        reason: 'File not selected.',
      });
      continue;
    }

    const actualSha = await sha256File(file);
    const hashMatches = actualSha.toLowerCase() === expected.sha256.toLowerCase();
    const sizeMatches = file.size === expected.size;

    if (hashMatches && sizeMatches) {
      files.push({
        path: expected.path,
        sha256: expected.sha256,
        size: expected.size,
        sha256Verified: true,
        state: 'verified',
        actualSize: file.size,
        actualSha256: actualSha,
      });
    } else {
      files.push({
        path: expected.path,
        sha256: expected.sha256,
        size: expected.size,
        sha256Verified: false,
        state: 'mismatch',
        actualSize: file.size,
        actualSha256: actualSha,
        reason: !sizeMatches
          ? `Size differs. Expected ${expected.size} bytes, got ${file.size}.`
          : 'SHA-256 digest does not match the manifest.',
      });
    }
  }

  let hashStatus: HashStatus = 'verified';
  if (files.some((file) => file.state === 'missing')) hashStatus = 'incomplete';
  else if (files.some((file) => file.state === 'mismatch')) hashStatus = 'mismatch';

  const model = manifest.model;
  const record: ModelRecord = {
    id: model.id,
    name: model.name,
    family: model.family,
    task: model.task,
    version: model.version,
    description: model.description ?? 'Imported offline model pack.',
    sizeGb: files.reduce((total, file) => total + (file.actualSize ?? file.size), 0) / 1_000_000_000,
    requirements: {
      vramGb: model.requirements.vram_gb,
      ramGb: model.requirements.ram_gb,
      diskGb: model.requirements.disk_gb,
      runtime: model.runtime,
    },
    license: {
      name: model.license.name,
      url: model.license.url ?? '',
      commercialUse: model.license.commercial_use ?? 'review',
      redistribution: model.license.redistribution ?? 'review',
      modification: model.license.modification ?? 'review',
      notes: model.license.notes,
    },
    source: model.source,
    hashStatus,
    compatibility: 'unchecked',
    builtin: false,
    active: false,
    importedAt: new Date().toISOString(),
    files,
    importedFileName: manifestFileName,
    compatibilityNote:
      'Pack files verified in the browser. Hardware compatibility is checked by the desktop engine before load.',
  };

  return { manifest, files, hashStatus, model: record };
}

export function manifestToJson(manifest: ModelPackManifest): string {
  return JSON.stringify(manifest, null, 2);
}
