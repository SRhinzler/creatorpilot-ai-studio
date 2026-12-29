import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileArchive,
  FileJson2,
  FileUp,
  Hash,
  LoaderCircle,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  validateManifest,
  verifyPack,
  type ManifestValidation,
  type ModelPackManifest,
  type PackVerification,
} from '../lib/modelPack';
import type { HashStatus } from '../types';

interface ImportModelModalProps {
  open: boolean;
  onClose: () => void;
}

type Stage = 'select' | 'checking' | 'result';

const HASH_COPY: Record<HashStatus, { title: string; detail: string }> = {
  verified: {
    title: 'Pack verified',
    detail: 'Every file matches its size and SHA-256 checksum in the manifest.',
  },
  incomplete: {
    title: 'Pack is incomplete',
    detail: 'Some files listed in the manifest were not selected. This pack cannot be activated.',
  },
  mismatch: {
    title: 'Checksum mismatch',
    detail: 'At least one file differs from the manifest. This pack cannot be activated.',
  },
  'not-present': {
    title: 'No files',
    detail: 'No model files were checked.',
  },
};

function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(1)} KB`;
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

function shortHash(hash: string): string {
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}

function dedupeFiles(current: File[], incoming: File[]): File[] {
  const seen = new Set(current.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
  const next = [...current];
  for (const file of incoming) {
    const key = `${file.name}:${file.size}:${file.lastModified}`;
    if (!seen.has(key)) {
      seen.add(key);
      next.push(file);
    }
  }
  return next;
}

export function ImportModelModal({ open, onClose }: ImportModelModalProps) {
  const { importModel, notify } = useWorkspace();
  const [files, setFiles] = useState<File[]>([]);
  const [stage, setStage] = useState<Stage>('select');
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [result, setResult] = useState<PackVerification | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setFiles([]);
    setStage('select');
    setProgressText('');
    setError('');
    setValidationErrors([]);
    setResult(null);
    setDragActive(false);
  }, [open]);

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

  const addFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;
    setFiles((current) => dedupeFiles(current, incoming));
    setError('');
    setValidationErrors([]);
    setResult(null);
    setStage('select');
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    addFiles(Array.from(event.dataTransfer.files));
  };

  const readManifest = async (): Promise<{ manifest: ModelPackManifest; file: File } | null> => {
    const jsonFiles = files.filter(
      (file) => file.type === 'application/json' || file.name.toLowerCase().endsWith('.json'),
    );
    if (jsonFiles.length === 0) {
      setError('No manifest JSON found. Select manifest.json together with the files it lists.');
      return null;
    }

    let closest: ManifestValidation | null = null;
    for (const file of jsonFiles) {
      let raw: unknown;
      try {
        raw = JSON.parse(await file.text());
      } catch {
        closest = { errors: [`${file.name} is not valid JSON.`], manifest: null };
        continue;
      }
      const validation = validateManifest(raw);
      if (validation.manifest) return { manifest: validation.manifest, file };
      if (!closest || validation.errors.length < closest.errors.length) closest = validation;
    }

    setError('A manifest was found, but it failed schema validation.');
    setValidationErrors(closest?.errors ?? ['The manifest is not valid.']);
    return null;
  };

  const handleVerify = async () => {
    if (files.length === 0) {
      setError('Choose the manifest and model files first.');
      return;
    }
    setStage('checking');
    setError('');
    setValidationErrors([]);
    setProgressText('Reading and validating the manifest…');

    try {
      const found = await readManifest();
      if (!found) {
        setStage('select');
        return;
      }

      const total = found.manifest.files.length;
      setProgressText(`Hashing ${total} ${total === 1 ? 'file' : 'files'} and comparing SHA-256 checksums…`);
      const verification = await verifyPack(found.manifest, files, found.file.name);
      setResult(verification);
      setStage('result');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The pack could not be verified.');
      setStage('select');
    }
  };

  const handleRegister = () => {
    if (!result) return;
    importModel(result.model);
    const name = result.model.name;
    if (result.hashStatus === 'verified') {
      notify(`${name} registered as verified. Activate it when you are ready.`, 'success');
    } else {
      notify(`${name} registered with status “${result.hashStatus}”. It cannot be activated.`, 'warning');
    }
    onClose();
  };

  const status = result?.hashStatus ?? 'not-present';
  const copy = HASH_COPY[status];
  const verifiedCount = result?.files.filter((file) => file.state === 'verified').length ?? 0;

  return (
    <div
      className="modal-layer"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="modal import-modal" role="dialog" aria-modal="true" aria-labelledby="import-model-title">
        <header className="modal-header">
          <div>
            <p className="eyebrow">Model Manager</p>
            <h2 id="import-model-title">Import an offline model pack</h2>
            <p>Choose the manifest and the model files it lists. Verification runs locally in this browser.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close import dialog">
            <X size={20} />
          </button>
        </header>

        <div className="modal-body">
          {stage === 'select' && (
            <>
              <div
                className={`dropzone ${dragActive ? 'is-dragging' : ''}`}
                onDragEnter={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={(event) => {
                  if (event.currentTarget === event.target) setDragActive(false);
                }}
                onDrop={handleDrop}
              >
                <span className="dropzone-icon">
                  <FileUp size={25} />
                </span>
                <h3>Drop pack files here</h3>
                <p>Include manifest.json and each file it lists. Keep large weight files on offline storage.</p>
                <button className="button button-dark" onClick={() => inputRef.current?.click()}>
                  <Upload size={15} /> Choose files
                </button>
                <input
                  ref={inputRef}
                  className="sr-only"
                  type="file"
                  multiple
                  onChange={(event) => {
                    addFiles(Array.from(event.target.files ?? []));
                    event.target.value = '';
                  }}
                  aria-label="Choose model pack files"
                />
              </div>

              <div className="sample-pack-row">
                <div>
                  <strong>Just testing the flow?</strong>
                  <span>Download the tiny CreatorPilot test pack, unzip it, then select both files above.</span>
                </div>
                <a className="button button-outline" href="./sample-model-pack/creatorpilot-test-pack.zip" download>
                  <FileArchive size={15} /> Test pack (.zip)
                </a>
              </div>

              {files.length > 0 && (
                <div className="selected-files">
                  <div className="selected-files-head">
                    <span className="control-label">Selected files</span>
                    <span>{files.length} {files.length === 1 ? 'file' : 'files'}</span>
                  </div>
                  <ul>
                    {files.map((file) => (
                      <li key={`${file.name}-${file.size}-${file.lastModified}`}>
                        <span className="file-icon">
                          {file.name.toLowerCase().endsWith('.json') ? (
                            <FileJson2 size={16} />
                          ) : (
                            <FileArchive size={16} />
                          )}
                        </span>
                        <span className="file-name">{file.name}</span>
                        <span className="file-size">{formatBytes(file.size)}</span>
                        <button
                          className="icon-button icon-button-small"
                          onClick={() => {
                            setFiles((current) =>
                              current.filter(
                                (item) =>
                                  !(
                                    item.name === file.name &&
                                    item.size === file.size &&
                                    item.lastModified === file.lastModified
                                  ),
                              ),
                            );
                            setResult(null);
                            setStage('select');
                          }}
                          aria-label={`Remove ${file.name}`}
                        >
                          <X size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {error && (
                <div className="form-callout is-error" role="alert">
                  <AlertTriangle size={17} />
                  <div>
                    <strong>{error}</strong>
                    {validationErrors.length > 0 && (
                      <ul>
                        {validationErrors.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              <div className="import-notes">
                <div>
                  <Hash size={16} />
                  <p>
                    <strong>SHA-256 checks</strong>
                    A match proves the files match the manifest. It does not prove the files are safe. Use
                    trusted sources.
                  </p>
                </div>
                <div>
                  <ShieldCheck size={16} />
                  <p>
                    <strong>What gets stored</strong>
                    This preview stores manifest metadata and check results in the browser. Weight files stay
                    on your disk.
                  </p>
                </div>
              </div>
            </>
          )}

          {stage === 'checking' && (
            <div className="checking-state" role="status" aria-live="polite">
              <span className="checking-spinner">
                <LoaderCircle size={30} className="spin" />
              </span>
              <h3>Verifying pack integrity</h3>
              <p>{progressText}</p>
              <div className="checking-bar">
                <span />
              </div>
            </div>
          )}

          {stage === 'result' && result && (
            <>
              <div className={`result-banner is-${status}`}>
                <span className="result-icon">
                  {status === 'verified' ? (
                    <ShieldCheck size={25} />
                  ) : status === 'incomplete' ? (
                    <ShieldAlert size={25} />
                  ) : (
                    <XCircle size={25} />
                  )}
                </span>
                <div>
                  <h3>{copy.title}</h3>
                  <p>{copy.detail}</p>
                </div>
                <span className="result-count">
                  {verifiedCount}/{result.files.length} files
                </span>
              </div>

              <div className="result-model">
                <div>
                  <p className="eyebrow">Model in manifest</p>
                  <h3>{result.model.name}</h3>
                  <p>
                    {result.model.family} · v{result.model.version} · {result.model.task} ·{' '}
                    {result.model.requirements.runtime}
                  </p>
                </div>
                <dl>
                  <div>
                    <dt>VRAM</dt>
                    <dd>{result.model.requirements.vramGb} GB</dd>
                  </div>
                  <div>
                    <dt>Disk</dt>
                    <dd>{result.model.requirements.diskGb} GB</dd>
                  </div>
                  <div>
                    <dt>Licence</dt>
                    <dd>{result.model.license.name}</dd>
                  </div>
                </dl>
              </div>

              <div className="file-check-list">
                <p className="control-label">File checks</p>
                <ul>
                  {result.files.map((file) => (
                    <li key={file.path}>
                      <span className={`file-check-icon is-${file.state}`}>
                        {file.state === 'verified' ? (
                          <CheckCircle2 size={16} />
                        ) : file.state === 'missing' ? (
                          <AlertTriangle size={16} />
                        ) : (
                          <XCircle size={16} />
                        )}
                      </span>
                      <div className="file-check-copy">
                        <strong>{file.path}</strong>
                        {file.state === 'verified' ? (
                          <span>
                            {formatBytes(file.actualSize ?? file.size)} · SHA-256 {shortHash(file.sha256)}
                          </span>
                        ) : (
                          <span>{file.reason}</span>
                        )}
                      </div>
                      <span className={`state-pill file-state-${file.state}`}>
                        {file.state === 'verified' ? 'Verified' : file.state === 'missing' ? 'Missing' : 'Mismatch'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="form-callout is-info">
                <AlertTriangle size={17} />
                <div>
                  <strong>Registering does not copy weights or prove hardware support.</strong>
                  <p>
                    The pack is saved as a registry entry. Activation still requires the desktop engine to
                    confirm compatibility before load.
                  </p>
                </div>
              </div>
            </>
          )}
        </div>

        <footer className="modal-footer import-footer">
          {stage === 'select' && (
            <>
              <p className="modal-footnote">Nothing is uploaded. Files are read in this tab only.</p>
              <div className="modal-footer-actions">
                <button className="button button-ghost" onClick={onClose}>
                  Cancel
                </button>
                <button className="button button-primary" onClick={handleVerify} disabled={files.length === 0}>
                  <ShieldCheck size={16} />
                  Verify pack
                </button>
              </div>
            </>
          )}
          {stage === 'checking' && (
            <p className="modal-footnote">Large weight files can take a while to hash. Keep this tab open.</p>
          )}
          {stage === 'result' && result && (
            <>
              <p className="modal-footnote">
                {status === 'verified'
                  ? 'You can activate this model after you register it.'
                  : 'This entry will be saved, but it cannot be activated.'}
              </p>
              <div className="modal-footer-actions">
                <button
                  className="button button-ghost"
                  onClick={() => {
                    setStage('select');
                    setResult(null);
                  }}
                >
                  Choose different files
                </button>
                <button className="button button-primary" onClick={handleRegister}>
                  {status === 'verified' ? <CheckCircle2 size={16} /> : <Trash2 size={16} />}
                  Register {status === 'verified' ? 'model' : 'entry'}
                </button>
              </div>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
