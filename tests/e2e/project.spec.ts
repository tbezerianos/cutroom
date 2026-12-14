import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import {
  closeApp,
  createProjectViaUi,
  getProject,
  launch,
  newUserDataDir,
  queueDialog,
  runAction,
} from './helpers';

test('create → save → reopen round-trips exactly; dirty marker in title (M1)', async () => {
  const { app, page, userData } = await launch();
  try {
    await createProjectViaUi(page, 'Round Trip');
    await expect(page).toHaveTitle('Round Trip — Cutroom');

    // Change a setting through the command system → dirty.
    await runAction(page, 'file.projectSettings');
    await page.getByTestId('project-name').fill('Round Trip 2');
    await page.getByTestId('project-settings-ok').click();
    await expect(page).toHaveTitle('Round Trip 2* — Cutroom');

    const file = join(userData, 'roundtrip.cutroom');
    await queueDialog(app, [file]);
    await page.keyboard.press('Control+S');
    await expect(page).toHaveTitle('Round Trip 2 — Cutroom');
    expect(existsSync(file)).toBe(true);
    const before = await getProject(page);

    // Undo makes it dirty again, redo returns to the saved state.
    await page.keyboard.press('Control+Z');
    await expect(page).toHaveTitle('Round Trip* — Cutroom');
    await page.keyboard.press('Control+Y');
    await expect(page).toHaveTitle('Round Trip 2 — Cutroom');

    await runAction(page, 'file.close');
    await expect(page.getByTestId('welcome')).toBeVisible();
    await expect(page.getByTestId('recent-list')).toContainText('Round Trip 2');
    await page
      .getByTestId('recent-list')
      .getByRole('button', { name: /Round Trip 2/ })
      .click();
    await page.getByTestId('workspace').waitFor();
    const after = await getProject(page);
    expect(after).toEqual(before);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(before);
  } finally {
    await closeApp(app, page);
  }
});

test('unsaved-changes prompt guards closing the project (PRJ-07)', async () => {
  const { app, page } = await launch();
  try {
    await createProjectViaUi(page, 'Guarded');
    await runAction(page, 'file.projectSettings');
    await page.getByTestId('project-name').fill('Guarded 2');
    await page.getByTestId('project-settings-ok').click();
    await runAction(page, 'file.close');
    await expect(page.getByTestId('unsaved-dialog')).toBeVisible();
    await page.getByTestId('unsaved-discard').click();
    await expect(page.getByTestId('welcome')).toBeVisible();
  } finally {
    await closeApp(app, page);
  }
});

test('autosave restores after the process is killed (PRJ-05/06)', async () => {
  const userData = newUserDataDir();
  {
    const { app, page } = await launch(userData);
    await createProjectViaUi(page, 'Crash Test');
    await runAction(page, 'file.projectSettings');
    await page.getByTestId('project-name').fill('Crash Test (edited)');
    await page.getByTestId('project-settings-ok').click();
    const saved = await page.evaluate(() =>
      (window as unknown as { __cutroom: { autosaveNow(): Promise<boolean> } }).__cutroom.autosaveNow(),
    );
    expect(saved).toBe(true);
    // Simulate a crash: kill the main process and all its children (no clean-exit marker).
    const proc = app.process();
    const exited = new Promise((r) => proc.once('exit', r));
    execFileSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)]);
    await exited;
  }
  {
    const { app, page } = await launch(userData);
    try {
      await expect(page.getByTestId('recovery-banner')).toBeVisible();
      await expect(page.getByTestId('recovery-banner')).toContainText('Crash Test (edited)');
      await page.getByTestId('recovery-restore').click();
      await page.getByTestId('workspace').waitFor();
      await expect(page).toHaveTitle('Crash Test (edited)* — Cutroom');
      expect((await getProject(page))?.name).toBe('Crash Test (edited)');
    } finally {
      await closeApp(app, page);
    }
  }
});
