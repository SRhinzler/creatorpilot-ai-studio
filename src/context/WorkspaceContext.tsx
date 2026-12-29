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
  engineConnected: boolean;
}

interface WorkspaceContextValue {
  data: WorkspaceData;
  settings: WorkspaceSettings;
  activeModel: ModelRecord | null;
  activeProject: Project | null;
  toast: ToastMessage | null;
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
  retryJob: (jobId: string) => void;
  cancelJob: (jobId: string) => void;
  removeJob: (jobId: string) => void;
  clearTerminalJobs: () => void;
  importModel: (model: ModelRecord) => void;
  activateModel: (modelId: string) => boolean;
  deactivateModel: (modelId: string) => void;
  removeModel: (modelId: string) => void;
  setAutoOpenJobs: (value: boolean) => void;
  resetWorkspace: () => void;
  exportWorkspace: () => string;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const TERMINAL_STATES: JobState[] = ['completed', 'blocked', 'failed', 'cancelled'];

export function isTerminalState(state: JobState): boolean {
  return TERMINAL_STATES.includes(state);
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

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<WorkspaceData>(loadData);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimer = useRef<number | null>(null);
  const quotaWarningShown = useRef(false);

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

  const submitImageJob = useCallback(
    (input: ImageJobInput): GenerationJob => {
      const model = data.models.find(
        (item) => item.id === data.activeModelId && item.hashStatus === 'verified',
      );
      const project = data.projects.find((item) => item.id === input.projectId);
      if (!project) throw new Error('Project not found.');

      let blockReason: string;
      if (!model) {
        blockReason =
          'No active, verified local model. Import and verify a model pack, then activate it in Model Manager.';
      } else if (!input.engineConnected) {
        blockReason =
          'Local inference engine is offline. This preview cannot load model weights or run CUDA inference.';
      } else {
        blockReason = 'No inference adapter is connected for this model.';
      }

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
        state: 'blocked',
        progress: 0,
        error: blockReason,
        outputAssetId: null,
        createdAt: now,
        updatedAt: now,
        transitions: [
          { state: 'queued', at: now, note: 'Job accepted by the local queue.' },
          { state: 'validating', at: now, note: 'Checked prompt, model and engine availability.' },
          { state: 'blocked', at: now, note: blockReason },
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
      return job;
    },
    [data.models, data.activeModelId, data.projects],
  );

  const retryJob = useCallback((jobId: string) => {
    setData((previous) => {
      const target = previous.jobs.find((job) => job.id === jobId);
      if (!target) return previous;
      const model = previous.models.find(
        (item) => item.id === previous.activeModelId && item.hashStatus === 'verified',
      );
      const reason = !model
        ? 'No active, verified local model. Import and verify a model pack, then activate it in Model Manager.'
        : 'Local inference engine is offline. This preview cannot load model weights or run CUDA inference.';
      const now = new Date().toISOString();
      const jobs = previous.jobs.map((job) => {
        if (job.id !== jobId) return job;
        return {
          ...job,
          modelId: model?.id ?? null,
          modelName: model?.name ?? 'No active model',
          state: 'blocked' as const,
          progress: 0,
          error: reason,
          updatedAt: now,
          transitions: [
            ...job.transitions,
            { state: 'queued' as const, at: now, note: 'Retry added to the local queue.' },
            { state: 'validating' as const, at: now, note: 'Checked prompt, model and engine availability.' },
            { state: 'blocked' as const, at: now, note: reason },
          ],
        };
      });
      return { ...previous, jobs };
    });
  }, []);

  const cancelJob = useCallback((jobId: string) => {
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
  }, []);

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
