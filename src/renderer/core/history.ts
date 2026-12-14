/**
 * Undo/redo history built on Immer patches (spec §7.3, EDT-01). Pure: the project store owns
 * a History and feeds it the current project; History returns the next project.
 *
 * Continuous gestures use transactions: begin() on pointer-down, preview(cmd) on every move
 * (each preview is applied to the state *before* the gesture, so commands can be expressed as
 * "total delta since pointer-down"), commit() on pointer-up → exactly one history entry.
 */
import { applyPatches, enablePatches, produceWithPatches, type Patch } from 'immer';
import type { Project } from '@shared/types/project';
import type { Command } from './commands/Command';

enablePatches();

export interface HistoryEntry {
  id: number;
  label: string;
  patches: Patch[];
  inversePatches: Patch[];
}

export const DEFAULT_HISTORY_LIMIT = 500;

interface Pending {
  label: string;
  /** Inverse patches of the currently previewed change (relative to the pre-gesture state). */
  entry: HistoryEntry | null;
}

export class History {
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private nextId = 1;
  private pending: Pending | null = null;
  /** Entry id at the top of `past` when the project was last saved (0 = empty history). */
  private savedAt = 0;

  constructor(private readonly limit = DEFAULT_HISTORY_LIMIT) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  get undoLabel(): string | null {
    return this.past.at(-1)?.label ?? null;
  }
  get redoLabel(): string | null {
    return this.future.at(-1)?.label ?? null;
  }
  get size(): number {
    return this.past.length;
  }
  get inTransaction(): boolean {
    return this.pending !== null;
  }
  /** True when the project differs from the last saved state. */
  get dirty(): boolean {
    return this.currentId() !== this.savedAt;
  }

  private currentId(): number {
    return this.past.at(-1)?.id ?? 0;
  }

  markSaved(): void {
    this.savedAt = this.currentId();
  }

  /** Forget everything (new/opened project). The fresh state counts as saved. */
  reset(dirty = false): void {
    this.past = [];
    this.future = [];
    this.pending = null;
    this.savedAt = dirty ? -1 : 0;
  }

  private push(entry: HistoryEntry): void {
    this.past.push(entry);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  /** Runs a command as one history entry. Returns the same object if nothing changed. */
  execute(project: Project, cmd: Command): Project {
    if (this.pending) project = this.commitInternal(project);
    const [next, patches, inversePatches] = produceWithPatches(project, (draft) => cmd.apply(draft));
    if (patches.length === 0) return project;
    this.push({ id: this.nextId++, label: cmd.label, patches, inversePatches });
    return next;
  }

  begin(label: string): void {
    this.pending = { label, entry: null };
  }

  /** Replaces the transaction's change with `cmd` applied to the pre-gesture state. */
  preview(project: Project, cmd: Command): Project {
    if (!this.pending) this.begin(cmd.label);
    const pending = this.pending!;
    const base = pending.entry ? applyPatches(project, pending.entry.inversePatches) : project;
    const [next, patches, inversePatches] = produceWithPatches(base, (draft) => cmd.apply(draft));
    pending.entry =
      patches.length > 0
        ? { id: pending.entry?.id ?? this.nextId++, label: pending.label, patches, inversePatches }
        : null;
    return patches.length > 0 ? next : base;
  }

  private commitInternal(project: Project): Project {
    const pending = this.pending;
    this.pending = null;
    if (pending?.entry) this.push(pending.entry);
    return project;
  }

  commit(project: Project): Project {
    return this.commitInternal(project);
  }

  /** Abandons the transaction and returns the pre-gesture state. */
  cancel(project: Project): Project {
    const pending = this.pending;
    this.pending = null;
    return pending?.entry ? applyPatches(project, pending.entry.inversePatches) : project;
  }

  undo(project: Project): Project {
    if (this.pending) project = this.cancel(project);
    const entry = this.past.pop();
    if (!entry) return project;
    this.future.push(entry);
    return applyPatches(project, entry.inversePatches);
  }

  redo(project: Project): Project {
    if (this.pending) project = this.cancel(project);
    const entry = this.future.pop();
    if (!entry) return project;
    this.past.push(entry);
    return applyPatches(project, entry.patches);
  }

  labels(): string[] {
    return this.past.map((e) => e.label);
  }
}
