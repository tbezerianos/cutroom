import type { Project } from '@shared/types/project';

/**
 * Every user-facing project change is a named command (spec §7.3).
 * `apply` mutates an Immer draft; undo/redo come from the recorded patches.
 */
export interface Command {
  /** Shown in the Edit menu, e.g. "Split Clip" → "Undo Split Clip". */
  label: string;
  apply(draft: Project): void;
}

export function command(label: string, apply: (draft: Project) => void): Command {
  return { label, apply };
}
