import Store from 'electron-store';
import { z } from 'zod';
import {
  DEFAULT_SETTINGS,
  MAX_RECENT_PROJECTS,
  type AppSettings,
  type RecentProject,
} from '@shared/types/settings';

/** Zod schema for setSettings patches coming from the renderer (spec §9.4). */
export const settingsPatchSchema = z
  .object({
    autosaveEnabled: z.boolean(),
    autosaveIntervalSec: z.number().int().min(5).max(3600),
    useProxies: z.boolean(),
    proxyLargeMedia: z.boolean(),
    snapping: z.boolean(),
    layout: z.object({
      leftWidth: z.number().min(120).max(4000),
      rightWidth: z.number().min(120).max(4000),
      timelineHeight: z.number().min(120).max(4000),
    }),
    lastExportDir: z.string(),
    lastImportDir: z.string(),
    libraryView: z.enum(['grid', 'list']),
  })
  .partial()
  .strict();

/** App settings persisted with electron-store in %APPDATA%/Cutroom/settings.json. */
export class SettingsService {
  private readonly store = new Store<AppSettings>({ name: 'settings', defaults: DEFAULT_SETTINGS });

  get(): AppSettings {
    return { ...DEFAULT_SETTINGS, ...this.store.store };
  }

  set(patch: Partial<AppSettings>): AppSettings {
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) this.store.set(key as keyof AppSettings, value as never);
    }
    return this.get();
  }

  addRecent(path: string, name: string): RecentProject[] {
    const lower = path.toLowerCase();
    const list = [
      { path, name, openedAt: new Date().toISOString() },
      ...this.get().recentProjects.filter((r) => r.path.toLowerCase() !== lower),
    ].slice(0, MAX_RECENT_PROJECTS);
    this.store.set('recentProjects', list);
    return list;
  }

  removeRecent(path: string): RecentProject[] {
    const lower = path.toLowerCase();
    const list = this.get().recentProjects.filter((r) => r.path.toLowerCase() !== lower);
    this.store.set('recentProjects', list);
    return list;
  }
}
