import { Fragment, useEffect, useMemo, useState } from 'react';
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
  Expand,
  ExternalLink,
  FileBox,
  HardDrive,
  Image as ImageIcon,
  Info,
  MemoryStick,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { ImportModelModal } from '../components/ImportModelModal';
import { useWorkspace } from '../context/WorkspaceContext';
import { detectHardware, formatGb, type HardwareSnapshot } from '../lib/hardware';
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

function formatDate(iso?: string): string {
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
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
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
    activateModel,
    deactivateModel,
    removeModel,
    notify,
  } = useWorkspace();

  const [importOpen, setImportOpen] = useState(false);
  const [hardware, setHardware] = useState<HardwareSnapshot | null>(null);
  const [hardwareLoading, setHardwareLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const loadHardware = async () => {
    setHardwareLoading(true);
    try {
      const snapshot = await detectHardware();
      setHardware(snapshot);
    } finally {
      setHardwareLoading(false);
    }
  };

  useEffect(() => {
    void loadHardware();
  }, []);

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
      notify(`${model.name} is active. Jobs still need the desktop engine to run.`, 'success');
    } else {
      notify('Only a pack with verified files can be activated.', 'error');
    }
  };

  const handleDeactivate = (model: ModelRecord) => {
    deactivateModel(model.id);
    notify(`${model.name} deactivated.`, 'info');
  };

  const handleRemove = (model: ModelRecord) => {
    if (confirmRemoveId !== model.id) {
      setConfirmRemoveId(model.id);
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

  return (
    <div className="page models-page">
      <section className="page-intro models-intro">
        <div>
          <p className="eyebrow">System · Model Manager</p>
          <h1>
            Your models. <span className="serif-accent">Your machine.</span>
          </h1>
          <p className="page-lede">
            Inspect local capability, verify offline model packs by checksum and choose which model is active.
            No model weights ship with this preview.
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
            <h2 id="hardware-heading">This device, as the browser reports it</h2>
          </div>
          <button className="text-button" onClick={() => void loadHardware()} disabled={hardwareLoading}>
            <RefreshCw size={14} className={hardwareLoading ? 'spin' : ''} /> Refresh check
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
            <h3 className="hardware-gpu" title={hardware?.gpu}>
              {hardware ? hardware.gpu : 'Checking graphics…'}
            </h3>
            <p>{hardware?.gpuSource === 'webgl' ? 'Reported by WebGL' : 'Not exposed by this browser'}</p>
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
              <span className="hardware-icon is-amber">
                <Box size={18} />
              </span>
              <span className="hardware-kicker">Inference engine</span>
            </div>
            <h3>Not connected</h3>
            <p>Preview build. CUDA, exact VRAM and local disk checks run in the desktop engine.</p>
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
                          {model.family} · v{model.version} · {model.builtin ? 'Catalogue candidate' : 'Imported pack'}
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
                      {model.active ? (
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
                              : 'Import and verify a pack before activation'
                          }
                        >
                          Activate
                        </button>
                      )}
                      {installed && (
                        <button
                          className={`icon-button icon-button-small ${confirming ? 'is-confirming' : ''}`}
                          onClick={() => handleRemove(model)}
                          onBlur={() => setConfirmRemoveId((current) => (current === model.id ? null : current))}
                          aria-label={confirming ? `Confirm removal of ${model.name}` : `Remove ${model.name} pack`}
                          title={confirming ? 'Click again to remove' : 'Remove pack'}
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

                      {model.files && model.files.length > 0 && (
                        <div className="detail-files">
                          <p className="control-label">Manifest files</p>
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

                      {!model.files && (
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
          <p className="eyebrow">Offline provisioning</p>
          <h2>Bring a model across. Keep it yours.</h2>
          <p>
            Model weights are large and carry their own licences. They stay separate from the app. Build a
            pack on a connected machine, move it on removable storage and verify it here.
          </p>
        </div>
        <ol className="import-steps">
          <li>
            <span>01</span>
            <div>
              <strong>Get the files from an authorised source</strong>
              <p>Read the model card, weight licence, tokenizer and VAE terms.</p>
            </div>
          </li>
          <li>
            <span>02</span>
            <div>
              <strong>Create manifest.json</strong>
              <p>List each relative path, byte size and SHA-256 checksum.</p>
            </div>
          </li>
          <li>
            <span>03</span>
            <div>
              <strong>Import and verify offline</strong>
              <p>Move the pack on local storage. Import it with the network disabled.</p>
            </div>
          </li>
          <li>
            <span>04</span>
            <div>
              <strong>Activate, then run a smoke test</strong>
              <p>The desktop engine checks VRAM, RAM, disk and runtime before load.</p>
            </div>
          </li>
        </ol>
      </section>

      <ImportModelModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
