import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';
import { IPC, type WindowState } from '@shared/types/ipc';

/**
 * Native menu bar (UI-04). Every item sends a command id to the renderer, which dispatches it
 * through the same action registry as keyboard shortcuts. Accelerators are only *displayed*
 * (registerAccelerator: false): the renderer's shortcut system handles keys, so text inputs keep
 * their native Ctrl+C/V/Z/A behaviour.
 */
export function buildMenu(win: BrowserWindow, state: WindowState, isDev: boolean): Menu {
  const send = (command: string) => () => win.webContents.send(IPC.evMenuCommand, command);
  const item = (
    label: string,
    command: string,
    accelerator?: string,
    extra: Partial<MenuItemConstructorOptions> = {},
  ): MenuItemConstructorOptions => ({
    label,
    click: send(command),
    accelerator,
    registerAccelerator: false,
    ...extra,
  });
  const p = { enabled: state.hasProject };
  const sel = { enabled: state.hasProject && state.hasSelection };

  const template: MenuItemConstructorOptions[] = [
    {
      label: '&File',
      submenu: [
        item('New Project…', 'file.new', 'Ctrl+N'),
        item('Open Project…', 'file.open', 'Ctrl+O'),
        { type: 'separator' },
        item('Save', 'file.save', 'Ctrl+S', p),
        item('Save As…', 'file.saveAs', 'Ctrl+Shift+S', p),
        { type: 'separator' },
        item('Import Media…', 'file.import', 'Ctrl+I', p),
        item('Export…', 'file.export', 'Ctrl+E', p),
        { type: 'separator' },
        item('Project Settings…', 'file.projectSettings', undefined, p),
        item('Close Project', 'file.close', undefined, p),
        { type: 'separator' },
        { label: 'Exit', click: () => win.close(), accelerator: 'Alt+F4', registerAccelerator: false },
      ],
    },
    {
      label: '&Edit',
      submenu: [
        item(state.undoLabel ? `Undo ${state.undoLabel}` : 'Undo', 'edit.undo', 'Ctrl+Z', {
          enabled: state.undoLabel !== null,
        }),
        item(state.redoLabel ? `Redo ${state.redoLabel}` : 'Redo', 'edit.redo', 'Ctrl+Y', {
          enabled: state.redoLabel !== null,
        }),
        { type: 'separator' },
        item('Cut', 'edit.cut', 'Ctrl+X', sel),
        item('Copy', 'edit.copy', 'Ctrl+C', sel),
        item('Paste', 'edit.paste', 'Ctrl+V', { enabled: state.hasProject && state.canPaste }),
        item('Duplicate', 'edit.duplicate', 'Ctrl+Shift+D', sel),
        { type: 'separator' },
        item('Delete', 'edit.delete', 'Delete', sel),
        item('Ripple Delete', 'edit.rippleDelete', 'Shift+Delete', sel),
        { type: 'separator' },
        item('Select All', 'edit.selectAll', 'Ctrl+A', p),
        item('Deselect All', 'edit.deselectAll', undefined, p),
      ],
    },
    {
      label: '&Clip',
      submenu: [
        item('Split at Playhead', 'clip.split', 'S', p),
        item('Link / Unlink', 'clip.toggleLink', 'Ctrl+L', sel),
        item('Detach Audio', 'clip.detachAudio', undefined, sel),
        item('Enable / Disable', 'clip.toggleEnabled', 'Shift+E', sel),
      ],
    },
    {
      label: '&Sequence',
      submenu: [
        item('Add Video Track', 'seq.addVideoTrack', undefined, p),
        item('Add Audio Track', 'seq.addAudioTrack', undefined, p),
        { type: 'separator' },
        item('Snapping', 'seq.toggleSnapping', 'N', { ...p, type: 'checkbox', checked: state.snapping }),
        { type: 'separator' },
        item('Set In', 'seq.setIn', 'I', p),
        item('Set Out', 'seq.setOut', 'O', p),
        item('Clear In/Out', 'seq.clearInOut', 'Alt+X', p),
        { type: 'separator' },
        item('Go to Previous Edit', 'seq.prevEdit', 'Up', p),
        item('Go to Next Edit', 'seq.nextEdit', 'Down', p),
      ],
    },
    {
      label: '&View',
      submenu: [
        item('Play / Pause', 'play.toggle', 'Space', p),
        item('Go to Start', 'play.start', 'Home', p),
        item('Go to End', 'play.end', 'End', p),
        { type: 'separator' },
        item('Zoom In', 'view.zoomIn', '=', p),
        item('Zoom Out', 'view.zoomOut', '-', p),
        item('Zoom to Fit', 'view.zoomFit', '\\', p),
        { type: 'separator' },
        item('Full-Screen Preview', 'view.fullscreen', 'F11', p),
        ...(isDev
          ? ([
              { type: 'separator' },
              { role: 'reload' },
              { role: 'toggleDevTools' },
            ] satisfies MenuItemConstructorOptions[])
          : []),
      ],
    },
    {
      label: '&Window',
      submenu: [
        item('Background Jobs', 'window.jobs', undefined),
        item('Reset Layout', 'window.resetLayout', undefined),
        { type: 'separator' },
        { role: 'minimize' },
      ],
    },
    {
      label: '&Help',
      submenu: [
        item('Keyboard Shortcuts', 'help.shortcuts', undefined),
        {
          label: 'Open Log Folder',
          click: () => void shell.openPath(join(app.getPath('userData'), 'logs')),
        },
        { type: 'separator' },
        item(`About ${app.getName()}`, 'help.about', undefined),
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
}
