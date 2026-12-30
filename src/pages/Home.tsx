import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Clapperboard,
  CloudOff,
  Cpu,
  Image as ImageIcon,
  Layers3,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { APP_VERSION, TEMPLATES } from '../data/catalog';
import { useWorkspace } from '../context/WorkspaceContext';
import { engineBackendName, engineDeviceLine } from '../lib/desktop';
import type { PageKey, Project, ProjectKind, Template } from '../types';

interface HomeProps {
  onNavigate: (page: PageKey) => void;
  onOpenProject: (project: Project) => void;
  onNewProject: () => void;
}

type Filter = 'All' | ProjectKind;

const FILTERS: Filter[] = ['All', 'Film', 'Campaign', 'Character', 'Moodboard'];

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.max(1, Math.round(diff / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function FilterIcon({ kind }: { kind: ProjectKind }) {
  if (kind === 'Campaign') return <Sparkles size={13} />;
  if (kind === 'Character') return <Box size={13} />;
  return <Clapperboard size={13} />;
}

export function Home({ onNavigate, onOpenProject, onNewProject }: HomeProps) {
  const { data, activeModel, desktopAvailable, engineStatus, createProject, deleteProject, notify } = useWorkspace();
  const engineReady = Boolean(engineStatus?.available);
  const [filter, setFilter] = useState<Filter>('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const sortedProjects = useMemo(
    () => [...data.projects].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [data.projects],
  );
  const featured = sortedProjects[0] ?? null;
  const visibleProjects = sortedProjects.filter((project) => filter === 'All' || project.kind === filter);
  const counts = useMemo(() => {
    return {
      Film: data.projects.filter((project) => project.kind === 'Film').length,
      Campaign: data.projects.filter((project) => project.kind === 'Campaign').length,
      Character: data.projects.filter((project) => project.kind === 'Character').length,
      Moodboard: data.projects.filter((project) => project.kind === 'Moodboard').length,
    };
  }, [data.projects]);

  const handleTemplate = (template: Template) => {
    const project = createProject({
      name: template.defaultName,
      description: template.description,
      templateId: template.id,
    });
    notify(`“${project.name}” created from the ${template.name} template.`, 'success');
    onOpenProject(project);
  };

  const handleDelete = (project: Project) => {
    if (confirmDeleteId !== project.id) {
      setConfirmDeleteId(project.id);
      return;
    }
    deleteProject(project.id);
    setConfirmDeleteId(null);
    notify(`“${project.name}” removed from this workspace.`, 'info');
  };

  return (
    <div className="page home-page">
      <section className="page-intro home-intro">
        <div>
          <p className="eyebrow">Studio overview</p>
          <h1>
            Make something <span className="serif-accent">unforgettable.</span>
          </h1>
          <p className="page-lede">
            Pick up a project or start fresh. Your ideas, references and jobs stay in this local workspace.
          </p>
        </div>
      </section>

      <section className="home-hero-grid">
        {featured ? (
          <article className="featured-card">
            <img className="featured-image" src={featured.cover} alt="" />
            <div className="featured-shade" />
            <div className="featured-topline">
              <span className="featured-label">
                <span className="status-dot is-lime" />
                Latest project
              </span>
              {featured.isSample && <span className="glass-badge">Sample project</span>}
            </div>
            <div className="featured-content">
              <p className="featured-kicker">{featured.kind}</p>
              <h2>{featured.name}</h2>
              <p className="featured-desc">{featured.description}</p>
              <div className="featured-meta">
                <span>
                  <ImageIcon size={14} /> {featured.assets.length} {featured.assets.length === 1 ? 'asset' : 'assets'}
                </span>
                <span>
                  <Layers3 size={14} /> {TEMPLATES.find((item) => item.id === featured.templateId)?.name ?? featured.kind}
                </span>
                <span>Updated {relativeTime(featured.updatedAt)}</span>
              </div>
              <div className="featured-actions">
                <button className="button button-primary" onClick={() => onOpenProject(featured)}>
                  Open in Image Studio
                  <ArrowRight size={16} />
                </button>
                {featured.isSample && (
                  <span className="featured-note">Uses curated sample art, not AI output.</span>
                )}
              </div>
            </div>
          </article>
        ) : (
          <article className="featured-card featured-empty">
            <Sparkles size={30} />
            <h2>Your studio is a blank canvas.</h2>
            <p>Create a project to start collecting references, prompts and jobs.</p>
            <button className="button button-primary" onClick={onNewProject}>
              <Plus size={17} /> New project
            </button>
          </article>
        )}

        <aside className="pulse-card panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Studio pulse</p>
              <h2>Local status</h2>
            </div>
            <span className="live-chip">
              <span className="status-dot is-lime" />
              Live
            </span>
          </div>

          <div className="engine-state">
            <span className="engine-state-icon">
              {engineReady ? <Cpu size={21} /> : <CloudOff size={21} />}
            </span>
            <div>
              <h3>{engineReady ? `${engineBackendName(engineStatus)} engine ready` : 'Engine not connected'}</h3>
              <p>
                {engineReady
                  ? `${engineDeviceLine(engineStatus)}. Image jobs run on this device through the local Python worker.`
                  : desktopAvailable
                    ? engineStatus?.error || 'Checking the local engine…'
                    : 'This browser or Android build saves projects, checks model packs and records job states. It cannot run local inference. Use the Windows desktop app for local image generation.'}
              </p>
            </div>
          </div>

          <dl className="pulse-stats">
            <div>
              <dt>Projects</dt>
              <dd>{data.projects.length}</dd>
            </div>
            <div>
              <dt>Active model</dt>
              <dd className={activeModel ? 'stat-value-small' : 'stat-muted'}>
                {activeModel ? activeModel.name : 'None'}
              </dd>
            </div>
            <div>
              <dt>Jobs</dt>
              <dd>{data.jobs.length}</dd>
            </div>
          </dl>

          <button className="button button-dark pulse-button" onClick={() => onNavigate('models')}>
            <Box size={16} />
            Open Model Manager
            <ArrowUpRight size={15} />
          </button>

          <div className="privacy-strip">
            <ShieldCheck size={17} />
            <p>
              <strong>Private by default.</strong> No account, no cloud sync and no uploads.
            </p>
          </div>
        </aside>
      </section>

      <section className="projects-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Library</p>
            <h2>Your projects</h2>
          </div>
          <div className="filter-row" role="group" aria-label="Filter projects">
            {FILTERS.map((item) => (
              <button
                key={item}
                className={`filter-chip ${filter === item ? 'is-active' : ''}`}
                onClick={() => setFilter(item)}
                aria-pressed={filter === item}
              >
                {item === 'All' ? 'All' : item === 'Moodboard' ? 'Image sets' : `${item}s`}
                <span>{item === 'All' ? data.projects.length : counts[item]}</span>
              </button>
            ))}
          </div>
        </div>

        {visibleProjects.length === 0 ? (
          <div className="empty-panel">
            <span className="empty-icon">
              <Layers3 size={24} />
            </span>
            <h3>No projects in this view</h3>
            <p>Try another filter, or start a new project from a template.</p>
            <button className="button button-dark" onClick={onNewProject}>
              <Plus size={16} /> New project
            </button>
          </div>
        ) : (
          <div className="project-grid">
            {visibleProjects.map((project) => (
              <article className="project-card" key={project.id}>
                <div className="project-cover">
                  <button
                    className="project-cover-hit"
                    onClick={() => onOpenProject(project)}
                    aria-label={`Open ${project.name}`}
                  >
                    <img src={project.cover} alt="" />
                  </button>
                  <span className="project-kind-badge">
                    <FilterIcon kind={project.kind} />
                    {project.kind === 'Moodboard' ? 'Image set' : project.kind}
                  </span>
                  {project.isSample && <span className="project-sample-badge">Sample</span>}
                  <button
                    className={`project-delete ${confirmDeleteId === project.id ? 'is-confirming' : ''}`}
                    onClick={() => handleDelete(project)}
                    onBlur={() => setConfirmDeleteId((current) => (current === project.id ? null : current))}
                    aria-label={
                      confirmDeleteId === project.id
                        ? `Confirm removal of ${project.name}`
                        : `Remove ${project.name}`
                    }
                  >
                    {confirmDeleteId === project.id ? (
                      <span>Remove?</span>
                    ) : (
                      <Trash2 size={15} />
                    )}
                  </button>
                </div>
                <div className="project-card-body">
                  <div className="project-title-row">
                    <h3>{project.name}</h3>
                    <button
                      className="round-link"
                      onClick={() => onOpenProject(project)}
                      aria-label={`Open ${project.name} in Image Studio`}
                    >
                      <ArrowUpRight size={17} />
                    </button>
                  </div>
                  <p className="project-desc">{project.description || 'No description yet.'}</p>
                  <div className="project-meta">
                    <span>
                      {project.assets.length} {project.assets.length === 1 ? 'asset' : 'assets'}
                    </span>
                    <span className="meta-sep" />
                    <span>Updated {relativeTime(project.updatedAt)}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="templates-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Quick start</p>
            <h2>Start with a template</h2>
          </div>
          <p className="section-note">Each template creates a fresh project with a curated sample frame.</p>
        </div>
        <div className="template-grid">
          {TEMPLATES.map((template) => (
            <button className="template-card" key={template.id} onClick={() => handleTemplate(template)}>
              <span className="template-card-image">
                <img src={template.cover} alt="" />
                <span className="template-card-arrow">
                  <ArrowUpRight size={16} />
                </span>
              </span>
              <span className="template-card-copy">
                <span className="template-card-title">{template.name}</span>
                <span className="template-card-tagline">{template.tagline}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <footer className="page-footnote">
        <span>CreatorPilot AI Studio · v{APP_VERSION} local engine slice</span>
        <span>Sample art is curated for layout preview. Generated images come only from the local engine, and a job never completes without a valid PNG.</span>
      </footer>
    </div>
  );
}
