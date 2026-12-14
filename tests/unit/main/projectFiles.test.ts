import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  utimesSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createProject } from '../../../src/shared/factories';
import { parseProjectJson } from '../../../src/shared/schema/project';
import {
  readProjectFile,
  writeFileAtomic,
  writeProjectFile,
} from '../../../src/main/services/ProjectFileService';
import { AutosaveService } from '../../../src/main/services/AutosaveService';
import { sampleAsset } from '../shared/fixtures';

const tmp = () => mkdtempSync(join(tmpdir(), 'cutroom-test-'));

describe('ProjectFileService', () => {
  it('writes atomically without leaving temp files', async () => {
    const dir = tmp();
    const file = join(dir, 'a.txt');
    await writeFileAtomic(file, 'one');
    await writeFileAtomic(file, 'two');
    expect(readFileSync(file, 'utf8')).toBe('two');
    expect(readdirSync(dir)).toEqual(['a.txt']);
  });

  it('round-trips a project and stamps relative media paths', async () => {
    const dir = tmp();
    const mediaDir = join(dir, 'footage');
    mkdirSync(mediaDir);
    const mediaPath = join(mediaDir, 'clip.mp4');
    writeFileSync(mediaPath, 'x');
    const p = createProject('Trip');
    p.media['m1'] = sampleAsset({ path: mediaPath });
    const file = join(dir, 'trip.cutroom');
    const saved = await writeProjectFile(file, p, new Date('2026-02-02T00:00:00Z'));
    expect(saved.media['m1']!.relativePath).toBe(join('footage', 'clip.mp4'));
    expect(saved.modifiedAt).toBe('2026-02-02T00:00:00.000Z');
    const loaded = await readProjectFile(file);
    expect(loaded).toEqual(saved);
  });

  it('relinks via relativePath when the whole folder moved, else marks offline', async () => {
    const dir = tmp();
    const projectDir = join(dir, 'proj');
    mkdirSync(join(projectDir, 'footage'), { recursive: true });
    const mediaPath = join(projectDir, 'footage', 'clip.mp4');
    writeFileSync(mediaPath, 'x');
    const p = createProject('Trip');
    p.media['m1'] = sampleAsset({ id: 'm1', path: mediaPath });
    p.media['m2'] = sampleAsset({ id: 'm2', path: join(dir, 'missing.mp4') });
    await writeProjectFile(join(projectDir, 'trip.cutroom'), p);

    const moved = join(dir, 'moved');
    renameSync(projectDir, moved);
    const loaded = await readProjectFile(join(moved, 'trip.cutroom'));
    expect(loaded.media['m1']!.path).toBe(join(moved, 'footage', 'clip.mp4'));
    expect(loaded.media['m1']!.status).toBe('online');
    expect(loaded.media['m2']!.status).toBe('offline');
  });
});

describe('AutosaveService', () => {
  it('keeps the newest 10 versions per project', async () => {
    const dir = tmp();
    const svc = new AutosaveService(dir);
    await svc.startSession();
    const p = createProject('A');
    for (let i = 0; i < 13; i++) await svc.write(p, null, new Date(Date.UTC(2026, 0, 1, 0, 0, i)));
    const files = readdirSync(join(dir, p.id));
    expect(files).toHaveLength(10);
    expect(files.sort()[0]).toContain('00-00-03');
  });

  it('offers recovery only after an unclean exit, for autosaves newer than the manual save', async () => {
    const dir = tmp();
    const projectFile = join(dir, 'p.cutroom');
    const p = createProject('Crashy');
    writeFileSync(projectFile, JSON.stringify(p));
    const old = new Date('2026-01-01T00:00:00Z');
    utimesSync(projectFile, old, old);

    // Session 1: autosave, then "crash" (no markCleanExit).
    const s1 = new AutosaveService(dir);
    await s1.startSession();
    await s1.write({ ...p, name: 'Crashy (edited)' }, projectFile, new Date('2026-01-02T00:00:00Z'));

    // Session 2 sees the unclean exit.
    const s2 = new AutosaveService(dir);
    await s2.startSession();
    const rec = await s2.findRecovery();
    expect(rec?.projectName).toBe('Crashy (edited)');
    expect(rec?.projectPath).toBe(projectFile);
    const restored = await s2.read(rec!.autosavePath);
    expect(parseProjectJson(JSON.stringify(restored.project)).name).toBe('Crashy (edited)');
    s2.dismissRecovery();
    expect(await s2.findRecovery()).toBeNull();
    s2.markCleanExit();

    // Session 3 after a clean exit: nothing offered.
    const s3 = new AutosaveService(dir);
    await s3.startSession();
    expect(await s3.findRecovery()).toBeNull();
  });

  it('skips autosaves older than the manual save', async () => {
    const dir = tmp();
    const projectFile = join(dir, 'p.cutroom');
    const p = createProject('Saved');
    const s1 = new AutosaveService(dir);
    await s1.startSession();
    await s1.write(p, projectFile, new Date('2026-01-01T00:00:00Z'));
    writeFileSync(projectFile, JSON.stringify(p)); // manual save now, after the autosave
    const s2 = new AutosaveService(dir);
    await s2.startSession();
    expect(await s2.findRecovery()).toBeNull();
  });
});
