export interface RecentProject {
  path: string;
  name: string;
  openedAt: string;
}

export interface LayoutSettings {
  /** Media library width, px. */
  leftWidth: number;
  /** Inspector width, px. */
  rightWidth: number;
  /** Timeline height, px. */
  timelineHeight: number;
}

export interface AppSettings {
  autosaveEnabled: boolean;
  /** PRJ-05: default 120 s. */
  autosaveIntervalSec: number;
  /** PRX-03 */
  useProxies: boolean;
  /** PRX-02 */
  proxyLargeMedia: boolean;
  snapping: boolean;
  layout: LayoutSettings;
  recentProjects: RecentProject[];
  lastExportDir?: string;
  lastImportDir?: string;
  libraryView: 'grid' | 'list';
}

export const DEFAULT_SETTINGS: AppSettings = {
  autosaveEnabled: true,
  autosaveIntervalSec: 120,
  useProxies: true,
  proxyLargeMedia: false,
  snapping: true,
  layout: { leftWidth: 340, rightWidth: 320, timelineHeight: 340 },
  recentProjects: [],
  libraryView: 'grid',
};

export const MAX_RECENT_PROJECTS = 10;
export const AUTOSAVE_VERSIONS_KEPT = 10;
