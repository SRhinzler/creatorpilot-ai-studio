import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleSlash2,
  Clapperboard,
  Cpu,
  Download,
  Expand,
  ExternalLink,
  FileBox,
  HardDrive,
  HardDriveDownload,
  Image as ImageIcon,
  Info,
  LoaderCircle,
  MemoryStick,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { ImportModelModal } from '../components/ImportModelModal';
import { useWorkspace } from '../context/WorkspaceContext';
import { MODEL_CATALOG } from '../data/catalog';
import { detectHardware, formatGb, type HardwareSnapshot } from '../lib/hardware';
import {
  downloadedModelRecord,
  engineBackendName,
  engineDeviceLine,
  getDesktop,
  type DesktopCatalog,
  type DesktopModelInfo,
  type ModelDownloadEvent,
} from '../lib/desktop';
import type { HashStatus, ModelRecord, ReviewAnswer } from '../types';

type Filter = 'all' | 'verified' | 'not-installed';

const TASK_ICONS: Record<ModelRecord['task'], LucideIcon> = {
  Image: ImageIcon,
  Video: Clapperboard,
  Upscaling: Expand,
  Speech: AudioLines,
};

const HASH_META: Record<HashStatus, { label: string; className: string; icon: LucideIcon }> = {
  'not-present': { label: 'Not installed', className: 'state-cancelled', icon: CircleSlash2 },
  verified: { label: 'Verified', className: 'state-completed', icon: ShieldCheck },
  incomplete: { label: 'Incomplete', className: 'state-blocked', icon: ShieldAlert },
  mismatch: { label: 'Mismatch', className: 'state-failed', icon: XCircle },
};

const REVIEW_LABEL: Record<ReviewAnswer, string> = {
  yes: 'Yes',
  no: 'No',
  review: 'Review',
};

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(1)} KB`;
  if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
}

function formatEta(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '';
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

function licenseTone(model: ModelRecord): string {
  if (model.license.commercialUse === 'yes' && model.license.redistribution === 'yes') return 'is-ok';
  if (model.license.commercialUse === 'no' || model.license.redistribution === 'no') return 'is-stop';
  return 'is-review';
}

function licenseSummary(model: ModelRecord): string {
  if (model.license.commercialUse === 'yes' && model.license.redistribution === 'yes') return 'Commercial · redistributable';
  if (model.license.commercialUse === 'no' || model.license.redistribution === 'no') return 'Restricted';
  return 'Review required';
}

export function Models() {
  const {
    data,
    activeModel,
    engineStatus,
    engineChecking,
    refreshEngine,
    activateModel,
    deactivateModel,
    removeModel,
    importModel,
    registerDownloadedModel,
    notify,
  } = useWorkspace();

  const desktop = useMemo(() => getDesktop(), []);
  const [importOpen, setImportOpen] = useState(false);
  const [hardware, setHardware] = useState<HardwareSnapshot | null>(null);
  const [hardwareLoading, setHardwareLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [desktopCatalog, setDesktopCatalog] = useState<DesktopCatalog | null>(null);
  const [downloads, setDownloads] = useState<Record<string, ModelDownloadEvent | undefined>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const desktopInfoRef = useRef<DesktopModelInfo[]>([]);
  desktopInfoRef.current = desktopCatalog?.models ?? [];

  const loadHardware = async () => {
    setHardwareLoading(true);
    try {
      const snapshot = await detectHardware();
      setHardware(snapshot);
    } finally {
      setHardwareLoading(false);
    }
  };

  const refreshDesktopModels = useCallback(async () => {
    if (!desktop) return;
    try {
      setDesktopCatalog(await desktop.models.catalog());
    } catch {
      // Keep the last known state if the catalog cannot be read.
    }
  }, [desktop]);

  useEffect(() => {
    void loadHardware();
    void refreshDesktopModels();
  }, [refreshDesktopModels]);

  const registerInstalled = useCallback(
    (info: DesktopModelInfo, options?: { silent?: boolean }) => {
      const base =
        MODEL_CATALOG.find((item) => item.id === info.id) ??
        data.models.find((item) => item.id === info.id);
      if (!base) return;
      registerDownloadedModel(downloadedModelRecord(base, info));
      if (!options?.silent) {
        notify(`${info.name} downloaded. Every file passed its SHA-256 check. Activate it when you are ready.`, 'success');
      }
    },
    [data.models, notify, registerDownloadedModel],
  );

  useEffect(() => {
    if (!desktop) return;
    return desktop.models.onEvent((event) => {
      if (event.type === 'progress' || event.type === 'started' || event.type === 'verifying' || event.type === 'file-complete') {
        setDownloads((prev) => ({ ...prev, [event.modelId]: { ...prev[event.modelId], ...event } }));
        return;
      }
      if (event.type === 'done') {
        setDownloads((prev) => {
          const next = { ...prev };
          delete next[event.modelId];
          return next;
        });
        void refreshDesktopModels();
        if (event.installed) registerInstalled(event.installed);
        return;
      }
      if (event.type === 'cancelled') {
        setDownloads((prev) => {
          const next = { ...prev };
          delete next[event.modelId];
          return next;
        });
        void refreshDesktopModels();
        notify('Download cancelled. Partial files were kept, so Install resumes where it stopped.', 'info');
        return;
      }
      if (event.type === 'error') {
        setDownloads((prev) => ({
          ...prev,
          [event.modelId]: { ...prev[event.modelId], type: 'error', modelId: event.modelId, message: event.message },
        }));
        void refreshDesktopModels();
        notify(event.message || 'The download failed.', 'error');
      }
    });
  }, [desktop, notify, refreshDesktopModels, registerInstalled]);

  const counts = useMemo(() => {
    return {
      all: data.models.length,
      verified: data.models.filter((model) => model.hashStatus === 'verified').length,
      notInstalled: data.models.filter((model) => model.hashStatus === 'not-present').length,
    };
  }, [data.models]);

  const visibleModels = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return data.models.filter((model) => {
      if (filter === 'verified' && model.hashStatus !== 'verified') return false;
      if (filter === 'not-installed' && model.hashStatus !== 'not-present') return false;
      if (!needle) return true;
      return [model.name, model.family, model.task, model.source, model.license.name]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [data.models, filter, query]);

  const handleActivate = (model: ModelRecord) => {
    if (activateModel(model.id)) {
      if (engineStatus?.available) {
        notify(`${model.name} is active. Jobs can now run on the local engine.`, 'success');
      } else {
        notify(`${model.name} is active. Image generation still needs the local engine.`, 'success');
      }
    } else {
      notify('Only a model with verified files can be activated.', 'error');
    }
  };

  const handleDeactivate = (model: ModelRecord) => {
    deactivateModel(model.id);
    notify(`${model.name} deactivated.`, 'info');
  };

  const handleInstall = async (model: ModelRecord) => {
    if (!desktop) return;
    setDownloads((prev) => ({
      ...prev,
      [model.id]: { type: 'started', modelId: model.id, percent: 0, overallBytes: 0 },
    }));
    const result = await desktop.models.download(model.id);
    if (!result.ok) {
      setDownloads((prev) => {
        const next = { ...prev };
        delete next[model.id];
        return next;
      });
      notify(result.message || 'The download could not start.', 'error');
    }
  };

  const handleCancelDownload = async (model: ModelRecord) => {
    if (!desktop) return;
    await desktop.models.cancelDownload(model.id);
  };

  const handleVerifyFiles = async (model: ModelRecord) => {
    if (!desktop) return;
    setVerifyingId(model.id);
    try {
      const result = await desktop.models.verify(model.id);
      void refreshDesktopModels();
      if (result.ok) {
        const info = desktopInfoRef.current.find((item) => item.id === model.id);
        if (info) registerInstalled(info, { silent: true });
        notify(`${model.name}: every file on disk matches its SHA-256 checksum.`, 'success');
      } else {
        const missing = result.problems.filter((item) => item.reason === 'missing').length;
        const hashStatus: HashStatus = missing > 0 ? 'incomplete' : 'mismatch';
        importModel({
          ...model,
          hashStatus,
          files: model.files?.map((file) => {
            const problem = result.problems.find((item) => item.path === file.path);
            return problem
              ? { ...file, sha256Verified: false, state: 'missing' as const }
              : { ...file, sha256Verified: true, state: 'verified' as const };
          }),
        });
        notify(
          `${model.name} failed the disk check (${result.problems.length} ${result.problems.length === 1 ? 'file' : 'files'}). It cannot be activated until you click Repair.`,
          'error',
        );
      }
    } finally {
      setVerifyingId(null);
    }
  };

  const handleRemove = async (model: ModelRecord) => {
    if (confirmRemoveId !== model.id) {
      setConfirmRemoveId(model.id);
      return;
    }
    const desktopInfo = desktopCatalog?.models.find((item) => item.id === model.id);
    if (desktop && desktopInfo) {
      if (downloads[model.id] && downloads[model.id]?.type !== 'error') {
        await desktop.models.cancelDownload(model.id);
      }
      const result = await desktop.models.remove(model.id);
      if (!result.ok) {
        notify(result.message || 'The model folder could not be removed.', 'error');
        setConfirmRemoveId(null);
        return;
      }
      setDownloads((prev) => {
        const next = { ...prev };
        delete next[model.id];
        return next;
      });
      void refreshDesktopModels();
      removeModel(model.id);
      setConfirmRemoveId(null);
      if (expandedId === model.id) setExpandedId(null);
      notify(`${model.name} removed from the registry and from the model library folder.`, 'info');
      return;
    }
    removeModel(model.id);
    setConfirmRemoveId(null);
    if (expandedId === model.id) setExpandedId(null);
    notify(
      model.builtin ? `${model.name} removed. The catalogue entry was restored.` : `${model.name} removed from the registry.`,
      'info',
    );
  };

  const storagePercent =
    hardware?.storageQuotaGb && hardware.storageUsedGb !== null
      ? Math.min(100, Math.max(1, (hardware.storageUsedGb / hardware.storageQuotaGb) * 100))
      : null;

  const engineReady = Boolean(engineStatus?.available);

  return (
    <div className="page models-page">
      <section className="page-intro models-intro">
        <div>
          <p className="eyebrow">System · Model Manager</p>
          <h1>
            Your models. <span className="serif-accent">Your machine.</span>
          </h1>
          <p className="page-lede">
            Inspect local capability, install models with SHA-256 checks, verify offline model packs and
            choose which model is active.
          </p>
        </div>
        <button className="button button-primary" onClick={() => setImportOpen(true)}>
          <Plus size={17} />
          Import model pack
        </button>
      </section>

      <section className="hardware-section" aria-labelledby="hardware-heading">
        <div className="section-heading compact-heading">
          <div>
            <p className="eyebrow">Capability check</p>
            <h2 id="hardware-heading">This device, as the app reports it</h2>
          </div>
          <button
            className="text-button"
            onClick={() => {
              void loadHardware();
              void refreshEngine();
            }}
            disabled={hardwareLoading || engineChecking}
          >
            <RefreshCw size={14} className={hardwareLoading || engineChecking ? 'spin' : ''} /> Refresh check
          </button>
        </div>

        <div className="hardware-grid">
          <article className="hardware-card panel">
            <div className="hardware-card-top">
              <span className="hardware-icon">
                <Cpu size={18} />
              </span>
              <span className="hardware-kicker">Graphics</span>
            </div>
            <h3 className="hardware-gpu" title={engineStatus?.gpuName ?? hardware?.gpu}>
              {engineStatus?.gpuName ?? (hardware ? hardware.gpu : 'Checking graphics…')}
            </h3>
            <p>
              {engineStatus?.gpuName
                ? `Reported by the local engine${engineStatus.vramGb ? ` · ${engineStatus.vramGb} GB VRAM` : ''}`
                : hardware?.gpuSource === 'webgl'
                  ? 'Reported by WebGL'
                  : 'Not exposed by this browser'}
            </p>
          </article>

          <article className="hardware-card panel">
            <div className="hardware-card-top">
              <span className="hardware-icon">
                <MemoryStick size={18} />
              </span>
              <span className="hardware-kicker">Memory class</span>
            </div>
            <h3>{hardware ? (hardware.memoryClassGb ? `${hardware.memoryClassGb} GB+` : 'Not exposed') : 'Checking…'}</h3>
            <p>
              {hardware?.logicalCores ? `${hardware.logicalCores} logical CPU threads detected` : 'Browser privacy limits this reading'}
            </p>
          </article>

          <article className="hardware-card panel">
            <div className="hardware-card-top">
              <span className="hardware-icon">
                <HardDrive size={18} />
              </span>
              <span className="hardware-kicker">Browser storage</span>
            </div>
            <h3>{hardware ? `${formatGb(hardware.storageFreeGb)} free` : 'Checking…'}</h3>
            <div className="storage-meter" aria-hidden="true">
              <span style={{ width: `${storagePercent ?? 0}%` }} />
            </div>
            <p>
              {hardware?.storageQuotaGb
                ? `${formatGb(hardware.storageUsedGb, 2)} used of ${formatGb(hardware.storageQuotaGb)} quota`
                : 'Storage estimate unavailable'}
            </p>
          </article>

          <article className="hardware-card panel hardware-engine-card">
            <div className="hardware-card-top">
              <span className={`hardware-icon ${engineReady ? 'is-lime' : 'is-amber'}`}>
                <Box size={18} />
              </span>
              <span className="hardware-kicker">Inference engine</span>
            </div>
            <h3>{engineChecking ? 'Checking…' : engineReady ? `${engineBackendName(engineStatus)} ready` : 'Not available'}</h3>
            {engineReady ? (
              <p>
                {engineDeviceLine(engineStatus)} · PyTorch {engineStatus?.torch ?? '—'}
                {engineStatus?.cudaVersion ? ` · CUDA ${engineStatus.cudaVersion}` : ''} · Python {engineStatus?.pythonVersion ?? '—'}
              </p>
            ) : (
              <p className="engine-status-detail">
                {engineStatusText(desktop, engineChecking, engineStatus?.error)}
              </p>
            )}
          </article>
        </div>
      </section>

      <section className="registry-section" aria-labelledby="registry-heading">
        <div className="registry-heading-row">
          <div>
            <p className="eyebrow">Registry</p>
            <h2 id="registry-heading">Registered models</h2>
          </div>
          <div className="active-model-banner">
            <span className={`status-dot ${activeModel ? 'is-lime' : 'is-amber'}`} />
            <div>
              <span>Active model</span>
              <strong>{activeModel ? `${activeModel.name} · ${activeModel.task}` : 'None selected'}</strong>
            </div>
          </div>
        </div>

        <div className="registry-toolbar">
          <div className="filter-row" role="group" aria-label="Filter models">
            <button
              className={`filter-chip ${filter === 'all' ? 'is-active' : ''}`}
              onClick={() => setFilter('all')}
              aria-pressed={filter === 'all'}
            >
              All <span>{counts.all}</span>
            </button>
            <button
              className={`filter-chip ${filter === 'verified' ? 'is-active' : ''}`}
              onClick={() => setFilter('verified')}
              aria-pressed={filter === 'verified'}
            >
              Verified <span>{counts.verified}</span>
            </button>
            <button
              className={`filter-chip ${filter === 'not-installed' ? 'is-active' : ''}`}
              onClick={() => setFilter('not-installed')}
              aria-pressed={filter === 'not-installed'}
            >
              Not installed <span>{counts.notInstalled}</span>
            </button>
          </div>
          <label className="registry-search">
            <Search size={15} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search models or licences"
              aria-label="Search models or licences"
            />
          </label>
        </div>

        <div className="registry-table-wrap panel">
          <div className="model-row model-row-head" aria-hidden="true">
            <span>Model</span>
            <span>Task</span>
            <span>Hardware need</span>
            <span>Integrity</span>
            <span>Licence</span>
            <span className="align-right">Action</span>
          </div>

          {visibleModels.length === 0 ? (
            <div className="table-empty">
              <span className="empty-icon">
                <FileBox size={24} />
              </span>
              <h3>No models match this view</h3>
              <p>Change the filter or search text. Imported packs appear here after verification.</p>
            </div>
          ) : (
            visibleModels.map((model) => {
              const TaskIcon = TASK_ICONS[model.task];
              const hashMeta = HASH_META[model.hashStatus];
              const HashIcon = hashMeta.icon;
              const expanded = expandedId === model.id;
              const installed = model.hashStatus !== 'not-present';
              const confirming = confirmRemoveId === model.id;
              const desktopInfo = desktopCatalog?.models.find((item) => item.id === model.id) ?? null;
              const download = downloads[model.id] ?? null;
              const downloading = Boolean(download && download.type !== 'error');
              const canInstall = Boolean(desktop && desktopInfo);
              const missingOnDisk = Boolean(desktopInfo && !desktopInfo.installed);
              const verifying = verifyingId === model.id;

              return (
                <Fragment key={model.id}>
                  <div className={`model-row ${expanded ? 'is-expanded' : ''} ${model.active ? 'is-active' : ''}`}>
                    <div className="model-main-cell">
                      <span className="model-tile">
                        <TaskIcon size={19} />
                      </span>
                      <div className="model-main-copy">
                        <button
                          className="model-name-button"
                          onClick={() => setExpandedId(expanded ? null : model.id)}
                          aria-expanded={expanded}
                        >
                          <strong>{model.name}</strong>
                          {model.active && <span className="active-tag">Active</span>}
                          <ChevronDown size={15} className={expanded ? 'rotate-180' : ''} />
                        </button>
                        <span>
                          {model.family} · v{model.version} ·{' '}
                          {downloads[model.id] && downloading
                            ? `Downloading… ${Math.round(download?.percent ?? 0)}%`
                            : model.installSource === 'download'
                              ? 'Installed from Hugging Face'
                              : model.builtin
                                ? 'Catalogue candidate'
                                : 'Imported pack'}
                        </span>
                      </div>
                    </div>

                    <div>
                      <span className="task-pill">
                        <TaskIcon size={13} /> {model.task}
                      </span>
                    </div>

                    <div className="model-need-cell">
                      <strong>{model.requirements.vramGb > 0 ? `${model.requirements.vramGb} GB VRAM` : 'CPU only'}</strong>
                      <span>
                        {model.requirements.ramGb} GB RAM · {model.requirements.diskGb} GB disk
                      </span>
                    </div>

                    <div className="integrity-cell">
                      <span className={`state-pill ${hashMeta.className}`}>
                        <HashIcon size={13} /> {hashMeta.label}
                      </span>
                    </div>

                    <div>
                      <span className={`licence-pill ${licenseTone(model)}`}>{licenseSummary(model)}</span>
                    </div>

                    <div className="model-action-cell">
                      {downloading ? (
                        <>
                          <span className="download-percent">{Math.round(download?.percent ?? 0)}%</span>
                          <button
                            className="button button-dark button-small"
                            onClick={() => void handleCancelDownload(model)}
                            title="Stop the download. Finished bytes are kept for resume."
                          >
                            <X size={14} /> Cancel
                          </button>
                        </>
                      ) : canInstall && missingOnDisk ? (
                        <button
                          className="button button-primary button-small"
                          onClick={() => void handleInstall(model)}
                          title={`Download ${formatBytes(desktopInfo?.totalBytes ?? 0)} from Hugging Face and check every SHA-256 checksum.`}
                        >
                          <Download size={14} /> {desktopInfo?.state === 'incomplete' ? 'Repair' : 'Install'}
                        </button>
                      ) : model.active ? (
                        <button className="button button-dark button-small" onClick={() => handleDeactivate(model)}>
                          Deactivate
                        </button>
                      ) : (
                        <button
                          className="button button-primary button-small"
                          onClick={() => handleActivate(model)}
                          disabled={!installed || model.hashStatus !== 'verified'}
                          title={
                            model.hashStatus === 'verified'
                              ? 'Set this verified model as active'
                              : canInstall
                                ? 'Install this model first'
                                : 'Import and verify a pack before activation'
                          }
                        >
                          Activate
                        </button>
                      )}
                      {installed && !downloading && (
                        <button
                          className={`icon-button icon-button-small ${confirming ? 'is-confirming' : ''}`}
                          onClick={() => void handleRemove(model)}
                          onBlur={() => setConfirmRemoveId((current) => (current === model.id ? null : current))}
                          aria-label={
                            confirming
                              ? `Confirm removal of ${model.name}${desktopInfo ? ' and its files' : ' pack'}`
                              : `Remove ${model.name}${desktopInfo ? ' and its files' : ' pack'}`
                          }
                          title={confirming ? 'Click again to remove' : desktopInfo ? 'Remove model and files' : 'Remove pack'}
                        >
                          {confirming ? <span className="confirm-text">Sure?</span> : <Trash2 size={15} />}
                        </button>
                      )}
                    </div>
                  </div>

                  {expanded && (
                    <div className="model-detail">
                      <div className="model-detail-grid">
                        <div className="model-detail-main">
                          <p>{model.description}</p>
                          <dl className="detail-facts">
                            <div>
                              <dt>Source</dt>
                              <dd>{model.source}</dd>
                            </div>
                            <div>
                              <dt>Runtime</dt>
                              <dd>{model.requirements.runtime}</dd>
                            </div>
                            <div>
                              <dt>Disk estimate</dt>
                              <dd>{model.requirements.diskGb} GB · {model.sizeGb.toFixed(2)} GB listed by packs</dd>
                            </div>
                            <div>
                              <dt>Imported</dt>
                              <dd>{model.importedAt ? `${formatDate(model.importedAt)} · ${model.importedFileName ?? 'manifest'}` : 'No pack files in this workspace'}</dd>
                            </div>
                          </dl>
                          {model.compatibilityNote && (
                            <div className="detail-note">
                              <Info size={15} />
                              <p>{model.compatibilityNote}</p>
                            </div>
                          )}
                        </div>

                        <div className="model-detail-license">
                          <p className="control-label">Licence record</p>
                          <strong>{model.license.name}</strong>
                          <div className="license-flags">
                            <span className={model.license.commercialUse === 'yes' ? 'is-ok' : 'is-review'}>
                              Commercial use: {REVIEW_LABEL[model.license.commercialUse]}
                            </span>
                            <span className={model.license.redistribution === 'yes' ? 'is-ok' : 'is-review'}>
                              Redistribution: {REVIEW_LABEL[model.license.redistribution]}
                            </span>
                            <span className={model.license.modification === 'yes' ? 'is-ok' : 'is-review'}>
                              Modification: {REVIEW_LABEL[model.license.modification]}
                            </span>
                          </div>
                          {model.license.notes && <p className="license-notes">{model.license.notes}</p>}
                          {model.license.url && (
                            <a
                              className="text-link"
                              href={model.license.url}
                              target="_blank"
                              rel="noreferrer noopener"
                            >
                              Open licence reference <ExternalLink size={13} />
                            </a>
                          )}
                        </div>
                      </div>

                      {download && downloading && desktopInfo && (
                        <div className="download-progress" role="status" aria-live="polite">
                          <div className="download-progress-head">
                            <span>
                              <LoaderCircle size={13} className="spin" />{' '}
                              {download.type === 'verifying'
                                ? `Verifying SHA-256 · ${download.file ?? ''}`
                                : `Downloading ${download.file ?? 'model files'}`}
                            </span>
                            <strong>{Math.round(download.percent ?? 0)}%</strong>
                          </div>
                          <div className="download-bar" aria-hidden="true">
                            <span style={{ width: `${download.percent ?? 0}%` }} />
                          </div>
                          <p>
                            {formatBytes(download.overallBytes ?? 0)} of {formatBytes(download.overallTotal ?? desktopInfo.totalBytes)}
                            {download.type !== 'verifying' && download.bytesPerSecond
                              ? ` · ${formatBytes(download.bytesPerSecond)}/s`
                              : ''}
                            {download.etaSeconds !== null && download.etaSeconds !== undefined
                              ? ` · about ${formatEta(download.etaSeconds)} left`
                              : ''}
                            {download.file ? ` · File ${download.fileIndex ?? '?'} of ${download.fileCount ?? '?'}` : ''}
                          </p>
                        </div>
                      )}

                      {download?.type === 'error' && download.message && (
                        <div className="form-callout is-error download-error" role="alert">
                          <AlertTriangle size={17} />
                          <div>
                            <strong>Download failed</strong>
                            <p>{download.message}</p>
                          </div>
                        </div>
                      )}

                      {canInstall && missingOnDisk && desktopInfo && (
                        <div className="detail-download">
                          <HardDriveDownload size={17} />
                          <div>
                            <p>
                              {desktopInfo.state === 'incomplete'
                                ? 'Part of this model is already in the model library. Install resumes from the saved bytes and checks every file again.'
                                : `Install downloads ${formatBytes(desktopInfo.totalBytes)} from ${desktopInfo.repo ?? model.source} (Hugging Face) into your local model library. Each file is checked against its SHA-256 checksum before it is kept.`}
                            </p>
                            <span>
                              Model library:{' '}
                              <code>{desktopCatalog?.modelsDir ?? desktopInfo.path}</code>
                            </span>
                          </div>
                        </div>
                      )}

                      {!canInstall && !desktop && !installed && (
                        <div className="detail-no-files">
                          <FileBox size={17} />
                          <p>
                            Automatic model download is available in the Windows desktop app. Here you can
                            import an offline pack with the same model ID to verify and attach files.
                          </p>
                        </div>
                      )}

                      {model.files && model.files.length > 0 && (
                        <div className="detail-files">
                          <div className="detail-files-head">
                            <p className="control-label">Manifest files</p>
                            {desktopInfo?.installed && desktop && (
                              <button
                                className="text-button"
                                onClick={() => void handleVerifyFiles(model)}
                                disabled={verifying || downloading}
                              >
                                <ShieldCheck size={13} className={verifying ? 'spin' : ''} />
                                {verifying ? 'Hashing files…' : 'Verify files on disk'}
                              </button>
                            )}
                          </div>
                          <ul>
                            {model.files.map((file) => (
                              <li key={file.path}>
                                <span className={`file-check-icon is-${file.state ?? 'missing'}`}>
                                  {file.state === 'verified' ? (
                                    <Check size={14} strokeWidth={3} />
                                  ) : (
                                    <AlertTriangle size={14} />
                                  )}
                                </span>
                                <div>
                                  <strong>{file.path}</strong>
                                  <span>
                                    {formatBytes(file.size)} · SHA-256 {file.sha256}
                                  </span>
                                </div>
                                <span className={`state-pill file-state-${file.state ?? 'missing'}`}>
                                  {file.state === 'verified' ? 'Verified' : file.state === 'missing' ? 'Missing' : 'Mismatch'}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {!model.files && !missingOnDisk && !downloading && (
                        <div className="detail-no-files">
                          <FileBox size={17} />
                          <p>
                            No pack files are attached. Import a manifest with the same model ID to verify and
                            attach files.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </Fragment>
              );
            })
          )}
        </div>

        <div className="table-legend">
          <span><CheckCircle2 size={14} /> Verification checks file size and SHA-256 only.</span>
          <span><AlertTriangle size={14} /> Compatibility and model safety still need review before load.</span>
        </div>
      </section>

      <section className="import-flow-section panel">
        <div className="import-flow-copy">
          <p className="eyebrow">Model library</p>
          <h2>Install on request. Or bring your own.</h2>
          <p>
            On Windows, SDXL Base 1.0 downloads from Hugging Face when you click Install. Every file is
            hashed while it downloads and only kept if the checksum matches. Offline packs still work on
            every platform. No model is downloaded without your click.
          </p>
          {desktop && desktopCatalog && (
            <p className="models-dir-line">
              <HardDrive size={14} /> Model library folder: <code>{desktopCatalog.modelsDir}</code>
            </p>
          )}
        </div>
        <ol className="import-steps">
          <li>
            <span>01</span>
            <div>
              <strong>Install a catalogue model</strong>
              <p>Windows desktop: click Install. Files go to the model library, never into the app folder.</p>
            </div>
          </li>
          <li>
            <span>02</span>
            <div>
              <strong>Or import an offline pack</strong>
              <p>List each relative path, byte size and SHA-256 checksum in manifest.json.</p>
            </div>
          </li>
          <li>
            <span>03</span>
            <div>
              <strong>Verify on disk</strong>
              <p>Every file is checked again before activation. A bad file blocks activation.</p>
            </div>
          </li>
          <li>
            <span>04</span>
            <div>
              <strong>Activate and generate</strong>
              <p>The engine checks memory, loads the weights and writes a PNG to the project.</p>
            </div>
          </li>
        </ol>
      </section>

      <ImportModelModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}

function engineStatusText(
  desktop: ReturnType<typeof getDesktop>,
  checking: boolean,
  error: string | null | undefined,
): string {
  if (checking) return 'Checking Python, PyTorch and the device…';
  if (!desktop) return 'Image generation needs the Windows desktop app. This build cannot run a local engine.';
  return error || 'The local engine is not available.';
}
