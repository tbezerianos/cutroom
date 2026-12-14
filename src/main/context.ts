import type { BrowserWindow } from 'electron';
import type { BinaryPaths } from './media/binaries';
import type { AutosaveService } from './services/AutosaveService';
import type { CacheService } from './services/CacheService';
import type { PathRegistry } from './services/PathRegistry';
import type { SettingsService } from './services/SettingsService';
import type { JobQueue } from './jobs/JobQueue';

/** Services shared by the IPC handlers. */
export interface MainContext {
  getWindow(): BrowserWindow | null;
  binaries: BinaryPaths;
  paths: PathRegistry;
  settings: SettingsService;
  autosave: AutosaveService;
  cache: CacheService;
  jobs: JobQueue;
  tempDir: string;
  /** Output paths chosen in the export save dialog; export jobs may only write these. */
  allowedOutputs: Set<string>;
}
