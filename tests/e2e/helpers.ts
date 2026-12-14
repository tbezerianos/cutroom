import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import type { Project } from '../../src/shared/types/project';

export const root = join(import.meta.dirname, '..', '..');
export const fixture = (name: string) => join(root, 'tests', 'fixtures', name);

export function newUserDataDir(): string {
  return mkdtempSync(join(tmpdir(), 'cutroom-e2e-'));
}

/** Launches the built app (or CUTROOM_E2E_EXE) with an isolated userData folder. */
export async function launch(
  userData = newUserDataDir(),
): Promise<{ app: ElectronApplication; page: Page; userData: string }> {
  const env = { ...process.env, CUTROOM_E2E: '1', CUTROOM_USER_DATA: userData };
  const packagedExe = process.env['CUTROOM_E2E_EXE'];
  const app = packagedExe
    ? await electron.launch({ executablePath: join(root, packagedExe), args: [], env })
    : await electron.launch({ args: [root], cwd: root, env });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page, userData };
}

interface TestHook {
  allowFile(p: string): void;
  allowOutput(p: string): void;
  queueDialogResult(paths: string[] | null): void;
}

/** Answers the next native open/save dialog with these paths (null = cancel). */
export async function queueDialog(app: ElectronApplication, paths: string[] | null): Promise<void> {
  await app.evaluate((_e, p) => {
    (globalThis as unknown as { __cutroomTest: TestHook }).__cutroomTest.queueDialogResult(p);
  }, paths);
}

export async function getProject(page: Page): Promise<Project | null> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __cutroom: { projectStore: { getState(): { project: Project | null } } };
    };
    return w.__cutroom.projectStore.getState().project;
  });
}

export async function runAction(page: Page, id: string): Promise<void> {
  await page.evaluate((a) => {
    (window as unknown as { __cutroom: { runAction(id: string): void } }).__cutroom.runAction(a);
  }, id);
}

export async function createProjectViaUi(page: Page, name: string): Promise<void> {
  await page.getByTestId('welcome-new').click();
  await page.getByTestId('project-name').fill(name);
  await page.getByTestId('project-settings-ok').click();
  await page.getByTestId('workspace').waitFor();
}

/** Closes the app without the unsaved-changes prompt (test teardown). */
export async function closeApp(app: ElectronApplication, page: Page): Promise<void> {
  const proc = app.process();
  await page.evaluate(() => window.api.app.confirmClose()).catch(() => undefined);
  await Promise.race([app.close().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))]);
  // Never leave an orphaned app behind (it would hold the single-instance lock).
  if (proc.pid && proc.exitCode === null) {
    try {
      execFileSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' });
    } catch {
      /* already gone */
    }
  }
}
