import { basename, extname } from 'node:path';
import { app } from 'electron';
import { showOpen, showSave } from '../dialogs';
import { z } from 'zod';
import { IPC, type OpenedProject } from '@shared/types/ipc';
import type { Project } from '@shared/types/project';
import { validateProject } from '@shared/schema/project';
import { readProjectFile, resolveMediaPaths, writeProjectFile } from '../services/ProjectFileService';
import type { MainContext } from '../context';
import { log } from '../logging';
import { handle } from './handle';

const path = z.string().min(1).max(32_767);
/** Full validation happens in validateProject; Zod here only checks the shape is an object. */
const projectArg = z.custom<Project>((v) => typeof v === 'object' && v !== null);

function allowProjectMedia(ctx: MainContext, project: Project): void {
  for (const asset of Object.values(project.media)) ctx.paths.allowFile(asset.path);
}

export function registerProjectIpc(ctx: MainContext): void {
  handle(IPC.projectShowOpenDialog, z.tuple([]), async () => {
    const files = await showOpen(ctx.getWindow(), {
      title: 'Open Project',
      filters: [{ name: 'Cutroom Project', extensions: ['cutroom'] }],
      properties: ['openFile'],
    });
    return files[0] ?? null;
  });

  handle(IPC.projectShowSaveDialog, z.tuple([z.string().max(255)]), async (name) => {
    const safe = name.replace(/[<>:"/\\|?*]/g, '_') || 'Untitled';
    const file = await showSave(ctx.getWindow(), {
      title: 'Save Project',
      defaultPath: `${safe}.cutroom`,
      filters: [{ name: 'Cutroom Project', extensions: ['cutroom'] }],
    });
    if (!file) return null;
    return extname(file).toLowerCase() === '.cutroom' ? file : `${file}.cutroom`;
  });

  handle(IPC.projectOpen, z.tuple([path]), async (file): Promise<OpenedProject> => {
    const project = await readProjectFile(file);
    allowProjectMedia(ctx, project);
    ctx.settings.addRecent(file, project.name);
    app.addRecentDocument(file);
    log.info(`[project] opened ${file}`);
    return { project, path: file };
  });

  handle(IPC.projectSave, z.tuple([projectArg, path]), async (project, file) => {
    const saved = await writeProjectFile(file, project);
    ctx.settings.addRecent(file, saved.name);
    app.addRecentDocument(file);
    log.info(`[project] saved ${file}`);
    return { path: file, project: saved };
  });

  handle(IPC.projectListRecent, z.tuple([]), () => ctx.settings.get().recentProjects);
  handle(IPC.projectRemoveRecent, z.tuple([path]), (file) => ctx.settings.removeRecent(file));

  handle(IPC.projectAutosave, z.tuple([projectArg, path.nullable()]), async (project, projectPath) => {
    await ctx.autosave.write(validateProject(project), projectPath);
  });

  handle(IPC.projectGetRecovery, z.tuple([]), () => ctx.autosave.findRecovery());

  handle(IPC.projectRestoreRecovery, z.tuple([path]), async (file): Promise<OpenedProject> => {
    const { project, projectPath } = await ctx.autosave.read(file);
    ctx.autosave.dismissRecovery();
    const resolved = await resolveMediaPaths(project, projectPath);
    allowProjectMedia(ctx, resolved);
    log.info(`[project] restored autosave ${basename(file)}`);
    return { project: resolved, path: projectPath };
  });

  handle(IPC.projectDismissRecovery, z.tuple([]), () => ctx.autosave.dismissRecovery());
}
