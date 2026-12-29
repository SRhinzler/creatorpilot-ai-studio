export type PageKey =
  | 'home'
  | 'image'
  | 'video'
  | 'cinema'
  | 'storyboard'
  | 'characters'
  | 'marketing'
  | 'audio'
  | 'editor'
  | 'workflows'
  | 'models'
  | 'settings';

export type ProjectKind = 'Film' | 'Campaign' | 'Character' | 'Moodboard';

export type AssetSource = 'curated-sample' | 'local-import' | 'engine-output';

export interface ProjectAsset {
  id: string;
  name: string;
  url: string;
  source: AssetSource;
  width?: number;
  height?: number;
  sizeBytes?: number;
  addedAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  kind: ProjectKind;
  templateId: string;
  cover: string;
  prompt: string;
  isSample: boolean;
  assets: ProjectAsset[];
  createdAt: string;
  updatedAt: string;
}

export interface Template {
  id: string;
  name: string;
  kind: ProjectKind;
  tagline: string;
  description: string;
  cover: string;
  prompt: string;
  defaultName: string;
  accent: string;
}

export interface SampleAsset {
  id: string;
  name: string;
  url: string;
  width: number;
  height: number;
  prompt: string;
}

export type JobState =
  | 'queued'
  | 'validating'
  | 'preparing'
  | 'loading_model'
  | 'running'
  | 'postprocessing'
  | 'completed'
  | 'blocked'
  | 'failed'
  | 'cancelled';

export interface JobTransition {
  state: JobState;
  at: string;
  note?: string;
}

export interface ImageJobParameters {
  negativePrompt: string;
  aspectRatio: string;
  width: number;
  height: number;
  quality: 'Draft' | 'Standard' | 'High';
  style: string;
  steps: number;
  guidance: number;
  seed: number;
  batch: number;
}

export interface GenerationJob {
  id: string;
  projectId: string;
  projectName: string;
  modelId: string | null;
  modelName: string;
  taskType: 'text-to-image';
  prompt: string;
  parameters: ImageJobParameters;
  state: JobState;
  progress: number;
  error: string | null;
  outputAssetId: string | null;
  createdAt: string;
  updatedAt: string;
  transitions: JobTransition[];
}

export type HashStatus = 'not-present' | 'verified' | 'incomplete' | 'mismatch';
export type CompatibilityStatus = 'unchecked' | 'compatible' | 'restricted' | 'unsupported';
export type ReviewAnswer = 'yes' | 'no' | 'review';

export interface ModelLicense {
  name: string;
  url: string;
  commercialUse: ReviewAnswer;
  redistribution: ReviewAnswer;
  modification: ReviewAnswer;
  notes?: string;
}

export interface ModelRequirements {
  vramGb: number;
  ramGb: number;
  diskGb: number;
  runtime: string;
}

export interface ModelFile {
  path: string;
  sha256: string;
  size: number;
  sha256Verified?: boolean;
  state?: 'verified' | 'missing' | 'mismatch';
}

export interface ModelRecord {
  id: string;
  name: string;
  family: string;
  task: 'Image' | 'Video' | 'Upscaling' | 'Speech';
  version: string;
  description: string;
  sizeGb: number;
  requirements: ModelRequirements;
  license: ModelLicense;
  source: string;
  hashStatus: HashStatus;
  compatibility: CompatibilityStatus;
  builtin: boolean;
  active: boolean;
  importedAt?: string;
  files?: ModelFile[];
  importedFileName?: string;
  installSource?: 'pack' | 'download';
  compatibilityNote?: string;
}

export interface WorkspaceSettings {
  autoOpenJobs: boolean;
}

export interface WorkspaceData {
  schemaVersion: 1;
  projects: Project[];
  jobs: GenerationJob[];
  models: ModelRecord[];
  activeProjectId: string | null;
  activeModelId: string | null;
  settings: WorkspaceSettings;
}

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

export interface ModuleInfo {
  page: Exclude<PageKey, 'home' | 'image' | 'models' | 'settings'>;
  eyebrow: string;
  title: string;
  titleAccent: string;
  description: string;
  phase: number;
  release: string;
  capabilities: string[];
  gate: string;
}
