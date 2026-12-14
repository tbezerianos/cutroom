import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { parseProjectJson, serializeProject } from '@shared/schema/project';
import type { Project } from '@shared/types/project';
import { AUTOSAVE_VERSIONS_KEPT } from '@shared/types/settings';
import type { RecoveryInfo } from '@shared/types/ipc';
import { writeFileAtomic } from './ProjectFileService';

/**
 * Timed autosave + crash recovery (PRJ-05, PRJ-06).
 *
 * Layout: <dir>/<projectId>/<timestamp>.autosave.json, each `{ projectPath, savedAt, project }`;
 * the newest AUTOSAVE_VERSIONS_KEPT per project are kept. <dir>/session.json records whether the
 * previous run exited cleanly. Recovery is offered only after an unclean exit, for the newest
 * autosave that is newer than its project file's last manual save (or was never saved).
 */
const sessionSchema = z.object({ cleanExit: z.boolean() });
const headerSchema = z.object({ projectPath: z.string().nullable(), savedAt: z.string() });

export class AutosaveService {
  private previousSessionClean = true;
  private recoveryHandled = false;

  constructor(private readonly dir: string) {}

  private get sessionFile(): string {
    return join(this.dir, 'session.json');
  }

  /** Call once at startup, before the renderer asks for recovery. */
  async startSession(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    try {
      const parsed = sessionSchema.safeParse(JSON.parse(await readFile(this.sessionFile, 'utf8')));
      this.previousSessionClean = parsed.success ? parsed.data.cleanExit : true;
    } catch {
      this.previousSessionClean = true; // first run
    }
    await writeFile(this.sessionFile, JSON.stringify({ cleanExit: false }), 'utf8');
  }

  /** Synchronous: called from app 'will-quit'. */
  markCleanExit(): void {
    try {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(this.sessionFile, JSON.stringify({ cleanExit: true }), 'utf8');
    } catch {
      // Best effort.
    }
  }

  async write(project: Project, projectPath: string | null, now = new Date()): Promise<string> {
    const projectDir = join(this.dir, safeName(project.id));
    await mkdir(projectDir, { recursive: true });
    const file = join(projectDir, `${now.toISOString().replace(/[:.]/g, '-')}.autosave.json`);
    const body = `{"projectPath":${JSON.stringify(projectPath)},"savedAt":${JSON.stringify(now.toISOString())},"project":${serializeProject(project)}}`;
    await writeFileAtomic(file, body);
    await this.prune(projectDir);
    return file;
  }

  private async prune(projectDir: string): Promise<void> {
    const files = (await readdir(projectDir)).filter((f) => f.endsWith('.autosave.json')).sort();
    for (const f of files.slice(0, Math.max(0, files.length - AUTOSAVE_VERSIONS_KEPT))) {
      await unlink(join(projectDir, f)).catch(() => undefined);
    }
  }

  async read(file: string): Promise<{ project: Project; projectPath: string | null; savedAt: string }> {
    const raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    const header = headerSchema.parse(raw);
    const project = parseProjectJson(JSON.stringify(raw['project']));
    return { project, projectPath: header.projectPath, savedAt: header.savedAt };
  }

  /** The autosave to offer for restore, or null. */
  async findRecovery(): Promise<RecoveryInfo | null> {
    if (this.previousSessionClean || this.recoveryHandled) return null;
    let best: RecoveryInfo | null = null;
    const entries = await readdir(this.dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const projectDir = join(this.dir, entry.name);
      const files = (await readdir(projectDir)).filter((f) => f.endsWith('.autosave.json')).sort();
      const newest = files.at(-1);
      if (!newest) continue;
      const file = join(projectDir, newest);
      try {
        const { project, projectPath, savedAt } = await this.read(file);
        const savedMs = Date.parse(savedAt);
        const manualMs = projectPath
          ? await stat(projectPath).then(
              (s) => s.mtimeMs,
              () => 0,
            )
          : 0;
        if (savedMs <= manualMs) continue;
        if (!best || savedAt > best.savedAt) {
          best = { autosavePath: file, projectName: project.name, projectPath, savedAt };
        }
      } catch {
        // Unreadable autosave: skip it.
      }
    }
    return best;
  }

  dismissRecovery(): void {
    this.recoveryHandled = true;
  }
}

function safeName(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, '_');
}
