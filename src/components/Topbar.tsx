import { Activity, CloudOff, Menu, Plus } from 'lucide-react';

interface TopbarProps {
  pageTitle: string;
  jobCount: number;
  onMenu: () => void;
  onOpenJobs: () => void;
  onNewProject: () => void;
}

export function Topbar({ pageTitle, jobCount, onMenu, onOpenJobs, onNewProject }: TopbarProps) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <button className="icon-button topbar-menu" onClick={onMenu} aria-label="Open navigation">
          <Menu size={20} />
        </button>
        <div className="breadcrumb" aria-label="Breadcrumb">
          <span className="breadcrumb-root">Workspace</span>
          <span className="breadcrumb-sep">/</span>
          <span className="breadcrumb-current">{pageTitle}</span>
        </div>
      </div>
      <div className="topbar-right">
        <span className="top-pill" title="This build does not send prompts or assets to a remote service.">
          <CloudOff size={14} />
          <span>Local-only preview</span>
        </span>
        <button className="jobs-button" onClick={onOpenJobs} aria-label={`Open activity, ${jobCount} jobs`}>
          <Activity size={16} />
          <span>Activity</span>
          {jobCount > 0 && <span className="jobs-count">{jobCount > 99 ? '99+' : jobCount}</span>}
        </button>
        <button className="button button-primary topbar-new" onClick={onNewProject} aria-label="New project">
          <Plus size={17} strokeWidth={2.2} />
          <span>New project</span>
        </button>
      </div>
    </header>
  );
}
