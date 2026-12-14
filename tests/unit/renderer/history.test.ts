import { describe, expect, it } from 'vitest';
import { createProject } from '../../../src/shared/factories';
import { History } from '../../../src/renderer/core/history';
import { command } from '../../../src/renderer/core/commands/Command';
import { renameProject, setProjectSettings } from '../../../src/renderer/core/commands/project';

const rename = (name: string) => renameProject(name);
const setWidth = (w: number) =>
  command('Set Width', (d) => {
    d.settings.width = w;
  });

describe('History', () => {
  it('undo returns the exact previous project, redo re-applies', () => {
    const h = new History();
    const p0 = createProject('A');
    const p1 = h.execute(p0, rename('B'));
    expect(p1.name).toBe('B');
    expect(h.undoLabel).toBe('Rename Project');
    const back = h.undo(p1);
    expect(back).toEqual(p0);
    const again = h.redo(back);
    expect(again).toEqual(p1);
  });

  it('ignores no-op commands', () => {
    const h = new History();
    const p0 = createProject('A');
    const p1 = h.execute(p0, rename('A'));
    expect(p1).toBe(p0);
    expect(h.canUndo).toBe(false);
  });

  it('keeps at least 200 steps (EDT-01)', () => {
    const h = new History();
    let p = createProject('A');
    const p0 = p;
    for (let i = 0; i < 250; i++) p = h.execute(p, setWidth(100 + i * 2));
    for (let i = 0; i < 250; i++) p = h.undo(p);
    expect(p).toEqual(p0);
  });

  it('enforces its limit', () => {
    const h = new History(3);
    let p = createProject('A');
    for (let i = 0; i < 5; i++) p = h.execute(p, setWidth(100 + i * 2));
    expect(h.size).toBe(3);
  });

  it('clears redo after a new command', () => {
    const h = new History();
    let p = h.execute(createProject('A'), rename('B'));
    p = h.undo(p);
    expect(h.canRedo).toBe(true);
    p = h.execute(p, rename('C'));
    expect(h.canRedo).toBe(false);
    expect(p.name).toBe('C');
  });

  it('turns a gesture into one entry (transaction)', () => {
    const h = new History();
    const p0 = createProject('A');
    h.begin('Drag');
    let p = h.preview(p0, setWidth(1000));
    p = h.preview(p, setWidth(1100));
    p = h.preview(p, setWidth(1200));
    expect(p.settings.width).toBe(1200);
    p = h.commit(p);
    expect(h.size).toBe(1);
    expect(h.undoLabel).toBe('Drag');
    expect(h.undo(p)).toEqual(p0);
  });

  it('cancel restores the pre-gesture state', () => {
    const h = new History();
    const p0 = createProject('A');
    h.begin('Drag');
    const p = h.preview(p0, setWidth(1000));
    expect(h.cancel(p)).toEqual(p0);
    expect(h.size).toBe(0);
  });

  it('tracks dirty state against the saved point', () => {
    const h = new History();
    let p = createProject('A');
    expect(h.dirty).toBe(false);
    p = h.execute(p, rename('B'));
    expect(h.dirty).toBe(true);
    h.markSaved();
    expect(h.dirty).toBe(false);
    p = h.undo(p);
    expect(h.dirty).toBe(true);
    h.redo(p);
    expect(h.dirty).toBe(false);
    h.reset(true);
    expect(h.dirty).toBe(true);
  });

  it('records nothing when settings are unchanged', () => {
    const h = new History();
    const p0 = createProject('A');
    expect(h.execute(p0, setProjectSettings({ ...p0.settings, fps: { ...p0.settings.fps } }))).toBe(p0);
    expect(h.canUndo).toBe(false);
  });

  it('re-snaps times when the frame rate changes', () => {
    const h = new History();
    const p0 = createProject('A');
    const p1 = h.execute(p0, setProjectSettings({ ...p0.settings, fps: { num: 25, den: 1 } }));
    expect(p1.settings.fps).toEqual({ num: 25, den: 1 });
    expect(h.undo(p1)).toEqual(p0);
  });
});
