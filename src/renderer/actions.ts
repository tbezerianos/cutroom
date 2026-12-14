/**
 * Action registry: the single dispatch point for menu commands, keyboard shortcuts, toolbar
 * buttons and context menus (spec §9.3: every action reachable from menu/shortcut/right-click).
 * Feature modules register their handlers; unknown or unavailable actions are ignored.
 */
export interface ActionHandler {
  run(): void | Promise<void>;
  /** When false the action is a no-op (e.g. needs an open project). */
  enabled?(): boolean;
  /** Allow auto-repeat when the key is held (frame stepping, zoom). */
  repeat?: boolean;
}

const registry = new Map<string, ActionHandler>();

export function registerActions(actions: Record<string, ActionHandler | (() => void | Promise<void>)>): void {
  for (const [id, a] of Object.entries(actions)) {
    registry.set(id, typeof a === 'function' ? { run: a } : a);
  }
}

export function hasAction(id: string): boolean {
  return registry.has(id);
}

export function canRepeat(id: string): boolean {
  return registry.get(id)?.repeat === true;
}

/** Runs an action; returns false if it is unknown or disabled. */
export function runAction(id: string): boolean {
  const a = registry.get(id);
  if (!a || (a.enabled && !a.enabled())) return false;
  try {
    const result = a.run();
    if (result instanceof Promise) result.catch((err: unknown) => console.error(`action ${id} failed`, err));
  } catch (err) {
    console.error(`action ${id} failed`, err);
  }
  return true;
}
