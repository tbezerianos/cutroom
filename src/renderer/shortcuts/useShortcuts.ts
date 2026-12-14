import { useEffect } from 'react';
import { canRepeat, hasAction, runAction } from '../actions';
import { useUiStore } from '../stores/uiStore';
import { DEFAULT_KEYMAP, comboFromEvent } from './keymap';

/** Combos that text fields handle themselves. */
const TEXT_EDITING = new Set([
  'ctrl+a',
  'ctrl+c',
  'ctrl+v',
  'ctrl+x',
  'ctrl+z',
  'ctrl+y',
  'ctrl+shift+z',
  'delete',
  'backspace',
  'shift+delete',
  'shift+backspace',
  'arrowleft',
  'arrowright',
  'shift+arrowleft',
  'shift+arrowright',
  'arrowup',
  'arrowdown',
  'home',
  'end',
  'escape',
]);

function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'range', 'color'].includes(target.type);
  }
  return false;
}

/** Global keyboard shortcuts (EDT-04). */
export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (useUiStore.getState().dialog.kind !== 'none') return; // dialogs own the keyboard
      const combo = comboFromEvent(e);
      if (!combo) return;
      const action = DEFAULT_KEYMAP[combo];
      if (!action || !hasAction(action)) return;
      if (isTextTarget(e.target)) {
        // Single keys and text-editing combos belong to the text field.
        if (!combo.includes('ctrl+') || TEXT_EDITING.has(combo)) return;
      }
      if (e.repeat && !canRepeat(action)) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      runAction(action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
