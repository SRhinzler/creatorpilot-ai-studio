import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import { TEMPLATES } from '../data/catalog';
import { useWorkspace } from '../context/WorkspaceContext';
import type { Project } from '../types';

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project) => void;
}

export function NewProjectModal({ open, onClose, onCreated }: NewProjectModalProps) {
  const { createProject } = useWorkspace();
  const [name, setName] = useState('');
  const [description, setDescription] = useState(TEMPLATES[0].description);
  const [templateId, setTemplateId] = useState(TEMPLATES[0].id);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName('');
    setDescription(TEMPLATES[0].description);
    setTemplateId(TEMPLATES[0].id);
    setError('');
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

  const template = TEMPLATES.find((item) => item.id === templateId) ?? TEMPLATES[0];

  const chooseTemplate = (nextId: string) => {
    setTemplateId(nextId);
    const next = TEMPLATES.find((item) => item.id === nextId);
    if (next) setDescription(next.description);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const finalName = name.trim() || template.defaultName;
    if (finalName.length > 64) {
      setError('Keep the project name to 64 characters or fewer.');
      return;
    }
    const project = createProject({
      name: finalName,
      description: description.trim() || template.description,
      templateId: template.id,
    });
    onCreated(project);
  };

  return (
    <div
      className="modal-layer"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="modal new-project-modal" role="dialog" aria-modal="true" aria-labelledby="new-project-title">
        <header className="modal-header">
          <div>
            <p className="eyebrow">New project</p>
            <h2 id="new-project-title">What are you making?</h2>
            <p>Start with a shape. You can change direction at any time.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close new project dialog">
            <X size={20} />
          </button>
        </header>

        <form onSubmit={handleSubmit}>
          <fieldset className="template-fieldset">
            <legend>Choose a starting point</legend>
            <div className="template-picker">
              {TEMPLATES.map((item) => {
                const selected = item.id === templateId;
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`template-option ${selected ? 'is-selected' : ''}`}
                    onClick={() => chooseTemplate(item.id)}
                    aria-pressed={selected}
                  >
                    <span className="template-option-image">
                      <img src={item.cover} alt="" />
                      {selected && (
                        <span className="template-check">
                          <Check size={13} strokeWidth={3} />
                        </span>
                      )}
                    </span>
                    <span className="template-option-name">{item.name}</span>
                    <span className="template-option-tag">{item.tagline}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="form-grid">
            <label className="field">
              <span className="field-label">Project name</span>
              <input
                type="text"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (error) setError('');
                }}
                placeholder={template.defaultName}
                maxLength={80}
                autoFocus
              />
            </label>
            <label className="field">
              <span className="field-label">Short description</span>
              <textarea
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={220}
                placeholder="A sentence about the idea."
              />
            </label>
          </div>

          {error && <p className="form-error">{error}</p>}

          <footer className="modal-footer">
            <p className="modal-footnote">Stored in this browser workspace. Delete or export it at any time.</p>
            <div className="modal-footer-actions">
              <button type="button" className="button button-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="button button-primary">
                Create project
                <ArrowRight size={16} />
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
