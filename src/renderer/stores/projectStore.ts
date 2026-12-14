/**
 * The project store (spec §2: one project store). Holds the Project and the undo History.
 * All user-facing changes go through execute()/preview() with a Command (spec §0.4, §7.3).
 */
import { create } from 'zustand';
import { produce } from 'immer';
import type { Project, Sequence } from '@shared/types/project';
import { History } from '../core/history';
import type { Command } from '../core/commands/Command';

interface ProjectState {
  project: Project | null;
  filePath: string | null;
  /** Bumped on every change (including silent ones); cheap change detection for effects. */
  revision: number;
  dirty: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
}

export const history = new History(500);

export const useProjectStore = create<ProjectState>(() => ({
  project: null,
  filePath: null,
  revision: 0,
  dirty: false,
  undoLabel: null,
  redoLabel: null,
}));

function commit(project: Project | null): void {
  useProjectStore.setState((s) => ({
    project,
    revision: s.revision + 1,
    dirty: project !== null && history.dirty,
    undoLabel: history.undoLabel,
    redoLabel: history.redoLabel,
  }));
}

function current(): Project {
  const p = useProjectStore.getState().project;
  if (!p) throw new Error('No project open');
  return p;
}

/** Imperative API used by actions, components and the playback engine. */
export const projectActions = {
  load(project: Project, filePath: string | null, opts: { dirty?: boolean } = {}): void {
    history.reset(opts.dirty ?? false);
    useProjectStore.setState({ filePath });
    commit(project);
  },

  unload(): void {
    history.reset();
    useProjectStore.setState({ filePath: null });
    commit(null);
  },

  execute(cmd: Command): void {
    commit(history.execute(current(), cmd));
  },

  begin(label: string): void {
    history.begin(label);
  },

  /** Live update during a gesture; see History.preview. */
  preview(cmd: Command): void {
    commit(history.preview(current(), cmd));
  },

  commitTransaction(): void {
    if (!history.inTransaction) return;
    commit(history.commit(current()));
  },

  cancelTransaction(): void {
    if (!history.inTransaction) return;
    commit(history.cancel(current()));
  },

  undo(): void {
    commit(history.undo(current()));
  },

  redo(): void {
    commit(history.redo(current()));
  },

  /**
   * Changes that are not user edits and must not be undoable or mark the project dirty:
   * job results (proxy ready), online/offline status, and fields stamped by save.
   */
  applySilently(recipe: (draft: Project) => void): void {
    const p = useProjectStore.getState().project;
    if (!p) return;
    const next = produce(p, recipe);
    if (next !== p) commit(next);
  },

  markSaved(filePath: string): void {
    history.markSaved();
    useProjectStore.setState({ filePath });
    commit(useProjectStore.getState().project);
  },
};

export function getProject(): Project | null {
  return useProjectStore.getState().project;
}

export function activeSequence(project: Project): Sequence {
  const seq = project.sequences[project.activeSequenceId];
  if (!seq) throw new Error('Active sequence missing');
  return seq;
}

export function useActiveSequence(): Sequence | null {
  return useProjectStore((s) =>
    s.project ? (s.project.sequences[s.project.activeSequenceId] ?? null) : null,
  );
}
