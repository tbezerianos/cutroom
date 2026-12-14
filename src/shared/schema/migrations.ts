/**
 * Project file migrations (PRJ-09). `MIGRATIONS[n]` upgrades a version-n object to n+1.
 * Add an entry here (and a test) every time CURRENT_SCHEMA_VERSION is bumped.
 */
import { CURRENT_SCHEMA_VERSION } from '../types/project';

export type RawProject = Record<string, unknown>;
export type Migration = (old: RawProject) => RawProject;

export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  // 1 → 2 goes here when the schema changes.
};

export class MigrationError extends Error {
  override name = 'MigrationError';
}

export function migrateProject(
  raw: unknown,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  target: number = CURRENT_SCHEMA_VERSION,
): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new MigrationError('Project file is not a JSON object');
  }
  let project = raw as RawProject;
  let version = project['schemaVersion'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new MigrationError('Project file has no valid schemaVersion');
  }
  if (version > target) {
    throw new MigrationError(
      `This project was saved by a newer version of Cutroom (schema ${version}, supported ${target}).`,
    );
  }
  while (version < target) {
    const step = migrations[version];
    if (!step) throw new MigrationError(`No migration from schema version ${version}`);
    project = { ...step(project), schemaVersion: version + 1 };
    version += 1;
  }
  return project;
}
