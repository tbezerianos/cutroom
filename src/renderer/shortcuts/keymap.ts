/**
 * Default keyboard shortcuts (spec §10, EDT-04). Keys are physical (KeyboardEvent.code) for
 * letters so shortcuts work on non-Latin layouts (e.g. Greek).
 * Combo format: modifiers in the order ctrl+alt+shift, then the key, all lower case.
 */
export const DEFAULT_KEYMAP: Readonly<Record<string, string>> = {
  space: 'play.toggle',
  j: 'play.shuttleReverse',
  k: 'play.stop',
  l: 'play.shuttleForward',
  arrowleft: 'play.prevFrame',
  arrowright: 'play.nextFrame',
  'shift+arrowleft': 'play.back1s',
  'shift+arrowright': 'play.forward1s',
  home: 'play.start',
  end: 'play.end',
  arrowup: 'seq.prevEdit',
  arrowdown: 'seq.nextEdit',
  i: 'seq.setIn',
  o: 'seq.setOut',
  'alt+x': 'seq.clearInOut',
  s: 'clip.split',
  'ctrl+k': 'clip.split',
  delete: 'edit.delete',
  backspace: 'edit.delete',
  'shift+delete': 'edit.rippleDelete',
  'shift+backspace': 'edit.rippleDelete',
  'ctrl+z': 'edit.undo',
  'ctrl+y': 'edit.redo',
  'ctrl+shift+z': 'edit.redo',
  'ctrl+x': 'edit.cut',
  'ctrl+c': 'edit.copy',
  'ctrl+v': 'edit.paste',
  'ctrl+shift+d': 'edit.duplicate',
  'ctrl+a': 'edit.selectAll',
  escape: 'edit.deselectAll',
  'ctrl+l': 'clip.toggleLink',
  'shift+e': 'clip.toggleEnabled',
  n: 'seq.toggleSnapping',
  '=': 'view.zoomIn',
  'shift+=': 'view.zoomIn',
  '+': 'view.zoomIn',
  '-': 'view.zoomOut',
  '\\': 'view.zoomFit',
  v: 'tool.select',
  c: 'tool.razor',
  'ctrl+i': 'file.import',
  'ctrl+n': 'file.new',
  'ctrl+o': 'file.open',
  'ctrl+s': 'file.save',
  'ctrl+shift+s': 'file.saveAs',
  'ctrl+e': 'file.export',
  f11: 'view.fullscreen',
};

const CODE_NAMES: Record<string, string> = {
  Space: 'space',
  Equal: '=',
  NumpadAdd: '+',
  Minus: '-',
  NumpadSubtract: '-',
  Backslash: '\\',
  IntlBackslash: '\\',
};

/** Normalized combo string for a keyboard event, or null for bare modifier presses. */
export function comboFromEvent(
  e: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
  let key: string;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3).toLowerCase();
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (CODE_NAMES[e.code]) key = CODE_NAMES[e.code]!;
  else key = e.key.toLowerCase();
  const mods = [
    e.ctrlKey || e.metaKey ? 'ctrl' : '',
    e.altKey ? 'alt' : '',
    e.shiftKey ? 'shift' : '',
  ].filter(Boolean);
  return [...mods, key].join('+');
}

/** Human label for menus/tooltips: 'ctrl+shift+s' → 'Ctrl+Shift+S'. */
export function formatCombo(combo: string): string {
  return combo
    .split('+')
    .map((p) => (p.length === 1 ? p.toUpperCase() : p[0]!.toUpperCase() + p.slice(1)))
    .join('+')
    .replace('Arrowleft', '←')
    .replace('Arrowright', '→')
    .replace('Arrowup', '↑')
    .replace('Arrowdown', '↓');
}

export function shortcutFor(action: string, keymap = DEFAULT_KEYMAP): string | undefined {
  const combo = Object.entries(keymap).find(([, a]) => a === action)?.[0];
  return combo ? formatCombo(combo) : undefined;
}
