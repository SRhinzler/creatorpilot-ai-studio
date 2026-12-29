import {
  Aperture,
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Box,
  Check,
  Clapperboard,
  LockKeyhole,
  Megaphone,
  PanelsTopLeft,
  Scissors,
  Sparkles,
  UserRound,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import type { ModuleInfo, PageKey } from '../types';

interface ModulePageProps {
  module: ModuleInfo;
  onNavigate: (page: PageKey) => void;
}

const MODULE_ICONS: Record<ModuleInfo['page'], LucideIcon> = {
  video: Clapperboard,
  cinema: Aperture,
  storyboard: PanelsTopLeft,
  characters: UserRound,
  marketing: Megaphone,
  audio: AudioLines,
  editor: Scissors,
  workflows: Workflow,
};

const MODULE_TONES: Record<ModuleInfo['page'], string> = {
  video: 'tone-teal',
  cinema: 'tone-violet',
  storyboard: 'tone-amber',
  characters: 'tone-rose',
  marketing: 'tone-lime',
  audio: 'tone-blue',
  editor: 'tone-orange',
  workflows: 'tone-sage',
};

export function ModulePage({ module, onNavigate }: ModulePageProps) {
  const Icon = MODULE_ICONS[module.page];
  const phaseNumber = String(module.phase).padStart(2, '0');

  return (
    <div className={`page module-page ${MODULE_TONES[module.page]}`}>
      <section className="page-intro module-intro">
        <div>
          <p className="eyebrow">
            {module.eyebrow} · Phase {module.phase}
          </p>
          <h1>
            {module.title} <span className="serif-accent">{module.titleAccent}</span>
          </h1>
          <p className="page-lede">{module.description}</p>
        </div>
        <span className="phase-badge is-planned">
          <LockKeyhole size={13} />
          Planned · {module.release}
        </span>
      </section>

      <section className="module-hero panel">
        <div className="module-hero-copy">
          <span className="planned-chip">
            <span className="status-dot is-amber" /> Module blueprint · not enabled yet
          </span>
          <h2>This room is framed. The tools are not installed.</h2>
          <p>
            CreatorPilot follows the plan in vertical slices. A module opens only after its shared
            foundation passes project recovery, cancellation and offline tests. This page shows the planned
            scope and the gate that must pass first.
          </p>
          <div className="module-gate">
            <span className="module-gate-icon">
              <LockKeyhole size={18} />
            </span>
            <div>
              <span>Entry gate</span>
              <p>{module.gate}</p>
            </div>
          </div>
          <div className="module-hero-actions">
            <button className="button button-primary" onClick={() => onNavigate('image')}>
              <Sparkles size={16} /> Open the working Image Studio
            </button>
            <button className="button button-ghost" onClick={() => onNavigate('home')}>
              <ArrowLeft size={16} /> Back to overview
            </button>
          </div>
        </div>

        <div className="module-art" aria-hidden="true">
          <div className="module-art-grid" />
          <div className="module-orbit module-orbit-one" />
          <div className="module-orbit module-orbit-two" />
          <div className="module-art-number">{phaseNumber}</div>
          <div className="module-art-icon">
            <Icon size={42} strokeWidth={1.4} />
          </div>
          <div className="module-art-tag module-art-tag-top">
            <span className="status-dot is-amber" /> Phase {module.phase}
          </div>
          <div className="module-art-tag module-art-tag-bottom">
            <span>{module.eyebrow}</span>
            <strong>{module.release}</strong>
          </div>
        </div>
      </section>

      <section className="module-scope">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Planned scope</p>
            <h2>What this module will do</h2>
          </div>
          <p className="section-note">From the development plan · shipped only after end-to-end verification.</p>
        </div>
        <div className="capability-grid">
          {module.capabilities.map((capability, index) => (
            <article className="capability-card panel" key={capability}>
              <span className="capability-index">{String(index + 1).padStart(2, '0')}</span>
              <span className="capability-check">
                <Check size={14} strokeWidth={3} />
              </span>
              <p>{capability}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="module-path panel">
        <div>
          <p className="eyebrow">Release path</p>
          <h2>Where this module sits</h2>
        </div>
        <ol className="path-list">
          <li className="is-done">
            <span className="path-dot">
              <Check size={12} strokeWidth={3} />
            </span>
            <div>
              <strong>v0.3 · Image Engine slice</strong>
              <p>Workspace, model install with SHA-256 checks, job transparency and local CUDA image generation are available in the Windows desktop app.</p>
            </div>
          </li>
          <li>
            <span className="path-dot">
              <Box size={12} />
            </span>
            <div>
              <strong>v0.3 · Image Production</strong>
              <p>Editing and upscaling follow once the desktop engine is connected.</p>
            </div>
          </li>
          <li className="is-target">
            <span className="path-dot">
              <Icon size={12} />
            </span>
            <div>
              <strong>{module.release} · {module.eyebrow}</strong>
              <p>Enabled after the entry gate and its offline acceptance tests pass.</p>
            </div>
          </li>
        </ol>
        <button className="text-button module-path-link" onClick={() => onNavigate('models')}>
          Review the model foundation <ArrowRight size={14} />
        </button>
      </section>

      <footer className="page-footnote">
        <span>CreatorPilot AI Studio · v0.3 CUDA engine slice</span>
        <span>No controls on this page simulate generation or report fake progress.</span>
      </footer>
    </div>
  );
}
