import { describe, expect, it } from 'vitest';
import { PathRegistry } from '../../../src/main/services/PathRegistry';

describe('PathRegistry', () => {
  it('denies everything by default', () => {
    expect(new PathRegistry().isAllowed('C:\\Windows\\win.ini')).toBe(false);
  });

  it('allows explicitly added files (case-insensitive on Windows)', () => {
    const r = new PathRegistry(true);
    r.allowFile('C:\\Videos\\Clip.mp4');
    expect(r.isAllowed('c:\\videos\\clip.MP4')).toBe(true);
    expect(r.isAllowed('C:\\Videos\\other.mp4')).toBe(false);
  });

  it('allows files under an allowed directory but not siblings with a common prefix', () => {
    const r = new PathRegistry(true);
    r.allowDirectory('C:\\Users\\me\\AppData\\Roaming\\Cutroom');
    expect(r.isAllowed('C:\\Users\\me\\AppData\\Roaming\\Cutroom\\cache\\a.jpg')).toBe(true);
    expect(r.isAllowed('C:\\Users\\me\\AppData\\Roaming\\CutroomEvil\\a.jpg')).toBe(false);
  });

  it('normalizes traversal segments before checking', () => {
    const r = new PathRegistry(true);
    r.allowDirectory('C:\\data\\cache');
    expect(r.isAllowed('C:\\data\\cache\\..\\secret.txt')).toBe(false);
  });
});
