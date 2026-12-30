import {
  Aperture,
  AudioLines,
  Box,
  ChevronRight,
  Clapperboard,
  Image as ImageIcon,
  LayoutGrid,
  Megaphone,
  PanelsTopLeft,
  Scissors,
  Settings2,
  Sparkles,
  UserRound,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { APP_VERSION } from '../data/catalog';
import { engineBackendName } from '../lib/desktop';
import type { PageKey } from '../types';

interface NavItem {
  page: PageKey;
  label: string;
  icon: LucideIcon;
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Studio',
    items: [
      { page: 'home', label: 'Overview', icon: LayoutGrid },
      { page: 'image', label: 'Image Studio', icon: ImageIcon },
      { page: 'video', label: 'Video Studio', icon: Clapperboard },
      { page: 'cinema', label: 'Cinema Studio', icon: Aperture },
      { page: 'storyboard', label: 'Storyboard', icon: PanelsTopLeft },
    ],
  },
  {
    label: 'Production',
    items: [
      { page: 'characters', label: 'Characters', icon: UserRound },
      { page: 'marketing', label: 'Marketing', icon: Megaphone },
      { page: 'audio', label: 'Voice & Audio', icon: AudioLines },
      { page: 'editor', label: 'Video Editor', icon: Scissors },
      { page: 'workflows', label: 'Workflows', icon: Workflow },
    ],
  },
  {
    label: 'System',
    items: [
      { page: 'models', label: 'Models', icon: Box },
      { page: 'settings', label: 'Settings', icon: Settings2 },
    ],
  },
];

interface SidebarProps {
  page: PageKey;
  open: boolean;
  onClose: () => void;
  onNavigate: (page: PageKey) => void;
}

export function Sidebar({ page, open, onClose, onNavigate }: SidebarProps) {
  const { engineStatus } = useWorkspace();
  const engineReady = Boolean(engineStatus?.available);
  const handleNavigate = (nextPage: PageKey) => {
    onNavigate(nextPage);
    onClose();
  };

  return (
    <>
      <div className={`sidebar-scrim ${open ? 'is-visible' : ''}`} onClick={onClose} aria-hidden="true" />
      <aside className={`sidebar ${open ? 'is-open' : ''}`} aria-label="Primary navigation">
        <div className="sidebar-brand">
          <button className="brand" onClick={() => handleNavigate('home')} aria-label="CreatorPilot overview">
            <span className="brand-mark">
              <Sparkles size={20} strokeWidth={2.4} />
            </span>
            <span className="brand-type">
              <span className="brand-name">CreatorPilot</span>
              <span className="brand-sub">AI Studio</span>
            </span>
          </button>
          <button className="icon-button sidebar-close" onClick={onClose} aria-label="Close navigation">
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {NAV_GROUPS.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-group-label">{group.label}</p>
              <ul className="nav-list">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = page === item.page;
                  return (
                    <li key={item.page}>
                      <button
                        className={`nav-item ${active ? 'is-active' : ''}`}
                        onClick={() => handleNavigate(item.page)}
                        aria-current={active ? 'page' : undefined}
                      >
                        <Icon size={17} strokeWidth={1.9} />
                        <span>{item.label}</span>
                        {active && <span className="nav-active-dot" aria-hidden="true" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className="engine-card" onClick={() => handleNavigate('models')}>
            <span className="engine-card-top">
              <span className={`status-dot ${engineReady ? 'is-lime' : 'is-amber'}`} />
              <span>{engineReady ? `${engineBackendName(engineStatus)} engine ready` : 'Engine not connected'}</span>
              <ChevronRight size={14} />
            </span>
            <span className="engine-card-copy">
              {engineReady && engineStatus?.gpuName ? engineStatus.gpuName : 'Local workspace'} · v{APP_VERSION}
            </span>
            <span className="engine-meter" aria-hidden="true">
              <span style={{ width: engineReady ? '100%' : '34%' }} />
            </span>
          </button>
          <p className="sidebar-fineprint">Local-first by design. No account needed.</p>
        </div>
      </aside>
    </>
  );
}
