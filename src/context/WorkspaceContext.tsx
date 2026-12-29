import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  MODEL_CATALOG,
  SAMPLE_ASSETS,
  TEMPLATES,
  WORKSPACE_STORAGE_KEY,
  createSeedProjects,
} from '../data/catalog';
import {
  downloadedModelRecord,
  getDesktop,
  type DesktopBridge,
  type EngineEvent,
  type EngineStatus,
} from '../lib/desktop';
import type {
  GenerationJob,
  ImageJobParameters,
  JobState,
  ModelRecord,
  Project,
  ProjectAsset,
  ToastMessage,
  ToastTone,
  WorkspaceData,
  WorkspaceSettings,
} from '../types';

interface NewProjectInput {
  name: string;
  description: string;
  templateId: string;
}

interface ImageJobInput {
  projectId: string;
  prompt: string;
  parameters: ImageJobParameters;
}

interface WorkspaceContextValue {
  data: WorkspaceData;
  settings: WorkspaceSettings;
  activeModel: ModelRecord | null;
  activeProject: Project | null;
  toast: ToastMessage | null;
  desktopAvailable: boolean;
  engineStatus: EngineStatus | null;
  engineChecking: boolean;
  refreshEngine: () => Promise<EngineStatus | null>;
  notify: (message: string, tone?: ToastTone) => void;
  dismissToast: () => void;
  createProject: (input: NewProjectInput) => Project;
  deleteProject: (id: string) => void;
  setActiveProjectId: (id: string | null) => void;
  updateProjectPrompt: (id: string, prompt: string) => void;
  addLocalAsset: (projectId: string, asset: Omit<ProjectAsset, 'id' | 'source' | 'addedAt'>) => ProjectAsset;
  setProjectCover: (projectId: string, assetId: string) => void;
  removeProjectAsset: (projectId: string, assetId: string) => void;
  submitImageJob: (input: ImageJobInput) => GenerationJob;
  retryJob: (jobId: string) => 'started' | 'blocked';
  cancelJob: (jobId: string) => Promise<void>;
  removeJob: (jobId: string) => void;
  clearTerminalJobs: () => void;
  importModel: (model: ModelRecord) => void;
  registerDownloadedModel: (model: ModelRecord) => void;
  activateModel: (modelId: string) => boolean;
  deactivateModel: (modelId: string) => void;
  removeModel: (modelId: string) => void;
  setAutoOpenJobs: (value: boolean) => void;
  resetWorkspace: () => void;
  exportWorkspace: () => string;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const TERMINAL_STATES: JobState[] = ['completed', 'blocked', 'failed', 'cancelled'];
const ACTIVE_STATES: JobState[] = ['queued', 'validating', 'preparing', 'loading_model', 'running', 'postprocessing'];

export function isTerminalState(state: JobState): boolean {
  return TERMINAL_STATES.includes(state);
}

export function isActiveJobState(state: JobState): boolean {
  return ACTIVE_STATES.includes(state);
}

function cloneCatalog(): ModelRecord[] {
  return MODEL_CATALOG.map((model) => ({
    ...model,
    requirements: { ...model.requirements },
    license: { ...model.license },
    active: false,
  }));
}

function makeId(prefix: string): string {
  try {
    return `${prefix}-${crypto.randomUUID()}`;
  } catch {
    return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
}

function createDefaultData(): WorkspaceData {
  const projects = createSeedProjects();
  return {
    schemaVersion: 1,
    projects,
    jobs: [],
    models: cloneCatalog(),
    activeProjectId: projects[0]?.id ?? null,
    activeModelId: null,
    settings: { autoOpenJobs: true },
  };
}

function loadData(): WorkspaceData {
  try {
    const stored = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!stored) return createDefaultData();
    const parsed = JSON.parse(stored) as Partial<WorkspaceData>;
    if (
      parsed.schemaVersion !== 1 ||
      !Array.isArray(parsed.projects) ||
      !Array.isArray(parsed.jobs) ||
      !Array.isArray(parsed.models)
    ) {
      return createDefaultData();
    }
    const activeModelId =
      parsed.activeModelId && parsed.models.some((model) => model.id === parsed.activeModelId)
        ? parsed.activeModelId
        : null;
    const activeProjectId =
      parsed.activeProjectId && parsed.projects.some((project) => project.id === parsed.activeProjectId)
        ? parsed.activeProjectId
        : parsed.projects[0]?.id ?? null;

    return {
      schemaVersion: 1,
      projects: parsed.projects,
      jobs: parsed.jobs,
      models: parsed.models,
      activeProjectId,
      activeModelId,
      settings: {
        autoOpenJobs: parsed.settings?.autoOpenJobs !== false,
      },
    };
  } catch {
    return createDefaultData();
  }
}

// Why a job cannot reach the CUDA engine. Returns null when the engine can try to run it.
function engineBlockReason(
  model: ModelRecord | undefined,
  desktop: DesktopBridge | null,
  status: EngineStatus | null,
): string | null {
  if (!model) return 'No active, verified local model. Install SDXL Base 1.0 in Model Manager, then activate it.';
  if (!desktop) {
    return 'The local CUDA engine runs in the Windows desktop app. This browser or Android build cannot load model weights or run inference.';
  }
  if (!status) return 'The local engine check has not finished yet. Wait a moment and try again.';
  if (!status.available) return status.error || 'The local CUDA engine is not available.';
  return null;
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<WorkspaceData>(loadData);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [engineChecking, setEngineChecking] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const quotaWarningShown = useRef(false);
  const dataRef = useRef(data);
  dataRef.current = data;
  const desktop = useMemo<DesktopBridge | null>(() => getDesktop(), []);

  const dismissToast = useCallback(() => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  const notify = useCallback((message: string, tone: ToastTone = 'info') => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 4800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(data));
      quotaWarningShown.current = false;
    } catch {
      if (!quotaWarningShown.current) {
        quotaWarningShown.current = true;
        setToast({
          id: Date.now(),
          message: 'Local storage is full. Remove an imported asset or clear finished jobs.',
          tone: 'error',
        });
      }
    }
  }, [data]);

  const refreshEngine = useCallback(async (): Promise<EngineStatus | null> => {
    if (!desktop) {
      setEngineStatus(null);
      return null;
    }
    setEngineChecking(true);
    try {
      const status = await desktop.engine.refresh();
      setEngineStatus(status);
      return status;
    } catch {
      const failed: EngineStatus = {
        available: false,
        python: null,
        cuda: false,
        error: 'The engine check failed. Restart the app and try again.',
      };
      setEngineStatus(failed);
      return failed;
    } finally {
      setEngineChecking(false);
    }
  }, [desktop]);

  // Initial engine status from the main process (it is warmed up at app start).
  useEffect(() => {
    if (!desktop) {
      setEngineStatus(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const status = await desktop.engine.status();
        if (!cancelled) setEngineStatus(status);
      } catch {
        if (!cancelled) {
          setEngineStatus({
            available: false,
            python: null,
            cuda: false,
            error: 'The engine check failed. Restart the app and try again.',
          });
        }
      }
    })();
    // The main process sends a status update after every fresh engine check.
    const unsubscribe = typeof desktop.engine.onStatus === 'function'
      ? desktop.engine.onStatus((status) => {
          if (!cancelled) setEngineStatus(status);
        })
      : null;
    return () => {
      cancelled = true;
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [desktop]);

  // Keep the model registry in line with the files that really exist in the model library.
  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    (async () => {
      try {
        const catalog = await desktop.models.catalog();
        if (cancelled) return;
        setData((previous) => {
          let changed = false;
          let activeModelId = previous.activeModelId;
          const models = previous.models.map((model) => {
            const info = catalog.models.find((item) => item.id === model.id);
            if (!info) return model;
            const base = MODEL_CATALOG.find((item) => item.id === model.id) ?? model;
            if (info.installed) {
              if (
                model.installSource === 'download' &&
                model.hashStatus === 'verified' &&
                model.importedAt === info.installedAt &&
                model.files &&
                model.files.length === info.files.length
              ) {
                return model;
              }
              changed = true;
              const next = downloadedModelRecord(base, info);
              return { ...next, active: model.active && model.hashStatus === 'verified' };
            }
            if (model.installSource === 'download') {
              changed = true;
              if (activeModelId === model.id) activeModelId = null;
              return {
                ...base,
                requirements: { ...base.requirements },
                license: { ...base.license },
                active: false,
                hashStatus: 'not-present' as const,
                installSource: undefined,
                importedAt: undefined,
                importedFileName: undefined,
                files: undefined,
                compatibilityNote: undefined,
              };
            }
            return model;
          });
          return changed ? { ...previous, models, activeModelId } : previous;
        });
      } catch {
        // The workspace stays as it is if the catalog cannot be read.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [desktop]);

  // Apply real engine events to the matching job record. A job only becomes "completed" here,
  // after the main process has checked that the returned file is a real PNG.
  useEffect(() => {
    if (!desktop) return;
    return desktop.engine.onEvent((event: EngineEvent) => {
      const now = new Date().toISOString();
      setData((previous) => {
        const target = previous.jobs.find((job) => job.id === event.jobId);
        if (!target || isTerminalState(target.state)) return previous;

        const patchJob = (patch: Partial<GenerationJob>, transitionState?: JobState, note?: string): WorkspaceData => {
          const transitions = transitionState
            ? [...target.transitions, { state: transitionState, at: now, note }]
            : target.transitions;
          return {
            ...previous,
            jobs: previous.jobs.map((job) =>
              job.id === target.id ? { ...job, ...patch, updatedAt: now, transitions } : job,
            ),
          };
        };

        if (event.type === 'state' && event.state) {
          if (target.state === event.state) return previous;
          return patchJob({ state: event.state }, event.state, event.note);
        }

        if (event.type === 'progress') {
          const overallTotal = event.overallTotal || event.total || 1;
          const overallStep = event.overallStep || 0;
          const percent = Math.min(99, Math.round((overallStep / overallTotal) * 100));
          return patchJob({ progress: percent });
        }

        if (event.type === 'result' && event.outputs && event.outputs.length > 0) {
          const project = previous.projects.find((item) => item.id === target.projectId);
          const newAssets: ProjectAsset[] = event.outputs.map((output, index) => ({
            id: makeId('asset'),
            name: `Generated · ${target.modelName} · seed ${output.seed ?? target.parameters.seed + index}`,
            url: output.url,
            source: 'engine-output' as const,
            width: output.width,
            height: output.height,
            sizeBytes: output.bytes,
            addedAt: now,
          }));
          const projects = project
            ? previous.projects.map((item) =>
                item.id === project.id
                  ? { ...item, assets: [...item.assets, ...newAssets], cover: newAssets[0].url, updatedAt: now }
                  : item,
              )
            : previous.projects;
          const jobs = previous.jobs.map((job) =>
            job.id === target.id
              ? {
                  ...job,
                  state: 'completed' as const,
                  progress: 100,
                  error: null,
                  outputAssetId: newAssets[0].id,
                  updatedAt: now,
                  transitions: [
                    ...job.transitions,
                    {
                      state: 'completed' as const,
                      at: now,
                      note: `${newAssets.length} image${newAssets.length === 1 ? '' : 's'} written to the app output folder and added to the project.`,
                    },
                  ],
                }
              : job,
          );
          return { ...previous, projects, jobs };
        }

        if (event.type === 'error') {
          const reason = event.message || 'The engine reported an error.';
          return patchJob({ state: 'failed', error: reason }, 'failed', reason);
        }

        if (event.type === 'cancelled') {
          const reason = 'Cancelled by the user.';
          return patchJob({ state: 'cancelled', error: reason }, 'cancelled', 'Cancelled by the user. The engine stopped the job.');
        }

        return previous;
      });
    });
  }, [desktop]);

  const activeModel = useMemo(
    () => data.models.find((model) => model.id === data.activeModelId && model.hashStatus === 'verified') ?? null,
    [data.models, data.activeModelId],
  );

  const activeProject = useMemo(
    () => data.projects.find((project) => project.id === data.activeProjectId) ?? null,
    [data.projects, data.activeProjectId],
  );

  const createProject = useCallback((input: NewProjectInput): Project => {
    const template = TEMPLATES.find((item) => item.id === input.templateId) ?? TEMPLATES[0];
    const now = new Date().toISOString();
    const sample = Object.values(SAMPLE_ASSETS).find((item) => item.url === template.cover);
    const assets: ProjectAsset[] = sample
      ? [
          {
            id: makeId('asset'),
            name: sample.name,
            url: sample.url,
            source: 'curated-sample',
            width: sample.width,
            height: sample.height,
            addedAt: now,
          },
        ]
      : [];
    const project: Project = {
      id: makeId('project'),
      name: input.name.trim(),
      description: input.description.trim(),
      kind: template.kind,
      templateId: template.id,
      cover: template.cover,
      prompt: template.prompt,
      isSample: false,
      assets,
      createdAt: now,
      updatedAt: now,
    };
    setData((previous) => ({
      ...previous,
      projects: [project, ...previous.projects],
      activeProjectId: project.id,
    }));
    return project;
  }, []);

  const deleteProject = useCallback((id: string) => {
    setData((previous) => {
      const projects = previous.projects.filter((project) => project.id !== id);
      return {
        ...previous,
        projects,
        activeProjectId:
          previous.activeProjectId === id ? projects[0]?.id ?? null : previous.activeProjectId,
      };
    });
  }, []);

  const setActiveProjectId = useCallback((id: string | null) => {
    setData((previous) => ({ ...previous, activeProjectId: id }));
  }, []);

  const updateProjectPrompt = useCallback((id: string, prompt: string) => {
    setData((previous) => ({
      ...previous,
      projects: previous.projects.map((project) =>
        project.id === id ? { ...project, prompt, updatedAt: new Date().toISOString() } : project,
      ),
    }));
  }, []);

  const addLocalAsset = useCallback(
    (projectId: string, asset: Omit<ProjectAsset, 'id' | 'source' | 'addedAt'>): ProjectAsset => {
      const newAsset: ProjectAsset = {
        ...asset,
        id: makeId('asset'),
        source: 'local-import',
        addedAt: new Date().toISOString(),
      };
      setData((previous) => ({
        ...previous,
        projects: previous.projects.map((project) =>
          project.id === projectId
            ? {
                ...project,
                assets: [...project.assets, newAsset],
                updatedAt: new Date().toISOString(),
              }
            : project,
        ),
      }));
      return newAsset;
    },
    [],
  );

  const setProjectCover = useCallback((projectId: string, assetId: string) => {
    setData((previous) => ({
      ...previous,
      projects: previous.projects.map((project) => {
        if (project.id !== projectId) return project;
        const asset = project.assets.find((item) => item.id === assetId);
        if (!asset) return project;
        return { ...project, cover: asset.url, updatedAt: new Date().toISOString() };
      }),
    }));
  }, []);

  const removeProjectAsset = useCallback((projectId: string, assetId: string) => {
    setData((previous) => ({
      ...previous,
      projects: previous.projects.map((project) => {
        if (project.id !== projectId) return project;
        const removed = project.assets.find((item) => item.id === assetId);
        if (!removed || removed.source === 'curated-sample') return project;
        const assets = project.assets.filter((item) => item.id !== assetId);
        const cover =
          project.cover === removed.url
            ? assets[0]?.url ?? templateCover(project.templateId)
            : project.cover;
        return { ...project, assets, cover, updatedAt: new Date().toISOString() };
      }),
    }));
  }, []);

  const sendJobToEngine = useCallback(
    async (job: GenerationJob) => {
      if (!desktop) return;
      const markStopped = (state: 'blocked' | 'failed', reason: string) => {
        const now = new Date().toISOString();
        setData((previous) => ({
          ...previous,
          jobs: previous.jobs.map((item) =>
            item.id === job.id && !isTerminalState(item.state)
              ? {
                  ...item,
                  state,
                  error: reason,
                  updatedAt: now,
                  transitions: [...item.transitions, { state, at: now, note: reason }],
                }
              : item,
          ),
        }));
      };
      try {
        const result = await desktop.engine.generate({
          jobId: job.id,
          modelId: job.modelId ?? '',
          request: {
            prompt: job.prompt,
            negativePrompt: job.parameters.negativePrompt,
            width: job.parameters.width,
            height: job.parameters.height,
            steps: job.parameters.steps,
            guidance: job.parameters.guidance,
            seed: job.parameters.seed,
            batch: job.parameters.batch,
          },
        });
        if (!result.ok) {
          markStopped(result.blocked ? 'blocked' : 'failed', result.message || 'The engine could not start this job.');
          return;
        }
        // The user may have cancelled while the request was still being validated.
        const current = dataRef.current.jobs.find((item) => item.id === job.id);
        if (!current || isTerminalState(current.state)) {
          await desktop.engine.cancel(job.id);
        }
      } catch (caught) {
        markStopped('failed', caught instanceof Error ? caught.message : 'The engine could not start this job.');
      }
    },
    [desktop],
  );

  const submitImageJob = useCallback(
    (input: ImageJobInput): GenerationJob => {
      const model = data.models.find(
        (item) => item.id === data.activeModelId && item.hashStatus === 'verified',
      );
      const project = data.projects.find((item) => item.id === input.projectId);
      if (!project) throw new Error('Project not found.');

      const blockReason = engineBlockReason(model, desktop, engineStatus);
      const now = new Date().toISOString();
      const job: GenerationJob = {
        id: makeId('job'),
        projectId: project.id,
        projectName: project.name,
        modelId: model?.id ?? null,
        modelName: model?.name ?? 'No active model',
        taskType: 'text-to-image',
        prompt: input.prompt.trim(),
        parameters: { ...input.parameters },
        state: blockReason ? 'blocked' : 'validating',
        progress: 0,
        error: blockReason,
        outputAssetId: null,
        createdAt: now,
        updatedAt: now,
        transitions: blockReason
          ? [
              { state: 'queued', at: now, note: 'Job accepted by the local queue.' },
              { state: 'validating', at: now, note: 'Checked prompt, model and engine availability.' },
              { state: 'blocked', at: now, note: blockReason },
            ]
          : [
              { state: 'queued', at: now, note: 'Job accepted by the local queue.' },
              { state: 'validating', at: now, note: 'Prompt, active model and CUDA engine checked. Sending the job to the engine worker.' },
            ],
      };

      setData((previous) => ({
        ...previous,
        jobs: [job, ...previous.jobs],
        projects: previous.projects.map((item) =>
          item.id === project.id
            ? { ...item, prompt: input.prompt.trim(), updatedAt: now }
            : item,
        ),
      }));
      if (!blockReason) {
        // Let React store the job first, then hand it to the engine.
        window.setTimeout(() => {
          void sendJobToEngine(job);
        }, 0);
      } else if (engineChecking === false && engineStatus && !engineStatus.available) {
        // The user may have installed the engine packages since the last check.
        void refreshEngine();
      }
      return job;
    },
    [data.models, data.activeModelId, data.projects, desktop, engineChecking, engineStatus, refreshEngine, sendJobToEngine],
  );

  const retryJob = useCallback(
    (jobId: string): 'started' | 'blocked' => {
      const target = dataRef.current.jobs.find((job) => job.id === jobId);
      if (!target) return 'blocked';
      const model = dataRef.current.models.find(
        (item) => item.id === dataRef.current.activeModelId && item.hashStatus === 'verified',
      );
      const blockReason = engineBlockReason(model, desktop, engineStatus);
      const now = new Date().toISOString();
      const retried: GenerationJob = {
        ...target,
        modelId: model?.id ?? null,
        modelName: model?.name ?? 'No active model',
        state: blockReason ? 'blocked' : 'validating',
        progress: 0,
        error: blockReason,
        outputAssetId: null,
        updatedAt: now,
        transitions: [
          ...target.transitions,
          { state: 'queued', at: now, note: 'Retry added to the local queue.' },
          {
            state: 'validating',
            at: now,
            note: blockReason
              ? 'Checked prompt, model and engine availability.'
              : 'Prompt, active model and CUDA engine checked. Sending the job to the engine worker.',
          },
          ...(blockReason ? [{ state: 'blocked' as const, at: now, note: blockReason }] : []),
        ],
      };

      setData((previous) => ({
        ...previous,
        jobs: previous.jobs.map((job) => (job.id === jobId ? retried : job)),
      }));

      if (!blockReason) {
        window.setTimeout(() => {
          void sendJobToEngine(retried);
        }, 0);
        return 'started';
      }
      if (engineStatus && !engineStatus.available) {
        // The user may have installed the engine packages since the last check.
        void refreshEngine();
      }
      return 'blocked';
    },
    [desktop, engineChecking, engineStatus, refreshEngine, sendJobToEngine],
  );

  const cancelJob = useCallback(
    async (jobId: string) => {
      const target = dataRef.current.jobs.find((job) => job.id === jobId);
      if (!target || isTerminalState(target.state)) return;
      if (desktop && isActiveJobState(target.state)) {
        try {
          const result = await desktop.engine.cancel(jobId);
          if (result.ok) {
            // The engine answers with a "cancelled" event; the job is updated there.
            return;
          }
        } catch {
          // Fall through and record the cancellation locally.
        }
      }
      setData((previous) => {
        const now = new Date().toISOString();
        return {
          ...previous,
          jobs: previous.jobs.map((job) => {
            if (job.id !== jobId || isTerminalState(job.state)) return job;
            return {
              ...job,
              state: 'cancelled',
              error: 'Cancelled by the user.',
              updatedAt: now,
              transitions: [...job.transitions, { state: 'cancelled', at: now, note: 'Cancelled by the user.' }],
            };
          }),
        };
      });
    },
    [desktop],
  );

  const removeJob = useCallback((jobId: string) => {
    setData((previous) => ({
      ...previous,
      jobs: previous.jobs.filter((job) => job.id !== jobId || !isTerminalState(job.state)),
    }));
  }, []);

  const clearTerminalJobs = useCallback(() => {
    setData((previous) => ({
      ...previous,
      jobs: previous.jobs.filter((job) => !isTerminalState(job.state)),
    }));
  }, []);

  const importModel = useCallback((model: ModelRecord) => {
    setData((previous) => {
      const exists = previous.models.some((item) => item.id === model.id);
      const models = exists
        ? previous.models.map((item) =>
            item.id === model.id ? { ...model, active: false } : item,
          )
        : [...previous.models, { ...model, active: false }];
      return {
        ...previous,
        models,
        activeModelId: previous.activeModelId === model.id ? null : previous.activeModelId,
      };
    });
  }, []);

  // Saves a hash-checked desktop download. Unlike a fresh pack import, it keeps the model
  // active when it was already verified and active (for example after "Verify files on disk").
  const registerDownloadedModel = useCallback((model: ModelRecord) => {
    setData((previous) => {
      const existing = previous.models.find((item) => item.id === model.id);
      const keepActive = Boolean(
        existing &&
          existing.active &&
          existing.hashStatus === 'verified' &&
          previous.activeModelId === model.id &&
          model.hashStatus === 'verified',
      );
      const next: ModelRecord = { ...model, active: keepActive };
      const models = existing
        ? previous.models.map((item) => (item.id === model.id ? next : item))
        : [...previous.models, next];
      let activeModelId = previous.activeModelId;
      if (keepActive) activeModelId = model.id;
      else if (activeModelId === model.id) activeModelId = null;
      return { ...previous, models, activeModelId };
    });
  }, []);

  const activateModel = useCallback(
    (modelId: string): boolean => {
      const candidate = data.models.find((model) => model.id === modelId);
      if (!candidate || candidate.hashStatus !== 'verified') return false;
      setData((previous) => ({
        ...previous,
        models: previous.models.map((model) => ({
          ...model,
          active: model.id === modelId && model.hashStatus === 'verified',
        })),
        activeModelId: modelId,
      }));
      return true;
    },
    [data.models],
  );

  const deactivateModel = useCallback((modelId: string) => {
    setData((previous) => ({
      ...previous,
      models: previous.models.map((model) =>
        model.id === modelId ? { ...model, active: false } : model,
      ),
      activeModelId: previous.activeModelId === modelId ? null : previous.activeModelId,
    }));
  }, []);

  const removeModel = useCallback((modelId: string) => {
    setData((previous) => {
      const catalogEntry = MODEL_CATALOG.find((model) => model.id === modelId);
      const models = catalogEntry
        ? previous.models.map((model) =>
            model.id === modelId
              ? {
                  ...catalogEntry,
                  requirements: { ...catalogEntry.requirements },
                  license: { ...catalogEntry.license },
                  active: false,
                }
              : model,
          )
        : previous.models.filter((model) => model.id !== modelId);
      return {
        ...previous,
        models,
        activeModelId: previous.activeModelId === modelId ? null : previous.activeModelId,
      };
    });
  }, []);

  const setAutoOpenJobs = useCallback((value: boolean) => {
    setData((previous) => ({
      ...previous,
      settings: { ...previous.settings, autoOpenJobs: value } satisfies WorkspaceSettings,
    }));
  }, []);

  const resetWorkspace = useCallback(() => {
    try {
      localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    } catch {
      // The state still resets if storage access is blocked.
    }
    setData(createDefaultData());
  }, []);

  const exportWorkspace = useCallback(() => JSON.stringify(data, null, 2), [data]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      data,
      settings: data.settings,
      activeModel,
      activeProject,
      toast,
      desktopAvailable: Boolean(desktop),
      engineStatus,
      engineChecking,
      refreshEngine,
      notify,
      dismissToast,
      createProject,
      deleteProject,
      setActiveProjectId,
      updateProjectPrompt,
      addLocalAsset,
      setProjectCover,
      removeProjectAsset,
      submitImageJob,
      retryJob,
      cancelJob,
      removeJob,
      clearTerminalJobs,
      importModel,
      registerDownloadedModel,
      activateModel,
      deactivateModel,
      removeModel,
      setAutoOpenJobs,
      resetWorkspace,
      exportWorkspace,
    }),
    [
      data,
      activeModel,
      activeProject,
      toast,
      desktop,
      engineStatus,
      engineChecking,
      refreshEngine,
      notify,
      dismissToast,
      createProject,
      deleteProject,
      setActiveProjectId,
      updateProjectPrompt,
      addLocalAsset,
      setProjectCover,
      removeProjectAsset,
      submitImageJob,
      retryJob,
      cancelJob,
      removeJob,
      clearTerminalJobs,
      importModel,
      registerDownloadedModel,
      activateModel,
      deactivateModel,
      removeModel,
      setAutoOpenJobs,
      resetWorkspace,
      exportWorkspace,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

function templateCover(templateId: string): string {
  return TEMPLATES.find((template) => template.id === templateId)?.cover ?? SAMPLE_ASSETS.orbital.url;
}

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error('useWorkspace must be used inside WorkspaceProvider.');
  return context;
}
