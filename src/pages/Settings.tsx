import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CloudOff,
  Database,
  Download,
  FileJson2,
  HardDrive,
  Info,
  Lock,
  Minus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { APP_VERSION, WORKSPACE_STORAGE_KEY } from '../data/catalog';
import { useWorkspace } from '../context/WorkspaceContext';
import { engineBackendName, engineDeviceLine } from '../lib/desktop';
import type { PageKey } from '../types';

interface SettingsProps {
  onNavigate: (page: PageKey) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const IMPLEMENTED = [
  'Project workspace with sample templates and local persistence',
  'Model download from Hugging Face with SHA-256 checks (Windows desktop)',
  'Local SDXL image generation through a PyTorch worker (Windows desktop: NVIDIA CUDA, Intel GPU or CPU)',
  'Job state history with honest blocked and failed states and no fake outputs',
  'Model registry with manifest checks, offline pack import and disk verification',
  'Local image import and project asset management',
];

const NOT_INCLUDED = [
  'Video, audio and multi-track export',
  'Android on-device inference',
  'Model adapters for video, upscaling and speech',
  'Windows code signing and auto-update',
];

export function Settings({ onNavigate }: SettingsProps) {
  const {
    data,
    activeModel,
    desktopAvailable,
    engineStatus,
    engineChecking,
    refreshEngine,
    setAutoOpenJobs,
    clearTerminalJobs,
    resetWorkspace,
    exportWorkspace,
    notify,
  } = useWorkspace();
  const [confirmReset, setConfirmReset] = useState(false);
  const engineReady = Boolean(engineStatus?.available);

  const importedAssets = useMemo(
    () =>
      data.projects.reduce(
        (total, project) => total + project.assets.filter((asset) => asset.source === 'local-import').length,
        0,
      ),
    [data.projects],
  );

  const workspaceBytes = useMemo(() => new Blob([JSON.stringify(data)]).size, [data]);

  const handleExport = () => {
    try {
      const json = exportWorkspace();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `creatorpilot-workspace-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      notify('Workspace exported as a JSON file. Model weights are not included.', 'success');
    } catch {
      notify('The workspace could not be exported in this browser.', 'error');
    }
  };

  const handleClearJobs = () => {
    clearTerminalJobs();
    notify('Finished job records cleared. Project assets were not touched.', 'info');
  };

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    resetWorkspace();
    setConfirmReset(false);
    notify('Workspace reset to the sample projects and empty job history.', 'success');
    onNavigate('home');
  };

  return (
    <div className="page settings-page">
      <section className="page-intro">
        <div>
          <p className="eyebrow">System · Settings</p>
          <h1>
            Local by default. <span className="serif-accent">Always.</span>
          </h1>
          <p className="page-lede">
            Control how this workspace behaves and see exactly what this preview does — and does not — do.
          </p>
        </div>
      </section>

      <div className="settings-grid">
        <div className="settings-main">
          <section className="settings-card panel">
            <div className="settings-card-head">
              <div>
                <p className="eyebrow">Studio behavior</p>
                <h2>Working preferences</h2>
              </div>
            </div>

            <div className="setting-row">
              <div className="setting-copy">
                <h3>Open Activity when a job is blocked</h3>
                <p>Show the job queue straight away with the exact error and state history.</p>
              </div>
              <button
                className={`switch ${data.settings.autoOpenJobs ? 'is-on' : ''}`}
                role="switch"
                aria-checked={data.settings.autoOpenJobs}
                aria-label="Open Activity when a job is blocked"
                onClick={() => setAutoOpenJobs(!data.settings.autoOpenJobs)}
              >
                <span />
              </button>
            </div>

            <div className="setting-row">
              <div className="setting-copy">
                <h3>Inference engine</h3>
                {engineReady ? (
                  <p>
                    {engineDeviceLine(engineStatus)} · PyTorch {engineStatus?.torch ?? '—'}
                    {engineStatus?.cudaVersion ? ` · CUDA ${engineStatus.cudaVersion}` : ''} · Python {engineStatus?.pythonVersion ?? '—'}
                  </p>
                ) : (
                  <p>
                    {desktopAvailable
                      ? engineChecking
                        ? 'Checking the local engine…'
                        : engineStatus?.error || 'The local engine is not available.'
                      : 'Image generation needs the Windows desktop app. This build cannot run a local engine.'}
                  </p>
                )}
              </div>
              {desktopAvailable ? (
                <div className="setting-chip-group">
                  <span className={`state-pill ${engineReady ? 'state-completed' : 'state-blocked'}`}>
                    {engineReady ? `${engineBackendName(engineStatus)} ready` : 'Not available'}
                  </span>
                  <button className="text-button" onClick={() => void refreshEngine()} disabled={engineChecking}>
                    <RefreshCw size={13} className={engineChecking ? 'spin' : ''} /> Check engine
                  </button>
                </div>
              ) : (
                <span className="locked-chip">
                  <Lock size={12} /> Desktop app only
                </span>
              )}
            </div>

            <div className="setting-row">
              <div className="setting-copy">
                <h3>Model provisioning</h3>
                <p>
                  {desktopAvailable
                    ? 'SDXL Base 1.0 downloads from Hugging Face only when you click Install in Model Manager. Every file is checked against its SHA-256 digest. Offline packs also work.'
                    : 'Models come from local disk or removable media. There is no download button or account in this build.'}
                </p>
              </div>
              <span className="locked-chip">
                <ShieldCheck size={12} /> {desktopAvailable ? 'On request' : 'Offline only'}
              </span>
            </div>
          </section>

          <section className="settings-card panel">
            <div className="settings-card-head">
              <div>
                <p className="eyebrow">Data & storage</p>
                <h2>This browser workspace</h2>
              </div>
              <span className="workspace-size">
                <HardDrive size={14} /> {formatBytes(workspaceBytes)}
              </span>
            </div>

            <dl className="storage-stats">
              <div>
                <dt>Projects</dt>
                <dd>{data.projects.length}</dd>
              </div>
              <div>
                <dt>Job records</dt>
                <dd>{data.jobs.length}</dd>
              </div>
              <div>
                <dt>Models registered</dt>
                <dd>{data.models.length}</dd>
              </div>
              <div>
                <dt>Local image imports</dt>
                <dd>{importedAssets}</dd>
              </div>
            </dl>

            <div className="data-actions">
              <button className="button button-dark" onClick={handleExport}>
                <Download size={16} /> Export workspace
              </button>
              <button className="button button-outline" onClick={handleClearJobs} disabled={data.jobs.length === 0}>
                <Trash2 size={16} /> Clear job history
              </button>
              <button
                className={`button ${confirmReset ? 'button-danger' : 'button-outline'}`}
                onClick={handleReset}
                onBlur={() => setConfirmReset(false)}
              >
                <RotateCcw size={16} />
                {confirmReset ? 'Click again to reset everything' : 'Reset workspace'}
              </button>
            </div>

            <div className="settings-info-strip">
              <Database size={17} />
              <p>
                Projects, jobs and model registry metadata are saved in this browser under{' '}
                <code>{WORKSPACE_STORAGE_KEY}</code>. Clearing site data removes them. Export first if you
                need a copy. Imported images are stored as local data URLs; sample art stays as bundled files.
              </p>
            </div>
          </section>

          <section className="settings-card panel">
            <div className="settings-card-head">
              <div>
                <p className="eyebrow">Privacy</p>
                <h2>What leaves this device?</h2>
              </div>
              <span className="state-pill state-completed">
                <ShieldCheck size={13} /> Nothing
              </span>
            </div>
            <div className="privacy-grid">
              <div>
                <span className="privacy-icon">
                  <CloudOff size={18} />
                </span>
                <h3>No cloud inference</h3>
                <p>Prompts, sample frames and imported assets are not sent to a remote service.</p>
              </div>
              <div>
                <span className="privacy-icon">
                  <FileJson2 size={18} />
                </span>
                <h3>No telemetry</h3>
                <p>There is no analytics script, account system or background upload in this build.</p>
              </div>
              <div>
                <span className="privacy-icon">
                  <Info size={18} />
                </span>
                <h3>External links are yours</h3>
                <p>Licence links open only when you click them. They are never fetched on page load.</p>
              </div>
            </div>
          </section>

          <section className="settings-card panel">
            <div className="settings-card-head">
              <div>
                <p className="eyebrow">Credits</p>
                <h2>Build notices</h2>
              </div>
            </div>
            <ul className="credit-list">
              <li><strong>Sample artwork</strong><span>Created for this preview. Shown as curated sample assets, not AI output.</span></li>
              <li><strong>Manrope & Instrument Serif</strong><span>Bundled via Fontsource · SIL Open Font License 1.1.</span></li>
              <li><strong>Lucide icons</strong><span>ISC License.</span></li>
              <li><strong>React & Vite</strong><span>MIT License.</span></li>
            </ul>
          </section>
        </div>

        <aside className="settings-side">
          <section className="about-build-card panel">
            <div className="about-build-top">
              <span className="brand-mark brand-mark-large">
                <span className="brand-spark" />
              </span>
              <span className="phase-badge">
                <span className="status-dot is-amber" /> v{APP_VERSION} preview
              </span>
            </div>
            <h2>Local engine slice</h2>
            <p className="about-build-lede">
              The v0.3 milestone adds the Windows desktop engine: model download with SHA-256 checks and
              local SDXL image generation through a PyTorch worker. It runs on an NVIDIA GPU (CUDA), an
              Intel GPU (XPU) or the CPU. Jobs stay honest when the engine is not available.
            </p>

            <div className="about-list-group">
              <h3>
                <span className="about-list-icon is-ok">
                  <Check size={13} strokeWidth={3} />
                </span>
                Working in this preview
              </h3>
              <ul>
                {IMPLEMENTED.map((item) => (
                  <li key={item}>
                    <Check size={14} /> {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="about-list-group">
              <h3>
                <span className="about-list-icon is-off">
                  <Minus size={13} strokeWidth={3} />
                </span>
                Not connected yet
              </h3>
              <ul className="is-muted">
                {NOT_INCLUDED.map((item) => (
                  <li key={item}>
                    <Minus size={14} /> {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="about-model-line">
              <span className={`status-dot ${engineReady ? 'is-lime' : 'is-amber'}`} />
              <span>
                {activeModel
                  ? `${activeModel.name} active · ${engineReady ? `${engineBackendName(engineStatus)} ready` : 'engine offline'}`
                  : engineReady
                    ? `No active model · ${engineBackendName(engineStatus)} ready`
                    : 'No active model'}
              </span>
            </div>

            <button className="button button-primary side-card-button" onClick={() => onNavigate('models')}>
              Open Model Manager <ArrowRight size={15} />
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}
