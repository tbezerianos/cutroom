/**
 * Project lifecycle (PRJ-01…07): new, open, save, save as, close, unsaved-changes prompt,
 * timed autosave and crash recovery. UI components call these; they never touch IPC directly.
 */
import { createProject } from '@shared/factories';
import type { Project, ProjectSettings } from '@shared/types/project';
import type { RecoveryInfo } from '@shared/types/ipc';
import { history, projectActions, useProjectStore } from '../stores/projectStore';
import { errorMessage, ui } from '../stores/uiStore';

type LoadListener = (project: Project) => void;
const loadListeners = new Set<LoadListener>();

/** Called after any project is loaded (new, open, restore); used by media/playback services. */
export function onProjectLoaded(cb: LoadListener): () => void {
  loadListeners.add(cb);
  return () => loadListeners.delete(cb);
}

function loaded(project: Project, path: string | null, dirty = false): void {
  ui.resetForProject();
  projectActions.load(project, path, { dirty });
  lastAutosaveRevision = useProjectStore.getState().revision;
  for (const cb of loadListeners) cb(project);
}

function askUnsaved(): Promise<'save' | 'discard' | 'cancel'> {
  return new Promise((resolve) => {
    ui.openDialog({
      kind: 'unsaved',
      resolve: (choice) => {
        ui.closeDialog();
        resolve(choice);
      },
    });
  });
}

/** Returns true when it is OK to replace/close the current project. */
export async function confirmDiscardChanges(): Promise<boolean> {
  const { project, dirty } = useProjectStore.getState();
  if (!project || !dirty) return true;
  const choice = await askUnsaved();
  if (choice === 'cancel') return false;
  if (choice === 'discard') return true;
  return saveProject();
}

export async function newProject(name: string, settings: ProjectSettings): Promise<void> {
  if (!(await confirmDiscardChanges())) return;
  loaded(createProject(name.trim() || 'Untitled', settings), null);
}

export async function openProject(path?: string): Promise<boolean> {
  if (!(await confirmDiscardChanges())) return false;
  const file = path ?? (await window.api.project.showOpenDialog());
  if (!file) return false;
  try {
    const { project, path: opened } = await window.api.project.open(file);
    loaded(project, opened);
    const offline = Object.values(project.media).filter((m) => m.status === 'offline').length;
    if (offline > 0) {
      ui.toast(
        `${offline} media file${offline > 1 ? 's are' : ' is'} missing. Right-click to relink.`,
        'warning',
      );
    }
    return true;
  } catch (err) {
    ui.toast(`Could not open project: ${errorMessage(err)}`, 'error');
    if (path) void window.api.project.removeRecent(path).catch(() => undefined);
    return false;
  }
}

async function writeTo(path: string): Promise<boolean> {
  const project = useProjectStore.getState().project;
  if (!project) return false;
  try {
    const { project: saved } = await window.api.project.save(project, path);
    // Adopt fields stamped by main (relativePath, modifiedAt) without an undo entry.
    projectActions.applySilently((draft) => {
      draft.modifiedAt = saved.modifiedAt;
      for (const [id, asset] of Object.entries(saved.media)) {
        const d = draft.media[id];
        if (d && asset.relativePath !== undefined) d.relativePath = asset.relativePath;
      }
    });
    projectActions.markSaved(path);
    ui.toast('Project saved', 'success', { timeout: 1500 });
    return true;
  } catch (err) {
    ui.toast(`Save failed: ${errorMessage(err)}`, 'error');
    return false;
  }
}

export async function saveProject(): Promise<boolean> {
  const { project, filePath } = useProjectStore.getState();
  if (!project) return false;
  if (!filePath) return saveProjectAs();
  return writeTo(filePath);
}

export async function saveProjectAs(): Promise<boolean> {
  const project = useProjectStore.getState().project;
  if (!project) return false;
  const path = await window.api.project.showSaveDialog(project.name);
  if (!path) return false;
  return writeTo(path);
}

export async function closeProject(): Promise<void> {
  if (!(await confirmDiscardChanges())) return;
  projectActions.unload();
  ui.resetForProject();
}

/** Main asked to close the window while dirty. */
export async function handleCloseRequested(): Promise<void> {
  if (await confirmDiscardChanges()) await window.api.app.confirmClose();
}

export async function restoreRecovery(info: RecoveryInfo): Promise<void> {
  try {
    const { project, path } = await window.api.project.restoreRecovery(info.autosavePath);
    loaded(project, path, true);
    ui.toast('Recovered unsaved changes from autosave', 'success');
  } catch (err) {
    ui.toast(`Could not restore autosave: ${errorMessage(err)}`, 'error');
  }
}

// ---------------------------------------------------------------------------------------------
// Autosave (PRJ-05): every `autosaveIntervalSec`, if the project changed since the last autosave
// and has unsaved changes.

let lastAutosaveRevision = 0;
let autosaveTimer: ReturnType<typeof setInterval> | null = null;

export async function autosaveNow(): Promise<boolean> {
  const { project, filePath, revision } = useProjectStore.getState();
  if (!project || history.inTransaction) return false;
  if (revision === lastAutosaveRevision || !history.dirty) return false;
  try {
    await window.api.project.autosave(project, filePath);
    lastAutosaveRevision = revision;
    return true;
  } catch (err) {
    console.error('autosave failed', err);
    return false;
  }
}

export function startAutosave(intervalSec: number, enabled: boolean): void {
  if (autosaveTimer) clearInterval(autosaveTimer);
  autosaveTimer = null;
  if (!enabled) return;
  autosaveTimer = setInterval(() => void autosaveNow(), Math.max(5, intervalSec) * 1000);
}
