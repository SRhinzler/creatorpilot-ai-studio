import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Inbox,
  LoaderCircle,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { isTerminalState, useWorkspace } from '../context/WorkspaceContext';
import type { GenerationJob, JobState } from '../types';

interface JobDrawerProps {
  open: boolean;
  onClose: () => void;
}

const STATE_META: Record<JobState, { label: string; className: string }> = {
  queued: { label: 'Queued', className: 'state-queued' },
  validating: { label: 'Validating', className: 'state-active' },
  preparing: { label: 'Preparing', className: 'state-active' },
  loading_model: { label: 'Loading model', className: 'state-active' },
  running: { label: 'Running', className: 'state-active' },
  postprocessing: { label: 'Post-processing', className: 'state-active' },
  completed: { label: 'Completed', className: 'state-completed' },
  blocked: { label: 'Blocked', className: 'state-blocked' },
  failed: { label: 'Failed', className: 'state-failed' },
  cancelled: { label: 'Cancelled', className: 'state-cancelled' },
};

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function StateIcon({ state }: { state: JobState }) {
  if (state === 'blocked') return <AlertTriangle size={14} />;
  if (state === 'failed') return <XCircle size={14} />;
  if (state === 'cancelled') return <Ban size={14} />;
  if (state === 'completed') return <CheckCircle2 size={14} />;
  if (state === 'queued') return <Clock3 size={14} />;
  return <LoaderCircle size={14} className="spin" />;
}

function JobCard({ job }: { job: GenerationJob }) {
  const [expanded, setExpanded] = useState(false);
  const { retryJob, cancelJob, removeJob, notify } = useWorkspace();
  const terminal = isTerminalState(job.state);
  const meta = STATE_META[job.state];

  const handleRetry = () => {
    const result = retryJob(job.id);
    if (result === 'started') {
      notify('Job queued again and sent to the local CUDA engine.', 'info');
    } else {
      notify('Job queued again. It is still blocked; open the job for the exact reason.', 'warning');
    }
  };

  return (
    <article className="job-card">
      <div className="job-card-head">
        <span className={`state-pill ${meta.className}`}>
          <StateIcon state={job.state} />
          {meta.label}
        </span>
        <span className="job-id">#{job.id.slice(-6).toUpperCase()}</span>
      </div>

      <div className="job-card-title-row">
        <div>
          <h3>{job.projectName}</h3>
          <p className="job-subtitle">Image · Text to image · {formatWhen(job.createdAt)}</p>
        </div>
      </div>

      <p className="job-prompt">{job.prompt}</p>

      {job.error && (
        <div className="job-error">
          <AlertTriangle size={15} />
          <p>{job.error}</p>
        </div>
      )}

      <div className="job-meta">
        <span>Model: {job.modelName}</span>
        <span>
          {job.parameters.width}×{job.parameters.height} · Seed {job.parameters.seed}
        </span>
      </div>

      {!terminal && (
        <div className="job-progress">
          <div className="job-progress-bar" aria-hidden="true">
            <span style={{ width: `${job.progress}%` }} />
          </div>
          <span className="job-progress-value">{job.progress}%</span>
        </div>
      )}

      <div className="job-card-actions">
        <button
          className="text-button job-history-toggle"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
        >
          <ChevronDown size={14} className={expanded ? 'rotate-180' : ''} />
          State history
        </button>
        <div className="job-action-group">
          {!terminal && (
            <button className="text-button" onClick={() => cancelJob(job.id)}>
              <Ban size={14} /> Cancel
            </button>
          )}
          {(job.state === 'blocked' || job.state === 'failed' || job.state === 'cancelled') && (
            <button className="text-button" onClick={handleRetry}>
              <RefreshCw size={14} /> Retry
            </button>
          )}
          {terminal && (
            <button className="text-button is-danger" onClick={() => removeJob(job.id)}>
              <Trash2 size={14} /> Remove
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <ol className="job-transitions">
          {job.transitions.map((transition, index) => (
            <li key={`${transition.state}-${index}`}>
              <span className={`transition-dot ${STATE_META[transition.state].className}`} />
              <div>
                <span className="transition-label">{STATE_META[transition.state].label}</span>
                <span className="transition-time">{formatTime(transition.at)}</span>
                {transition.note && <p>{transition.note}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

export function JobDrawer({ open, onClose }: JobDrawerProps) {
  const { data, engineStatus, engineChecking, clearTerminalJobs } = useWorkspace();
  const engineReady = Boolean(engineStatus?.available);
  const terminalCount = data.jobs.filter((job) => isTerminalState(job.state)).length;

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="drawer-layer" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="job-drawer" role="dialog" aria-modal="true" aria-label="Local job activity">
        <header className="drawer-header">
          <div>
            <p className="eyebrow">Activity</p>
            <h2>Local job queue</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close activity">
            <X size={20} />
          </button>
        </header>

        <div className="drawer-toolbar">
          <span>
            {data.jobs.length} {data.jobs.length === 1 ? 'job' : 'jobs'} saved in this workspace
          </span>
          {terminalCount > 0 && (
            <button className="text-button is-danger" onClick={clearTerminalJobs}>
              <Trash2 size={14} /> Clear finished
            </button>
          )}
        </div>

        <div className="drawer-body">
          {data.jobs.length === 0 ? (
            <div className="drawer-empty">
              <span className="empty-icon">
                <Inbox size={26} />
              </span>
              <h3>No jobs yet</h3>
              <p>
                Generation attempts appear here with their exact state and any blocking error. A job never
                shows “Completed” unless a valid output file exists.
              </p>
            </div>
          ) : (
            <div className="job-list">
              {data.jobs.map((job) => (
                <JobCard job={job} key={job.id} />
              ))}
            </div>
          )}
        </div>

        <footer className="drawer-footer">
          <span className={`status-dot ${engineReady ? 'is-lime' : 'is-amber'}`} />
          <p>
            {engineReady
              ? `CUDA engine ready · ${engineStatus?.gpuName ?? 'GPU'}${engineStatus?.vramGb ? ` · ${engineStatus.vramGb} GB VRAM` : ''}. Jobs run on this device.`
              : engineChecking
                ? 'Checking the local CUDA engine…'
                : engineStatus?.error ||
                  'Engine offline. This build records job state and keeps the exact blocker. It does not run AI inference.'}
          </p>
        </footer>
      </aside>
    </div>
  );
}
