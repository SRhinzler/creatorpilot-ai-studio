import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Box,
  Ban,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  CloudOff,
  FolderPlus,
  ImagePlus,
  Info,
  LoaderCircle,
  Plus,
  RotateCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { isTerminalState, useWorkspace } from '../context/WorkspaceContext';
import type { GenerationJob, JobState, PageKey, Project } from '../types';

interface ImageStudioProps {
  onNavigate: (page: PageKey) => void;
  onOpenJobs: () => void;
  onNewProject: () => void;
}

type AspectId = '1:1' | '4:5' | '16:9' | '9:16';
type Quality = 'Draft' | 'Standard' | 'High';
type StyleId = 'Cinematic' | 'Editorial' | 'Analog' | 'Illustration' | 'None';

const ASPECTS: Array<{ id: AspectId; label: string; width: number; height: number; hint: string }> = [
  { id: '1:1', label: '1:1', width: 1024, height: 1024, hint: 'Square' },
  { id: '4:5', label: '4:5', width: 896, height: 1152, hint: 'Portrait' },
  { id: '16:9', label: '16:9', width: 1344, height: 768, hint: 'Wide' },
  { id: '9:16', label: '9:16', width: 768, height: 1344, hint: 'Story' },
];

const QUALITIES: Array<{ id: Quality; steps: number; hint: string }> = [
  { id: 'Draft', steps: 20, hint: 'Fast shapes' },
  { id: 'Standard', steps: 28, hint: 'Balanced' },
  { id: 'High', steps: 40, hint: 'More detail' },
];

const STYLES: Array<{ id: StyleId; modifier: string }> = [
  { id: 'Cinematic', modifier: 'cinematic lighting, anamorphic lens, film still, rich color grade' },
  { id: 'Editorial', modifier: 'editorial photography, soft diffused studio light, refined composition' },
  { id: 'Analog', modifier: '35mm analog film grain, natural color, soft halation' },
  { id: 'Illustration', modifier: 'stylized digital illustration, painterly texture, expressive color' },
  { id: 'None', modifier: '' },
];

const MAX_IMPORT_BYTES = 1_400_000;
const MAX_TOTAL_IMPORT_BYTES = 3_000_000;

function roundTo64(value: number): number {
  return Math.max(64, Math.round(value / 64) * 64);
}

function randomSeed(): number {
  return Math.floor(Math.random() * 999_999_999);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
}

function readImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve({ width: 0, height: 0 });
    image.src = url;
  });
}

function estimateVram(baseVram: number, width: number, height: number, quality: Quality): number {
  const areaFactor = (width * height) / (1024 * 1024);
  const qualityFactor = quality === 'Draft' ? 0.8 : quality === 'High' ? 1.1 : 1;
  return Math.round(baseVram * (0.55 + 0.45 * areaFactor) * qualityFactor * 10) / 10;
}

const ACTIVE_JOB_LABEL: Partial<Record<JobState, string>> = {
  queued: 'Queued…',
  validating: 'Validating…',
  preparing: 'Preparing the engine…',
  loading_model: 'Loading model onto the GPU…',
  running: 'Generating on the GPU…',
  postprocessing: 'Decoding and saving the PNG…',
};

export function ImageStudio({ onNavigate, onOpenJobs, onNewProject }: ImageStudioProps) {
  const {
    data,
    activeProject,
    activeModel,
    settings,
    engineStatus,
    engineChecking,
    desktopAvailable,
    refreshEngine,
    setActiveProjectId,
    updateProjectPrompt,
    addLocalAsset,
    setProjectCover,
    removeProjectAsset,
    submitImageJob,
    cancelJob,
    notify,
  } = useWorkspace();

  const [prompt, setPrompt] = useState(activeProject?.prompt ?? '');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [style, setStyle] = useState<StyleId>('Cinematic');
  const [aspectId, setAspectId] = useState<AspectId>('1:1');
  const [quality, setQuality] = useState<Quality>('Standard');
  const [steps, setSteps] = useState(28);
  const [guidance, setGuidance] = useState(6.5);
  const [seed, setSeed] = useState(() => randomSeed());
  const [batch, setBatch] = useState(1);
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);
  const [lastJobId, setLastJobId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const project = activeProject;
  const lastJob = lastJobId ? data.jobs.find((job) => job.id === lastJobId) ?? null : null;
  const jobActive = Boolean(lastJob && !isTerminalState(lastJob.state));

  useEffect(() => {
    if (!project) return;
    setPrompt(project.prompt);
    setPreviewAssetId(null);
    setLastJobId(null);
  }, [project?.id]);

  // Show a finished generation on the canvas as soon as the engine returns the PNG.
  useEffect(() => {
    if (lastJob?.state === 'completed' && lastJob.outputAssetId) {
      setPreviewAssetId(lastJob.outputAssetId);
    }
  }, [lastJob?.state, lastJob?.outputAssetId]);

  const aspect = ASPECTS.find((item) => item.id === aspectId) ?? ASPECTS[0];
  const scale = quality === 'Draft' ? 0.75 : 1;
  const width = roundTo64(aspect.width * scale);
  const height = roundTo64(aspect.height * scale);

  const imageModels = useMemo(() => data.models.filter((model) => model.task === 'Image'), [data.models]);
  const activeImageModel = activeModel?.task === 'Image' ? activeModel : null;
  const displayModel = activeImageModel ?? imageModels[0] ?? null;
  const vramEstimate = displayModel
    ? estimateVram(displayModel.requirements.vramGb, width, height, quality)
    : null;

  let previewIndex = 0;
  if (project) {
    const selectedIndex = previewAssetId
      ? project.assets.findIndex((asset) => asset.id === previewAssetId)
      : -1;
    const coverIndex = project.assets.findIndex((asset) => asset.url === project.cover);
    previewIndex = selectedIndex >= 0 ? selectedIndex : coverIndex >= 0 ? coverIndex : 0;
  }
  const previewAsset = project?.assets[previewIndex] ?? null;
  const previewIsCover = Boolean(previewAsset && previewAsset.url === project?.cover);
  const importedBytes =
    project?.assets.reduce((total, asset) => total + (asset.source === 'local-import' ? asset.sizeBytes ?? 0 : 0), 0) ?? 0;

  const styleModifier = STYLES.find((item) => item.id === style)?.modifier ?? '';
  const finalPrompt = styleModifier && !prompt.toLowerCase().includes(styleModifier.toLowerCase())
    ? `${prompt.trim()}, ${styleModifier}`
    : prompt.trim();
  const canGenerate = Boolean(project && prompt.trim().length > 0);
  const promptSaved = Boolean(project && prompt.trim() === project.prompt.trim());

  const handleGenerate = useCallback(() => {
    if (!project) return;
    if (!prompt.trim()) {
      notify('Add a prompt before you generate.', 'warning');
      return;
    }
    const job: GenerationJob = submitImageJob({
      projectId: project.id,
      prompt: finalPrompt,
      parameters: {
        negativePrompt: negativePrompt.trim(),
        aspectRatio: aspect.id,
        width,
        height,
        quality,
        style,
        steps,
        guidance,
        seed,
        batch,
      },
    });
    setLastJobId(job.id);
    if (job.state === 'blocked') {
      notify('No image was generated. The job was blocked; open Activity for details.', 'warning');
      if (settings.autoOpenJobs) onOpenJobs();
    } else {
      notify('Job sent to the local CUDA engine. Progress is shown below and in Activity.', 'info');
    }
  }, [
    project,
    prompt,
    finalPrompt,
    negativePrompt,
    aspect,
    width,
    height,
    quality,
    style,
    steps,
    guidance,
    seed,
    batch,
    submitImageJob,
    notify,
    settings.autoOpenJobs,
    onOpenJobs,
  ]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        handleGenerate();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [handleGenerate]);

  const selectQuality = (next: Quality) => {
    setQuality(next);
    const preset = QUALITIES.find((item) => item.id === next);
    if (preset) setSteps(preset.steps);
  };

  const selectStyle = (next: StyleId) => {
    setStyle(next);
    if (next === 'None') {
      notify('Style modifier cleared. The prompt is unchanged.', 'info');
    }
  };

  const handleSavePrompt = () => {
    if (!project) return;
    updateProjectPrompt(project.id, prompt.trim());
    notify('Prompt saved to this project.', 'success');
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!project || files.length === 0) return;

    let totalBytes = importedBytes;
    for (const file of files) {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        notify(`${file.name} is not a PNG, JPEG or WebP image.`, 'error');
        continue;
      }
      if (file.size > MAX_IMPORT_BYTES) {
        notify(`${file.name} is larger than 1.4 MB. This preview keeps imported images small.`, 'error');
        continue;
      }
      if (totalBytes + file.size > MAX_TOTAL_IMPORT_BYTES) {
        notify('Imported images are limited to 3 MB in total in this browser workspace.', 'error');
        break;
      }
      try {
        const url = await readFileAsDataUrl(file);
        const dimensions = await readImageDimensions(url);
        const asset = addLocalAsset(project.id, {
          name: file.name,
          url,
          width: dimensions.width || undefined,
          height: dimensions.height || undefined,
          sizeBytes: file.size,
        });
        totalBytes += file.size;
        setPreviewAssetId(asset.id);
        notify(`${file.name} added to this project's local assets.`, 'success');
      } catch {
        notify(`${file.name} could not be imported.`, 'error');
      }
    }
  };

  const handleRemoveAsset = () => {
    if (!project || !previewAsset || previewAsset.source === 'curated-sample') return;
    const name = previewAsset.name;
    removeProjectAsset(project.id, previewAsset.id);
    setPreviewAssetId(null);
    notify(`${name} removed from this project. The PNG file stays in the app output folder.`, 'info');
  };

  const handleUseAsCover = () => {
    if (!project || !previewAsset) return;
    setProjectCover(project.id, previewAsset.id);
    notify(`${previewAsset.name} is now the project cover.`, 'success');
  };

  const shiftPreview = (direction: -1 | 1) => {
    if (!project || project.assets.length < 2) return;
    const nextIndex = (previewIndex + direction + project.assets.length) % project.assets.length;
    setPreviewAssetId(project.assets[nextIndex].id);
  };

  if (!project) {
    return (
      <div className="page">
        <section className="empty-page panel">
          <span className="empty-icon">
            <FolderPlus size={26} />
          </span>
          <p className="eyebrow">Image Studio</p>
          <h1>Create a project first.</h1>
          <p className="page-lede">Every prompt, asset and job belongs to a local project.</p>
          <button className="button button-primary" onClick={onNewProject}>
            <Plus size={17} /> New project
          </button>
        </section>
      </div>
    );
  }

  const engineReady = Boolean(engineStatus?.available);
  const engineDetail = engineReady
    ? `CUDA ready · ${engineStatus?.gpuName ?? 'GPU'}${engineStatus?.vramGb ? ` · ${engineStatus.vramGb} GB VRAM` : ''}`
    : engineStatus === null && !desktopAvailable
      ? 'Only the Windows desktop app includes the local CUDA engine.'
      : engineChecking || engineStatus === null
        ? 'Checking the local engine…'
        : engineStatus.error || 'The local CUDA engine is not available.';

  const readiness = [
    {
      label: 'Verified model files',
      ok: displayModel?.hashStatus === 'verified',
      detail:
        displayModel?.hashStatus === 'verified'
          ? `${displayModel.name} passed the SHA-256 checks.`
          : 'Install SDXL Base 1.0 in Model Manager, or import a verified pack.',
    },
    {
      label: 'Image model active',
      ok: Boolean(activeImageModel),
      detail: activeImageModel
        ? `${activeImageModel.name} is the active image model.`
        : 'Activate a verified image model in Model Manager.',
    },
    {
      label: 'Local CUDA engine',
      ok: engineReady,
      detail: engineDetail,
    },
  ];

  return (
    <div className="page image-page">
      <section className="page-intro image-intro">
        <div>
          <p className="eyebrow">Create · Image Studio</p>
          <h1>
            Make a frame. <span className="serif-accent">Keep the credit.</span>
          </h1>
          <p className="page-lede">
            Shape a prompt, choose your settings and send the job to your local queue. Nothing leaves this
            device.
          </p>
        </div>
        <span className="phase-badge">
          <span className={`status-dot ${engineReady ? 'is-lime' : 'is-amber'}`} />
          v0.3 slice · {engineReady ? 'CUDA engine ready' : 'Engine offline'}
        </span>
      </section>

      <div className="studio-grid">
        <section className="control-panel panel" aria-label="Image generation controls">
          <button className="model-choice" onClick={() => onNavigate('models')}>
            <span className="model-choice-icon">
              <Box size={19} />
            </span>
            <span className="model-choice-copy">
              <span className="model-choice-label">
                {activeImageModel ? 'Active image model' : 'Suggested model'}
              </span>
              <strong>{displayModel?.name ?? 'No image model available'}</strong>
            </span>
            <span className={`model-choice-state ${activeImageModel ? 'is-ready' : ''}`}>
              <span className={`status-dot ${activeImageModel ? 'is-lime' : 'is-amber'}`} />
              {activeImageModel ? 'Active' : displayModel?.hashStatus === 'verified' ? 'Not active' : 'Not installed'}
            </span>
            <ChevronRight size={16} className="model-choice-chevron" />
          </button>

          <div className="control-section">
            <div className="control-label-row">
              <label className="control-label" htmlFor="image-prompt">
                Prompt
              </label>
              <button
                className="text-button control-save"
                onClick={handleSavePrompt}
                disabled={promptSaved || !prompt.trim()}
              >
                {promptSaved ? <Check size={13} /> : <Save size={13} />}
                {promptSaved ? 'Saved' : 'Save prompt'}
              </button>
            </div>
            <div className="prompt-wrap">
              <textarea
                id="image-prompt"
                className="prompt-textarea"
                rows={5}
                maxLength={1000}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Describe the scene, subject, light and mood…"
              />
              <span className="prompt-counter">{prompt.length}/1000</span>
            </div>
          </div>

          <div className="control-section">
            <span className="control-label">Style direction</span>
            <div className="style-row" role="group" aria-label="Style direction">
              {STYLES.map((item) => (
                <button
                  key={item.id}
                  className={`style-chip ${style === item.id ? 'is-active' : ''}`}
                  onClick={() => selectStyle(item.id)}
                  aria-pressed={style === item.id}
                >
                  {style === item.id && item.id !== 'None' && <Check size={12} strokeWidth={2.8} />}
                  {item.id === 'None' ? 'No style' : item.id}
                </button>
              ))}
            </div>
          </div>

          <div className="control-section">
            <label className="control-label" htmlFor="negative-prompt">
              Negative prompt <span className="optional">optional</span>
            </label>
            <textarea
              id="negative-prompt"
              className="soft-textarea"
              rows={2}
              maxLength={400}
              value={negativePrompt}
              onChange={(event) => setNegativePrompt(event.target.value)}
              placeholder="What should stay out of the frame?"
            />
          </div>

          <div className="control-section">
            <div className="control-label-row">
              <span className="control-label">Aspect ratio</span>
              <span className="control-hint">Final {width} × {height}</span>
            </div>
            <div className="ratio-row" role="group" aria-label="Aspect ratio">
              {ASPECTS.map((item) => (
                <button
                  key={item.id}
                  className={`ratio-button ${aspectId === item.id ? 'is-active' : ''}`}
                  onClick={() => setAspectId(item.id)}
                  aria-pressed={aspectId === item.id}
                  title={item.hint}
                >
                  <span className={`ratio-shape ratio-${item.id.replace(':', '-')}`} />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="control-section">
            <span className="control-label">Quality</span>
            <div className="segmented quality-segments" role="group" aria-label="Quality">
              {QUALITIES.map((item) => (
                <button
                  key={item.id}
                  className={`segment ${quality === item.id ? 'is-active' : ''}`}
                  onClick={() => selectQuality(item.id)}
                  aria-pressed={quality === item.id}
                >
                  <strong>{item.id}</strong>
                  <span>{item.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="control-section">
            <div className="slider-field">
              <div className="control-label-row">
                <label className="control-label" htmlFor="steps">
                  Steps
                </label>
                <span className="value-chip">{steps}</span>
              </div>
              <input
                id="steps"
                type="range"
                min={10}
                max={60}
                step={1}
                value={steps}
                onChange={(event) => setSteps(Number(event.target.value))}
                style={{ '--fill': `${((steps - 10) / 50) * 100}%` } as CSSProperties}
              />
            </div>
            <div className="slider-field">
              <div className="control-label-row">
                <label className="control-label" htmlFor="guidance">
                  Guidance
                </label>
                <span className="value-chip">{guidance.toFixed(1)}</span>
              </div>
              <input
                id="guidance"
                type="range"
                min={1}
                max={15}
                step={0.5}
                value={guidance}
                onChange={(event) => setGuidance(Number(event.target.value))}
                style={{ '--fill': `${((guidance - 1) / 14) * 100}%` } as CSSProperties}
              />
            </div>
          </div>

          <div className="control-section two-column-controls">
            <div>
              <label className="control-label" htmlFor="seed">
                Seed
              </label>
              <div className="seed-row">
                <input
                  id="seed"
                  type="number"
                  min={0}
                  max={999_999_999}
                  value={seed}
                  onChange={(event) => setSeed(Math.max(0, Number(event.target.value) || 0))}
                />
                <button
                  className="icon-button seed-shuffle"
                  onClick={() => setSeed(randomSeed())}
                  aria-label="Randomize seed"
                  title="Randomize seed"
                >
                  <RotateCw size={15} />
                </button>
              </div>
            </div>
            <div>
              <span className="control-label">Batch</span>
              <div className="segmented batch-segments" role="group" aria-label="Batch size">
                {[1, 2, 4].map((count) => (
                  <button
                    key={count}
                    className={`segment ${batch === count ? 'is-active' : ''}`}
                    onClick={() => setBatch(count)}
                    aria-pressed={batch === count}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="estimate-strip">
            <div>
              <span>Output</span>
              <strong>{width} × {height} · {batch} {batch === 1 ? 'image' : 'images'}</strong>
            </div>
            <div>
              <span>VRAM estimate</span>
              <strong>{vramEstimate !== null ? `~${vramEstimate.toFixed(1)} GB` : 'Unknown'}</strong>
            </div>
          </div>

          <button
            className="button button-primary generate-button"
            onClick={handleGenerate}
            disabled={!canGenerate || jobActive}
          >
            {jobActive ? <LoaderCircle size={18} className="spin" /> : <Sparkles size={18} />}
            {jobActive ? 'Generating…' : 'Generate image'}
            <kbd>Ctrl ↵</kbd>
          </button>
          {!prompt.trim() && <p className="generate-hint">Add a prompt to continue.</p>}

          {lastJob && jobActive && (
            <div className="generate-progress" role="status" aria-live="polite">
              <div className="generate-progress-head">
                <span>
                  <LoaderCircle size={13} className="spin" /> {ACTIVE_JOB_LABEL[lastJob.state] ?? 'Working…'}
                </span>
                <strong>{lastJob.progress}%</strong>
              </div>
              <div className="generate-bar" aria-hidden="true">
                <span style={{ width: `${lastJob.progress}%` }} />
              </div>
              <div className="generate-progress-foot">
                <span>Step progress is reported by the engine worker. A job only completes after the PNG file is checked.</span>
                <button className="text-button is-danger" onClick={() => void cancelJob(lastJob.id)}>
                  <Ban size={13} /> Cancel
                </button>
              </div>
            </div>
          )}

          {!engineReady && (
            <button className="text-button engine-check-link" onClick={() => void refreshEngine()} disabled={engineChecking}>
              <RotateCw size={13} className={engineChecking ? 'spin' : ''} /> Check engine again
            </button>
          )}

          <p className="control-footnote">
            <Info size={13} />
            Estimates only. Actual memory use depends on the model, precision and offload policy.
          </p>
        </section>

        <section className="stage-column" aria-label="Project canvas">
          <div className="stage-toolbar">
            <div className="project-select-wrap">
              <span className="status-dot is-lime" />
              <select
                className="project-select"
                value={project.id}
                onChange={(event) => setActiveProjectId(event.target.value)}
                aria-label="Switch project"
              >
                {data.projects.map((item: Project) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <span className="stage-toolbar-note">
              {project.assets.length} {project.assets.length === 1 ? 'asset' : 'assets'} in project
            </span>
          </div>

          {lastJob && (lastJob.state === 'blocked' || lastJob.state === 'failed') && (
            <div className="stage-alert" role="status">
              <span className="stage-alert-icon">
                <AlertTriangle size={17} />
              </span>
              <div>
                <strong>
                  {lastJob.state === 'blocked' ? 'No image was generated.' : 'The engine could not finish this image.'}
                </strong>
                <p>{lastJob.error}</p>
              </div>
              <button className="text-button" onClick={onOpenJobs}>
                View job <ArrowRight size={14} />
              </button>
            </div>
          )}

          <div className="stage-frame">
            {previewAsset ? (
              <>
                <img src={previewAsset.url} alt={`${project.name}: ${previewAsset.name}`} />
                <span className="stage-asset-badge">
                  <span className="status-dot is-lime" />
                  {previewAsset.source === 'curated-sample'
                    ? 'Curated sample'
                    : previewAsset.source === 'engine-output'
                      ? 'Generated locally'
                      : 'Local import'}
                </span>
                <span className="stage-asset-index">
                  {previewIndex + 1} / {project.assets.length}
                </span>
                {project.assets.length > 1 && (
                  <>
                    <button
                      className="stage-arrow stage-arrow-left"
                      onClick={() => shiftPreview(-1)}
                      aria-label="Previous project asset"
                    >
                      <ChevronLeft size={20} />
                    </button>
                    <button
                      className="stage-arrow stage-arrow-right"
                      onClick={() => shiftPreview(1)}
                      aria-label="Next project asset"
                    >
                      <ChevronRight size={20} />
                    </button>
                  </>
                )}
              </>
            ) : (
              <div className="stage-empty">
                <span className="empty-icon">
                  <ImagePlus size={26} />
                </span>
                <h3>No frame in this project yet</h3>
                <p>Import a local image or use a template project to add a sample frame.</p>
                <button className="button button-dark" onClick={() => fileInputRef.current?.click()}>
                  <Upload size={15} /> Import image
                </button>
              </div>
            )}
          </div>

          {previewAsset && (
            <div className="stage-caption-card">
              <div className="stage-caption-head">
                <div>
                  <p className="eyebrow">Canvas prompt</p>
                  <h3>{project.name}</h3>
                </div>
                <div className="stage-caption-actions">
                  {!previewIsCover && (
                    <button className="text-button" onClick={handleUseAsCover}>
                      <CheckCircle2 size={14} /> Use as cover
                    </button>
                  )}
                  {previewAsset.source !== 'curated-sample' && (
                    <button className="text-button is-danger" onClick={handleRemoveAsset}>
                      <Trash2 size={14} /> Remove from project
                    </button>
                  )}
                </div>
              </div>
              <p className="stage-caption-prompt">{project.prompt}</p>
              <div className="stage-caption-meta">
                <span>
                  {previewAsset.name}
                  {previewAsset.width && previewAsset.height
                    ? ` · ${previewAsset.width} × ${previewAsset.height}`
                    : ''}
                </span>
                <span className="stage-caption-disclaimer">
                  {previewAsset.source === 'curated-sample'
                    ? 'Sample art for layout preview. Not created by local AI.'
                    : previewAsset.source === 'engine-output'
                      ? 'Generated on this device by the local CUDA engine. The PNG is in the app output folder.'
                      : 'Imported into this project. Stored as a local data URL.'}
                </span>
              </div>
            </div>
          )}

          <div className="asset-strip">
            <div className="asset-strip-head">
              <div>
                <span className="control-label">Project assets</span>
                <span className="asset-count">{project.assets.length}</span>
              </div>
              <button className="text-button" onClick={() => fileInputRef.current?.click()}>
                <Upload size={14} /> Import image
              </button>
              <input
                ref={fileInputRef}
                className="sr-only"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={handleImport}
                aria-label="Import image files"
              />
            </div>
            <div className="asset-tiles">
              {project.assets.map((asset, index) => (
                <button
                  key={asset.id}
                  className={`asset-tile ${index === previewIndex ? 'is-active' : ''}`}
                  onClick={() => setPreviewAssetId(asset.id)}
                  aria-label={`Preview ${asset.name}`}
                  aria-pressed={index === previewIndex}
                >
                  <img src={asset.url} alt="" />
                  {asset.id === project.assets.find((item) => item.url === project.cover)?.id && (
                    <span className="asset-cover-tag">Cover</span>
                  )}
                </button>
              ))}
              <button
                className="asset-tile asset-tile-add"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Import an image into this project"
              >
                <Plus size={20} />
                <span>Add</span>
              </button>
            </div>
            <p className="asset-strip-note">
              Preview limit: PNG, JPEG or WebP up to 1.4 MB each, 3 MB of imports per project.
            </p>
          </div>
        </section>

        <aside className="studio-right">
          <section className="side-card panel model-status-card">
            <div className="side-card-head">
              <div>
                <p className="eyebrow">{activeImageModel ? 'Active model' : 'Suggested model'}</p>
                <h3>{displayModel?.name ?? 'No image model'}</h3>
              </div>
              <span className="model-card-icon">
                <Box size={19} />
              </span>
            </div>
            {displayModel ? (
              <>
                <div className="model-status-row">
                  <span
                    className={`state-pill ${
                      activeImageModel
                        ? 'state-completed'
                        : displayModel.hashStatus === 'verified'
                          ? 'state-queued'
                          : 'state-cancelled'
                    }`}
                  >
                    {activeImageModel ? <CheckCircle2 size={13} /> : <Circle size={11} />}
                    {activeImageModel
                      ? 'Activated'
                      : displayModel.hashStatus === 'verified'
                        ? 'Verified · activate to use'
                        : displayModel.hashStatus === 'not-present'
                          ? 'Not installed'
                          : displayModel.hashStatus === 'incomplete'
                            ? 'Incomplete pack'
                            : 'Checksum mismatch'}
                  </span>
                </div>
                <dl className="spec-list">
                  <div>
                    <dt>Family</dt>
                    <dd>{displayModel.family} · v{displayModel.version}</dd>
                  </div>
                  <div>
                    <dt>Runtime</dt>
                    <dd>{displayModel.requirements.runtime}</dd>
                  </div>
                  <div>
                    <dt>Model needs</dt>
                    <dd>≥ {displayModel.requirements.vramGb} GB VRAM · {displayModel.requirements.diskGb} GB disk</dd>
                  </div>
                  <div>
                    <dt>Licence</dt>
                    <dd>{displayModel.license.name}</dd>
                  </div>
                </dl>
                {displayModel.compatibilityNote && (
                  <p className="model-note">{displayModel.compatibilityNote}</p>
                )}
              </>
            ) : (
              <p className="model-note">No image model is registered in this workspace.</p>
            )}
            <button className="button button-outline side-card-button" onClick={() => onNavigate('models')}>
              Manage models
              <ArrowUpRight size={15} />
            </button>
          </section>

          <section className="side-card panel readiness-card">
            <div className="side-card-head">
              <div>
                <p className="eyebrow">Before you render</p>
                <h3>Readiness check</h3>
              </div>
              <span className="readiness-count">
                {readiness.filter((item) => item.ok).length}/{readiness.length}
              </span>
            </div>
            <ul className="readiness-list">
              {readiness.map((item, index) => (
                <li key={item.label} className={item.ok ? 'is-ok' : ''}>
                  <span className="readiness-icon">
                    {item.ok ? <Check size={13} strokeWidth={3} /> : <span>{index + 1}</span>}
                  </span>
                  <div>
                    <strong>{item.label}</strong>
                    <p>{item.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="readiness-callout">
              <CloudOff size={16} />
              <p>
                A job is never marked complete without a valid PNG from the engine. When the engine cannot
                run, the job stops at the blocker and keeps the exact reason.
              </p>
            </div>
          </section>

          <section className="side-card panel tip-card">
            <span className="tip-icon">
              <Sparkles size={17} />
            </span>
            <div>
              <p className="eyebrow">Prompt tip</p>
              <p>
                Name the subject, the light and the lens. Small, concrete details usually steer a frame better
                than a list of moods.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
