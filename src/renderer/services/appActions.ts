/** File / Edit(undo) / Window / Help actions. */
import { registerActions } from '../actions';
import { history, projectActions, useProjectStore } from '../stores/projectStore';
import { ui } from '../stores/uiStore';
import { resetLayout } from '../components/layout/Workspace';
import { importViaDialog } from './mediaService';
import { closeProject, openProject, saveProject, saveProjectAs } from './projectLifecycle';

const hasProject = () => useProjectStore.getState().project !== null;

export function registerAppActions(): void {
  registerActions({
    'file.new': () => ui.openDialog({ kind: 'newProject' }),
    'file.open': () => void openProject(),
    'file.save': { run: () => void saveProject(), enabled: hasProject },
    'file.saveAs': { run: () => void saveProjectAs(), enabled: hasProject },
    'file.close': { run: () => void closeProject(), enabled: hasProject },
    'file.projectSettings': { run: () => ui.openDialog({ kind: 'projectSettings' }), enabled: hasProject },
    'file.import': { run: () => void importViaDialog(), enabled: hasProject },
    'file.export': { run: () => ui.openDialog({ kind: 'export' }), enabled: hasProject },
    'edit.undo': {
      run: () => projectActions.undo(),
      enabled: () => hasProject() && history.canUndo,
      repeat: true,
    },
    'edit.redo': {
      run: () => projectActions.redo(),
      enabled: () => hasProject() && history.canRedo,
      repeat: true,
    },
    'window.jobs': () => ui.set((s) => ({ showJobs: !s.showJobs })),
    'window.resetLayout': resetLayout,
    'help.about': () => ui.openDialog({ kind: 'about' }),
    'help.shortcuts': () => ui.openDialog({ kind: 'shortcuts' }),
    'view.fullscreen': { run: () => void window.api.app.toggleFullScreen(), enabled: hasProject },
  });
}
