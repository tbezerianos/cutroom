import { useEffect, useState } from 'react';
import type { AppInfo } from '@shared/types/ipc';
import { setProjectSettings, renameProject } from '../../core/commands/project';
import { projectActions, useProjectStore } from '../../stores/projectStore';
import { ui, useUiStore } from '../../stores/uiStore';
import { newProject } from '../../services/projectLifecycle';
import { DEFAULT_KEYMAP, formatCombo } from '../../shortcuts/keymap';
import { Button, Modal } from '../common/ui';
import { ProjectSettingsDialog } from './ProjectSettingsDialog';
import { ExportDialog } from '../export/ExportDialog';

/** Renders whichever modal the UI store says is open. */
export function Dialogs() {
  const dialog = useUiStore((s) => s.dialog);
  const project = useProjectStore((s) => s.project);

  switch (dialog.kind) {
    case 'none':
      return null;
    case 'newProject':
      return (
        <ProjectSettingsDialog
          mode="new"
          onClose={ui.closeDialog}
          onSubmit={(name, settings) => {
            ui.closeDialog();
            void newProject(name, settings);
          }}
        />
      );
    case 'projectSettings':
      if (!project) return null;
      return (
        <ProjectSettingsDialog
          mode="edit"
          initialName={project.name}
          initial={project.settings}
          onClose={ui.closeDialog}
          onSubmit={(name, settings) => {
            ui.closeDialog();
            if (name !== project.name) projectActions.execute(renameProject(name));
            projectActions.execute(setProjectSettings(settings));
          }}
        />
      );
    case 'unsaved':
      return (
        <Modal
          open
          title="Save changes?"
          testId="unsaved-dialog"
          onClose={() => dialog.resolve('cancel')}
          footer={
            <>
              <Button onClick={() => dialog.resolve('cancel')}>Cancel</Button>
              <Button onClick={() => dialog.resolve('discard')} data-testid="unsaved-discard">
                Don’t Save
              </Button>
              <Button variant="primary" onClick={() => dialog.resolve('save')} data-testid="unsaved-save">
                Save
              </Button>
            </>
          }
        >
          <p>“{project?.name}” has unsaved changes. Do you want to save them?</p>
        </Modal>
      );
    case 'about':
      return <AboutDialog />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'export':
      return <ExportDialog />;
  }
}

function AboutDialog() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    void window.api.app.getInfo().then(setInfo);
  }, []);
  return (
    <Modal
      open
      title="About Cutroom"
      onClose={ui.closeDialog}
      footer={<Button onClick={ui.closeDialog}>Close</Button>}
    >
      <dl className="grid grid-cols-[110px_1fr] gap-y-1 font-mono text-xs">
        <dt className="text-muted">Version</dt>
        <dd>{info?.appVersion}</dd>
        <dt className="text-muted">Electron</dt>
        <dd>{info?.electron}</dd>
        <dt className="text-muted">Chromium</dt>
        <dd>{info?.chrome}</dd>
      </dl>
      <p className="mt-4 text-[12px] text-muted">Licensed under GPL-3.0-or-later. Uses FFmpeg (GPL).</p>
    </Modal>
  );
}

function ShortcutsDialog() {
  const rows = Object.entries(DEFAULT_KEYMAP);
  return (
    <Modal
      open
      width={560}
      title="Keyboard Shortcuts"
      onClose={ui.closeDialog}
      footer={<Button onClick={ui.closeDialog}>Close</Button>}
    >
      <table className="w-full text-[12px]">
        <tbody>
          {rows.map(([combo, action]) => (
            <tr key={combo} className="border-b border-border/50">
              <td className="py-1 pr-4 font-mono text-accent">{formatCombo(combo)}</td>
              <td className="py-1 text-muted">{action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}
