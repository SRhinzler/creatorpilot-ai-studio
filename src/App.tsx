import { useCallback, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { JobDrawer } from './components/JobDrawer';
import { NewProjectModal } from './components/NewProjectModal';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { MODULE_PAGES } from './data/catalog';
import { Home } from './pages/Home';
import { ImageStudio } from './pages/ImageStudio';
import { Models } from './pages/Models';
import { ModulePage } from './pages/ModulePage';
import { Settings } from './pages/Settings';
import type { PageKey, Project, ToastTone } from './types';

const PAGE_TITLES: Record<PageKey, string> = {
  home: 'Overview',
  image: 'Image Studio',
  video: 'Video Studio',
  cinema: 'Cinema Studio',
  storyboard: 'Storyboard',
  characters: 'Characters',
  marketing: 'Marketing',
  audio: 'Voice & Audio',
  editor: 'Video Editor',
  workflows: 'Workflows',
  models: 'Model Manager',
  settings: 'Settings',
};

const TOAST_ICONS: Record<ToastTone, LucideIcon> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
};

function StudioShell() {
  const { data, toast, dismissToast, notify, setActiveProjectId } = useWorkspace();
  const [page, setPage] = useState<PageKey>('home');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);

  const navigate = useCallback((next: PageKey) => {
    setPage(next);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openProject = useCallback(
    (project: Project) => {
      setActiveProjectId(project.id);
      navigate('image');
    },
    [navigate, setActiveProjectId],
  );

  const handleProjectCreated = useCallback(
    (project: Project) => {
      setActiveProjectId(project.id);
      setNewProjectOpen(false);
      navigate('image');
      notify(`“${project.name}” is ready. Add a prompt or import a reference frame.`, 'success');
    },
    [navigate, notify, setActiveProjectId],
  );

  const moduleInfo = page in MODULE_PAGES ? MODULE_PAGES[page as keyof typeof MODULE_PAGES] : null;
  const ToastIcon = toast ? TOAST_ICONS[toast.tone] : null;

  return (
    <div className="app-shell">
      <Sidebar page={page} open={sidebarOpen} onClose={() => setSidebarOpen(false)} onNavigate={navigate} />

      <div className="main-shell">
        <Topbar
          pageTitle={PAGE_TITLES[page]}
          jobCount={data.jobs.length}
          onMenu={() => setSidebarOpen(true)}
          onOpenJobs={() => setJobsOpen(true)}
          onNewProject={() => setNewProjectOpen(true)}
        />

        <main className="main-content">
          {page === 'home' && (
            <Home onNavigate={navigate} onOpenProject={openProject} onNewProject={() => setNewProjectOpen(true)} />
          )}
          {page === 'image' && (
            <ImageStudio
              onNavigate={navigate}
              onOpenJobs={() => setJobsOpen(true)}
              onNewProject={() => setNewProjectOpen(true)}
            />
          )}
          {page === 'models' && <Models />}
          {page === 'settings' && <Settings onNavigate={navigate} />}
          {moduleInfo && <ModulePage module={moduleInfo} onNavigate={navigate} />}
        </main>
      </div>

      <JobDrawer open={jobsOpen} onClose={() => setJobsOpen(false)} />
      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreated={handleProjectCreated}
      />

      {toast && ToastIcon && (
        <div className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          <ToastIcon size={18} className="toast-icon" />
          <p>{toast.message}</p>
          <button className="toast-close" onClick={dismissToast} aria-label="Dismiss message">
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <WorkspaceProvider>
      <StudioShell />
    </WorkspaceProvider>
  );
}
